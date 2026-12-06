import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Clock, AlertOctagon, CheckCircle2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useMeta } from '../../context/AppContext.jsx';
import { PageHeader, Spinner, ErrorBox } from '../../components/ui.jsx';
import { fmtHours } from '../../lib/format.js';

export default function Departments() {
  const meta = useMeta();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { api.get('/analytics').then(setData).catch(setError); }, []);

  if (error) return <ErrorBox error={error} />;
  if (!data || !meta) return <Spinner />;
  return (
    <div className="space-y-6">
      <PageHeader title="Departments" subtitle="Departments handling complaints, with live performance. (Sample departments, not real government bodies.)" />
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {data.byDepartment.filter((d) => d.id).map((d) => {
          const md = meta.departments.find((x) => x.id === d.id);
          const cats = meta.categories.filter((c) => c.departmentId === d.id);
          return (
            <div key={d.id} className="card flex flex-col p-5">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-navy-50 p-2.5 text-navy-700"><Building2 className="h-5 w-5" /></div>
                <div className="min-w-0">
                  <p className="font-bold text-navy-900">{d.name}</p>
                  <p className="text-xs text-slate-500">{md?.description}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {cats.map((c) => <span key={c.key} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{c.label} · {fmtHours(c.slaHours)} SLA</span>)}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-amber-50 p-2"><p className="text-lg font-bold text-amber-700">{d.open}</p><p className="text-[11px] text-amber-700">Open</p></div>
                <div className="rounded-xl bg-emerald-50 p-2"><p className="text-lg font-bold text-emerald-700">{d.resolved}</p><p className="text-[11px] text-emerald-700">Resolved</p></div>
                <div className="rounded-xl bg-rose-50 p-2"><p className="text-lg font-bold text-rose-700">{d.overdue}</p><p className="text-[11px] text-rose-700">Overdue</p></div>
              </div>
              <div className="mt-4 space-y-1.5 text-sm text-slate-600">
                <p className="flex items-center gap-2"><Clock className="h-4 w-4 text-slate-400" /> Avg. resolution: <strong>{fmtHours(d.avg_resolution_hours)}</strong></p>
                <p className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-slate-400" /> On-time rate: <strong>{d.on_time_rate != null ? `${d.on_time_rate}%` : '—'}</strong></p>
                <p className="flex items-center gap-2"><AlertOctagon className="h-4 w-4 text-slate-400" /> In progress: <strong>{d.in_progress}</strong></p>
              </div>
              <Link to={`/admin/complaints?department=${d.id}`} className="btn-outline mt-5">View complaints</Link>
            </div>
          );
        })}
      </div>
      <div className="card p-5 text-sm text-slate-600">
        <p className="font-bold text-navy-900">Routing & target-date configuration</p>
        <p className="mt-1">Category → department routing and SLA hours live in <code className="rounded bg-slate-100 px-1">server/src/config.js</code>. Priority multiplies the SLA: {Object.entries(meta.prioritySlaFactor).map(([k, v]) => `${k} ×${v}`).join(', ')}. Admins can override the suggested department on every complaint.</p>
      </div>
    </div>
  );
}
