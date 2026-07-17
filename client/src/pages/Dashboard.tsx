import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { EmptyState, Icons, KpiCard, PageHead, StatusPill } from '../components';
import { useAuth, useToast } from '../context';
import { DashboardData, fmt, fmtDate, fmtXaf } from '../types';

export default function Dashboard() {
  const { user, can } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [running, setRunning] = useState(false);

  const load = useCallback(() => {
    api.get<DashboardData>('/dashboard').then(setData).catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const runCheck = async () => {
    setRunning(true);
    try {
      await api.post('/engine/run');
      toast.push('success', 'Consumption check completed.');
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Check failed.');
    } finally {
      setRunning(false);
    }
  };

  if (!data) return <div className="loading">Loading dashboard…</div>;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <PageHead
        title={`${greeting}, ${user?.fullName?.split(' ')[0] ?? ''}`}
        subtitle={`Consumption engine runs every ${data.checkIntervalMinutes} minutes · ${data.serviceCount} active services`}
        actions={
          can('INITIATOR', 'APPROVER') && (
            <button type="button" className="btn btn-secondary" onClick={runCheck} disabled={running}>
              {running ? 'Checking…' : 'Run consumption check now'}
            </button>
          )
        }
      />

      <div className="kpi-grid">
        <KpiCard icon={Icons.wallet} label="Total float available" value={fmtXaf(data.totalFloat)} hint="Across all visible services" />
        <KpiCard
          icon={Icons.warning}
          label="Services on low float"
          value={String(data.lowCount)}
          hint={data.lowCount > 0 ? 'Float purchase required' : 'No critical services'}
          tone={data.lowCount > 0 ? 'danger' : 'ok'}
        />
        <KpiCard icon={Icons.gauge} label="Avg daily consumption" value={fmtXaf(data.avgConsumption)} hint="Sum of per-service averages" />
        <KpiCard
          icon={Icons.check}
          label="Pending approvals"
          value={String(data.pendingApprovals)}
          hint={data.pendingApprovals > 0 ? 'Awaiting checker decision' : 'Queue is clear'}
          tone={data.pendingApprovals > 0 ? 'warning' : 'default'}
        />
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Float coverage by service</h2>
          <Link to="/services" className="link">Manage services →</Link>
        </div>
        <div className="coverage-list">
          {data.services.map((s) => {
            const denom = Math.max(s.currentBalance, s.computedMediumThreshold * 1.6, 1);
            const pct = Math.min(100, Math.round((s.currentBalance / denom) * 100));
            return (
              <div key={s.id} className="coverage-row">
                <div className="coverage-meta">
                  <div className="coverage-name">{s.name}</div>
                  <div className="coverage-sub">
                    {s.category} · {s.bank || 'No bank'} · {s.daysOfFloatLeft !== null ? `~${s.daysOfFloatLeft} day(s) of cover` : 'No consumption history'}
                  </div>
                </div>
                <div className="coverage-bar-wrap">
                  <div className="coverage-bar">
                    <div className={`coverage-fill fill-${s.status.toLowerCase()}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="coverage-figures mono">
                    {fmt(s.currentBalance)} <span className="muted">/ low ≤ {fmt(s.computedLowThreshold)}</span>
                  </div>
                </div>
                <StatusPill status={s.status} />
              </div>
            );
          })}
          {data.services.length === 0 && <EmptyState title="No services yet" hint="Add a service to start monitoring float." />}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Recent alerts</h2>
          <Link to="/alerts" className="link">All alerts →</Link>
        </div>
        {data.recentAlerts.length === 0 ? (
          <EmptyState title="No alerts" hint="Alerts appear when a service drops to medium or low float." />
        ) : (
          <div className="alert-list">
            {data.recentAlerts.map((a) => (
              <div key={a.id} className={`alert-row level-${a.level.toLowerCase()}`}>
                <StatusPill status={a.status} />
                <div className="alert-msg">{a.message}</div>
                <div className="alert-time">{fmtDate(a.createdAt)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
