import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Field, PageHead } from '../components';
import { useToast } from '../context';
import { Settings as SettingsType } from '../types';

export default function Settings() {
  const toast = useToast();
  const [settings, setSettings] = useState<SettingsType | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<SettingsType>('/settings').then(setSettings).catch(() => undefined);
  }, []);

  if (!settings) return <div className="loading">Loading settings…</div>;

  const save = async () => {
    setSaving(true);
    try {
      const updated = await api.put<SettingsType>('/settings', settings);
      setSettings(updated);
      toast.push('success', 'Engine settings saved. Statuses have been re-evaluated.');
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHead
        title="Engine settings"
        subtitle="Controls the consumption check cycle and how thresholds are derived from history"
      />

      <div className="panel settings-panel">
        <div className="form-grid">
          <Field
            label="Consumption check interval (minutes)"
            hint="How often balances are checked, consumption recalculated and float statuses refreshed. Default: 15."
          >
            <input
              type="number"
              min="1"
              max="1440"
              value={settings.checkIntervalMinutes}
              onChange={(e) => setSettings({ ...settings, checkIntervalMinutes: Number(e.target.value) })}
            />
          </Field>
          <Field
            label="Threshold lookback (days)"
            hint="Days of consumption history used to compute each service's average daily consumption."
          >
            <input
              type="number"
              min="1"
              max="90"
              value={settings.thresholdLookbackDays}
              onChange={(e) => setSettings({ ...settings, thresholdLookbackDays: Number(e.target.value) })}
            />
          </Field>
          <Field
            label="Low threshold cover (days)"
            hint="A service is LOW when its balance covers fewer than this many days of average consumption."
          >
            <input
              type="number"
              min="0.1"
              step="0.1"
              value={settings.lowCoverDays}
              onChange={(e) => setSettings({ ...settings, lowCoverDays: Number(e.target.value) })}
            />
          </Field>
          <Field
            label="Medium threshold cover (days)"
            hint="A service is MEDIUM when its balance covers fewer than this many days of average consumption."
          >
            <input
              type="number"
              min="0.2"
              step="0.1"
              value={settings.mediumCoverDays}
              onChange={(e) => setSettings({ ...settings, mediumCoverDays: Number(e.target.value) })}
            />
          </Field>
          <Field
            label="Simulate consumption (demo mode)"
            hint="When on, the engine drains balances slightly on each tick so the dashboard stays alive without a live platform feed."
          >
            <select
              value={settings.simulateConsumption ? '1' : '0'}
              onChange={(e) => setSettings({ ...settings, simulateConsumption: e.target.value === '1' })}
            >
              <option value="1">On</option>
              <option value="0">Off</option>
            </select>
          </Field>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
        <p className="muted small">
          Environment variables provide the defaults on first boot (<code>CONSUMPTION_CHECK_INTERVAL_MINUTES</code>,{' '}
          <code>THRESHOLD_LOOKBACK_DAYS</code>, <code>LOW_COVER_DAYS</code>, <code>MEDIUM_COVER_DAYS</code>,{' '}
          <code>SIMULATE_CONSUMPTION</code>). Values saved here take precedence afterwards.
        </p>
      </div>
    </>
  );
}
