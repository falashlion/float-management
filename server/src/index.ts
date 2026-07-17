import { createApp } from './app';
import { config } from './config';
import { driverName, withDb } from './db';
import { startScheduler, tick } from './engine';

/**
 * Long-running entry point (local dev, or any always-on host).
 * The serverless entry point used by Vercel is ../../api/index.ts, which imports
 * `createApp` directly and never calls listen().
 */
const app = createApp();

app.listen(config.port, async () => {
  // eslint-disable-next-line no-console
  console.log(`[server] Float Management System API on http://localhost:${config.port} (store: ${driverName()})`);
  try {
    // One consumption check at boot so the dashboard is fresh, then schedule the rest.
    await withDb(
      () => {
        tick();
        startScheduler();
      },
      { write: true },
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[server] startup consumption check failed', err);
  }
});

// Writes are committed per request, so shutdown only has to stop accepting work.
const shutdown = (): void => process.exit(0);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
