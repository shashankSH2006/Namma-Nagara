import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAuth, useMeta, useToast } from '../../context/AppContext.jsx';
import { PageHeader, Spinner, ErrorBox } from '../../components/ui.jsx';

function Account({ p, me, departments, reload }) {
  const [role, setRole] = useState(p.role),
    [dept, setDept] = useState(p.department_id || ''),
    [busy, setBusy] = useState(false);
  const toast = useToast();
  async function save(body) {
    setBusy(true);
    try {
      await api.patch('/users/' + p.id, body);
      toast('Account access updated.');
      await reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="space-y-2 border-b border-slate-100 p-4">
      <p className="font-semibold">
        {p.name} {p.id === me.id ? '(you)' : ''}
      </p>
      <p className="text-sm text-slate-500">
        {p.email} · {p.role} · {p.is_active ? 'Active' : 'Disabled'}
      </p>
      {p.id !== me.id && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="label">
            Role
            <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="citizen">Citizen</option>
              <option value="department">Department staff</option>
              <option value="admin">Administrator</option>
            </select>
          </label>
          {role === 'department' && (
            <label className="label">
              Department
              <select className="input" value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="" disabled={!!p.department_id}>
                  Any department
                </option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="btn-primary"
            disabled={busy}
            onClick={() => save({ role, department_id: dept || null })}
          >
            Save role
          </button>
          <button className="btn-outline" disabled={busy} onClick={() => save({ is_active: !p.is_active })}>
            {p.is_active ? 'Disable access' : 'Enable access'}
          </button>
        </div>
      )}
    </article>
  );
}
export default function CloudUsers() {
  const { user } = useAuth(),
    meta = useMeta();
  const [users, setUsers] = useState(null),
    [error, setError] = useState(null),
    [q, setQ] = useState('');
  const load = () =>
    api
      .get('/users')
      .then((d) => {
        setUsers(d.items);
        setError(null);
      })
      .catch(setError);
  useEffect(() => {
    load();
  }, []);
  return (
    <div>
      <PageHeader
        title="Users & staff"
        subtitle="Ask a teammate to register and confirm their email. Grant their staff or administrator role here."
      />
      <input
        aria-label="Find an account"
        placeholder="Search name or email"
        className="input mb-4"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ErrorBox error={error} onRetry={load} />
      {!users && !error && <Spinner />}
      <div className="card">
        {users
          ?.filter((p) => (p.name + ' ' + p.email).toLowerCase().includes(q.toLowerCase()))
          .map((p) => (
            <Account
              key={p.id + ':' + p.role + ':' + p.department_id}
              p={p}
              departments={meta?.departments || []}
              me={user}
              reload={load}
            />
          ))}
      </div>
    </div>
  );
}
