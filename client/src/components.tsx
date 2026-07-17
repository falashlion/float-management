import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './context';
import { FloatStatus, fmtXaf, RequestStatus } from './types';

/* ------------------------------ Status pill ---------------------------- */

export function StatusPill({ status }: { status: FloatStatus }) {
  const label = status === 'OK' ? 'OK' : status === 'MEDIUM' ? 'Medium' : 'Low';
  return (
    <span className={`pill pill-${status.toLowerCase()}`}>
      <span className="pill-dot" />
      {label}
    </span>
  );
}

export function RequestPill({ status }: { status: RequestStatus }) {
  const cls = status === 'PENDING' ? 'pill-medium' : status === 'APPROVED' ? 'pill-ok' : 'pill-low';
  return <span className={`pill ${cls}`}>{status.charAt(0) + status.slice(1).toLowerCase()}</span>;
}

/* -------------------------------- Modal -------------------------------- */

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------- KPI card ------------------------------ */

export function KpiCard({
  label,
  value,
  hint,
  tone = 'default',
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'danger' | 'warning' | 'ok';
  icon: React.ReactNode;
}) {
  return (
    <div className={`kpi kpi-${tone}`}>
      <div className="kpi-icon">{icon}</div>
      <div>
        <div className="kpi-label">{label}</div>
        <div className="kpi-value">{value}</div>
        {hint && <div className="kpi-hint">{hint}</div>}
      </div>
    </div>
  );
}

/* ------------------------------ Field helper --------------------------- */

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/* -------------------------------- Icons -------------------------------- */

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export const Icons = {
  dashboard: (
    <svg viewBox="0 0 24 24" width="18" height="18" {...stroke}>
      <rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="5" rx="1.5" />
      <rect x="13" y="10" width="8" height="11" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" />
    </svg>
  ),
  services: (
    <svg viewBox="0 0 24 24" width="18" height="18" {...stroke}>
      <path d="M6 7h12l1.5 3.5v2a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0v-2L6 7Z" />
      <path d="M5.5 14.5V20h13v-5.5" /><path d="M9.5 20v-4h5v4" />
    </svg>
  ),
  requests: (
    <svg viewBox="0 0 24 24" width="18" height="18" {...stroke}>
      <rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 9h8M8 13h5" /><path d="m13.5 16.5 2 2 3.5-3.5" />
    </svg>
  ),
  balances: (
    <svg viewBox="0 0 24 24" width="18" height="18" {...stroke}>
      <path d="M12 3 3 8h18l-9-5Z" /><path d="M5 8v8M9.5 8v8M14.5 8v8M19 8v8" /><path d="M3 19h18" />
    </svg>
  ),
  reports: (
    <svg viewBox="0 0 24 24" width="18" height="18" {...stroke}>
      <path d="M6 3h9l4 4v14H6V3Z" /><path d="M15 3v4h4" /><path d="M9 16v-3M12 16v-6M15 16v-2" />
    </svg>
  ),
  alerts: (
    <svg viewBox="0 0 24 24" width="18" height="18" {...stroke}>
      <path d="M12 4a6 6 0 0 0-6 6v3.5L4.5 17h15L18 13.5V10a6 6 0 0 0-6-6Z" /><path d="M10 20a2 2 0 0 0 4 0" />
    </svg>
  ),
  users: (
    <svg viewBox="0 0 24 24" width="18" height="18" {...stroke}>
      <circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19.5c.7-3 3-4.5 5.5-4.5s4.8 1.5 5.5 4.5" />
      <circle cx="17" cy="9.5" r="2.4" /><path d="M15.8 14.6c2.4.1 4.2 1.5 4.7 4" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" width="18" height="18" {...stroke}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" />
    </svg>
  ),
  wallet: (
    <svg viewBox="0 0 24 24" width="20" height="20" {...stroke}>
      <rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18" /><circle cx="16.5" cy="14.5" r="1" />
    </svg>
  ),
  gauge: (
    <svg viewBox="0 0 24 24" width="20" height="20" {...stroke}>
      <path d="M4 16a8 8 0 1 1 16 0" /><path d="m12 14 3.5-4.5" /><path d="M4 16h2M18 16h2M12 6v2" />
    </svg>
  ),
  warning: (
    <svg viewBox="0 0 24 24" width="20" height="20" {...stroke}>
      <path d="M12 4 2.8 19.5h18.4L12 4Z" /><path d="M12 10v4M12 17.2v.3" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" width="20" height="20" {...stroke}>
      <circle cx="12" cy="12" r="8.5" /><path d="m8.5 12.2 2.4 2.4 4.6-5" />
    </svg>
  ),
  logout: (
    <svg viewBox="0 0 24 24" width="16" height="16" {...stroke}>
      <path d="M14 4H6v16h8" /><path d="M10 12h10m0 0-3-3m3 3-3 3" />
    </svg>
  ),
};

/* ------------------------------ App layout ----------------------------- */

const NAV = [
  { to: '/', label: 'Overview', icon: Icons.dashboard, end: true },
  { to: '/services', label: 'Services', icon: Icons.services },
  { to: '/requests', label: 'Float Requests', icon: Icons.requests },
  { to: '/balances', label: 'Balances SOB / COB', icon: Icons.balances },
  { to: '/reports', label: 'Reports', icon: Icons.reports },
  { to: '/alerts', label: 'Alerts', icon: Icons.alerts },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout, can } = useAuth();
  const navigate = useNavigate();
  const [openAlerts, setOpenAlerts] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .get<{ length: number }[]>('/alerts?open=1')
        .then((a) => live && setOpenAlerts((a as unknown as unknown[]).length))
        .catch(() => undefined);
    load();
    const t = setInterval(load, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  const roleLabel =
    user?.role === 'INITIATOR' ? 'Initiator (Maker)' : user?.role === 'APPROVER' ? 'Approver (Checker)' : user?.role;

  return (
    <div className="shell">
      <header className="topbar">
        <button type="button" className="icon-btn topbar-burger" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">
          ☰
        </button>
        <div className="brand">
          <span className="brand-mark">◉</span>
          <span className="brand-name">
            float<strong>manager</strong>
          </span>
        </div>
        <div className="topbar-right">
          <NavLink to="/alerts" className="topbar-alerts" aria-label="Open alerts">
            {Icons.alerts}
            {openAlerts > 0 && <span className="badge-count">{openAlerts}</span>}
          </NavLink>
          <div className="topbar-user">
            <div className="avatar">{user?.fullName?.charAt(0) ?? '?'}</div>
            <div className="topbar-user-meta">
              <span className="topbar-user-name">{user?.fullName}</span>
              <span className="topbar-user-role">{roleLabel}</span>
            </div>
          </div>
        </div>
      </header>

      <div className="body">
        <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
          <nav>
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setMenuOpen(false)}
              >
                {n.icon}
                {n.label}
              </NavLink>
            ))}
            {can() && (
              <>
                <div className="nav-section">Administration</div>
                <NavLink to="/users" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMenuOpen(false)}>
                  {Icons.users}
                  Users & Access
                </NavLink>
                <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMenuOpen(false)}>
                  {Icons.settings}
                  Engine Settings
                </NavLink>
              </>
            )}
          </nav>
          <button
            type="button"
            className="btn btn-ghost logout-btn"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            {Icons.logout} Sign out
          </button>
        </aside>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

/* ---------------------------- Small helpers ---------------------------- */

export function PageHead({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      <div className="empty-hint">{hint}</div>
    </div>
  );
}

export function Money({ value }: { value: number | null | undefined }) {
  return <span className="mono">{fmtXaf(value)}</span>;
}
