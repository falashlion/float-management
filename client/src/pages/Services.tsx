import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { EmptyState, Field, Modal, Money, PageHead, StatusPill } from '../components';
import { useAuth, useToast } from '../context';
import { fmt, fmtDate, Service, ThresholdMode } from '../types';

interface ServiceForm {
  name: string;
  category: string;
  bank: string;
  initialFloat: string;
  thresholdMode: ThresholdMode;
  manualLowThreshold: string;
  manualMediumThreshold: string;
}

const emptyForm: ServiceForm = {
  name: '',
  category: 'CICO',
  bank: '',
  initialFloat: '',
  thresholdMode: 'AUTO',
  manualLowThreshold: '',
  manualMediumThreshold: '',
};

export default function Services() {
  const { can } = useAuth();
  const toast = useToast();
  const [services, setServices] = useState<Service[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState<Service | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<ServiceForm>(emptyForm);
  const [confirmDelete, setConfirmDelete] = useState<Service | null>(null);

  const load = useCallback(() => {
    api.get<Service[]>('/services').then(setServices).catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const visible = useMemo(
    () =>
      services.filter(
        (s) =>
          (!statusFilter || s.status === statusFilter) &&
          (s.name.toLowerCase().includes(query.toLowerCase()) ||
            s.category.toLowerCase().includes(query.toLowerCase()) ||
            s.bank.toLowerCase().includes(query.toLowerCase())),
      ),
    [services, query, statusFilter],
  );

  const openCreate = () => {
    setForm(emptyForm);
    setCreating(true);
  };

  const openEdit = (s: Service) => {
    setForm({
      name: s.name,
      category: s.category,
      bank: s.bank,
      initialFloat: String(s.initialFloat),
      thresholdMode: s.thresholdMode,
      manualLowThreshold: String(s.manualLowThreshold || ''),
      manualMediumThreshold: String(s.manualMediumThreshold || ''),
    });
    setEditing(s);
  };

  const submit = async () => {
    const payload = {
      name: form.name,
      category: form.category,
      bank: form.bank,
      initialFloat: Number(form.initialFloat || 0),
      thresholdMode: form.thresholdMode,
      manualLowThreshold: Number(form.manualLowThreshold || 0),
      manualMediumThreshold: Number(form.manualMediumThreshold || 0),
    };
    try {
      if (editing) {
        await api.put(`/services/${editing.id}`, payload);
        toast.push('success', `${form.name} updated.`);
      } else {
        await api.post('/services', payload);
        toast.push('success', `${form.name} added with an initial float of ${fmt(payload.initialFloat)} XAF.`);
      }
      setEditing(null);
      setCreating(false);
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Save failed.');
    }
  };

  const remove = async (s: Service) => {
    try {
      await api.delete(`/services/${s.id}`);
      toast.push('success', `${s.name} deleted.`);
      setConfirmDelete(null);
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Delete failed.');
    }
  };

  const manual = form.thresholdMode === 'MANUAL';
  const formValid = form.name.trim() && form.category.trim() && Number(form.initialFloat) >= 0 &&
    (!manual || (Number(form.manualLowThreshold) > 0 && Number(form.manualMediumThreshold) > Number(form.manualLowThreshold)));

  return (
    <>
      <PageHead
        title="Services"
        subtitle="Every biller service under float monitoring, with its thresholds and live status"
        actions={
          can('INITIATOR') && (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              + Add service
            </button>
          )
        }
      />

      <div className="filter-bar">
        <input className="filter-search" placeholder="Search by name, category or bank…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="OK">OK</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
      </div>

      <div className="panel table-panel">
        <table className="table">
          <thead>
            <tr>
              <th>Service</th>
              <th>Category</th>
              <th>Bank</th>
              <th className="num">Initial float</th>
              <th className="num">Current balance</th>
              <th className="num">Avg daily consumption</th>
              <th className="num">Low / Medium thresholds</th>
              <th>Threshold mode</th>
              <th>Status</th>
              <th>Last checked</th>
              {can('INITIATOR') && <th className="actions-col">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((s) => (
              <tr key={s.id} className={s.status === 'LOW' ? 'row-low' : undefined}>
                <td className="strong">{s.name}</td>
                <td>{s.category}</td>
                <td>{s.bank || '—'}</td>
                <td className="num"><Money value={s.initialFloat} /></td>
                <td className="num"><Money value={s.currentBalance} /></td>
                <td className="num mono">{fmt(s.avgDailyConsumption)}</td>
                <td className="num mono">
                  {fmt(s.computedLowThreshold)} / {fmt(s.computedMediumThreshold)}
                </td>
                <td>
                  <span className="tag">{s.thresholdMode === 'AUTO' ? 'Auto (history)' : 'Manual'}</span>
                </td>
                <td><StatusPill status={s.status} /></td>
                <td className="muted">{fmtDate(s.lastCheckedAt)}</td>
                {can('INITIATOR') && (
                  <td className="actions-col">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(s)}>Edit</button>
                    {can() && (
                      <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => setConfirmDelete(s)}>Delete</button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <EmptyState title="No services match" hint="Adjust the search or add a new service." />}
      </div>

      {(creating || editing) && (
        <Modal title={editing ? `Edit ${editing.name}` : 'Add a service'} onClose={() => { setCreating(false); setEditing(null); }}>
          <div className="form-grid">
            <Field label="Service name">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. MoMo Remittance" />
            </Field>
            <Field label="Category">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option>CICO</option>
                <option>Cash Collection</option>
                <option>Disbursement</option>
                <option>Bill Payment</option>
                <option>Other</option>
              </select>
            </Field>
            <Field label="Associated bank">
              <input value={form.bank} onChange={(e) => setForm({ ...form, bank: e.target.value })} placeholder="e.g. EcoBank" />
            </Field>
            <Field label="Initial service float (XAF)" hint={editing ? 'Changing this does not move the current balance.' : 'The opening balance credited to the service.'}>
              <input type="number" min="0" value={form.initialFloat} onChange={(e) => setForm({ ...form, initialFloat: e.target.value })} placeholder="e.g. 150000000" />
            </Field>
            <Field label="Threshold mode" hint="Auto derives thresholds from consumption history; Manual uses the values below.">
              <select value={form.thresholdMode} onChange={(e) => setForm({ ...form, thresholdMode: e.target.value as ThresholdMode })}>
                <option value="AUTO">Auto — from consumption history</option>
                <option value="MANUAL">Manual — configured values</option>
              </select>
            </Field>
            {manual && (
              <>
                <Field label="Low threshold (XAF)">
                  <input type="number" min="0" value={form.manualLowThreshold} onChange={(e) => setForm({ ...form, manualLowThreshold: e.target.value })} />
                </Field>
                <Field label="Medium threshold (XAF)" hint="Must be higher than the low threshold.">
                  <input type="number" min="0" value={form.manualMediumThreshold} onChange={(e) => setForm({ ...form, manualMediumThreshold: e.target.value })} />
                </Field>
              </>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => { setCreating(false); setEditing(null); }}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={submit} disabled={!formValid}>
              {editing ? 'Save changes' : 'Add service'}
            </button>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title={`Delete ${confirmDelete.name}?`} onClose={() => setConfirmDelete(null)}>
          <p>
            This removes the service and all of its history — consumption records, balance snapshots and float requests.
            This cannot be undone.
          </p>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(null)}>Keep service</button>
            <button type="button" className="btn btn-danger" onClick={() => remove(confirmDelete)}>Delete service</button>
          </div>
        </Modal>
      )}
    </>
  );
}
