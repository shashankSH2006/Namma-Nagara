export const STATUS_STYLES = {
  Submitted: { badge: 'bg-slate-100 text-slate-700 border-slate-200', dot: '#64748b', label: 'Submitted' },
  'Under Review': { badge: 'bg-violet-50 text-violet-700 border-violet-200', dot: '#7c3aed', label: 'Under Review' },
  Assigned: { badge: 'bg-sky-50 text-sky-700 border-sky-200', dot: '#0284c7', label: 'Assigned' },
  'In Progress': { badge: 'bg-amber-50 text-amber-700 border-amber-200', dot: '#d97706', label: 'In Progress' },
  Resolved: { badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: '#059669', label: 'Resolved' },
  Rejected: { badge: 'bg-rose-50 text-rose-700 border-rose-200', dot: '#e11d48', label: 'Rejected' },
};

export const PRIORITY_STYLES = {
  Low: 'bg-slate-50 text-slate-600 border-slate-200',
  Medium: 'bg-sky-50 text-sky-700 border-sky-200',
  High: 'bg-orange-50 text-orange-700 border-orange-200',
  Critical: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const SLA_STYLES = {
  overdue: { cls: 'bg-rose-50 text-rose-700 border-rose-200', label: 'Overdue' },
  due_soon: { cls: 'bg-amber-50 text-amber-700 border-amber-200', label: 'Due soon' },
  on_track: { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: 'On track' },
  met: { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: 'Resolved on time' },
  breached: { cls: 'bg-orange-50 text-orange-700 border-orange-200', label: 'Resolved late' },
  closed: { cls: 'bg-slate-50 text-slate-500 border-slate-200', label: 'Closed' },
};

// Categorical palette for charts (one hue per category, stable order).
export const CATEGORY_COLORS = {
  roads: '#2f5690',
  garbage: '#14a191',
  streetlights: '#e0a100',
  water: '#0ea5e9',
  drainage: '#7c5cd6',
  infrastructure: '#e4572e',
  other: '#94a3b8',
};

export const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
export const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return fmtDate(iso);
}

export function fmtHours(h) {
  if (h == null) return '—';
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${Math.round(h * 10) / 10} h`;
  return `${Math.round((h / 24) * 10) / 10} days`;
}

export function deadlineText(iso, state) {
  if (!iso) return '';
  const diffH = (new Date(iso).getTime() - Date.now()) / 3600000;
  if (state === 'met' || state === 'breached' || state === 'closed') return `Target was ${fmtDateTime(iso)}`;
  if (diffH < 0) return `${fmtHours(-diffH)} overdue`;
  return `${fmtHours(diffH)} left`;
}
