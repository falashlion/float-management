export type Role = 'ADMIN' | 'INITIATOR' | 'APPROVER' | 'VIEWER';

export type FloatStatus = 'OK' | 'MEDIUM' | 'LOW';

export type ThresholdMode = 'AUTO' | 'MANUAL';

export interface User {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  /** Empty array = access to all services */
  serviceIds: string[];
  passwordHash: string;
  passwordSalt: string;
  active: boolean;
  createdAt: string;
}

export interface Service {
  id: string;
  name: string;
  category: string; // e.g. CICO, Cash Collection
  bank: string;
  /** Initial float committed when the service was onboarded */
  initialFloat: number;
  currentBalance: number;
  thresholdMode: ThresholdMode;
  /** Used when thresholdMode = MANUAL */
  manualLowThreshold: number;
  manualMediumThreshold: number;
  /** Computed on every engine tick */
  computedLowThreshold: number;
  computedMediumThreshold: number;
  avgDailyConsumption: number;
  daysOfFloatLeft: number | null;
  status: FloatStatus;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastCheckedAt: string | null;
}

export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface FloatRequest {
  id: string;
  serviceId: string;
  amount: number;
  reason: string;
  coverDays: number; // e.g. buy float for 1 or 3 days
  status: RequestStatus;
  initiatorId: string;
  initiatorName: string;
  approverId: string | null;
  approverName: string | null;
  approverComment: string | null;
  receiptReference: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface BalanceSnapshot {
  id: string;
  serviceId: string;
  balance: number;
  /** SOB = first snapshot of the day, COB = close of business, TICK = periodic engine check */
  kind: 'SOB' | 'COB' | 'TICK';
  at: string;
}

export interface ConsumptionRecord {
  id: string;
  serviceId: string;
  date: string; // YYYY-MM-DD
  sob: number;
  cob: number | null;
  topUps: number;
  consumption: number;
  updatedAt: string;
}

export type AlertLevel = 'INFO' | 'WARNING' | 'CRITICAL';

export interface Alert {
  id: string;
  serviceId: string;
  serviceName: string;
  level: AlertLevel;
  status: FloatStatus;
  message: string;
  acknowledged: boolean;
  acknowledgedBy: string | null;
  createdAt: string;
}

export interface Settings {
  /** Minutes between consumption checks / status re-evaluation */
  checkIntervalMinutes: number;
  /** Days of history used by the AUTO threshold algorithm */
  thresholdLookbackDays: number;
  /** Balance must cover this many days of consumption, otherwise LOW */
  lowCoverDays: number;
  /** Balance must cover this many days of consumption, otherwise MEDIUM */
  mediumCoverDays: number;
  /** Demo mode: engine simulates transaction consumption on every tick */
  simulateConsumption: boolean;
}

export interface AuditEntry {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  entity: string;
  entityId: string;
  detail: string;
  at: string;
}

export interface Database {
  users: User[];
  services: Service[];
  requests: FloatRequest[];
  snapshots: BalanceSnapshot[];
  consumption: ConsumptionRecord[];
  alerts: Alert[];
  settings: Settings;
  audit: AuditEntry[];
}
