import { Check, X, Circle } from 'lucide-react';
import { fmtDateTime } from '../lib/format.js';

const FLOW = ['Submitted', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Confirmed'];
const DESCRIPTIONS = {
  Submitted: 'Complaint registered with a unique ID',
  'Under Review': 'Verified by the administrator',
  Assigned: 'Work order issued to the department',
  'In Progress': 'Department team working on site',
  Resolved: 'Department reports the issue fixed',
  Confirmed: 'Citizen confirms the fix: closed',
  Rejected: 'Closed without action',
};
const OWNERS = {
  Submitted: 'Citizen',
  'Under Review': 'Administrator',
  Assigned: 'Administrator',
  'In Progress': 'Department',
  Resolved: 'Department',
  Confirmed: 'Citizen',
  Rejected: 'Administrator',
};

/**
 * Official workflow tracker. `events` = [{to_status, created_at}] in chronological order.
 * `confirmedAt` = when the citizen confirmed the fix (complaint.feedback_at).
 */
export function ProgressSteps({ status, events, confirmedAt, departmentName }) {
  const reachedAt = {};
  events.forEach((e) => {
    if (e.to_status) reachedAt[e.to_status] = e.created_at; // keep latest time each status was reached
  });
  if (confirmedAt) reachedAt.Confirmed = confirmedAt;
  const rejected = status === 'Rejected';
  const effective = status === 'Resolved' && confirmedAt ? 'Confirmed' : status;
  const currentIdx = FLOW.indexOf(effective);
  const steps = rejected
    ? [...FLOW.filter((s) => reachedAt[s]), 'Rejected']
    : FLOW;
  status = effective;

  return (
    <ol className="relative">
      {steps.map((s, i) => {
        const idx = FLOW.indexOf(s);
        const done = rejected ? true : idx <= currentIdx;
        const current = s === status;
        const isReject = s === 'Rejected';
        return (
          <li key={s} className="relative flex gap-4 pb-6 last:pb-0">
            {i < steps.length - 1 && (
              <span className={`absolute top-8 left-[15px] h-[calc(100%-28px)] w-0.5 ${done && (rejected || idx < currentIdx) ? 'bg-brand-400' : 'bg-slate-200'}`} />
            )}
            <span
              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 ${
                isReject ? 'border-rose-500 bg-rose-500 text-white'
                  : done ? 'border-brand-500 bg-brand-500 text-white'
                  : 'border-slate-200 bg-white text-slate-300'
              } ${current && !isReject && status !== 'Resolved' ? 'ring-4 ring-brand-500/20' : ''}`}
            >
              {isReject ? <X className="h-4 w-4" /> : done ? <Check className="h-4 w-4" /> : <Circle className="h-2.5 w-2.5 fill-current" />}
            </span>
            <div className="pt-1">
              <p className={`text-sm font-bold ${done ? 'text-slate-800' : 'text-slate-400'}`}>
                {s} {current && <span className="ml-1 rounded-full bg-navy-50 px-2 py-0.5 text-[11px] font-semibold text-navy-600">{s === 'Confirmed' || s === 'Rejected' ? 'Closed' : 'Current'}</span>}
              </p>
              <p className={`text-[11px] font-semibold tracking-wide uppercase ${done ? 'text-navy-500' : 'text-slate-300'}`}>
                {s === 'In Progress' || s === 'Resolved' ? departmentName?.replace(' Department', '') || OWNERS[s] : OWNERS[s]}
              </p>
              <p className="text-xs text-slate-500">{DESCRIPTIONS[s]}</p>
              {reachedAt[s] && done && <p className="mt-0.5 text-xs font-medium text-slate-400">{fmtDateTime(reachedAt[s])}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Detailed audit log of every status change and note. */
export function HistoryLog({ history }) {
  return (
    <ul className="space-y-4">
      {[...history].reverse().map((h) => (
        <li key={h.id} className="flex gap-3">
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-navy-400" />
          <div className="min-w-0">
            <p className="text-sm text-slate-700">
              {h.from_status && h.from_status !== h.to_status ? (
                <><span className="font-semibold">{h.from_status}</span> → <span className="font-semibold">{h.to_status}</span></>
              ) : h.from_status === h.to_status ? (
                <span className="font-semibold">Update</span>
              ) : (
                <span className="font-semibold">{h.to_status}</span>
              )}
              {h.changed_by_name && <span className="text-slate-500"> · {h.changed_by_name}</span>}
            </p>
            {h.note && <p className="mt-0.5 text-sm text-slate-500">{h.note}</p>}
            <p className="mt-0.5 text-xs text-slate-400">{fmtDateTime(h.created_at)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
