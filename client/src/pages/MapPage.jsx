import { useEffect, useMemo, useState } from 'react';
import { api, qs } from '../lib/api.js';
import { useAuth, useMeta, useLiveRefresh } from '../context/AppContext.jsx';
import { PageHeader, ErrorBox, Spinner } from '../components/ui.jsx';
import { BaseMap, ComplaintMarkers, statusColor } from '../components/map/MapParts.jsx';

export default function MapPage() {
  const { user } = useAuth();
  const meta = useMeta();
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [scope, setScope] = useState('all');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setError(null);
    api.get(`/map${qs({ category, status, scope: user.role === 'citizen' ? scope : undefined })}`).then(setData).catch(setError);
  }, [category, status, scope, user.role]);
  useLiveRefresh(() => api.get(`/map${qs({ category, status, scope: user.role === 'citizen' ? scope : undefined })}`).then(setData).catch(() => {}),
    (e) => e.type === 'complaint' || e.type === 'public');

  const counts = useMemo(() => {
    const m = {};
    data?.items.forEach((i) => (m[i.status] = (m[i.status] || 0) + 1));
    return m;
  }, [data]);

  const subtitle = user.role === 'citizen'
    ? 'Issues reported around Bengaluru. Your own complaints have a dark outline.'
    : user.role === 'department' ? `Complaints assigned to ${user.department?.name || user.name}.` : 'Every complaint with a map location in Bengaluru.';

  const statuses = (meta?.statuses || []).filter((s) => user.role !== 'citizen' || s !== 'Rejected');

  return (
    <div>
      <PageHeader title="Locality map" subtitle={subtitle} />
      <div className="card mb-4 grid gap-3 p-3 sm:grid-cols-2 md:flex md:flex-row md:items-center">
        <select className="input md:w-56" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category filter">
          <option value="">All categories</option>
          {meta?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <select className="input md:w-48" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter">
          <option value="">All statuses</option>
          {statuses.map((s) => <option key={s}>{s}</option>)}
        </select>
        {user.role === 'citizen' && (
          <div className="flex rounded-xl border border-slate-200 p-1 text-sm font-semibold">
            {[['all', 'All issues'], ['mine', 'Only mine']].map(([k, l]) => (
              <button key={k} onClick={() => setScope(k)} className={`rounded-lg px-3 py-1.5 ${scope === k ? 'bg-navy-900 text-white' : 'text-slate-600'}`}>{l}</button>
            ))}
          </div>
        )}
        <p className="text-sm text-slate-500 md:ml-auto">{data ? `${data.items.length} complaints on map` : ''}</p>
      </div>
      <ErrorBox error={error} />
      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <div className="relative">
          {!meta ? <Spinner /> : (
            <BaseMap center={meta.locality.center}  height={null} className="h-[60vh] min-h-[360px] lg:h-[calc(100vh-240px)] lg:min-h-[480px]">
              {data && <ComplaintMarkers items={data.items} catLabel={meta.catLabel} />}
            </BaseMap>
          )}
        </div>
        <aside className="card h-fit space-y-4 p-4">
          <div>
            <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">Legend</p>
            <div className="mt-3 space-y-2">
              {statuses.map((s) => (
                <div key={s} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: statusColor(s) }} />{s}</span>
                  <span className="font-semibold text-slate-700 tabular-nums">{counts[s] || 0}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="border-t border-slate-100 pt-3 text-xs text-slate-500">
            <p className="mt-2">Click a dot for details. Sample complaints use approximate locations.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
