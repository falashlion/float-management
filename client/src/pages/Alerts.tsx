import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { EmptyState, PageHead, StatusPill } from '../components';
import { useToast } from '../context';
import { Alert, fmtDate } from '../types';

export default function Alerts() {
  const toast = useToast();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [openOnly, setOpenOnly] = useState(true);

  const load = useCallback(() => {
    api.get<Alert[]>(`/alerts${openOnly ? '?open=1' : ''}`).then(setAlerts).catch(() => undefined);
  }, [openOnly]);

  useEffect(() => {
    load();
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [load]);

  const ack = async (a: Alert) => {
    try {
      await api.post(`/alerts/${a.id}/ack`);
      toast.push('success', 'Alert acknowledged.');
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Could not acknowledge.');
    }
  };

  return (
    <>
      <PageHead
        title="Alerts"
        subtitle="Raised automatically when a service transitions to medium or low float"
        actions={
          <label className="checkbox-inline">
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
            Unacknowledged only
          </label>
        }
      />

      <div className="panel">
        {alerts.length === 0 ? (
          <EmptyState title="No alerts" hint="You're all clear — nothing needs attention right now." />
        ) : (
          <div className="alert-list">
            {alerts.map((a) => (
              <div key={a.id} className={`alert-row level-${a.level.toLowerCase()} ${a.acknowledged ? 'acked' : ''}`}>
                <StatusPill status={a.status} />
                <div className="alert-msg">
                  {a.message}
                  {a.acknowledged && <div className="muted small">Acknowledged by {a.acknowledgedBy}</div>}
                </div>
                <div className="alert-time">{fmtDate(a.createdAt)}</div>
                {!a.acknowledged && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => ack(a)}>
                    Acknowledge
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
