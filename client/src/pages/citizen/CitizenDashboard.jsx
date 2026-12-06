import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileText, Clock, Wrench, CheckCircle2, PlusCircle, Search, ArrowRight, MapPin, UserCheck } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useMeta, useLiveRefresh } from '../../context/AppContext.jsx';
import { StatCard, StatusBadge, Spinner, EmptyState, ErrorBox, DemoNotice } from '../../components/ui.jsx';
import { timeAgo } from '../../lib/format.js';

export default function CitizenDashboard() {
  const { user } = useAuth();
  const meta = useMeta();
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState(null);
  const [error, setError] = useState(null);
  const [code, setCode] = useState('');

  const load = () => {
    setError(null);
    Promise.all([api.get('/analytics/mine'), api.get('/complaints?limit=5')])
      .then(([s, r]) => { setStats(s); setRecent(r.items); })
      .catch(setError);
  };
  useEffect(load, []);
  useLiveRefresh(load, (e) => e.type === 'complaint');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Link className="btn-outline" to="/citizen/events">Fundraising events</Link>
        <Link className="btn-outline" to="/citizen/rewards">Rewards wallet</Link>
      </div>
      <div className="relative overflow-hidden rounded-3xl bg-navy-900 p-6 text-white sm:p-8">
        <div className="bg-grid absolute inset-0" />
        <div className="absolute -right-16 -bottom-24 h-72 w-72 rounded-full bg-brand-500/30 blur-3xl" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-sm text-brand-200"><MapPin className="h-4 w-4" /> {meta?.locality?.name}</p>
            <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">Namaskara, {user.name.split(' ')[0]} 👋</h1>
            <p className="mt-1 text-navy-100">Spotted something that needs fixing in your area? Report it in under a minute.</p>
          </div>
          <Link to="/citizen/report" className="btn bg-brand-500 px-5 py-3 text-white hover:bg-brand-400"><PlusCircle className="h-5 w-5" /> Report an issue</Link>
        </div>
      </div>

      <ErrorBox error={error} onRetry={load} />
      {stats?.awaiting_confirmation > 0 && (
        <Link to="/citizen/complaints?stage=awaiting_confirmation" className="flex items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 transition hover:shadow-sm">
          <span className="rounded-xl bg-sky-500 p-2 text-white"><UserCheck className="h-5 w-5" /></span>
          <span className="flex-1">
            <span className="block font-bold text-sky-900">Action needed: {stats.awaiting_confirmation} fix{stats.awaiting_confirmation === 1 ? '' : 'es'} waiting for your confirmation</span>
            <span className="block text-sm text-sky-800">The department says it's resolved. Tell us if it's really fixed, or reopen it.</span>
          </span>
          <ArrowRight className="h-5 w-5 text-sky-600" />
        </Link>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={FileText} label="My complaints" value={stats?.total} tone="navy" onClick={() => navigate('/citizen/complaints')} />
        <StatCard icon={Clock} label="Open" value={stats?.open} tone="amber" onClick={() => navigate('/citizen/complaints?status=Submitted,Under%20Review,Assigned,In%20Progress')} />
        <StatCard icon={Wrench} label="In progress" value={stats?.in_progress} tone="sky" onClick={() => navigate('/citizen/complaints?status=In%20Progress')} />
        <StatCard icon={CheckCircle2} label="Resolved" value={stats?.resolved} tone="emerald" onClick={() => navigate('/citizen/complaints?status=Resolved')} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="card">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="font-bold text-navy-900">Recent complaints</h2>
            <Link to="/citizen/complaints" className="text-sm font-semibold text-brand-600 hover:underline">View all</Link>
          </div>
          {!recent ? <Spinner /> : recent.length === 0 ? (
            <EmptyState title="No complaints yet" action={<Link to="/citizen/report" className="btn-brand">Report your first issue</Link>}>
              When you report an issue, you can follow its progress here.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recent.map((c) => (
                <li key={c.id}>
                  <Link to={`/citizen/complaints/${c.complaint_code}`} className="flex items-center gap-4 px-5 py-4 transition hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-xs font-bold text-navy-600">{c.complaint_code}</p>
                      <p className="truncate font-semibold text-slate-800">{c.title}</p>
                      <p className="truncate text-xs text-slate-500">{c.category_label} · {timeAgo(c.created_at)}{c.department_name ? ` · ${c.department_name}` : ''}</p>
                    </div>
                    <StatusBadge status={c.status} />
                    <ArrowRight className="hidden h-4 w-4 text-slate-300 sm:block" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-6">
          <form className="card p-5" onSubmit={(e) => { e.preventDefault(); if (code.trim()) navigate(`/citizen/track/${code.trim().toUpperCase()}`); }}>
            <h2 className="font-bold text-navy-900">Track by complaint ID</h2>
            <p className="mt-1 text-sm text-slate-500">Have an ID like NN-KSL-2026-0001?</p>
            <div className="mt-3 flex gap-2">
              <input className="input font-mono uppercase" placeholder="NN-KSL-2026-…" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Complaint ID" />
              <button className="btn-primary"><Search className="h-4 w-4" /></button>
            </div>
          </form>
          <div className="card p-5">
            <h2 className="font-bold text-navy-900">How your complaint moves</h2>
            <ol className="mt-3 space-y-2.5 text-sm text-slate-600">
              {[
                ['You', 'Report the issue with photo and location'],
                ['Administrator', 'Verifies it and checks for duplicates'],
                ['Administrator', 'Issues a work order to the right department'],
                ['Department', 'Goes to the site and fixes it, with proof'],
                ['You', 'Confirm the fix and rate it, or reopen'],
              ].map(([who, what], i) => (
                <li key={what} className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">{i + 1}</span>
                  <span><span className="block text-xs font-bold text-navy-700">{who}</span><span className="block text-slate-600">{what}</span></span>
                </li>
              ))}
            </ol>
            <DemoNotice className="mt-4" />
          </div>
        </div>
      </div>
    </div>
  );
}
