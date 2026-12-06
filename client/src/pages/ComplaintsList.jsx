import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, X, Copy, ImageIcon, PlusCircle, Download } from 'lucide-react';
import { api, qs, attachmentUrl } from '../lib/api.js';
import { useAuth, useMeta, useLiveRefresh } from '../context/AppContext.jsx';
import { PageHeader, StatusBadge, PriorityBadge, SlaBadge, Spinner, EmptyState, ErrorBox } from '../components/ui.jsx';
import { fmtDate, deadlineText } from '../lib/format.js';
import { usePaths } from '../lib/paths.js';

const FILTER_KEYS = ['q', 'status', 'category', 'department', 'priority', 'from', 'to', 'overdue', 'sort', 'stage'];

export const STAGES = [
  ['awaiting_review', 'Awaiting admin review'],
  ['awaiting_assignment', 'Awaiting assignment'],
  ['with_department', 'With department'],
  ['reopened', 'Reopened by citizen'],
  ['awaiting_confirmation', 'Awaiting citizen confirmation'],
  ['closed', 'Closed'],
];

export function NowWith({ c }) {
  const w = c.now_with;
  if (!w) return null;
  const tone = { admin: 'text-violet-700', department: 'text-amber-700', citizen: 'text-sky-700' }[w.role] || 'text-slate-400';
  return (
    <span className="block min-w-0">
      <span className={`block truncate text-xs font-bold ${tone}`}>{w.label?.replace(' Department', '')}</span>
      <span className="block truncate text-[11px] text-slate-400">{w.task}</span>
    </span>
  );
}

export default function ComplaintsList() {
  const { user } = useAuth();
  const meta = useMeta();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [showFilters, setShowFilters] = useState(false);
  const [q, setQ] = useState(params.get('q') || '');
  const isCitizen = user.role === 'citizen';
  const isAdmin = user.role === 'admin';
  const paths = usePaths();

  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || ''])), [params]);
  const activeCount = FILTER_KEYS.filter((k) => k !== 'q' && k !== 'sort' && filters[k]).length;

  const setFilter = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: true });
  };

  useEffect(() => {
    const t = setTimeout(() => q !== (params.get('q') || '') && setFilter('q', q), 350);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    setData(null);
    setError(null);
    api.get(`/complaints${qs({ ...filters, limit: 300 })}`).then(setData).catch(setError);
  }, [filters]);
  // Live: silently refresh the list when any visible complaint changes.
  useLiveRefresh(() => api.get(`/complaints${qs({ ...filters, limit: 300 })}`).then(setData).catch(() => {}), (e) => e.type === 'complaint');

  const title = isCitizen ? 'My complaints' : isAdmin ? 'Complaint inbox' : 'All jobs';
  const subtitle = isCitizen
    ? 'Everything you have reported in Bengaluru, and whose turn it is.'
    : isAdmin ? 'Every complaint in Bengaluru. Filter by workflow stage to work through each queue.' : `Work orders assigned to ${user.department?.name || user.name}.`;

  const exportCsv = () => {
    if (!data?.items?.length) return;
    const cols = ['complaint_code', 'title', 'category_label', 'status', 'priority', 'department_name', 'location_text', 'created_at', 'sla_deadline', 'sla_state'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(','), ...data.items.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `namma-nagara-complaints-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} actions={
        <>
          {!isCitizen && <button className="btn-outline" onClick={exportCsv}><Download className="h-4 w-4" /> Export CSV</button>}
          {isCitizen && <Link to="/citizen/report" className="btn-brand"><PlusCircle className="h-4 w-4" /> New complaint</Link>}
        </>
      } />

      <div className="card mb-4 p-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-10" placeholder="Search by ID, title, location…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search complaints" />
          </div>
          <select className="input sm:w-56" value={filters.stage} onChange={(e) => setFilter('stage', e.target.value)} aria-label="Workflow stage">
            <option value="">All workflow stages</option>
            {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select className="input sm:w-40" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
            <option value="">All statuses</option>
            {meta?.statuses.map((s) => <option key={s}>{s}</option>)}
          </select>
          <button className="btn-outline" onClick={() => setShowFilters((s) => !s)}>
            <SlidersHorizontal className="h-4 w-4" /> Filters {activeCount > 0 && <span className="rounded-full bg-navy-900 px-1.5 text-[11px] text-white">{activeCount}</span>}
          </button>
        </div>
        {showFilters && (
          <div className="mt-3 grid animate-fade-in gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-6">
            <select className="input" value={filters.category} onChange={(e) => setFilter('category', e.target.value)} aria-label="Category">
              <option value="">All categories</option>
              {meta?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
            {isAdmin && (
              <select className="input" value={filters.department} onChange={(e) => setFilter('department', e.target.value)} aria-label="Department">
                <option value="">All departments</option>
                <option value="unassigned">Not yet assigned</option>
                {meta?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            )}
            {!isCitizen && (
              <select className="input" value={filters.priority} onChange={(e) => setFilter('priority', e.target.value)} aria-label="Priority">
                <option value="">All priorities</option>
                {meta?.priorities.map((p) => <option key={p}>{p}</option>)}
              </select>
            )}
            <input type="date" className="input" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} aria-label="From date" />
            <input type="date" className="input" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} aria-label="To date" />
            <div className="flex items-center gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-rose-600" checked={filters.overdue === '1'} onChange={(e) => setFilter('overdue', e.target.checked ? '1' : '')} /> Overdue only
              </label>
            </div>
            <select className="input" value={filters.sort} onChange={(e) => setFilter('sort', e.target.value)} aria-label="Sort">
              <option value="">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="deadline">SLA deadline</option>
              <option value="updated">Recently updated</option>
            </select>
            {activeCount > 0 && (
              <button className="btn-ghost justify-start" onClick={() => { setParams({}, { replace: true }); setQ(''); }}>
                <X className="h-4 w-4" /> Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      <ErrorBox error={error} />
      {!data && !error && <Spinner />}
      {data && data.items.length === 0 && (
        <div className="card"><EmptyState title="No complaints match">Try changing the filters or search terms.</EmptyState></div>
      )}
      {data && data.items.length > 0 && (
        <>
          <p className="mb-2 text-xs text-slate-500">{data.total} complaint{data.total === 1 ? '' : 's'}</p>
          {/* Desktop table */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full">
              <thead className="border-b border-slate-100 bg-slate-50/60">
                <tr>
                  <th className="table-th">Complaint</th>
                  <th className="table-th">Category</th>
                  <th className="table-th">Status</th>
                  {!isCitizen && <th className="table-th">Priority</th>}
                  <th className="table-th">Now with</th>
                  <th className="table-th">SLA</th>
                  <th className="table-th">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((c) => (
                  <tr key={c.id} className="group hover:bg-slate-50">
                    <td className="table-td max-w-sm">
                      <Link to={paths.complaint(c.complaint_code)} className="flex items-center gap-3">
                        {c.thumb_id ? (
                          <img src={attachmentUrl(c.thumb_id)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" loading="lazy" />
                        ) : (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-300"><ImageIcon className="h-4 w-4" /></span>
                        )}
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 font-mono text-xs font-bold text-navy-600">
                            {c.complaint_code}
                            {isAdmin && c.pending_duplicates > 0 && <span title="Possible duplicate pending review" className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1 text-[10px] text-amber-800"><Copy className="h-3 w-3" />dup?</span>}
                          </span>
                          <span className="block truncate font-semibold text-slate-800 group-hover:text-brand-700">{c.title}</span>
                          <span className="block truncate text-xs text-slate-500">{c.location_text}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="table-td whitespace-nowrap">{c.category_label}</td>
                    <td className="table-td"><StatusBadge status={c.status} /></td>
                    {!isCitizen && <td className="table-td"><PriorityBadge priority={c.priority} /></td>}
                    <td className="table-td max-w-[190px]"><NowWith c={c} />{c.reopen_count > 0 && ['Assigned', 'In Progress'].includes(c.status) && <span className="mt-0.5 inline-block rounded bg-rose-100 px-1.5 text-[10px] font-bold text-rose-700">Reopened</span>}</td>
                    <td className="table-td">
                      <SlaBadge state={c.sla_state} />
                      <span className="mt-0.5 block text-[11px] text-slate-400">{deadlineText(c.sla_deadline, c.sla_state)}</span>
                    </td>
                    <td className="table-td whitespace-nowrap text-xs">{fmtDate(c.created_at)}{!isCitizen && <span className="block text-slate-400">{c.citizen_name}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {data.items.map((c) => (
              <Link key={c.id} to={paths.complaint(c.complaint_code)} className="card block p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-mono text-xs font-bold text-navy-600">{c.complaint_code}</p>
                  <StatusBadge status={c.status} />
                </div>
                <p className="mt-1 font-semibold text-slate-800">{c.title}</p>
                <p className="mt-0.5 text-xs text-slate-500">{c.category_label} · {fmtDate(c.created_at)}</p>
                <div className="mt-1.5 rounded-lg bg-slate-50 px-2 py-1"><NowWith c={c} /></div>
                <div className="mt-2 flex flex-wrap gap-1.5">{!isCitizen && <PriorityBadge priority={c.priority} />}<SlaBadge state={c.sla_state} /></div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
