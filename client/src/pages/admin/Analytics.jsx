import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleMarker, Tooltip as LTooltip } from 'react-leaflet';
import { Flame, X, ClipboardList, AlertOctagon, CheckCircle2, Timer, Percent, MapPin } from 'lucide-react';
import { api, qs } from '../../lib/api.js';
import { useMeta, useLiveRefresh } from '../../context/AppContext.jsx';
import { PageHeader, Spinner, ErrorBox, StatCard } from '../../components/ui.jsx';
import { ChartCard, CategoryBar, StatusDonut, TrendArea, DepartmentBar, ResolvedPie } from '../../components/Charts.jsx';
import { BaseMap, HeatLayer } from '../../components/map/MapParts.jsx';
import { fmtHours } from '../../lib/format.js';

const GRADIENTS = {
  all: { 0.2: '#5ad6c5', 0.45: '#14a191', 0.7: '#f59e0b', 1: '#e11d48' },
  open: { 0.2: '#fde68a', 0.5: '#f59e0b', 0.8: '#ea580c', 1: '#b91c1c' },
};

export default function Analytics() {
  const meta = useMeta();
  const [f, setF] = useState({ from: '', to: '', category: '', department: '', status: '' });
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [heatMode, setHeatMode] = useState('open');

  useEffect(() => {
    setError(null);
    api.get(`/analytics${qs(f)}`).then(setData).catch(setError);
  }, [f]);
  useLiveRefresh(() => api.get(`/analytics${qs(f)}`).then(setData).catch(() => {}), (e) => e.type === 'complaint');

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const active = Object.values(f).some(Boolean);

  const heatPoints = useMemo(() => {
    if (!data) return [];
    return data.heatPoints.filter((p) => heatMode === 'all' || p.open).map((p) => [p.lat, p.lng, heatMode === 'open' ? 1 : p.open ? 1 : 0.6]);
  }, [data, heatMode]);

  const s = data?.summary;
  return (
    <div className="space-y-6">
      <PageHeader title="Analytics & civic heatmap" subtitle="Live analytics for Bengaluru, computed from the complaint database." />

      <div className="card grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-6">
        <div><label className="mb-1 block text-xs font-semibold text-slate-500">From</label><input type="date" className="input" value={f.from} onChange={set('from')} /></div>
        <div><label className="mb-1 block text-xs font-semibold text-slate-500">To</label><input type="date" className="input" value={f.to} onChange={set('to')} /></div>
        <div><label className="mb-1 block text-xs font-semibold text-slate-500">Category</label>
          <select className="input" value={f.category} onChange={set('category')}><option value="">All</option>{meta?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></div>
        <div><label className="mb-1 block text-xs font-semibold text-slate-500">Department</label>
          <select className="input" value={f.department} onChange={set('department')}><option value="">All</option><option value="unassigned">Not yet assigned</option>{meta?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        <div><label className="mb-1 block text-xs font-semibold text-slate-500">Status</label>
          <select className="input" value={f.status} onChange={set('status')}><option value="">All</option>{meta?.statuses.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="flex items-end">{active && <button className="btn-ghost w-full" onClick={() => setF({ from: '', to: '', category: '', department: '', status: '' })}><X className="h-4 w-4" /> Reset</button>}</div>
      </div>

      <ErrorBox error={error} />
      {!data ? <Spinner label="Crunching the numbers…" /> : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            <StatCard icon={ClipboardList} label="Complaints" value={s.total} hint={`${s.open} open`} tone="navy" />
            <StatCard icon={CheckCircle2} label="Resolved" value={s.resolved} hint={`${s.resolved_on_time} on time · ${s.resolved_late} late`} tone="emerald" />
            <StatCard icon={AlertOctagon} label="Overdue (open)" value={s.overdue} hint={`${s.on_track + s.due_soon} on time`} tone="rose" />
            <StatCard icon={Timer} label="Avg. resolution" value={fmtHours(s.avg_resolution_hours)} tone="brand" />
            <StatCard icon={Percent} label="SLA compliance" value={s.sla_compliance != null ? `${s.sla_compliance}%` : '—'} hint="Resolved within target" tone="sky" />
          </div>

          {/* Heatmap */}
          <div className="card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-slate-100 p-5 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="flex items-center gap-2 font-bold text-navy-900"><Flame className="h-5 w-5 text-orange-500" /> Bengaluru civic heatmap</h3>
                <p className="text-xs text-slate-500">Built from complaint coordinates in the database. Seeded data uses approximate, clearly labelled sample spots. Category and status filters above apply.</p>
              </div>
              <div className="flex rounded-xl border border-slate-200 p-1 text-sm font-semibold">
                {[['open', 'Unresolved only'], ['all', 'All volume']].map(([k, l]) => (
                  <button key={k} onClick={() => setHeatMode(k)} className={`rounded-lg px-3 py-1.5 whitespace-nowrap ${heatMode === k ? 'bg-navy-900 text-white' : 'text-slate-600'}`}>{l}</button>
                ))}
              </div>
            </div>
            <div className="grid lg:grid-cols-[1fr_320px]">
              <div className="p-3">
                <BaseMap center={meta?.locality.center} radius={meta?.locality.radiusMeters} height={460}>
                  <HeatLayer points={heatPoints} gradient={GRADIENTS[heatMode]} />
                  {data.hotspots.map((h, i) => (
                    <CircleMarker key={i} center={[h.lat, h.lng]} radius={8 + Math.min(h.total, 12)} pathOptions={{ color: '#0b2545', weight: 1.5, fillOpacity: 0, dashArray: '3 3' }}>
                      <LTooltip>
                        <div className="text-xs"><strong>Hotspot #{i + 1}</strong><br />{h.total} complaints · {h.open} unresolved<br />Top issue: {h.top_category_label}</div>
                      </LTooltip>
                    </CircleMarker>
                  ))}
                </BaseMap>
                <div className="mt-2 flex items-center gap-2 px-1 text-xs text-slate-500">
                  <span>Low</span>
                  <span className="h-2 w-40 rounded-full" style={{ background: `linear-gradient(90deg, ${Object.values(GRADIENTS[heatMode]).join(',')})` }} />
                  <span>High {heatMode === 'open' ? 'unresolved' : 'complaint'} density</span>
                </div>
              </div>
              <div className="border-t border-slate-100 p-5 lg:border-t-0 lg:border-l">
                <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">Hotspots needing attention</p>
                {data.hotspots.length === 0 && <p className="mt-3 text-sm text-slate-500">No located complaints for these filters.</p>}
                <ol className="mt-3 space-y-3">
                  {data.hotspots.slice(0, 6).map((h, i) => (
                    <li key={i} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-navy-900">#{i + 1} · {h.top_category_label}</p>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${h.open ? 'bg-orange-100 text-orange-700' : 'bg-emerald-100 text-emerald-700'}`}>{h.open} open</span>
                      </div>
                      <p className="mt-1 flex items-start gap-1 text-xs text-slate-500"><MapPin className="mt-0.5 h-3 w-3 shrink-0" />{h.sample_location}</p>
                      <p className="mt-1 text-xs text-slate-500">{h.total} total · {h.overdue} overdue</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {h.codes.slice(0, 3).map((c) => <Link key={c} to={`/admin/complaints/${c}`} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-navy-700 hover:bg-navy-100">{c}</Link>)}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <ChartCard title="Complaints by category"><CategoryBar data={data.byCategory.map((c) => ({ ...c, other: c.total - c.open - c.resolved }))} /></ChartCard>
            <ChartCard title="Complaints by status"><StatusDonut data={data.byStatus} /></ChartCard>
          </div>
          <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
            <ChartCard title="Complaints by department" subtitle="Sample departments"><DepartmentBar data={data.byDepartment.filter((d) => d.id)} /></ChartCard>
            <ChartCard title="Resolved vs unresolved"><ResolvedPie resolved={s.resolved} unresolved={s.open} /></ChartCard>
          </div>
          <ChartCard title="Complaint trend" subtitle={f.from || f.to ? 'Selected date range' : 'Last 30 days'}><TrendArea data={data.trend} height={280} /></ChartCard>

          <div className="card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <h3 className="font-bold text-navy-900">Department-wise resolution performance</h3>
              <p className="text-xs text-slate-500">Target dates are configurable sample values, not official service guarantees.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50/60"><tr>{['Department', 'Total', 'Open', 'In progress', 'Resolved', 'Overdue', 'Avg. resolution', 'On-time rate'].map((h) => <th key={h} className="table-th">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.byDepartment.map((d) => (
                    <tr key={d.code}>
                      <td className="table-td font-semibold">{d.name}</td>
                      <td className="table-td tabular-nums">{d.total}</td>
                      <td className="table-td tabular-nums">{d.open}</td>
                      <td className="table-td tabular-nums">{d.in_progress}</td>
                      <td className="table-td tabular-nums">{d.resolved}</td>
                      <td className={`table-td tabular-nums ${d.overdue ? 'font-bold text-rose-600' : ''}`}>{d.overdue}</td>
                      <td className="table-td">{fmtHours(d.avg_resolution_hours)}</td>
                      <td className="table-td">
                        {d.on_time_rate == null ? '—' : (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${d.on_time_rate}%` }} /></div>
                            <span className="text-xs font-semibold">{d.on_time_rate}%</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
