import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, downloadFile } from '../api';
import { EmptyState, Field, Modal, Money, PageHead, RequestPill } from '../components';
import { useAuth, useToast } from '../context';
import { FloatRequest, fmt, fmtDate, fmtXaf, Service } from '../types';

const FORMATS = [
  { key: 'csv', label: 'CSV' },
  { key: 'xlsx', label: 'Excel (XLSX)' },
  { key: 'pdf', label: 'PDF' },
  { key: 'json', label: 'JSON' },
];

export default function Requests() {
  const { user, can } = useAuth();
  const toast = useToast();
  const [requests, setRequests] = useState<FloatRequest[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [creating, setCreating] = useState(false);
  const [deciding, setDeciding] = useState<FloatRequest | null>(null);
  const [viewing, setViewing] = useState<FloatRequest | null>(null);
  const [downloading, setDownloading] = useState('');

  const [statusFilter, setStatusFilter] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [form, setForm] = useState({ serviceId: '', amount: '', reason: '', coverDays: '1' });
  const [decision, setDecision] = useState({ comment: '', receiptReference: '' });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // The same query drives the table and the exports, so a download always
  // matches what is on screen.
  const queryString = useCallback(() => {
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (serviceFilter) params.set('serviceId', serviceFilter);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (debouncedSearch) params.set('q', debouncedSearch);
    return params.toString();
  }, [statusFilter, serviceFilter, from, to, debouncedSearch]);

  const load = useCallback(() => {
    api.get<FloatRequest[]>(`/requests?${queryString()}`).then(setRequests).catch(() => undefined);
  }, [queryString]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    api.get<Service[]>('/services').then(setServices).catch(() => undefined);
  }, []);

  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? 'Unknown service';

  const filtered = Boolean(statusFilter || serviceFilter || from || to || debouncedSearch);
  const clearFilters = () => {
    setStatusFilter('');
    setServiceFilter('');
    setFrom('');
    setTo('');
    setSearch('');
  };

  const suggestedAmount = useMemo(() => {
    const s = services.find((x) => x.id === form.serviceId);
    if (!s || s.avgDailyConsumption <= 0) return null;
    return s.avgDailyConsumption * Number(form.coverDays || 1);
  }, [services, form.serviceId, form.coverDays]);

  const totalAmount = requests.reduce((sum, r) => sum + r.amount, 0);
  const pendingCount = requests.filter((r) => r.status === 'PENDING').length;

  const download = async (format: string) => {
    setDownloading(format);
    try {
      const qs = queryString();
      await downloadFile(`/requests/export?${qs ? `${qs}&` : ''}format=${format}`);
      toast.push('success', `${format.toUpperCase()} export downloaded.`);
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Download failed.');
    } finally {
      setDownloading('');
    }
  };

  const create = async () => {
    try {
      await api.post('/requests', {
        serviceId: form.serviceId,
        amount: Number(form.amount),
        reason: form.reason,
        coverDays: Number(form.coverDays),
      });
      toast.push('success', 'Float request submitted for approval.');
      setCreating(false);
      setForm({ serviceId: '', amount: '', reason: '', coverDays: '1' });
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Could not submit the request.');
    }
  };

  const decide = async (verdict: 'APPROVED' | 'REJECTED') => {
    if (!deciding) return;
    try {
      await api.post(`/requests/${deciding.id}/decision`, {
        decision: verdict,
        comment: decision.comment,
        receiptReference: decision.receiptReference,
      });
      toast.push('success', verdict === 'APPROVED' ? 'Request approved — float credited.' : 'Request rejected.');
      setDeciding(null);
      setDecision({ comment: '', receiptReference: '' });
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Decision failed.');
    }
  };

  const cancel = async (r: FloatRequest) => {
    try {
      await api.delete(`/requests/${r.id}`);
      toast.push('success', 'Request cancelled.');
      setViewing(null);
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Cancel failed.');
    }
  };

  const canReview = (r: FloatRequest) => r.status === 'PENDING' && can('APPROVER') && r.initiatorId !== user?.id;
  const canCancel = (r: FloatRequest) => r.status === 'PENDING' && (r.initiatorId === user?.id || can());

  return (
    <>
      <PageHead
        title="Float requests"
        subtitle="Maker-checker workflow: an initiator raises a top-up, an approver validates it against the bank receipt"
        actions={
          can('INITIATOR') && (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              + New float request
            </button>
          )
        }
      />

      <div className="panel report-controls">
        <div className="report-filters">
          <label className="inline-field">
            <span>Status</span>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All requests</option>
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </select>
          </label>
          <label className="inline-field">
            <span>Service</span>
            <select value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}>
              <option value="">All services</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <label className="inline-field">
            <span>From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="inline-field">
            <span>To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="inline-field">
            <span>Search</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Reason, maker, checker, receipt…"
            />
          </label>
          {filtered && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
        <div className="report-downloads">
          <span className="muted small">Export {requests.length} request(s):</span>
          {FORMATS.map((f) => (
            <button
              key={f.key}
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => download(f.key)}
              disabled={downloading !== '' || requests.length === 0}
            >
              {downloading === f.key ? 'Preparing…' : f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="report-summary">
        <div><span className="muted">Requests</span><strong>{requests.length}</strong></div>
        <div><span className="muted">Pending</span><strong>{pendingCount}</strong></div>
        <div><span className="muted">Total amount</span><strong className="mono">{fmt(totalAmount)} XAF</strong></div>
      </div>

      <div className="panel table-panel">
        <table className="table">
          <thead>
            <tr>
              <th>Service</th>
              <th className="num">Amount</th>
              <th>Cover</th>
              <th>Reason</th>
              <th>Initiator (Maker)</th>
              <th>Requested</th>
              <th>Approver (Checker)</th>
              <th>Receipt ref.</th>
              <th>Status</th>
              <th className="actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id}>
                <td className="strong">{serviceName(r.serviceId)}</td>
                <td className="num"><Money value={r.amount} /></td>
                <td>{r.coverDays} day(s)</td>
                <td className="wrap">{r.reason || '—'}</td>
                <td>{r.initiatorName}</td>
                <td className="muted">{fmtDate(r.createdAt)}</td>
                <td>{r.approverName ?? '—'}{r.approverComment ? <div className="muted small">“{r.approverComment}”</div> : null}</td>
                <td className="mono">{r.receiptReference ?? '—'}</td>
                <td><RequestPill status={r.status} /></td>
                <td className="actions-col">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setViewing(r)}>Details</button>
                  {canReview(r) && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDeciding(r)}>Review</button>
                  )}
                  {canCancel(r) && (
                    <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => cancel(r)}>Cancel</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {requests.length === 0 && (
          <EmptyState
            title={filtered ? 'No requests match these filters' : 'No float requests'}
            hint={filtered ? 'Widen the date range or clear the filters.' : 'Requests raised by initiators will appear here for approval.'}
          />
        )}
      </div>

      {viewing && (
        <Modal title={`Request details — ${serviceName(viewing.serviceId)}`} onClose={() => setViewing(null)} wide>
          <div className="review-summary">
            <div><span className="muted">Reference</span><span className="mono">{viewing.id}</span></div>
            <div><span className="muted">Status</span><RequestPill status={viewing.status} /></div>
            <div><span className="muted">Amount</span><Money value={viewing.amount} /></div>
            <div><span className="muted">Cover period</span>{viewing.coverDays} day(s)</div>
            <div><span className="muted">Service</span>{serviceName(viewing.serviceId)}</div>
            <div><span className="muted">Initiator (Maker)</span>{viewing.initiatorName}</div>
            <div><span className="muted">Requested at</span>{fmtDate(viewing.createdAt)}</div>
            <div><span className="muted">Approver (Checker)</span>{viewing.approverName ?? '—'}</div>
            <div><span className="muted">Decided at</span>{fmtDate(viewing.decidedAt)}</div>
            <div><span className="muted">Bank receipt reference</span><span className="mono">{viewing.receiptReference ?? '—'}</span></div>
          </div>
          <div className="form-grid">
            <Field label="Reason / decision note">
              <p className="detail-text">{viewing.reason || '—'}</p>
            </Field>
            <Field label="Approver comment">
              <p className="detail-text">{viewing.approverComment ?? '—'}</p>
            </Field>
          </div>
          {viewing.status === 'APPROVED' && (
            <p className="muted small">
              {fmtXaf(viewing.amount)} was credited to {serviceName(viewing.serviceId)} when this request was approved.
            </p>
          )}
          <div className="modal-actions">
            {canCancel(viewing) && (
              <button type="button" className="btn btn-danger-ghost" onClick={() => cancel(viewing)}>Cancel request</button>
            )}
            {canReview(viewing) && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setDeciding(viewing);
                  setViewing(null);
                }}
              >
                Review this request
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => setViewing(null)}>Close</button>
          </div>
        </Modal>
      )}

      {creating && (
        <Modal title="New float request" onClose={() => setCreating(false)}>
          <div className="form-grid">
            <Field label="Service">
              <select value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })}>
                <option value="">Select a service…</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — balance {fmt(s.currentBalance)} XAF ({s.status})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Cover period" hint="How many days of consumption this purchase should cover.">
              <select value={form.coverDays} onChange={(e) => setForm({ ...form, coverDays: e.target.value })}>
                <option value="1">Buy float for 1 day</option>
                <option value="3">Buy float for 3 days (weekend)</option>
                <option value="5">Buy float for 5 days</option>
              </select>
            </Field>
            <Field
              label="Amount (XAF)"
              hint={suggestedAmount ? `Suggested from avg consumption: ${fmt(suggestedAmount)} XAF` : undefined}
            >
              <input type="number" min="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="e.g. 5000000" />
            </Field>
            {suggestedAmount !== null && (
              <button type="button" className="btn btn-ghost btn-sm suggest-btn" onClick={() => setForm({ ...form, amount: String(suggestedAmount) })}>
                Use suggested amount
              </button>
            )}
            <Field label="Reason / decision note">
              <textarea rows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Balance below threshold ahead of the weekend" />
            </Field>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={create} disabled={!form.serviceId || Number(form.amount) <= 0}>
              Submit for approval
            </button>
          </div>
        </Modal>
      )}

      {deciding && (
        <Modal title={`Review request — ${serviceName(deciding.serviceId)}`} onClose={() => setDeciding(null)}>
          <div className="review-summary">
            <div><span className="muted">Amount</span><Money value={deciding.amount} /></div>
            <div><span className="muted">Cover</span>{deciding.coverDays} day(s)</div>
            <div><span className="muted">Initiator</span>{deciding.initiatorName}</div>
            <div><span className="muted">Reason</span>{deciding.reason || '—'}</div>
          </div>
          <div className="form-grid">
            <Field label="Bank receipt reference" hint="Verify the receipt before approving.">
              <input value={decision.receiptReference} onChange={(e) => setDecision({ ...decision, receiptReference: e.target.value })} placeholder="e.g. ECO-2026-07-15-00042" />
            </Field>
            <Field label="Comment">
              <textarea rows={2} value={decision.comment} onChange={(e) => setDecision({ ...decision, comment: e.target.value })} placeholder="Optional note for the audit trail" />
            </Field>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-danger" onClick={() => decide('REJECTED')}>Reject</button>
            <button type="button" className="btn btn-primary" onClick={() => decide('APPROVED')}>Approve & credit float</button>
          </div>
        </Modal>
      )}
    </>
  );
}
