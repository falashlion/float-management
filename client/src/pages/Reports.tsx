import React, { useCallback, useEffect, useState } from 'react';
import { api, downloadFile } from '../api';
import { EmptyState, PageHead, StatusPill } from '../components';
import { useToast } from '../context';
import { fmt, ReportRow, Service } from '../types';

type Period = 'daily' | 'monthly' | 'quarterly' | 'yearly';

const PERIODS: { key: Period; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'quarterly', label: 'Quarterly' },
  { key: 'yearly', label: 'Yearly' },
];

const FORMATS = [
  { key: 'csv', label: 'CSV' },
  { key: 'xlsx', label: 'Excel (XLSX)' },
  { key: 'pdf', label: 'PDF' },
  { key: 'json', label: 'JSON' },
];

export default function Reports() {
  const toast = useToast();
  const [period, setPeriod] = useState<Period>('daily');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState('');

  useEffect(() => {
    api.get<Service[]>('/services').then(setServices).catch(() => undefined);
  }, []);

  const queryString = useCallback(() => {
    const params = new URLSearchParams({ period });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (serviceId) params.set('serviceId', serviceId);
    if (status) params.set('status', status);
    return params.toString();
  }, [period, from, to, serviceId, status]);

  useEffect(() => {
    setLoading(true);
    api
      .get<ReportRow[]>(`/reports?${queryString()}`)
      .then(setRows)
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [queryString]);

  const download = async (format: string) => {
    setDownloading(format);
    try {
      await downloadFile(`/reports/export?${queryString()}&format=${format}`);
      toast.push('success', `${format.toUpperCase()} report downloaded.`);
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Download failed.');
    } finally {
      setDownloading('');
    }
  };

  const totalConsumption = rows.reduce((s, r) => s + r.consumption, 0);
  const totalTopUps = rows.reduce((s, r) => s + r.topUps, 0);

  return (
    <>
      <PageHead
        title="Reports"
        subtitle="Consumption, top-ups and balances aggregated by day, month, quarter or year"
      />

      <div className="panel report-controls">
        <div className="segment">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`segment-btn ${period === p.key ? 'active' : ''}`}
              onClick={() => setPeriod(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="report-filters">
          <label className="inline-field">
            <span>From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="inline-field">
            <span>To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="inline-field">
            <span>Service</span>
            <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">All services</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <label className="inline-field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Any</option>
              <option value="OK">OK</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
          </label>
        </div>
        <div className="report-downloads">
          <span className="muted small">Download:</span>
          {FORMATS.map((f) => (
            <button
              key={f.key}
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => download(f.key)}
              disabled={downloading !== '' || rows.length === 0}
            >
              {downloading === f.key ? 'Preparing…' : f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="report-summary">
        <div><span className="muted">Rows</span><strong>{rows.length}</strong></div>
        <div><span className="muted">Total consumption</span><strong className="mono">{fmt(totalConsumption)} XAF</strong></div>
        <div><span className="muted">Total top-ups</span><strong className="mono">{fmt(totalTopUps)} XAF</strong></div>
      </div>

      <div className="panel table-panel">
        {loading ? (
          <div className="loading">Building report…</div>
        ) : (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Service</th>
                  <th>Category</th>
                  <th>Bank</th>
                  <th className="num">Balance SOB</th>
                  <th className="num">Balance COB</th>
                  <th className="num">Top-ups</th>
                  <th className="num">Consumption</th>
                  <th className="num">Avg / day</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.bucket}-${r.serviceId}`}>
                    <td className="mono">{r.bucket}</td>
                    <td className="strong">{r.serviceName}</td>
                    <td>{r.category}</td>
                    <td>{r.bank || '—'}</td>
                    <td className="num mono">{fmt(r.sob)}</td>
                    <td className="num mono">{fmt(r.cob)}</td>
                    <td className="num mono">{r.topUps > 0 ? `+${fmt(r.topUps)}` : '—'}</td>
                    <td className="num mono">{fmt(r.consumption)}</td>
                    <td className="num mono">{fmt(r.avgDailyConsumption)}</td>
                    <td><StatusPill status={r.endStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && (
              <EmptyState title="No data for these filters" hint="Widen the date range or change the period." />
            )}
          </>
        )}
      </div>
    </>
  );
}
