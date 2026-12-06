// Department workspace home: a job board that follows the official workflow.
//   New work orders → In progress → Reopened by citizen → Awaiting citizen confirmation → Closed
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Inbox, Wrench, CheckCircle2, AlertOctagon, Timer, Star, Navigation, ClipboardList, MapPin, Loader2, Play, Clock, RotateCcw, UserCheck, ArrowRight,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLiveRefresh, useToast } from '../../context/AppContext.jsx';
import { Spinner, ErrorBox, PriorityBadge, SlaBadge } from '../../components/ui.jsx';
import { directionsUrl } from '../ComplaintDetail.jsx';
import { fmtHours, deadlineText, timeAgo } from '../../lib/format.js';

const COLUMNS = [
  { key: 'new', title: 'New work orders', hint: 'Read instructions, then start', icon: Inbox, tone: 'border-sky-400', badge: 'bg-sky-100 text-sky-800' },
  { key: 'progress', title: 'In progress', hint: 'Fix it and upload proof', icon: Wrench, tone: 'border-amber-400', badge: 'bg-amber-100 text-amber-800' },
  { key: 'reopened', title: 'Reopened by citizen', hint: 'Citizen says not fixed', icon: RotateCcw, tone: 'border-rose-500', badge: 'bg-rose-100 text-rose-800' },
  { key: 'confirm', title: 'Awaiting citizen', hint: 'Resolved, citizen to confirm', icon: UserCheck, tone: 'border-violet-400', badge: 'bg-violet-100 text-violet-800' },
  { key: 'done', title: 'Closed', hint: 'Confirmed by citizen', icon: CheckCircle2, tone: 'border-emerald-500', badge: 'bg-emerald-100 text-emerald-800' },
];

const columnOf = (c) => {
  if (c.status === 'Assigned') return c.reopen_count > 0 ? 'reopened' : 'new';
  if (c.status === 'In Progress') return c.reopen_count > 0 ? 'reopened' : 'progress';
  if (c.status === 'Resolved') return c.feedback_at ? 'done' : 'confirm';
  return null;
};

function JobCard({ c, col, onStart, starting }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <Link to={`/department/jobs/${c.complaint_code}`} className="min-w-0">
          <p className="font-mono text-[11px] font-bold text-slate-500">{c.work_order_no || c.complaint_code}</p>
          <p className="line-clamp-2 text-sm font-bold text-slate-800 hover:text-amber-700">{c.title}</p>
        </Link>
        {col !== 'done' && col !== 'confirm' && <PriorityBadge priority={c.priority} />}
      </div>
      <p className="mt-1 flex items-start gap-1 text-xs text-slate-500"><MapPin className="mt-0.5 h-3 w-3 shrink-0" /><span className="line-clamp-1">{c.location_text}</span></p>
      {(col === 'new' || col === 'reopened') && c.instructions && (
        <p className="mt-2 line-clamp-3 rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-700"><ClipboardList className="mr-1 inline h-3 w-3 text-slate-400" />{c.instructions}</p>
      )}
      {col === 'done' && c.feedback_rating && (
        <p className="mt-1.5 flex items-center gap-0.5">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={`h-3.5 w-3.5 ${n <= c.feedback_rating ? 'fill-amber-400 text-amber-400' : 'text-slate-200'}`} />)}</p>
      )}
      {col !== 'done' && col !== 'confirm' && (
        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500"><Clock className="h-3 w-3" /> {deadlineText(c.sla_deadline, c.sla_state)}{c.sla_state === 'overdue' && <span className="ml-1"><SlaBadge state="overdue" /></span>}</p>
      )}
      {col === 'confirm' && <p className="mt-1.5 text-[11px] text-slate-500">Resolved {timeAgo(c.resolved_at)}. Waiting for the citizen.</p>}
      {col !== 'done' && col !== 'confirm' && (
        <div className="mt-2.5 flex gap-1.5">
          {c.latitude != null && (
            <a href={directionsUrl(c.latitude, c.longitude)} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm flex-1 px-2" title="Directions">
              <Navigation className="h-3.5 w-3.5" /> Go
            </a>
          )}
          {c.status === 'Assigned' ? (
            <button className="btn btn-sm flex-1 bg-amber-500 px-2 text-slate-900 hover:bg-amber-400" disabled={starting} onClick={() => onStart(c)}>
              {starting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Start
            </button>
          ) : (
            <Link to={`/department/jobs/${c.complaint_code}`} className="btn-primary btn-sm flex-1 px-2"><CheckCircle2 className="h-3.5 w-3.5" /> {c.raw_status === 'completion_requested' ? 'Awaiting verification' : 'Open task'}</Link>
          )}
        </div>
      )}
    </div>
  );
}

export default function JobBoard() {
  const { user } = useAuth();
  const toast = useToast();
  const [a, setA] = useState(null);
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(null);

  const load = () => {
    setError(null);
    Promise.all([api.get('/analytics'), api.get('/complaints?status=Assigned,In%20Progress,Resolved&sort=deadline&limit=300')])
      .then(([an, q]) => { setA(an); setJobs(q.items); })
      .catch(setError);
  };
  useEffect(load, []);
  useLiveRefresh(load, (e) => e.type === 'complaint');

  const start = async (c) => {
    setStarting(c.complaint_code);
    try {
      await api.post(`/complaints/${c.complaint_code}/status`, { status: 'In Progress', version: c.version, note: 'Team is on the way / work started.' });
      toast(`Work started on ${c.work_order_no || c.complaint_code}. Citizen and admin notified.`);
      load();
    } catch (err) { toast(err.message, 'error'); }
    finally { setStarting(null); }
  };

  if (error) return <ErrorBox error={error} onRetry={load} />;
  if (!a || !jobs) return <Spinner label="Loading your job board…" />;
  const s = a.summary;
  const cols = Object.fromEntries(COLUMNS.map((c) => [c.key, []]));
  jobs.forEach((j) => { const k = columnOf(j); if (k) cols[k].push(j); });
  cols.done = cols.done.sort((x, y) => (y.feedback_at || '').localeCompare(x.feedback_at || '')).slice(0, 8);

  const kpis = user.cloud ? [
    [Inbox, 'Assigned to me', jobs.filter(c => ['Assigned','In Progress'].includes(c.status)).length],
    [AlertOctagon, 'Urgent', jobs.filter(c => c.priority==='Critical' && ['Assigned','In Progress'].includes(c.status)).length],
    [Timer, 'Due in 48 hours', jobs.filter(c => ['Assigned','In Progress'].includes(c.status) && Date.parse(c.sla_deadline)>=Date.now() && Date.parse(c.sla_deadline)<=Date.now()+48*3600000).length],
    [Wrench, 'Working', jobs.filter(c => c.raw_status==='in_progress').length],
    [Clock, 'In review', jobs.filter(c => c.raw_status==='completion_requested').length],
    [CheckCircle2, 'Verified', s.resolved],
  ] : [
    [Inbox, 'New', cols.new.length, 'text-sky-700'],
    [Wrench, 'In progress', cols.progress.length, 'text-amber-700'],
    [RotateCcw, 'Reopened', cols.reopened.length, 'text-rose-700'],
    [AlertOctagon, 'Overdue', s.overdue, 'text-rose-700'],
    [Timer, 'Avg. fix time', fmtHours(s.avg_resolution_hours), 'text-slate-800'],
    [Star, 'Citizen rating', s.avg_rating != null ? `${s.avg_rating}/5` : '—', 'text-amber-600'],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Job board</h1>
          <p className="text-sm text-slate-500">{user.cloud ? "Your assigned work orders. Updates refresh automatically." : "Work orders issued to your department by the administrator."}</p>
        </div>
        <Link to="/department/jobs" className="btn-outline">Search all jobs <ArrowRight className="h-4 w-4" /></Link>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-900 p-3 text-white sm:grid-cols-6">
        {kpis.map(([Icon, label, value]) => (
          <div key={label} className="rounded-xl bg-white/5 px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400"><Icon className="h-3.5 w-3.5" />{label}</p>
            <p className="mt-0.5 text-xl font-extrabold tabular-nums">{value ?? 0}</p>
          </div>
        ))}
      </div>

      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="grid min-w-[1100px] grid-cols-5 gap-3">
          {COLUMNS.map((col) => (
            <section key={col.key} className={`flex flex-col rounded-2xl border-t-4 bg-stone-200/60 p-2.5 ${col.tone}`}>
              <header className="mb-2 px-1">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-slate-800"><col.icon className="h-4 w-4" />{col.title}</p>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${col.badge}`}>{cols[col.key].length}</span>
                </div>
                <p className="text-[11px] text-slate-500">{col.hint}</p>
              </header>
              <div className="flex-1 space-y-2">
                {cols[col.key].length === 0 && <p className="rounded-xl border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-400">Nothing here</p>}
                {cols[col.key].map((c) => <JobCard key={c.id} c={c} col={col.key} onStart={start} starting={starting === c.complaint_code} />)}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
