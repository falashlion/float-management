import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { driverName, flushDb, withDb } from './db';
import { tick } from './engine';
import { api } from './routes';

/**
 * Commit the request's unit of work before the response body is written, so a failed
 * write can never follow a 2xx the client has already received. Only mutating requests
 * need this; reads never mark the document dirty.
 *
 * This hooks res.json, which every mutating route uses. A mutating route that replied
 * with res.send/res.end instead would still be committed (unitOfWork commits once the
 * response finishes) but would lose the commit-before-send ordering — so keep replying
 * with res.json, or extend this to cover the other senders.
 */
function commitBeforeSend(res: Response, next: NextFunction): void {
  const originalJson = res.json.bind(res);
  let flushed = false;
  res.json = (body?: unknown): Response => {
    if (flushed) return originalJson(body);
    flushed = true;
    flushDb().then(
      () => originalJson(body),
      (err) => next(err), // surfaces as 500; the transaction is rolled back
    );
    return res;
  };
}

/** Runs every /api request inside a database transaction. */
function unitOfWork(req: Request, res: Response, next: NextFunction): void {
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  withDb(
    () =>
      new Promise<void>((resolve) => {
        if (write) commitBeforeSend(res, next);
        res.on('finish', resolve);
        res.on('close', resolve);
        next();
      }),
    { write },
  ).catch(next);
}

export function createApp(): express.Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'float-management-system',
      store: driverName(),
      at: new Date().toISOString(),
    });
  });

  /**
   * Consumption engine tick. On Vercel this replaces the in-process scheduler:
   * `setInterval` cannot survive between serverless invocations, so Vercel Cron
   * calls this endpoint on the schedule in vercel.json.
   *
   * GET as well as POST: Vercel Cron only issues GET requests. It is protected by
   * CRON_SECRET, which Vercel sends automatically as a bearer token.
   */
  app.all('/api/tick', (req, res, next) => {
    if (!['GET', 'POST'].includes(req.method)) {
      return res.status(405).json({ error: 'Use GET or POST.' });
    }
    if (config.cronSecret) {
      const provided = req.get('authorization');
      if (provided !== `Bearer ${config.cronSecret}`) {
        return res.status(401).json({ error: 'Invalid cron credentials.' });
      }
    }
    withDb(() => tick(), { write: true })
      .then(() => res.json({ ok: true, at: new Date().toISOString() }))
      .catch(next);
  });

  app.use('/api', unitOfWork, api);

  // Local single-artifact deploy: serve the built client. On Vercel the CDN does this.
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    // eslint-disable-next-line no-console
    console.error(err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
