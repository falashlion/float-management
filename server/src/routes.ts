import { Router, Response } from 'express';
import {
  AuthedRequest,
  canAccessService,
  hashPassword,
  issueToken,
  publicUser,
  requireAuth,
  requireRole,
  verifyPassword,
  visibleServiceIds,
} from './auth';
import { loadDb, nowIso, saveDb, today, uid } from './db';
import {
  evaluateService,
  recordBalance,
  registerTopUp,
  rescheduleIfNeeded,
  tick,
} from './engine';
import {
  buildReport,
  ExportTable,
  Period,
  REPORT_COLUMNS,
  REQUEST_COLUMNS,
  RequestExportRow,
  sendCsv,
  sendJson,
  sendPdf,
  sendXlsx,
} from './reports';
import { FloatRequest, Role, Service, User } from './types';

export const api = Router();

const audit = (actor: User, action: string, entity: string, entityId: string, detail: string) => {
  const db = loadDb();
  db.audit.unshift({
    id: uid('aud'),
    actorId: actor.id,
    actorName: actor.fullName,
    action,
    entity,
    entityId,
    detail,
    at: nowIso(),
  });
  if (db.audit.length > 3000) db.audit = db.audit.slice(0, 2500);
};

const bad = (res: Response, message: string, code = 400) => res.status(code).json({ error: message });

const filterServices = (req: AuthedRequest): Service[] => {
  const db = loadDb();
  const visible = visibleServiceIds(req.user!);
  return db.services.filter((s) => (visible ? visible.includes(s.id) : true));
};

/** Dispatch an export table to the format asked for in ?format=. */
const sendExport = <T>(req: AuthedRequest, res: Response, table: ExportTable<T>) => {
  const format = String(req.query.format || 'csv').toLowerCase();
  if (format === 'xlsx') return sendXlsx(res, table);
  if (format === 'pdf') return sendPdf(res, table);
  if (format === 'json') return sendJson(res, table);
  return sendCsv(res, table);
};

/* ------------------------------- Auth ---------------------------------- */

api.post('/auth/login', (req, res) => {
  const { username, password } = req.body ?? {};
  if (!username || !password) return bad(res, 'Username and password are required.');
  const db = loadDb();
  const user = db.users.find((u) => u.username.toLowerCase() === String(username).toLowerCase());
  if (!user || !user.active || !verifyPassword(String(password), user)) {
    return bad(res, 'Invalid credentials.', 401);
  }
  return res.json({ token: issueToken(user), user: publicUser(user) });
});

api.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: publicUser(req.user!) });
});

/* ------------------------------- Users (admin) ------------------------- */

api.get('/users', requireAuth, requireRole(), (_req, res) => {
  res.json(loadDb().users.map(publicUser));
});

api.post('/users', requireAuth, requireRole(), (req: AuthedRequest, res) => {
  const { username, fullName, role, password, serviceIds } = req.body ?? {};
  if (!username || !fullName || !role || !password) {
    return bad(res, 'username, fullName, role and password are required.');
  }
  const db = loadDb();
  if (db.users.some((u) => u.username.toLowerCase() === String(username).toLowerCase())) {
    return bad(res, 'That username is already taken.');
  }
  const { hash, salt } = hashPassword(String(password));
  const user: User = {
    id: uid('usr'),
    username: String(username).trim(),
    fullName: String(fullName).trim(),
    role: role as Role,
    serviceIds: Array.isArray(serviceIds) ? serviceIds : [],
    passwordHash: hash,
    passwordSalt: salt,
    active: true,
    createdAt: nowIso(),
  };
  db.users.push(user);
  audit(req.user!, 'CREATE', 'user', user.id, `Created ${user.role} account ${user.username}`);
  saveDb();
  res.status(201).json(publicUser(user));
});

api.put('/users/:id', requireAuth, requireRole(), (req: AuthedRequest, res) => {
  const db = loadDb();
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) return bad(res, 'User not found.', 404);
  const { fullName, role, serviceIds, active, password } = req.body ?? {};
  if (fullName !== undefined) user.fullName = String(fullName);
  if (role !== undefined) user.role = role as Role;
  if (serviceIds !== undefined) user.serviceIds = Array.isArray(serviceIds) ? serviceIds : [];
  if (active !== undefined) user.active = Boolean(active);
  if (password) {
    const { hash, salt } = hashPassword(String(password));
    user.passwordHash = hash;
    user.passwordSalt = salt;
  }
  audit(req.user!, 'UPDATE', 'user', user.id, `Updated account ${user.username}`);
  saveDb();
  res.json(publicUser(user));
});

api.delete('/users/:id', requireAuth, requireRole(), (req: AuthedRequest, res) => {
  const db = loadDb();
  if (req.params.id === req.user!.id) return bad(res, 'You cannot delete your own account.');
  const idx = db.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) return bad(res, 'User not found.', 404);
  const [removed] = db.users.splice(idx, 1);
  audit(req.user!, 'DELETE', 'user', removed.id, `Deleted account ${removed.username}`);
  saveDb();
  res.json({ ok: true });
});

/* ------------------------------- Services ------------------------------ */

api.get('/services', requireAuth, (req: AuthedRequest, res) => {
  res.json(filterServices(req));
});

api.post('/services', requireAuth, requireRole('INITIATOR'), (req: AuthedRequest, res) => {
  const {
    name,
    category,
    bank,
    initialFloat,
    thresholdMode,
    manualLowThreshold,
    manualMediumThreshold,
  } = req.body ?? {};
  if (!name || !category || initialFloat === undefined) {
    return bad(res, 'name, category and initialFloat are required.');
  }
  const db = loadDb();
  const service: Service = {
    id: uid('svc'),
    name: String(name).trim(),
    category: String(category).trim(),
    bank: String(bank ?? '').trim(),
    initialFloat: Number(initialFloat),
    currentBalance: Number(initialFloat),
    thresholdMode: thresholdMode === 'MANUAL' ? 'MANUAL' : 'AUTO',
    manualLowThreshold: Number(manualLowThreshold ?? 0),
    manualMediumThreshold: Number(manualMediumThreshold ?? 0),
    computedLowThreshold: 0,
    computedMediumThreshold: 0,
    avgDailyConsumption: 0,
    daysOfFloatLeft: null,
    status: 'OK',
    active: true,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    lastCheckedAt: null,
  };
  db.services.push(service);
  evaluateService(service, { raiseAlerts: false });
  audit(req.user!, 'CREATE', 'service', service.id, `Onboarded service ${service.name} with initial float ${service.initialFloat}`);
  saveDb();
  res.status(201).json(service);
});

api.put('/services/:id', requireAuth, requireRole('INITIATOR'), (req: AuthedRequest, res) => {
  const db = loadDb();
  const service = db.services.find((s) => s.id === req.params.id);
  if (!service) return bad(res, 'Service not found.', 404);
  if (!canAccessService(req.user!, service.id)) return bad(res, 'No access to this service.', 403);
  const { name, category, bank, thresholdMode, manualLowThreshold, manualMediumThreshold, active, initialFloat } =
    req.body ?? {};
  if (name !== undefined) service.name = String(name);
  if (category !== undefined) service.category = String(category);
  if (bank !== undefined) service.bank = String(bank);
  if (thresholdMode !== undefined) service.thresholdMode = thresholdMode === 'MANUAL' ? 'MANUAL' : 'AUTO';
  if (manualLowThreshold !== undefined) service.manualLowThreshold = Number(manualLowThreshold);
  if (manualMediumThreshold !== undefined) service.manualMediumThreshold = Number(manualMediumThreshold);
  if (initialFloat !== undefined) service.initialFloat = Number(initialFloat);
  if (active !== undefined) service.active = Boolean(active);
  service.updatedAt = nowIso();
  evaluateService(service, { raiseAlerts: true });
  audit(req.user!, 'UPDATE', 'service', service.id, `Updated service ${service.name}`);
  saveDb();
  res.json(service);
});

api.delete('/services/:id', requireAuth, requireRole(), (req: AuthedRequest, res) => {
  const db = loadDb();
  const idx = db.services.findIndex((s) => s.id === req.params.id);
  if (idx === -1) return bad(res, 'Service not found.', 404);
  const [removed] = db.services.splice(idx, 1);
  db.requests = db.requests.filter((r) => r.serviceId !== removed.id);
  db.consumption = db.consumption.filter((c) => c.serviceId !== removed.id);
  db.snapshots = db.snapshots.filter((s) => s.serviceId !== removed.id);
  audit(req.user!, 'DELETE', 'service', removed.id, `Deleted service ${removed.name}`);
  saveDb();
  res.json({ ok: true });
});

/* ------------------------- Balances (SOB / COB) ------------------------ */

api.get('/services/:id/snapshots', requireAuth, (req: AuthedRequest, res) => {
  const db = loadDb();
  if (!canAccessService(req.user!, req.params.id)) return bad(res, 'No access to this service.', 403);
  const items = db.snapshots
    .filter((s) => s.serviceId === req.params.id)
    .slice(-500)
    .reverse();
  res.json(items);
});

api.post('/services/:id/balance', requireAuth, requireRole('INITIATOR'), (req: AuthedRequest, res) => {
  const db = loadDb();
  const service = db.services.find((s) => s.id === req.params.id);
  if (!service) return bad(res, 'Service not found.', 404);
  if (!canAccessService(req.user!, service.id)) return bad(res, 'No access to this service.', 403);
  const { balance, kind } = req.body ?? {};
  const value = Number(balance);
  if (!Number.isFinite(value) || value < 0) return bad(res, 'balance must be a positive number.');
  recordBalance(service, value, kind === 'COB' ? 'COB' : 'TICK');
  audit(req.user!, 'BALANCE', 'service', service.id, `Recorded ${kind === 'COB' ? 'COB' : 'balance'} ${value}`);
  res.json(service);
});

api.get('/balances/today', requireAuth, (req: AuthedRequest, res) => {
  const db = loadDb();
  const date = today();
  const services = filterServices(req);
  const rows = services.map((s) => {
    const rec = db.consumption.find((c) => c.serviceId === s.id && c.date === date);
    return {
      serviceId: s.id,
      serviceName: s.name,
      bank: s.bank,
      category: s.category,
      date,
      sob: rec?.sob ?? s.currentBalance,
      current: s.currentBalance,
      cob: rec?.cob ?? null,
      topUps: rec?.topUps ?? 0,
      consumption: rec?.consumption ?? 0,
      status: s.status,
    };
  });
  res.json(rows);
});

/* ---------------------- Float requests (maker/checker) ----------------- */

/**
 * Applies the request filters shared by the list and the export, so a download
 * always contains exactly the rows the user is looking at.
 */
const filterRequests = (req: AuthedRequest): FloatRequest[] => {
  const db = loadDb();
  const visible = visibleServiceIds(req.user!);
  let items = db.requests.filter((r) => (visible ? visible.includes(r.serviceId) : true));

  const { status, serviceId, from, to, q } = req.query;
  if (status) items = items.filter((r) => r.status === status);
  if (serviceId) {
    const wanted = new Set(String(serviceId).split(',').filter(Boolean));
    items = items.filter((r) => wanted.has(r.serviceId));
  }
  if (from) items = items.filter((r) => r.createdAt.slice(0, 10) >= String(from));
  if (to) items = items.filter((r) => r.createdAt.slice(0, 10) <= String(to));
  if (q) {
    const needle = String(q).toLowerCase();
    items = items.filter((r) =>
      [r.id, r.reason, r.initiatorName, r.approverName, r.receiptReference, r.approverComment].some((v) =>
        (v ?? '').toLowerCase().includes(needle),
      ),
    );
  }
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

api.get('/requests', requireAuth, (req: AuthedRequest, res) => {
  res.json(filterRequests(req));
});

api.get('/requests/export', requireAuth, async (req: AuthedRequest, res) => {
  const db = loadDb();
  const names = new Map(db.services.map((s) => [s.id, s.name]));
  const rows: RequestExportRow[] = filterRequests(req).map((r) => ({
    ...r,
    serviceName: names.get(r.serviceId) ?? 'Unknown service',
  }));
  const stamp = today();
  return sendExport(req, res, {
    columns: REQUEST_COLUMNS,
    rows,
    filename: `float-requests-${stamp}`,
    title: `Float requests - ${stamp}`,
    sheet: 'Float requests',
  });
});

api.post('/requests', requireAuth, requireRole('INITIATOR'), (req: AuthedRequest, res) => {
  const { serviceId, amount, reason, coverDays } = req.body ?? {};
  const db = loadDb();
  const service = db.services.find((s) => s.id === serviceId);
  if (!service) return bad(res, 'Service not found.', 404);
  if (!canAccessService(req.user!, service.id)) return bad(res, 'No access to this service.', 403);
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return bad(res, 'amount must be greater than zero.');
  const request: FloatRequest = {
    id: uid('req'),
    serviceId: service.id,
    amount: value,
    reason: String(reason ?? '').trim(),
    coverDays: Number(coverDays ?? 1),
    status: 'PENDING',
    initiatorId: req.user!.id,
    initiatorName: req.user!.fullName,
    approverId: null,
    approverName: null,
    approverComment: null,
    receiptReference: null,
    createdAt: nowIso(),
    decidedAt: null,
  };
  db.requests.unshift(request);
  audit(req.user!, 'CREATE', 'request', request.id, `Float request ${value} XAF for ${service.name}`);
  saveDb();
  res.status(201).json(request);
});

api.post('/requests/:id/decision', requireAuth, requireRole('APPROVER'), (req: AuthedRequest, res) => {
  const db = loadDb();
  const request = db.requests.find((r) => r.id === req.params.id);
  if (!request) return bad(res, 'Request not found.', 404);
  if (!canAccessService(req.user!, request.serviceId)) return bad(res, 'No access to this service.', 403);
  if (request.status !== 'PENDING') return bad(res, 'This request has already been decided.');
  if (request.initiatorId === req.user!.id) {
    return bad(res, 'Maker-checker rule: you cannot approve your own request.', 403);
  }
  const { decision, comment, receiptReference } = req.body ?? {};
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    return bad(res, "decision must be 'APPROVED' or 'REJECTED'.");
  }
  request.status = decision;
  request.approverId = req.user!.id;
  request.approverName = req.user!.fullName;
  request.approverComment = String(comment ?? '').trim() || null;
  request.receiptReference = String(receiptReference ?? '').trim() || null;
  request.decidedAt = nowIso();

  if (decision === 'APPROVED') {
    const service = db.services.find((s) => s.id === request.serviceId);
    if (service) registerTopUp(service, request.amount);
  }
  audit(req.user!, decision, 'request', request.id, `${decision} float request of ${request.amount} XAF`);
  saveDb();
  res.json(request);
});

api.delete('/requests/:id', requireAuth, requireRole('INITIATOR'), (req: AuthedRequest, res) => {
  const db = loadDb();
  const idx = db.requests.findIndex((r) => r.id === req.params.id);
  if (idx === -1) return bad(res, 'Request not found.', 404);
  const request = db.requests[idx];
  if (request.status !== 'PENDING') return bad(res, 'Only pending requests can be cancelled.');
  if (request.initiatorId !== req.user!.id && req.user!.role !== 'ADMIN') {
    return bad(res, 'Only the initiator can cancel this request.', 403);
  }
  db.requests.splice(idx, 1);
  audit(req.user!, 'DELETE', 'request', request.id, 'Cancelled pending float request');
  saveDb();
  res.json({ ok: true });
});

/* ------------------------------- Alerts -------------------------------- */

api.get('/alerts', requireAuth, (req: AuthedRequest, res) => {
  const db = loadDb();
  const visible = visibleServiceIds(req.user!);
  const unacknowledgedOnly = req.query.open === '1';
  let items = db.alerts.filter((a) => (visible ? visible.includes(a.serviceId) : true));
  if (unacknowledgedOnly) items = items.filter((a) => !a.acknowledged);
  res.json(items.slice(0, 300));
});

api.post('/alerts/:id/ack', requireAuth, (req: AuthedRequest, res) => {
  const db = loadDb();
  const alert = db.alerts.find((a) => a.id === req.params.id);
  if (!alert) return bad(res, 'Alert not found.', 404);
  alert.acknowledged = true;
  alert.acknowledgedBy = req.user!.fullName;
  saveDb();
  res.json(alert);
});

/* ------------------------------- Reports ------------------------------- */

const parseFilters = (req: AuthedRequest) => {
  const period = (String(req.query.period || 'daily') as Period) || 'daily';
  const from = req.query.from ? String(req.query.from) : undefined;
  const to = req.query.to ? String(req.query.to) : undefined;
  const status = req.query.status ? String(req.query.status) : undefined;
  const requested = req.query.serviceId ? String(req.query.serviceId).split(',').filter(Boolean) : null;
  const visible = visibleServiceIds(req.user!);
  let serviceIds: string[] | null = requested;
  if (visible) {
    serviceIds = requested ? requested.filter((id) => visible.includes(id)) : visible;
  }
  return { period, from, to, status, serviceIds };
};

api.get('/reports', requireAuth, (req: AuthedRequest, res) => {
  res.json(buildReport(parseFilters(req)));
});

api.get('/reports/export', requireAuth, async (req: AuthedRequest, res) => {
  const filters = parseFilters(req);
  const stamp = today();
  return sendExport(req, res, {
    columns: REPORT_COLUMNS,
    rows: buildReport(filters),
    filename: `float-report-${filters.period}-${stamp}`,
    title: `Float ${filters.period} report - ${stamp}`,
    sheet: 'Float report',
  });
});

/* ------------------------------- Dashboard ----------------------------- */

api.get('/dashboard', requireAuth, (req: AuthedRequest, res) => {
  const db = loadDb();
  const services = filterServices(req).filter((s) => s.active);
  const visible = visibleServiceIds(req.user!);
  const totalFloat = services.reduce((sum, s) => sum + s.currentBalance, 0);
  const lowCount = services.filter((s) => s.status === 'LOW').length;
  const mediumCount = services.filter((s) => s.status === 'MEDIUM').length;
  const avgConsumption = services.reduce((sum, s) => sum + s.avgDailyConsumption, 0);
  const pendingApprovals = db.requests.filter(
    (r) => r.status === 'PENDING' && (visible ? visible.includes(r.serviceId) : true),
  ).length;
  const openAlerts = db.alerts.filter(
    (a) => !a.acknowledged && (visible ? visible.includes(a.serviceId) : true),
  ).length;
  res.json({
    totalFloat,
    lowCount,
    mediumCount,
    avgConsumption,
    pendingApprovals,
    openAlerts,
    serviceCount: services.length,
    checkIntervalMinutes: db.settings.checkIntervalMinutes,
    services,
    recentAlerts: db.alerts
      .filter((a) => (visible ? visible.includes(a.serviceId) : true))
      .slice(0, 5),
  });
});

/* ------------------------------- Settings ------------------------------ */

api.get('/settings', requireAuth, (_req, res) => {
  res.json(loadDb().settings);
});

api.put('/settings', requireAuth, requireRole(), (req: AuthedRequest, res) => {
  const db = loadDb();
  const { checkIntervalMinutes, thresholdLookbackDays, lowCoverDays, mediumCoverDays, simulateConsumption } =
    req.body ?? {};
  if (checkIntervalMinutes !== undefined) {
    const v = Number(checkIntervalMinutes);
    if (!Number.isFinite(v) || v < 1 || v > 1440) return bad(res, 'checkIntervalMinutes must be 1-1440.');
    db.settings.checkIntervalMinutes = v;
  }
  if (thresholdLookbackDays !== undefined) db.settings.thresholdLookbackDays = Math.max(1, Number(thresholdLookbackDays));
  if (lowCoverDays !== undefined) db.settings.lowCoverDays = Math.max(0.1, Number(lowCoverDays));
  if (mediumCoverDays !== undefined) db.settings.mediumCoverDays = Math.max(0.2, Number(mediumCoverDays));
  if (simulateConsumption !== undefined) db.settings.simulateConsumption = Boolean(simulateConsumption);
  for (const s of db.services) evaluateService(s, { raiseAlerts: true });
  saveDb();
  rescheduleIfNeeded();
  audit(req.user!, 'UPDATE', 'settings', 'global', 'Updated engine settings');
  res.json(db.settings);
});

/** Manually trigger a consumption check (useful for demos and testing). */
api.post('/engine/run', requireAuth, requireRole('INITIATOR', 'APPROVER'), (req: AuthedRequest, res) => {
  tick();
  audit(req.user!, 'RUN', 'engine', 'tick', 'Manual consumption check');
  res.json({ ok: true, ranAt: nowIso() });
});

api.get('/audit', requireAuth, requireRole(), (_req, res) => {
  res.json(loadDb().audit.slice(0, 300));
});
