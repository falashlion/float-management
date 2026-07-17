import { createApp } from '../server/src/app';

/**
 * Vercel serverless entry point.
 *
 * Vercel routes every /api/* request here (see vercel.json rewrites) and invokes the
 * exported Express app as the handler — there is no listen(); the platform owns the
 * socket. The consumption engine is driven by Vercel Cron hitting /api/tick, because
 * a frozen function instance cannot run setInterval between requests.
 *
 * Requires DATABASE_URL: the serverless filesystem is read-only, so the JSON file
 * driver cannot be used here.
 */
export default createApp();
