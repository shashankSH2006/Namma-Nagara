import { Link } from 'react-router-dom';
import { ChevronRight, Inbox, ClipboardCheck, HardHat, UserCheck, CheckCircle2, RotateCcw } from 'lucide-react';

/** The official pipeline: every stage, who owns it, and how many complaints sit there right now. */
export function WorkflowPipeline({ s, base = '/admin/complaints' }) {
  const stages = [
    { key: 'awaiting_review', label: 'New / to review', owner: 'Administrator', n: s.awaiting_review, icon: Inbox, tone: 'violet' },
    { key: 'awaiting_assignment', label: 'To assign', owner: 'Administrator', n: s.awaiting_assignment, icon: ClipboardCheck, tone: 'violet' },
    { key: 'with_department', label: 'With departments', owner: 'Departments', n: s.with_department, icon: HardHat, tone: 'amber', extra: s.reopened_open ? `${s.reopened_open} reopened` : null },
    { key: 'awaiting_confirmation', label: 'Citizen to confirm', owner: 'Citizen', n: s.awaiting_confirmation, icon: UserCheck, tone: 'sky' },
    { key: 'closed', label: 'Closed', owner: s.avg_rating ? `Avg. rating ${s.avg_rating}/5` : 'Completed', n: (s.confirmed || 0) + (s.rejected || 0), icon: CheckCircle2, tone: 'emerald' },
  ];
  const tones = {
    violet: 'bg-violet-50 text-violet-700 ring-violet-200',
    amber: 'bg-amber-50 text-amber-700 ring-amber-200',
    sky: 'bg-sky-50 text-sky-700 ring-sky-200',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  };
  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="font-bold text-navy-900">Complaint pipeline</p>
        <p className="hidden text-xs text-slate-500 sm:block">Citizen → Administrator → Department → Citizen confirmation</p>
      </div>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
        {stages.map((st, i) => (
          <div key={st.key} className="flex flex-1 items-center gap-2">
            <Link to={`${base}?stage=${st.key}`} className={`flex flex-1 items-center gap-3 rounded-xl p-3 ring-1 transition hover:-translate-y-0.5 hover:shadow-sm ${tones[st.tone]}`}>
              <st.icon className="h-5 w-5 shrink-0" />
              <div className="min-w-0">
                <p className="text-2xl leading-none font-extrabold tabular-nums">{st.n ?? 0}</p>
                <p className="mt-1 truncate text-xs font-bold">{st.label}</p>
                <p className="truncate text-[11px] opacity-75">{st.owner}</p>
                {st.extra && <p className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-rose-600"><RotateCcw className="h-3 w-3" />{st.extra}</p>}
              </div>
            </Link>
            {i < stages.length - 1 && <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-300 lg:block" />}
          </div>
        ))}
      </div>
    </div>
  );
}
