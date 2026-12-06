import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ClipboardList, Hourglass, Wrench, CheckCircle2, AlertOctagon, AlertTriangle, UserPlus, Copy, Timer, Gauge, ArrowRight, Zap, RotateCcw, Star,
} from 'lucide-react';
import { WorkflowPipeline } from '../../components/Workflow.jsx';
import { api } from '../../lib/api.js';
import { useAuth, useLiveRefresh } from '../../context/AppContext.jsx';
import { PageHeader, StatCard, Spinner, ErrorBox, StatusBadge, PriorityBadge, EmptyState } from '../../components/ui.jsx';
import { ChartCard, CategoryBar, StatusDonut, TrendArea } from '../../components/Charts.jsx';
import { fmtHours, timeAgo } from '../../lib/format.js';

export default function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [a, setA] = useState(null);
  const [queues, setQueues] = useState(null);
  const [dups, setDups] = useState(0);
  const [error, setError] = useState(null);

  const load = () => {
    setError(null);
    Promise.all([
      api.get('/analytics'),
      api.get('/duplicates?status=pending'),
      api.get('/complaints?stage=awaiting_review&sort=oldest&limit=20'),
      api.get('/complaints?stage=awaiting_assignment&sort=oldest&limit=20'),
      api.get('/complaints?stage=reopened&sort=oldest&limit=20'),
    ])
      .then(([an, d, rv, as, ro]) => { setA(an); setDups(d.items.length); setQueues({ review: rv.items, assign: as.items, reopened: ro.items }); })
      .catch(setError);
  };
  useEffect(load, []);
  useLiveRefresh(load, (e) => e.type === 'complaint');

  if (error) return <ErrorBox error={error} onRetry={load} />;
  if (!a) return <Spinner label="Loading operations overview…" />;
  const s = a.summary;
  const attention = [
    { icon: CheckCircle2, tone: 'sky', title: `${s.verification} repairs awaiting verification`, text: 'Review staff evidence and the work summary.', cta: 'Verify repairs', to: '/admin/complaints?stage=verification', show: s.verification > 0 },
    { icon: AlertTriangle, tone: 'rose', title: `${s.overdue} overdue`, text: 'Open complaints past their target date.', cta: 'Review overdue', to: '/admin/complaints?overdue=1&sort=deadline', show: s.overdue > 0 },
    { icon: UserPlus, tone: 'amber', title: `${s.unassigned_open} awaiting assignment`, text: 'Submitted or under review, with no department yet.', cta: 'Assign now', to: '/admin/complaints?department=unassigned&status=Submitted,Under%20Review', show: s.unassigned_open > 0 },
    { icon: Copy, tone: 'violet', title: `${dups} possible duplicate${dups === 1 ? '' : 's'}`, text: 'System suggestions waiting for your decision.', cta: 'Review duplicates', to: '/admin/duplicates', show: dups > 0 },
    { icon: RotateCcw, tone: 'rose', title: `${s.reopened_open} reopened by citizens`, text: 'Citizen said the fix did not work. Back with the department.', cta: 'View reopened', to: '/admin/complaints?stage=reopened', show: s.reopened_open > 0 },
    { icon: Timer, tone: 'sky', title: `${s.due_soon} due soon`, text: 'Less than 25% of the SLA window remaining.', cta: 'View list', to: '/admin/complaints?sort=deadline&status=Assigned,In%20Progress', show: s.due_soon > 0 },
  ].filter((x) => x.show);
  const toneCls = { rose: 'bg-rose-50 text-rose-600', amber: 'bg-amber-50 text-amber-600', violet: 'bg-violet-50 text-violet-600', sky: 'bg-sky-50 text-sky-600' };

  return (
    <div className="space-y-6">
      <PageHeader title="Admin overview" subtitle={`Here's what's happening in Bengaluru today, ${user.name.split(' ')[0]}.`}
        actions={<Link to="/admin/analytics" className="btn-outline">Open analytics <ArrowRight className="h-4 w-4" /></Link>} />

      <WorkflowPipeline s={s} />

      <AdminQueues queues={queues} />

      {attention.length > 0 && (
        <div className="rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50/40 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <Zap className="h-5 w-5 text-orange-500" />
            <p className="font-bold text-navy-900">Needs attention</p>
            <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-bold text-white">{attention.length} item{attention.length === 1 ? '' : 's'}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {attention.map((x) => (
              <div key={x.title} className="flex flex-col rounded-xl border border-white bg-white/90 p-4 shadow-sm">
                <div className="flex items-center gap-2.5"><span className={`rounded-lg p-2 ${toneCls[x.tone]}`}><x.icon className="h-4 w-4" /></span><p className="font-bold text-slate-800">{x.title}</p></div>
                <p className="mt-2 flex-1 text-xs text-slate-500">{x.text}</p>
                <button onClick={() => navigate(x.to)} className="mt-3 w-fit text-sm font-bold text-orange-600 hover:underline">{x.cta} →</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <StatCard icon={ClipboardList} label="Total complaints" value={s.total} tone="navy" onClick={() => navigate('/admin/complaints')} />
        <StatCard icon={Hourglass} label="Pending" value={s.pending} hint="Submitted + under review" tone="violet" onClick={() => navigate('/admin/complaints?status=Submitted,Under%20Review')} />
        <StatCard icon={Wrench} label="In progress" value={s.in_progress} hint={`${s.assigned} more assigned`} tone="amber" onClick={() => navigate('/admin/complaints?status=In%20Progress')} />
        <StatCard icon={CheckCircle2} label="Resolved" value={s.resolved} hint={s.sla_compliance != null ? `${s.sla_compliance}% within SLA` : ''} tone="emerald" onClick={() => navigate('/admin/complaints?status=Resolved')} />
        <StatCard icon={AlertOctagon} label="Overdue" value={s.overdue} hint="Past target date" tone="rose" onClick={() => navigate('/admin/complaints?overdue=1&sort=deadline')} />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Timer} label="Avg. resolution time" value={fmtHours(s.avg_resolution_hours)} tone="brand" />
        <StatCard icon={Gauge} label="Avg. time to assign" value={fmtHours(s.avg_response_hours)} tone="sky" />
        <StatCard icon={CheckCircle2} label="On track (open)" value={s.on_track + s.due_soon} hint={`${s.due_soon} due soon`} tone="emerald" />
        <StatCard icon={Star} label="Citizen rating" value={s.avg_rating != null ? `${s.avg_rating} / 5` : '—'} hint={`${s.confirmed} confirmed fixes`} tone="amber" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Complaints by category" subtitle="Open vs resolved, from live data">
          <CategoryBar data={a.byCategory.map((c) => ({ ...c, other: c.total - c.open - c.resolved }))} />
        </ChartCard>
        <ChartCard title="Complaints by status">
          <StatusDonut data={a.byStatus} />
        </ChartCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <ChartCard title="Trend: last 30 days" subtitle="Submitted vs resolved per day">
          <TrendArea data={a.trend} />
        </ChartCard>
        <ChartCard title="Most overdue" subtitle="Open complaints past their target" action={<Link to="/admin/complaints?overdue=1&sort=deadline" className="text-xs font-semibold text-brand-600">View all</Link>}>
          {a.overdueList.length === 0 ? <EmptyState icon={CheckCircle2} title="Nothing overdue">Every open complaint is within its target date.</EmptyState> : (
            <ul className="divide-y divide-slate-100">
              {a.overdueList.slice(0, 6).map((o) => (
                <li key={o.complaint_code}>
                  <Link to={`/admin/complaints/${o.complaint_code}`} className="flex items-center gap-3 py-2.5 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">{o.title}</p>
                      <p className="text-xs text-slate-500"><span className="font-mono">{o.complaint_code}</span> · {o.department_name || 'Unassigned'}</p>
                    </div>
                    <PriorityBadge priority={o.priority} />
                    <span className="text-xs font-bold whitespace-nowrap text-rose-600">{fmtHours(o.hours_overdue)} late</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>
      </div>

    </div>
  );
}

/** A short work queue: the oldest items in one workflow stage, with one click into the case. */
function Queue({ title, hint, items, stage, empty, tone, action }) {
  return (
    <div className="card flex flex-col">
      <div className={`flex items-start justify-between gap-2 border-b border-slate-100 border-t-4 px-4 py-3 ${tone} rounded-t-2xl`}>
        <div>
          <h3 className="font-bold text-navy-900">{title} <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{items?.length ?? 0}</span></h3>
          <p className="text-xs text-slate-500">{hint}</p>
        </div>
        <Link to={`/admin/complaints?stage=${stage}&sort=oldest`} className="text-xs font-semibold whitespace-nowrap text-brand-600 hover:underline">Open queue</Link>
      </div>
      {!items ? <Spinner /> : items.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-slate-400">{empty}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.slice(0, 5).map((c) => (
            <li key={c.id}>
              <Link to={`/admin/complaints/${c.complaint_code}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">{c.title}</p>
                  <p className="truncate text-xs text-slate-500"><span className="font-mono">{c.complaint_code}</span> · {c.category_label} · {timeAgo(c.created_at)}</p>
                </div>
                <span className="shrink-0 rounded-lg bg-navy-900 px-2 py-1 text-[11px] font-bold text-white">{action}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AdminQueues({ queues }) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Queue title="Review inbox" hint="New complaints: verify and check duplicates" items={queues?.review} stage="awaiting_review" empty="Inbox clear. No new complaints." tone="border-t-violet-400" action="Review" />
      <Queue title="Ready to assign" hint="Verified: issue a work order to a department" items={queues?.assign} stage="awaiting_assignment" empty="Nothing waiting for assignment." tone="border-t-violet-500" action="Assign" />
      <Queue title="Reopened by citizens" hint="Citizen says not fixed: follow up with the department" items={queues?.reopened} stage="reopened" empty="No reopened complaints." tone="border-t-rose-500" action="Follow up" />
    </div>
  );
}
