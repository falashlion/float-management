import { hashPassword } from './auth';
import { config } from './config';
import { loadDb, nowIso, resetDb, saveDb, today, uid, withDb } from './db';
import { evaluateService } from './engine';
import { ConsumptionRecord, Database, Service, User } from './types';

/**
 * Seeds the database with:
 *  - 4 accounts (admin / initiator / approver / viewer)
 *  - the 5 float accounts from the reference float sheet, plus the services
 *    Maviance distributes on Smobilpay
 *  - 30 days of realistic consumption history per service, so the AUTO
 *    threshold algorithm has data to work with on first boot.
 *
 * Destructive: resetDb() replaces the whole document. Against DATABASE_URL this
 * wipes the deployed database, so run it once at setup, not on every deploy.
 */

const mkUser = (username: string, fullName: string, role: User['role'], password: string): User => {
  const { hash, salt } = hashPassword(password);
  return {
    id: uid('usr'),
    username,
    fullName,
    role,
    serviceIds: [],
    passwordHash: hash,
    passwordSalt: salt,
    active: true,
    createdAt: nowIso(),
  };
};

interface ServiceDef {
  name: string;
  category: string;
  bank: string;
  initialFloat: number;
  /** Current float position. Omit to derive it from `cover` (days of consumption left). */
  balance?: number;
  /**
   * Days of average consumption the balance covers. Drives the seeded float
   * status: below LOW_COVER_DAYS (1) = LOW, below MEDIUM_COVER_DAYS (3) = MEDIUM.
   */
  cover?: number;
  dailyAvg: number;
}

/**
 * Float accounts as they appear on the reference float sheet — real positions,
 * left at their sheet values.
 */
const FLOAT_SHEET: ServiceDef[] = [
  { name: 'MoMo Remittance', category: 'CICO', bank: 'EcoBank', initialFloat: 150_000_000, balance: 9_200_000, dailyAvg: 5_000_000 },
  { name: 'Cash Collection - Cash1', category: 'Cash Collection', bank: 'Afriland', initialFloat: 120_000_000, balance: 4_600_000, dailyAvg: 4_000_000 },
  { name: 'Cash Collection (API) - Cash2', category: 'Cash Collection', bank: 'UBA', initialFloat: 30_000_000, balance: 1_450_000, dailyAvg: 1_000_000 },
  { name: 'Mother SIM - STD 1', category: 'CICO', bank: 'Société Générale', initialFloat: 750_000_000, balance: 61_000_000, dailyAvg: 25_000_000 },
  { name: 'Daughter SIM - STD 2', category: 'CICO', bank: 'BGFI Bank', initialFloat: 2_250_000_000, balance: 118_000_000, dailyAvg: 75_000_000 },
];

/**
 * Services Maviance PLC distributes on the Smobilpay platform: bill payment
 * (ENEO, CamWater), Pay-TV (Canal+), airtime for the five Cameroonian carriers,
 * mobile money top-up/withdrawal, Express Union transfers and insurance
 * (Activa, AcamVie).
 *
 * The service names reflect Smobilpay's published biller list. The bank
 * allocations, float amounts and consumption rates are illustrative demo values
 * — replace them with the real positions before a pilot.
 */
const SMOBILPAY_CATALOGUE: ServiceDef[] = [
  // Bill payment
  { name: 'ENEO - Electricity Bills', category: 'Bill Payment', bank: 'Afriland', initialFloat: 400_000_000, cover: 2.1, dailyAvg: 42_000_000 },
  { name: 'CamWater - Water Bills', category: 'Bill Payment', bank: 'Afriland', initialFloat: 120_000_000, cover: 4.5, dailyAvg: 9_500_000 },
  // Pay-TV
  { name: 'Canal+ Subscriptions', category: 'Pay-TV', bank: 'EcoBank', initialFloat: 180_000_000, cover: 0.7, dailyAvg: 16_000_000 },
  // Airtime
  { name: 'MTN Airtime', category: 'Airtime', bank: 'EcoBank', initialFloat: 300_000_000, cover: 3.4, dailyAvg: 31_000_000 },
  { name: 'Orange Airtime', category: 'Airtime', bank: 'Société Générale', initialFloat: 280_000_000, cover: 2.6, dailyAvg: 28_000_000 },
  { name: 'Nexttel Airtime', category: 'Airtime', bank: 'UBA', initialFloat: 45_000_000, cover: 5.2, dailyAvg: 3_200_000 },
  { name: 'Camtel Airtime', category: 'Airtime', bank: 'UBA', initialFloat: 40_000_000, cover: 4.1, dailyAvg: 2_400_000 },
  { name: 'Yoomee Airtime', category: 'Airtime', bank: 'UBA', initialFloat: 25_000_000, cover: 6.0, dailyAvg: 1_100_000 },
  // Mobile money
  { name: 'MTN Mobile Money - Top-up / Withdrawal', category: 'Mobile Money', bank: 'BGFI Bank', initialFloat: 900_000_000, cover: 1.8, dailyAvg: 88_000_000 },
  { name: 'Orange Money - Top-up / Withdrawal', category: 'Mobile Money', bank: 'BGFI Bank', initialFloat: 850_000_000, cover: 0.6, dailyAvg: 76_000_000 },
  // Money transfer
  { name: 'Express Union - Transfers & Withdrawals', category: 'Money Transfer', bank: 'Société Générale', initialFloat: 200_000_000, cover: 3.8, dailyAvg: 14_000_000 },
  // Insurance
  { name: 'Activa - Insurance Premiums', category: 'Insurance', bank: 'EcoBank', initialFloat: 60_000_000, cover: 7.5, dailyAvg: 2_800_000 },
  { name: 'AcamVie - Life Insurance', category: 'Insurance', bank: 'EcoBank', initialFloat: 35_000_000, cover: 9.0, dailyAvg: 1_300_000 },
];

const mkService = (
  name: string,
  category: string,
  bank: string,
  initialFloat: number,
  balance: number,
): Service => ({
  id: uid('svc'),
  name,
  category,
  bank,
  initialFloat,
  currentBalance: balance,
  thresholdMode: 'AUTO',
  manualLowThreshold: 0,
  manualMediumThreshold: 0,
  computedLowThreshold: 0,
  computedMediumThreshold: 0,
  avgDailyConsumption: 0,
  daysOfFloatLeft: null,
  status: 'OK',
  active: true,
  createdAt: nowIso(),
  updatedAt: nowIso(),
  lastCheckedAt: null,
});

async function seed(): Promise<void> {
  const users = [
    mkUser('admin', 'System Administrator', 'ADMIN', 'Admin@123'),
    mkUser('initiator', 'Marie Ngo (Maker)', 'INITIATOR', 'Maker@123'),
    mkUser('approver', 'Paul Essomba (Checker)', 'APPROVER', 'Checker@123'),
    mkUser('viewer', 'Finance Viewer', 'VIEWER', 'Viewer@123'),
  ];

  // Avg daily TPV drives the generated history, which in turn drives the AUTO thresholds.
  const defs: Array<{ s: Service; dailyAvg: number }> = [...FLOAT_SHEET, ...SMOBILPAY_CATALOGUE].map((d) => ({
    s: mkService(d.name, d.category, d.bank, d.initialFloat, d.balance ?? Math.round(d.dailyAvg * (d.cover ?? 1))),
    dailyAvg: d.dailyAvg,
  }));

  const consumption: ConsumptionRecord[] = [];
  for (const { s, dailyAvg } of defs) {
    let running = s.currentBalance;
    for (let d = 30; d >= 1; d--) {
      const day = new Date();
      day.setDate(day.getDate() - d);
      const weekend = [0, 6].includes(day.getDay());
      const factor = (weekend ? 0.55 : 0.9) + Math.random() * 0.35;
      const consumed = Math.round(dailyAvg * factor);
      const topUps = d % 3 === 0 ? Math.round(dailyAvg * (1 + Math.random())) : 0;
      const sob = running + consumed - topUps;
      consumption.push({
        id: uid('con'),
        serviceId: s.id,
        date: today(day),
        sob: Math.max(0, sob),
        cob: Math.max(0, running),
        topUps,
        consumption: consumed,
        updatedAt: day.toISOString(),
      });
      running = Math.max(0, sob);
    }
  }

  const db: Database = {
    users,
    services: defs.map((d) => d.s),
    requests: [],
    snapshots: [],
    consumption,
    alerts: [],
    settings: {
      checkIntervalMinutes: config.checkIntervalMinutes,
      thresholdLookbackDays: config.thresholdLookbackDays,
      lowCoverDays: config.lowCoverDays,
      mediumCoverDays: config.mediumCoverDays,
      simulateConsumption: config.simulateConsumption,
    },
    audit: [],
  };

  await resetDb(db);
  // Derive thresholds/status from the seeded history, inside a unit of work.
  const tally = { OK: 0, MEDIUM: 0, LOW: 0 };
  await withDb(
    () => {
      for (const service of loadDb().services) {
        evaluateService(service, { raiseAlerts: true });
        tally[service.status] += 1;
      }
      saveDb();
    },
    { write: true },
  );

  // eslint-disable-next-line no-console
  console.log('Seeded database:');
  console.log('  admin / Admin@123        (ADMIN)');
  console.log('  initiator / Maker@123    (INITIATOR - creates float requests)');
  console.log('  approver / Checker@123   (APPROVER - approves/rejects)');
  console.log('  viewer / Viewer@123      (VIEWER - read only)');
  console.log(`  ${db.services.length} services with 30 days of consumption history`);
  console.log(`  float status: ${tally.OK} OK / ${tally.MEDIUM} MEDIUM / ${tally.LOW} LOW`);
}

seed().then(
  () => process.exit(0),
  (err) => {
    // eslint-disable-next-line no-console
    console.error('Seeding failed:', err);
    process.exit(1);
  },
);
