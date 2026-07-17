import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      await login(username.trim(), password);
      navigate('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-panel">
        <div className="login-brand">
          <span className="brand-mark big">◉</span>
          <div>
            <div className="login-title">
              float<strong>manager</strong>
            </div>
            <div className="login-tag">Integrated float monitoring & maker-checker approvals</div>
          </div>
        </div>

        <div className="login-form" onKeyDown={(e) => e.key === 'Enter' && !busy && submit()}>
          <label className="field">
            <span className="field-label">Username</span>
            <input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. initiator" autoComplete="username" />
          </label>
          <label className="field">
            <span className="field-label">Password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" autoComplete="current-password" />
          </label>
          {error && <div className="form-error">{error}</div>}
          <button type="button" className="btn btn-primary btn-block" onClick={submit} disabled={busy || !username || !password}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>

        <div className="login-demo">
          <div className="login-demo-title">Demo accounts</div>
          <div className="login-demo-grid">
            <button type="button" onClick={() => { setUsername('admin'); setPassword('Admin@123'); }}>admin · Admin@123</button>
            <button type="button" onClick={() => { setUsername('initiator'); setPassword('Maker@123'); }}>initiator · Maker@123</button>
            <button type="button" onClick={() => { setUsername('approver'); setPassword('Checker@123'); }}>approver · Checker@123</button>
            <button type="button" onClick={() => { setUsername('viewer'); setPassword('Viewer@123'); }}>viewer · Viewer@123</button>
          </div>
        </div>
      </div>
      <div className="login-side">
        <div className="login-side-inner">
          <h2>Every franc of float, accounted for.</h2>
          <p>
            Consumption is recalculated on a configurable cycle (15 minutes by default). Thresholds adapt to each
            service's history, and low-float services are flagged before they run dry.
          </p>
          <ul>
            <li>Maker-checker float top-up workflow</li>
            <li>SOB / COB balance reconciliation</li>
            <li>Daily, monthly, quarterly & yearly reports in CSV, XLSX, PDF and JSON</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
