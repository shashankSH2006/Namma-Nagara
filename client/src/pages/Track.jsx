import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Search, Loader2, Building2, Calendar, Tag, MapPin } from 'lucide-react';
import { PublicNav } from './Landing.jsx';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';
import { StatusBadge, SlaBadge } from '../components/ui.jsx';
import { ProgressSteps } from '../components/Timeline.jsx';
import { fmtDateTime } from '../lib/format.js';
import { pathsFor } from '../lib/paths.js';

export default function TrackPage({ embedded = false }) {
  const { code: paramCode } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [code, setCode] = useState(paramCode || '');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const lookup = async (c) => {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await api.get(`/public/track/${encodeURIComponent(c.trim().toUpperCase())}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (paramCode) lookup(paramCode);
  }, [paramCode]);

  const submit = (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    navigate(`${embedded ? '/citizen/track' : '/track'}/${code.trim().toUpperCase()}`);
    if (code.trim().toUpperCase() === paramCode) lookup(code);
  };

  const c = result?.complaint;
  return (
    <div className={embedded ? '' : 'min-h-screen bg-slate-50'}>
      {!embedded && <PublicNav />}
      <div className={`mx-auto max-w-3xl ${embedded ? 'py-2' : 'px-4 py-12 sm:px-6'}`}>
        <h1 className="text-3xl font-extrabold text-navy-900">Track a complaint</h1>
        <p className="mt-1 text-slate-500">Enter a complaint ID to see its current status. Personal details stay private.</p>
        <form onSubmit={submit} className="mt-6 flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-10 font-mono uppercase" placeholder="NN-KSL-2026-0001" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Complaint ID" />
          </div>
          <button className="btn-primary" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Track'}</button>
        </form>
        {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}

        {c && (
          <div className="card mt-6 animate-slide-up overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
              <div>
                <p className="font-mono text-sm font-bold text-navy-700">{c.complaint_code}</p>
                <p className="mt-1 text-lg font-bold text-slate-800">{c.category_label}</p>
              </div>
              <div className="flex flex-wrap gap-2"><StatusBadge status={c.status} /><SlaBadge state={c.sla_state} /></div>
            </div>
            <div className="grid gap-6 p-5 md:grid-cols-[1fr_1.2fr]">
              <dl className="space-y-3 text-sm">
                <div className="flex gap-3"><MapPin className="h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Locality</dt><dd className="font-semibold">{c.locality}</dd></div></div>
                <div className="flex gap-3"><Tag className="h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Category</dt><dd className="font-semibold">{c.category_label}</dd></div></div>
                <div className="flex gap-3"><Building2 className="h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Assigned department</dt><dd className="font-semibold">{c.department_name || 'Not yet assigned'}</dd></div></div>
                <div className="flex gap-3"><Calendar className="h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Submitted</dt><dd className="font-semibold">{fmtDateTime(c.created_at)}</dd></div></div>
                <div className="flex gap-3"><Calendar className="h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Last updated</dt><dd className="font-semibold">{fmtDateTime(c.updated_at)}</dd></div></div>
              </dl>
              <ProgressSteps status={c.status} events={result.timeline} />
            </div>
            <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-sm">
              {user ? (
                <Link to={pathsFor(user.role).complaint(c.complaint_code)} className="font-semibold text-brand-600 hover:underline">Open full details (if you have access) →</Link>
              ) : (
                <span className="text-slate-500"><Link to="/login" className="font-semibold text-brand-600">Log in</Link> to see photos, notes and the full history of your own complaints.</span>
              )}
            </div>
          </div>
        )}
        <p className="mt-8 text-xs text-slate-400">Complaint IDs look like NN-KSL-2026-0001.</p>
      </div>
    </div>
  );
}
