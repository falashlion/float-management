import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { EmptyState, Field, Modal, PageHead } from '../components';
import { useAuth, useToast } from '../context';
import { Role, Service, User, fmtDate } from '../types';

interface UserForm {
  username: string;
  fullName: string;
  role: Role;
  password: string;
  serviceIds: string[];
}

const emptyForm: UserForm = { username: '', fullName: '', role: 'INITIATOR', password: '', serviceIds: [] };

export default function Users() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [editing, setEditing] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<UserForm>(emptyForm);

  const load = useCallback(() => {
    api.get<User[]>('/users').then(setUsers).catch(() => undefined);
    api.get<Service[]>('/services').then(setServices).catch(() => undefined);
  }, []);

  useEffect(load, [load]);

  const openEdit = (u: User) => {
    setForm({ username: u.username, fullName: u.fullName, role: u.role, password: '', serviceIds: u.serviceIds });
    setEditing(u);
  };

  const toggleService = (id: string) => {
    setForm((f) => ({
      ...f,
      serviceIds: f.serviceIds.includes(id) ? f.serviceIds.filter((x) => x !== id) : [...f.serviceIds, id],
    }));
  };

  const submit = async () => {
    try {
      if (editing) {
        await api.put(`/users/${editing.id}`, {
          fullName: form.fullName,
          role: form.role,
          serviceIds: form.serviceIds,
          ...(form.password ? { password: form.password } : {}),
        });
        toast.push('success', `${form.username} updated.`);
      } else {
        await api.post('/users', form);
        toast.push('success', `Account ${form.username} created.`);
      }
      setEditing(null);
      setCreating(false);
      setForm(emptyForm);
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Save failed.');
    }
  };

  const toggleActive = async (u: User) => {
    try {
      await api.put(`/users/${u.id}`, { active: !u.active });
      toast.push('success', u.active ? `${u.username} deactivated.` : `${u.username} reactivated.`);
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Update failed.');
    }
  };

  const remove = async (u: User) => {
    try {
      await api.delete(`/users/${u.id}`);
      toast.push('success', `${u.username} deleted.`);
      load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : 'Delete failed.');
    }
  };

  const roleLabel = (r: Role) =>
    r === 'INITIATOR' ? 'Initiator (Maker)' : r === 'APPROVER' ? 'Approver (Checker)' : r === 'ADMIN' ? 'Administrator' : 'Viewer';

  return (
    <>
      <PageHead
        title="Users & access"
        subtitle="Accounts, roles and per-service access control"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => { setForm(emptyForm); setCreating(true); }}>
            + Add user
          </button>
        }
      />

      <div className="panel table-panel">
        <table className="table">
          <thead>
            <tr>
              <th>Username</th>
              <th>Full name</th>
              <th>Role</th>
              <th>Service access</th>
              <th>Status</th>
              <th>Created</th>
              <th className="actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td className="strong mono">{u.username}</td>
                <td>{u.fullName}</td>
                <td><span className="tag">{roleLabel(u.role)}</span></td>
                <td>
                  {u.role === 'ADMIN' || u.serviceIds.length === 0
                    ? 'All services'
                    : u.serviceIds.map((id) => services.find((s) => s.id === id)?.name ?? id).join(', ')}
                </td>
                <td>{u.active ? <span className="pill pill-ok">Active</span> : <span className="pill pill-low">Deactivated</span>}</td>
                <td className="muted">{fmtDate(u.createdAt)}</td>
                <td className="actions-col">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(u)}>Edit</button>
                  {u.id !== me?.id && (
                    <>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleActive(u)}>
                        {u.active ? 'Deactivate' : 'Reactivate'}
                      </button>
                      <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(u)}>Delete</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {users.length === 0 && <EmptyState title="No users" hint="Add the first account to get started." />}
      </div>

      {(creating || editing) && (
        <Modal title={editing ? `Edit ${editing.username}` : 'Add a user'} onClose={() => { setCreating(false); setEditing(null); }}>
          <div className="form-grid">
            {!editing && (
              <Field label="Username">
                <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="off" />
              </Field>
            )}
            <Field label="Full name">
              <input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <Field label="Role">
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                <option value="INITIATOR">Initiator (Maker) — creates float requests</option>
                <option value="APPROVER">Approver (Checker) — approves or rejects</option>
                <option value="VIEWER">Viewer — read only</option>
                <option value="ADMIN">Administrator</option>
              </select>
            </Field>
            <Field label={editing ? 'New password (leave blank to keep current)' : 'Password'}>
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
            </Field>
            <Field label="Service access" hint="Leave everything unchecked to grant access to all services.">
              <div className="check-list">
                {services.map((s) => (
                  <label key={s.id} className="checkbox-inline">
                    <input type="checkbox" checked={form.serviceIds.includes(s.id)} onChange={() => toggleService(s.id)} />
                    {s.name}
                  </label>
                ))}
              </div>
            </Field>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => { setCreating(false); setEditing(null); }}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={submit}
              disabled={!form.fullName || (!editing && (!form.username || !form.password))}
            >
              {editing ? 'Save changes' : 'Create account'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
