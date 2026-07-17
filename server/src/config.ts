import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config(); // also allow server/.env

const num = (v: string | undefined, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const bool = (v: string | undefined, fallback: boolean): boolean => {
  if (v === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
};

export const config = {
  port: num(process.env.PORT, 4000),
  jwtSecret: process.env.JWT_SECRET || 'fms-dev-secret-change-me',
  tokenTtlHours: num(process.env.TOKEN_TTL_HOURS, 12),
  dbFile: process.env.DB_FILE || path.resolve(__dirname, '../data/db.json'),
  /** When set, the document is stored in Postgres instead of the JSON file. */
  databaseUrl: process.env.DATABASE_URL || '',
  dbSsl: bool(process.env.DATABASE_SSL, true),
  /** Keep small on serverless: every instance opens its own pool. */
  dbPoolMax: num(process.env.DATABASE_POOL_MAX, 3),
  /** Shared secret Vercel Cron presents when calling /api/tick. */
  cronSecret: process.env.CRON_SECRET || '',
  /**
   * In-process setInterval scheduler. Off on Vercel, where a frozen function instance
   * cannot run timers between requests and Vercel Cron drives /api/tick instead.
   */
  enableScheduler: bool(process.env.ENABLE_SCHEDULER, !process.env.VERCEL),
  /** Default 15 minutes, per specification */
  checkIntervalMinutes: num(process.env.CONSUMPTION_CHECK_INTERVAL_MINUTES, 15),
  thresholdLookbackDays: num(process.env.THRESHOLD_LOOKBACK_DAYS, 7),
  lowCoverDays: num(process.env.LOW_COVER_DAYS, 1),
  mediumCoverDays: num(process.env.MEDIUM_COVER_DAYS, 3),
  simulateConsumption: bool(process.env.SIMULATE_CONSUMPTION, true),
};
