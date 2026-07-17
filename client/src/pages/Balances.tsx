import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { EmptyState, Field, Modal, Money, PageHead, StatusPill } from '../components';
import { useAuth, useToast } from '../context';
import { BalanceRow, fmt } from '../types';

export default function Balances() {
  const { can } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState<BalanceRow[]>([]);
  const [recording, setRecording] = useState<BalanceRow | null>(null);
  const [value, setValue] = useState('');

  const load = useCallback(() => {
    api.get<BalanceRow[]>('/balances/today').then(setRows).catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const record = async () => {
    if (!recording) return;
    try {
      await api.post(`/services/${recording.serviceId}/balance`, { balance: Number(value), kind: 'COB' });
      toast.push('success', `Close-of-business balance recorded for ${recording.serviceName}.`);
      setRecording(null);
      setValue('');
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Could not record the balance.');
    }
  };

  const totals = rows.reduce(
    (acc, r) => ({
      sob: acc.sob + r.sob,
      current: acc.current + r.current,
      topUps: acc.topUps + r.topUps,
      consumption: acc.consumption + r.consumption,
    }),
    { sob: 0, current: 0, topUps: 0, consumption: 0 },
  );

  return (
    <>
      <PageHead
        title="Balances SOB / COB"
        subtitle="Today's start-of-business balances, live positions and daily consumption per biller platform"
      />

      <div className="panel table-panel">
        <table className="table">
          <thead>
            <tr>
              <th>Service / Biller</th>
              <th>Bank</th>
              <th className="num">Balance SOB</th>
              <th className="num">Top-ups today</th>
              <th className="num">Current balance</th>
              <th className="num">Balance COB</th>
              <th className="num">Daily consumption</th>
              <th className="num">Variation (COB − SOB)</th>
              <th>Status</th>
              {can('INITIATOR') && <th className="actions-col">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const cobOrCurrent = r.cob ?? r.current;
              const variation = cobOrCurrent - r.sob;
              return (
                <tr key={r.serviceId}>
                  <td className="strong">{r.serviceName}</td>
                  <td>{r.bank || '—'}</td>
                  <td className="num"><Money value={r.sob} /></td>
                  <td className="num mono">{r.topUps > 0 ? `+${fmt(r.topUps)}` : '—'}</td>
                  <td className="num"><Money value={r.current} /></td>
                  <td className="num mono">{r.cob !== null ? fmt(r.cob) : <span className="tag">Not closed</span>}</td>
                  <td className="num mono">{fmt(r.consumption)}</td>
                  <td className={`num mono ${variation < 0 ? 'neg' : 'pos'}`}>
                    {variation >= 0 ? '+' : ''}{fmt(variation)}
                  </td>
                  <td><StatusPill status={r.status} /></td>
                  {can('INITIATOR') && (
                    <td className="actions-col">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setRecording(r);
                          setValue(String(r.current));
                        }}
                      >
                        Record COB
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td className="strong" colSpan={2}>Totals</td>
                <td className="num mono strong">{fmt(totals.sob)}</td>
                <td className="num mono strong">{totals.topUps > 0 ? `+${fmt(totals.topUps)}` : '—'}</td>
                <td className="num mono strong">{fmt(totals.current)}</td>
                <td />
                <td className="num mono strong">{fmt(totals.consumption)}</td>
                <td colSpan={can('INITIATOR') ? 3 : 2} />
              </tr>
            </tfoot>
          )}
        </table>
        {rows.length === 0 && <EmptyState title="No balances yet" hint="Balances appear once services exist and the engine has run." />}
      </div>

      {recording && (
        <Modal title={`Record COB — ${recording.serviceName}`} onClose={() => setRecording(null)}>
          <p className="muted">
            The close-of-business balance is reconciled against the biller platform. Today's consumption becomes
            SOB + top-ups − COB.
          </p>
          <Field label="Close-of-business balance (XAF)">
            <input type="number" min="0" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setRecording(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={record} disabled={value === '' || Number(value) < 0}>
              Record balance
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
