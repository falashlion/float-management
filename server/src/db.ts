import { AsyncLocalStorage } from 'async_hooks';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { Database } from './types';

/**
 * Document store for the Float Management System.
 *
 * The whole `Database` is stored as a single versioned document. Two drivers back it:
 *
 *  - `postgres` (DATABASE_URL set): the document lives in a JSONB column. Every unit of
 *    work runs in a transaction; writes take a row lock (SELECT ... FOR UPDATE) so a
 *    read-modify-write cannot lose an update when several instances run concurrently.
 *    This is what makes the app correct on serverless (Vercel), where the filesystem is
 *    read-only and instances do not share memory.
 *
 *  - `file` (no DATABASE_URL): the original JSON file, for local development.
 *
 * The active document is held in AsyncLocalStorage for the duration of a unit of work,
 * so `loadDb()` and `saveDb()` stay synchronous and the engine/report/route code that
 * mutates the document in place did not have to change.
 */

export const uid = (prefix: string): string =>
  `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

export const nowIso = (): string => new Date().toISOString();

export const today = (d = new Date()): string => d.toISOString().slice(0, 10);

export const emptyDb = (): Database => ({
  users: [],
  services: [],
  requests: [],
  snapshots: [],
  consumption: [],
  alerts: [],
  settings: {
    checkIntervalMinutes: config.checkIntervalMinutes,
    thresholdLookbackDays: config.thresholdLookbackDays,
    lowCoverDays: config.lowCoverDays,
    mediumCoverDays: config.mediumCoverDays,
    simulateConsumption: config.simulateConsumption,
  },
  audit: [],
});

/** A unit of work: a document plus the means to persist or discard it. */
interface Tx {
  doc: Database;
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

interface Driver {
  /** Open a unit of work. `write: true` takes an exclusive lock on the document. */
  begin(write: boolean): Promise<Tx>;
  /** Replace the document wholesale (used by the seeder). */
  reset(doc: Database): Promise<void>;
}

// --- file driver (local development) ---------------------------------------

const fileDriver = (): Driver => {
  let cache: Database | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  const persist = (doc: Database): void => {
    fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
    const tmp = `${config.dbFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2), 'utf-8');
    fs.renameSync(tmp, config.dbFile); // atomic
  };

  const read = (): Database => {
    if (cache) return cache;
    if (!fs.existsSync(config.dbFile)) {
      cache = emptyDb();
      persist(cache);
      return cache;
    }
    cache = { ...emptyDb(), ...(JSON.parse(fs.readFileSync(config.dbFile, 'utf-8')) as Database) };
    return cache;
  };

  return {
    async begin(write) {
      // Serialise writers so concurrent requests cannot interleave a read-modify-write.
      if (!write) return { doc: read(), commit: async () => {}, rollback: async () => {} };
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      const previous = chain;
      chain = chain.then(() => held);
      await previous;
      return {
        doc: read(),
        commit: async () => {
          persist(read());
          release();
        },
        rollback: async () => {
          cache = null; // drop uncommitted in-place mutations
          release();
        },
      };
    },
    async reset(doc) {
      cache = doc;
      persist(doc);
    },
  };
};

// --- postgres driver (production / Vercel) ---------------------------------

const pgDriver = (url: string): Driver => {
  // Imported lazily so local file-driver runs do not need `pg` installed.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Pool } = require('pg') as typeof import('pg');
  const pool = new Pool({
    connectionString: url,
    ssl: config.dbSsl ? { rejectUnauthorized: false } : undefined,
    max: config.dbPoolMax,
    idleTimeoutMillis: 10_000,
  });

  const ensureSchema = async (): Promise<void> => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS fms_document (
        id         int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        doc        jsonb NOT NULL,
        version    bigint NOT NULL DEFAULT 1,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
  };
  let ready: Promise<void> | null = null;
  const schemaReady = (): Promise<void> => (ready ??= ensureSchema());

  return {
    async begin(write) {
      await schemaReady();
      const client = await pool.connect();
      let open = true;
      const done = (): void => {
        if (open) {
          open = false;
          client.release();
        }
      };
      try {
        await client.query('BEGIN');
        // FOR UPDATE serialises writers on the single document row; readers skip the lock.
        const sql = `SELECT doc FROM fms_document WHERE id = 1${write ? ' FOR UPDATE' : ''}`;
        const found = await client.query<{ doc: Database }>(sql);
        let doc: Database;
        if (found.rowCount === 0) {
          doc = emptyDb();
          if (write) {
            await client.query('INSERT INTO fms_document (id, doc) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [
              JSON.stringify(doc),
            ]);
          }
        } else {
          doc = { ...emptyDb(), ...found.rows[0].doc };
        }
        return {
          doc,
          commit: async () => {
            try {
              await client.query(
                `INSERT INTO fms_document (id, doc, version, updated_at) VALUES (1, $1, 1, now())
                 ON CONFLICT (id) DO UPDATE
                   SET doc = $1, version = fms_document.version + 1, updated_at = now()`,
                [JSON.stringify(doc)],
              );
              await client.query('COMMIT');
            } finally {
              done();
            }
          },
          rollback: async () => {
            try {
              await client.query('ROLLBACK');
            } finally {
              done();
            }
          },
        };
      } catch (err) {
        done();
        throw err;
      }
    },
    async reset(doc) {
      await schemaReady();
      await pool.query(
        `INSERT INTO fms_document (id, doc, version, updated_at) VALUES (1, $1, 1, now())
         ON CONFLICT (id) DO UPDATE SET doc = $1, version = fms_document.version + 1, updated_at = now()`,
        [JSON.stringify(doc)],
      );
    },
  };
};

let driver: Driver | null = null;
const getDriver = (): Driver => (driver ??= config.databaseUrl ? pgDriver(config.databaseUrl) : fileDriver());

export const driverName = (): 'postgres' | 'file' => (config.databaseUrl ? 'postgres' : 'file');

// --- unit of work ----------------------------------------------------------

interface Session {
  tx: Tx;
  dirty: boolean;
  /** True once the transaction has been committed or rolled back. */
  settled: boolean;
}

const als = new AsyncLocalStorage<Session>();

/**
 * Run `fn` against the document. Mutations made by `fn` are persisted only if it calls
 * `saveDb()` and does not throw. Pass `write: false` for pure reads to skip the lock.
 */
export async function withDb<T>(fn: () => T | Promise<T>, opts: { write?: boolean } = {}): Promise<T> {
  const existing = als.getStore();
  if (existing) return fn(); // already inside a unit of work: join it
  const tx = await getDriver().begin(opts.write ?? true);
  const session: Session = { tx, dirty: false, settled: false };
  try {
    const result = await als.run(session, async () => fn());
    // `fn` may already have committed via flushDb(); never settle a transaction twice.
    if (!session.settled) {
      if (session.dirty) await tx.commit();
      else await tx.rollback();
      session.settled = true;
    }
    return result;
  } catch (err) {
    if (!session.settled) {
      session.settled = true;
      await tx.rollback().catch(() => {});
    }
    throw err;
  }
}

/** The document for the current unit of work. Synchronous by design. */
export function loadDb(): Database {
  const session = als.getStore();
  if (!session) {
    throw new Error('loadDb() called outside a unit of work — wrap the caller in withDb().');
  }
  return session.tx.doc;
}

/** Mark the current document dirty; it is written when the unit of work commits. */
export function saveDb(): void {
  const session = als.getStore();
  if (!session) {
    throw new Error('saveDb() called outside a unit of work — wrap the caller in withDb().');
  }
  session.dirty = true;
}

/**
 * Commit the current unit of work now, before anything is written to the response.
 * Safe to call when nothing is pending. After this the unit of work is settled.
 */
export async function flushDb(): Promise<void> {
  const session = als.getStore();
  if (!session || session.settled) return;
  if (session.dirty) {
    await session.tx.commit();
  } else {
    await session.tx.rollback();
  }
  session.dirty = false;
  session.settled = true;
}

/** Replace the entire document (seeder only). */
export async function resetDb(next: Database): Promise<void> {
  await getDriver().reset(next);
}
