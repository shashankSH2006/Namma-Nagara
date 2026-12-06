import CloudUsers from './CloudUsers.jsx';
import { useEffect, useState } from 'react';
import { UserPlus, Search, KeyRound, Copy, Loader2, ShieldCheck, Building2, User, RefreshCw, Ban, CheckCircle2 } from 'lucide-react';
import { api, qs } from '../../lib/api.js';
import { useAuth, useMeta, useToast } from '../../context/AppContext.jsx';
import { PageHeader, Spinner, ErrorBox, EmptyState, Modal } from '../../components/ui.jsx';
import { fmtDate, timeAgo } from '../../lib/format.js';

// Readable temporary password: e.g. "Kumar-4821-teal"
function tempPassword() {
  const words = ['Nagara', 'Teal', 'Lake', 'Park', 'Metro', 'Layout', 'Garden', 'Banyan', 'Lotus', 'Ragi'];
  const w = () => words[Math.floor(Math.random() * words.length)];
  return `${w()}-${Math.floor(1000 + Math.random() * 9000)}-${w().toLowerCase()}`;
}

const ROLE_META = {
  admin: { label: 'Administrator', icon: ShieldCheck, cls: 'bg-navy-50 text-navy-700 border-navy-100' },
  department: { label: 'Department staff', icon: Building2, cls: 'bg-brand-50 text-brand-700 border-brand-100' },
  citizen: { label: 'Citizen', icon: User, cls: 'bg-slate-50 text-slate-600 border-slate-200' },
};

function CredentialBox({ email, password, staffId }) {
  const toast = useToast();
  const text = staffId
    ? `Namma Nagara — ${staffId.startsWith('NN-ADM-') ? 'Admin console' : 'Department workspace'}\nSign in: ${window.location.origin}/login (common login page)\nStaff ID: ${staffId}\nOfficial email: ${email}\nTemporary password: ${password}\n(You must set your own password at first sign-in.${staffId.startsWith('NN-ADM-') ? ' Admins also need the admin access code.' : ''})`
    : `Namma Nagara login\nWebsite: ${window.location.origin}/login\nEmail: ${email}\nTemporary password: ${password}\n(You will be asked to set your own password at first login.)`;
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
      <p className="font-bold text-emerald-800">Share these login details with the person:</p>
      <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-3 font-mono text-xs text-slate-700">{text}</pre>
      <button className="btn-outline btn-sm mt-2" onClick={() => navigator.clipboard?.writeText(text).then(() => toast('Login details copied.', 'info'))}>
        <Copy className="h-3.5 w-3.5" /> Copy
      </button>
      <p className="mt-2 text-xs text-emerald-700">This password is shown only once. They must change it when they first log in.</p>
    </div>
  );
}

export default function Users() {
  const meta=useMeta();
  return meta?.backend === 'supabase' ? <CloudUsers /> : meta ? <LocalUsers /> : <Spinner />;
}
function LocalUsers() {
  const { user: me } = useAuth();
  const meta = useMeta();
  const toast = useToast();
  const [role, setRole] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'department', department_id: '', password: tempPassword() });
  const [fields, setFields] = useState({});
  const [created, setCreated] = useState(null);
  const [reset, setReset] = useState(null); // { user, password, done }
  const [busy, setBusy] = useState(false);
  const [bulk, setBulk] = useState(null);

  const load = () => api.get(`/users${qs({ role, q })}`).then(setData).catch(setError);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [role, q]);

  const openCreate = () => {
    setForm({ name: '', email: '', role: 'department', department_id: meta?.departments[0]?.id || '', password: tempPassword() });
    setFields({}); setCreated(null); setCreateOpen(true);
  };

  const create = async () => {
    setBusy(true);
    try {
      const d = await api.post('/users', form);
      setCreated({ email: d.user.email, staffId: d.user.staff_id, password: form.password });
      load();
    } catch (err) { setFields(err.data?.fields || {}); toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const toggleActive = async (u) => {
    try {
      await api.patch(`/users/${u.id}`, { is_active: !u.is_active });
      toast(u.is_active ? `${u.name} can no longer sign in.` : `${u.name} can sign in again.`);
      load();
    } catch (err) { toast(err.message, 'error'); }
  };

  const changeDept = async (u, department_id) => {
    try { await api.patch(`/users/${u.id}`, { department_id }); toast(`${u.name} moved department.`); load(); }
    catch (err) { toast(err.message, 'error'); }
  };

  const doReset = async () => {
    setBusy(true);
    try { await api.post(`/users/${reset.user.id}/reset-password`, { password: reset.password }); setReset({ ...reset, done: true }); load(); }
    catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const bulkCreate = async () => {
    if (!window.confirm('Create one staff account for every department that does not have one yet?')) return;
    setBusy(true);
    try { const d = await api.post('/users/bulk-departments'); setBulk(d.created); load(); }
    catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };
  const bulkText = (bulk || []).map((b) => `${b.department}\n  Staff ID: ${b.staff_id}\n  Temporary password: ${b.password}`).join('\n\n')
    + `\n\nSign in at: ${window.location.origin}/login (set your own password at first sign-in)`;

  const counts = data?.counts || {};
  const tabs = [['', 'Everyone'], ['admin', 'Admins'], ['department', 'Department staff'], ['citizen', 'Citizens']];

  return (
    <div>
      <PageHeader title="Users & staff" subtitle="Create accounts for department staff and other administrators, reset passwords, and disable access."
        actions={
          <>
            <button className="btn-outline" onClick={bulkCreate} disabled={busy}><Building2 className="h-4 w-4" /> Accounts for all departments</button>
            <button className="btn-primary" onClick={openCreate}><UserPlus className="h-4 w-4" /> Add staff account</button>
          </>
        } />

      <Modal open={!!bulk} onClose={() => setBulk(null)} title="Department accounts created" wide
        footer={<>
          <button className="btn-outline" onClick={() => navigator.clipboard?.writeText(bulkText).then(() => toast('All login details copied.', 'info'))}><Copy className="h-4 w-4" /> Copy all</button>
          <button className="btn-primary" onClick={() => setBulk(null)}>Done</button>
        </>}>
        {bulk?.length === 0 ? (
          <p className="text-sm text-slate-600">Every department already has an active staff account. Use "Add staff account" to add more people.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Give each department its login. <strong>Passwords are shown only once</strong>; each person must set their own at their first sign-in on the common login page.</p>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr><th className="table-th">Department</th><th className="table-th">Staff ID</th><th className="table-th">Temporary password</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {bulk?.map((b) => (
                    <tr key={b.staff_id}><td className="table-td">{b.department}</td><td className="table-td font-mono font-bold text-navy-700">{b.staff_id}</td><td className="table-td font-mono">{b.password}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <div className="card mb-4 flex flex-col gap-3 p-3 md:flex-row md:items-center">
        <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 p-1 text-sm font-semibold">
          {tabs.map(([k, l]) => (
            <button key={k} onClick={() => setRole(k)} className={`rounded-lg px-3 py-1.5 whitespace-nowrap ${role === k ? 'bg-navy-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
              {l}{k && counts[k] != null ? ` (${counts[k]})` : ''}
            </button>
          ))}
        </div>
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-10" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        </div>
      </div>

      <ErrorBox error={error} />
      {!data && !error && <Spinner />}
      {data && data.items.length === 0 && (
        <div className="card"><EmptyState icon={UserPlus} title="No accounts here yet" action={<button className="btn-primary" onClick={openCreate}>Add staff account</button>}>
          Department staff need an account to see and work on their complaints.
        </EmptyState></div>
      )}
      {data && data.items.length > 0 && (
        <div className="card divide-y divide-slate-100">
          {data.items.map((u) => {
            const R = ROLE_META[u.role];
            return (
              <div key={u.id} className={`flex flex-col gap-3 p-4 lg:flex-row lg:items-center ${u.is_active ? '' : 'bg-slate-50/80'}`}>
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${u.is_active ? 'bg-navy-900 text-white' : 'bg-slate-200 text-slate-500'}`}>
                    {u.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}
                  </div>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-800">
                      {u.name} {u.id === me.id && <span className="text-xs font-normal text-slate-400">(you)</span>}
                      {!u.is_active && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">Disabled</span>}
                      {u.must_change_password ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">Temporary password</span> : null}
                    </p>
                    <p className="truncate text-sm text-slate-500">
                      {u.staff_id && <span className="mr-2 rounded bg-navy-50 px-1.5 py-0.5 font-mono text-xs font-bold text-navy-700">{u.staff_id}</span>}
                      {u.email}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 lg:w-[420px]">
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${R.cls}`}><R.icon className="h-3 w-3" />{R.label}</span>
                  {u.role === 'department' && (
                    <select className="input w-auto py-1 text-xs" value={u.department_id || ''} onChange={(e) => changeDept(u, Number(e.target.value))} aria-label="Department">
                      {meta?.departments.map((d) => <option key={d.id} value={d.id}>{d.name.replace(' Department', '')}</option>)}
                    </select>
                  )}
                  {u.role === 'citizen' && <span>{u.complaints} complaint{u.complaints === 1 ? '' : 's'}</span>}
                  <span>Joined {fmtDate(u.created_at)}</span>
                  <span>· {u.last_login_at ? `last login ${timeAgo(u.last_login_at)}` : 'never logged in'}</span>
                </div>
                <div className="flex gap-2">
                  <button className="btn-outline btn-sm" onClick={() => setReset({ user: u, password: tempPassword(), done: false })}><KeyRound className="h-3.5 w-3.5" /> Reset password</button>
                  {u.id !== me.id && (
                    <button className={`btn-sm btn ${u.is_active ? 'text-rose-600 hover:bg-rose-50' : 'text-emerald-700 hover:bg-emerald-50'}`} onClick={() => toggleActive(u)}>
                      {u.is_active ? <><Ban className="h-3.5 w-3.5" /> Disable</> : <><CheckCircle2 className="h-3.5 w-3.5" /> Enable</>}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-400">Citizens create their own accounts on the Register page. Accounts that own the sample complaints are hidden here and cannot sign in.</p>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={created ? 'Account created' : 'Add staff account'}
        footer={created ? <button className="btn-primary" onClick={() => setCreateOpen(false)}>Done</button> : (
          <>
            <button className="btn-outline" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy} onClick={create}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Create account</button>
          </>
        )}>
        {created ? <CredentialBox {...created} /> : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {[['department', 'Department staff', Building2], ['admin', 'Administrator', ShieldCheck]].map(([k, l, I]) => (
                <button key={k} type="button" onClick={() => setForm({ ...form, role: k })}
                  className={`flex items-center gap-2 rounded-xl border p-3 text-sm font-semibold ${form.role === k ? 'border-navy-900 bg-navy-50 text-navy-900' : 'border-slate-200 text-slate-600'}`}>
                  <I className="h-4 w-4" />{l}
                </button>
              ))}
            </div>
            <div><label className="label">Full name</label><input className={`input ${fields.name ? 'input-error' : ''}`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />{fields.name && <p className="field-error">{fields.name}</p>}</div>
            <div>
              <label className="label">Email <span className="font-normal text-slate-400">(optional)</span></label>
              <input type="email" className={`input ${fields.email ? 'input-error' : ''}`} placeholder={`Blank = official email, e.g. nn-roads-001@${meta?.staff?.emailDomain || 'staff.nammanagara.in'}`} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              {fields.email ? <p className="field-error">{fields.email}</p> : <p className="mt-1 text-xs text-slate-400">A Staff ID (like NN-ROADS-001) is generated automatically. They sign in with it (or the email) on the common login page.</p>}
            </div>
            {form.role === 'department' && (
              <div><label className="label">Department</label>
                <select className={`input ${fields.department_id ? 'input-error' : ''}`} value={form.department_id} onChange={(e) => setForm({ ...form, department_id: Number(e.target.value) })}>
                  {meta?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                <p className="mt-1 text-xs text-slate-400">They will only see complaints assigned to this department.</p>
              </div>
            )}
            <div>
              <label className="label">Temporary password</label>
              <div className="flex gap-2">
                <input className={`input font-mono ${fields.password ? 'input-error' : ''}`} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button type="button" className="btn-outline" title="Generate new" onClick={() => setForm({ ...form, password: tempPassword() })}><RefreshCw className="h-4 w-4" /></button>
              </div>
              {fields.password ? <p className="field-error">{fields.password}</p> : <p className="mt-1 text-xs text-slate-400">They must change it at first login.</p>}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!reset} onClose={() => setReset(null)} title={`Reset password: ${reset?.user.name || ''}`}
        footer={reset?.done ? <button className="btn-primary" onClick={() => setReset(null)}>Done</button> : (
          <>
            <button className="btn-outline" onClick={() => setReset(null)}>Cancel</button>
            <button className="btn-danger" disabled={busy} onClick={doReset}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Reset password</button>
          </>
        )}>
        {reset?.done ? <CredentialBox email={reset.user.email} staffId={reset.user.staff_id} password={reset.password} /> : reset && (
          <div className="space-y-3 text-sm text-slate-600">
            <p>This signs <strong>{reset.user.name}</strong> out everywhere and sets a temporary password. They'll choose a new one at next login.</p>
            <div className="flex gap-2">
              <input className="input font-mono" value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} aria-label="Temporary password" />
              <button type="button" className="btn-outline" onClick={() => setReset({ ...reset, password: tempPassword() })}><RefreshCw className="h-4 w-4" /></button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
