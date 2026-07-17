import { config } from './config';
import { loadDb, nowIso, saveDb, today, uid, withDb } from './db';
import { Alert, ConsumptionRecord, FloatStatus, Service } from './types';

/**
 * Consumption & float status engine.
 *
 * On every tick (default every 15 minutes, configurable):
 *  1. Ensure a Start-of-Business (SOB) snapshot + consumption record exist for today.
 *  2. (Demo mode) simulate transaction consumption so the dashboard is alive.
 *  3. Record a TICK balance snapshot.
 *  4. Recompute today's consumption: consumption = SOB + top-ups - current balance.
 *  5. Recompute the service's average daily consumption from history
 *     (lookback window is configurable) and derive thresholds:
 *       - AUTO mode:  low = avg x lowCoverDays, medium = avg x mediumCoverDays
 *       - MANUAL mode: the configured per-service thresholds are used.
 *  6. Derive the float status (OK / MEDIUM / LOW) and raise alerts on transitions.
 */

let timer: NodeJS.Timeout | null = null;
let currentIntervalMinutes = 0;

export function averageDailyConsumption(serviceId: string, lookbackDays: number): number {
  const db = loadDb();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - lookbackDays);
  const cutoffStr = today(cutoff);
  const todayStr = today();

  const history = db.consumption.filter(
    (c) => c.serviceId === serviceId && c.date >= cutoffStr && c.date < todayStr && c.consumption > 0,
  );
  if (history.length === 0) {
    // Fall back to today's partial consumption, else 0
    const partial = db.consumption.find((c) => c.serviceId === serviceId && c.date === todayStr);
    return partial ? partial.consumption : 0;
  }
  const total = history.reduce((sum, c) => sum + c.consumption, 0);
  return Math.round(total / history.length);
}

export function computeThresholds(service: Service): { low: number; medium: number } {
  const db = loadDb();
  if (service.thresholdMode === 'MANUAL') {
    return { low: service.manualLowThreshold, medium: service.manualMediumThreshold };
  }
  const avg = service.avgDailyConsumption;
  return {
    low: Math.round(avg * db.settings.lowCoverDays),
    medium: Math.round(avg * db.settings.mediumCoverDays),
  };
}

export function computeStatus(balance: number, low: number, medium: number): FloatStatus {
  if (low > 0 && balance <= low) return 'LOW';
  if (medium > 0 && balance <= medium) return 'MEDIUM';
  return 'OK';
}

function ensureTodayRecord(service: Service): ConsumptionRecord {
  const db = loadDb();
  const date = today();
  let rec = db.consumption.find((c) => c.serviceId === service.id && c.date === date);
  if (!rec) {
    rec = {
      id: uid('con'),
      serviceId: service.id,
      date,
      sob: service.currentBalance,
      cob: null,
      topUps: 0,
      consumption: 0,
      updatedAt: nowIso(),
    };
    db.consumption.push(rec);
    db.snapshots.push({
      id: uid('snap'),
      serviceId: service.id,
      balance: service.currentBalance,
      kind: 'SOB',
      at: nowIso(),
    });
  }
  return rec;
}

/** Called when an approved top-up credits the float. */
export function registerTopUp(service: Service, amount: number): void {
  const rec = ensureTodayRecord(service);
  rec.topUps += amount;
  rec.updatedAt = nowIso();
  service.currentBalance += amount;
  service.updatedAt = nowIso();
  evaluateService(service, { raiseAlerts: true });
  saveDb();
}

/** Record a close-of-business balance (or manual balance correction). */
export function recordBalance(service: Service, balance: number, kind: 'COB' | 'TICK'): void {
  const db = loadDb();
  const rec = ensureTodayRecord(service);
  service.currentBalance = balance;
  service.updatedAt = nowIso();
  if (kind === 'COB') rec.cob = balance;
  rec.consumption = Math.max(0, rec.sob + rec.topUps - balance);
  rec.updatedAt = nowIso();
  db.snapshots.push({ id: uid('snap'), serviceId: service.id, balance, kind, at: nowIso() });
  evaluateService(service, { raiseAlerts: true });
  saveDb();
}

function raiseAlert(service: Service, status: FloatStatus): void {
  const db = loadDb();
  const level = status === 'LOW' ? 'CRITICAL' : 'WARNING';
  const message =
    status === 'LOW'
      ? `${service.name}: float is LOW (${service.currentBalance.toLocaleString('en-US')} XAF, ~${
          service.daysOfFloatLeft ?? '?'
        } day(s) of cover). Initiate a float purchase.`
      : `${service.name}: float is MEDIUM (${service.currentBalance.toLocaleString('en-US')} XAF). Plan a top-up.`;
  const alert: Alert = {
    id: uid('alr'),
    serviceId: service.id,
    serviceName: service.name,
    level,
    status,
    message,
    acknowledged: false,
    acknowledgedBy: null,
    createdAt: nowIso(),
  };
  db.alerts.unshift(alert);
}

export function evaluateService(service: Service, opts: { raiseAlerts: boolean }): void {
  const db = loadDb();
  const previous = service.status;

  service.avgDailyConsumption = averageDailyConsumption(service.id, db.settings.thresholdLookbackDays);
  const { low, medium } = computeThresholds(service);
  service.computedLowThreshold = low;
  service.computedMediumThreshold = medium;
  service.daysOfFloatLeft =
    service.avgDailyConsumption > 0
      ? Math.round((service.currentBalance / service.avgDailyConsumption) * 10) / 10
      : null;
  service.status = computeStatus(service.currentBalance, low, medium);
  service.lastCheckedAt = nowIso();

  if (opts.raiseAlerts && service.status !== 'OK' && service.status !== previous) {
    raiseAlert(service, service.status);
  }
}

/** Demo-mode consumption simulation: drains 0.3-1.2% of avg daily consumption per tick. */
function simulateConsumption(service: Service): void {
  const base = service.avgDailyConsumption > 0 ? service.avgDailyConsumption : service.initialFloat * 0.02;
  const ticksPerDay = (24 * 60) / Math.max(1, currentIntervalMinutes);
  const perTick = base / ticksPerDay;
  const jitter = 0.6 + Math.random() * 1.2;
  const drained = Math.min(service.currentBalance, Math.round(perTick * jitter));
  if (drained <= 0) return;
  service.currentBalance -= drained;
}

export function tick(): void {
  const db = loadDb();
  for (const service of db.services.filter((s) => s.active)) {
    const rec = ensureTodayRecord(service);
    if (db.settings.simulateConsumption) simulateConsumption(service);
    rec.consumption = Math.max(0, rec.sob + rec.topUps - service.currentBalance);
    rec.updatedAt = nowIso();
    db.snapshots.push({
      id: uid('snap'),
      serviceId: service.id,
      balance: service.currentBalance,
      kind: 'TICK',
      at: nowIso(),
    });
    evaluateService(service, { raiseAlerts: true });
  }
  // Keep the snapshot log bounded (JSON file backend)
  if (db.snapshots.length > 20000) db.snapshots = db.snapshots.slice(-15000);
  if (db.alerts.length > 2000) db.alerts = db.alerts.slice(0, 1500);
  saveDb();
}

/**
 * In-process scheduler for long-running deployments.
 *
 * Serverless (Vercel) never calls this: a function instance is frozen between requests,
 * so `setInterval` would not fire. There, Vercel Cron drives POST /api/tick instead —
 * see vercel.json. Must be called from inside a unit of work (it reads settings).
 */
export function startScheduler(): void {
  if (!config.enableScheduler) return;
  const db = loadDb();
  const minutes = Math.max(1, db.settings.checkIntervalMinutes);
  if (timer && minutes === currentIntervalMinutes) return;
  if (timer) clearInterval(timer);
  currentIntervalMinutes = minutes;
  timer = setInterval(() => {
    // Each tick is its own transaction.
    withDb(() => tick(), { write: true }).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[engine] tick failed', err);
    });
  }, minutes * 60 * 1000);
  // eslint-disable-next-line no-console
  console.log(`[engine] consumption check scheduled every ${minutes} minute(s)`);
}

/** Restart the scheduler after settings change. */
export function rescheduleIfNeeded(): void {
  startScheduler();
}
