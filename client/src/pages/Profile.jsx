import { useState } from 'react';
import { Loader2, MapPin, Mail, Shield, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth, useMeta, useToast } from '../context/AppContext.jsx';
import { PageHeader, DemoNotice } from '../components/ui.jsx';
import { fmtDate } from '../lib/format.js';

export default function Profile() {
  const { user, setUser, logoutAll } = useAuth();
  const navigate = useNavigate();
  const meta = useMeta();
  const toast = useToast();
  const [form, setForm] = useState({ name: user.name, phone: user.phone || '', currentPassword: '', newPassword: '' });
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { name: form.name, phone: form.phone };
      if (form.newPassword) Object.assign(body, { currentPassword: form.currentPassword, newPassword: form.newPassword });
      const d = await api.patch('/auth/me', body);
      setUser(d.user);
      setForm((f) => ({ ...f, currentPassword: '', newPassword: '' }));
      toast(body.newPassword ? 'Password changed. Your other devices and browsers have been signed out.' : 'Profile updated.');
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const roleLabel = { citizen: 'Citizen', admin: 'Administrator', department: 'Department staff' }[user.role];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Profile & settings" />
      <div className="grid gap-6 md:grid-cols-[1fr_1.4fr]">
        <div className="card h-fit p-5 text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-navy-900 text-2xl font-bold text-white">{user.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
          <p className="mt-3 font-bold text-navy-900">{user.name}</p>
          <p className="text-sm text-slate-500">{roleLabel}{user.department ? ` · ${user.department.name}` : ''}</p>
          <div className="mt-4 space-y-2 text-left text-sm text-slate-600">
            <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-slate-400" />{user.email}</p>
            <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-slate-400" />{[meta?.locality.name, meta?.locality.pincode].filter(Boolean).join(', ')}</p>
            <p className="flex items-center gap-2"><Shield className="h-4 w-4 text-slate-400" />Member since {fmtDate(user.created_at)}</p>
          </div>
          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="text-left text-xs text-slate-500">Logged in on a shared or lost device? End every session at once.</p>
            <button type="button" className="btn-outline mt-2 w-full text-rose-600" onClick={async () => {
              if (!window.confirm('Log out of Namma Nagara on all devices, including this one?')) return;
              try { await logoutAll(); navigate('/login'); } catch (err) { toast(err.message, 'error'); }
            }}>
              <LogOut className="h-4 w-4" /> Log out of all devices
            </button>
          </div>
        </div>
        <form onSubmit={save} className="card space-y-4 p-5">
          <div><label className="label" htmlFor="pname">Full name</label><input id="pname" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div><label className="label" htmlFor="pphone">Phone</label><input id="pphone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div className="border-t border-slate-100 pt-4">
            <p className="mb-3 text-sm font-bold text-slate-700">Change password</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <input type="password" className="input" placeholder="Current password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} />
              <input type="password" className="input" placeholder="New password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
            </div>
          </div>
          <button className="btn-primary" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save changes</button>
          <DemoNotice />
        </form>
      </div>
    </div>
  );
}
