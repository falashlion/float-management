export type Role = 'ADMIN' | 'INITIATOR' | 'APPROVER' | 'VIEWER';
export type FloatStatus = 'OK' | 'MEDIUM' | 'LOW';
export type ThresholdMode = 'AUTO' | 'MANUAL';
export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface User {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  serviceIds: string[];
  active: boolean;
  createdAt: string;
}

export interface Service {
  id: string;
  name: string;
  category: string;
  bank: string;
  initialFloat: number;
  currentBalance: number;
  thresholdMode: ThresholdMode;
  manualLowThreshold: number;
  manualMediumThreshold: number;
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

export interface FloatRequest {
  id: string;
  serviceId: string;
  amount: number;
  reason: string;
  coverDays: number;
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

export interface Alert {
  id: string;
  serviceId: string;
  serviceName: string;
  level: 'INFO' | 'WARNING' | 'CRITICAL';
  status: FloatStatus;
  message: string;
  acknowledged: boolean;
  acknowledgedBy: string | null;
  createdAt: string;
}

export interface Settings {
  checkIntervalMinutes: number;
  thresholdLookbackDays: number;
  lowCoverDays: number;
  mediumCoverDays: number;
  simulateConsumption: boolean;
}

export interface BalanceRow {
  serviceId: string;
  serviceName: string;
  bank: string;
  category: string;
  date: string;
  sob: number;
  current: number;
  cob: number | null;
  topUps: number;
  consumption: number;
  status: FloatStatus;
}

export interface ReportRow {
  bucket: string;
  serviceId: string;
  serviceName: string;
  category: string;
  bank: string;
  sob: number;
  cob: number;
  topUps: number;
  consumption: number;
  avgDailyConsumption: number;
  endStatus: FloatStatus;
}

export interface DashboardData {
  totalFloat: number;
  lowCount: number;
  mediumCount: number;
  avgConsumption: number;
  pendingApprovals: number;
  openAlerts: number;
  serviceCount: number;
  checkIntervalMinutes: number;
  services: Service[];
  recentAlerts: Alert[];
}

export const fmt = (n: number | null | undefined): string =>
  n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US');

export const fmtXaf = (n: number | null | undefined): string =>
  n === null || n === undefined ? '—' : `${fmt(n)} XAF`;

export const fmtDate = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
