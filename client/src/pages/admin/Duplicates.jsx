import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Loader2, MapPin, CheckCircle2, Info } from 'lucide-react';
import { api, qs } from '../../lib/api.js';
import { useMeta, useToast, useLiveRefresh } from '../../context/AppContext.jsx';
import { PageHeader, Spinner, ErrorBox, EmptyState, StatusBadge } from '../../components/ui.jsx';
import { timeAgo, fmtDateTime } from '../../lib/format.js';

function Side({ label, code, title, description, category, status, location, created, meta }) {
  return (
    <div className="min-w-0 flex-1 rounded-xl border border-slate-200 p-4">
      <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">{label}</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <Link to={`/admin/complaints/${code}`} className="font-mono text-sm font-bold text-navy-700 hover:underline">{code}</Link>
        <StatusBadge status={status} />
      </div>
      <p className="mt-1 font-semibold text-slate-800">{title}</p>
      <p className="mt-1 line-clamp-3 text-sm text-slate-500">{description}</p>
      <p className="mt-2 text-xs text-slate-500">{meta?.catLabel(category)} · {timeAgo(created)}</p>
      <p className="mt-0.5 flex items-start gap-1 text-xs text-slate-400"><MapPin className="mt-0.5 h-3 w-3 shrink-0" />{location}</p>
    </div>
  );
}

export default function Duplicates() {
  const meta = useMeta();
  const toast = useToast();
  const [tab, setTab] = useState('pending');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = () => {
    setError(null);
    api.get(`/duplicates${qs({ status: tab === 'all' ? '' : tab })}`).then(setData).catch(setError);
  };
  useEffect(() => { setData(null); load(); }, [tab]);
  useLiveRefresh(load, (e) => e.type === 'complaint');

  const act = async (id, action, close) => {
    setBusy(`${id}-${action}-${close}`);
    try {
      await api.post(`/duplicates/${id}/${action}`, { close });
      toast(action === 'dismiss' ? 'Suggestion dismissed: complaints stay separate.' : close ? 'Confirmed and newer complaint closed as duplicate.' : 'Confirmed as duplicate.');
      load();
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(null); }
  };

  const counts = data?.counts || {};
  return (
    <div>
      <PageHeader title="Duplicate review" subtitle="Possible duplicates found by text similarity, category and distance. Nothing is merged or rejected automatically." />
      <div className="mb-4 flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-sm text-sky-800">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>Score = 50% description similarity + 20% category match + 30% proximity (within 300 m, last 30 days). These are suggestions only: <strong>you decide</strong>. "Confirm & close" rejects the newer complaint with a reason pointing to the original, which the citizen can see.</p>
      </div>
      <div className="mb-4 flex gap-1 rounded-xl border border-slate-200 bg-white p-1 text-sm font-semibold sm:w-fit">
        {[['pending', 'Pending'], ['confirmed', 'Confirmed'], ['dismissed', 'Dismissed'], ['all', 'All']].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 rounded-lg px-3 py-1.5 sm:flex-none ${tab === k ? 'bg-navy-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
            {l}{k !== 'all' && counts[k] != null ? ` (${counts[k]})` : ''}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {!data && !error && <Spinner />}
      {data && data.items.length === 0 && <div className="card"><EmptyState icon={CheckCircle2} title="Nothing to review">No {tab === 'all' ? '' : tab} duplicate suggestions.</EmptyState></div>}
      <div className="space-y-4">
        {data?.items.map((d) => (
          <div key={d.id} className="card p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800"><Copy className="h-3.5 w-3.5" /> Match {Math.round(d.score * 100)}%</span>
              {d.reasons?.split(' · ').map((r) => <span key={r} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{r}</span>)}
              {d.citizen_acknowledged ? <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700">Citizen saw warning and submitted anyway</span> : null}
            </div>
            <div className="flex flex-col gap-3 md:flex-row">
              <Side label="Newer complaint" code={d.new_code} title={d.new_title} description={d.new_description} category={d.new_category} status={d.new_status} location={d.new_location} created={d.new_created_at} meta={meta} />
              <Side label="Possible original" code={d.other_code} title={d.other_title} description={d.other_description} category={d.other_category} status={d.other_status} location={d.other_location} created={d.other_created_at} meta={meta} />
            </div>
            {d.status === 'pending' ? (
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button className="btn-ghost" disabled={!!busy} onClick={() => act(d.id, 'dismiss')}>{busy === `${d.id}-dismiss-undefined` && <Loader2 className="h-4 w-4 animate-spin" />} Not a duplicate</button>
                <button className="btn-outline" disabled={!!busy} onClick={() => act(d.id, 'confirm', false)}>{busy === `${d.id}-confirm-false` && <Loader2 className="h-4 w-4 animate-spin" />} Confirm duplicate</button>
                <button className="btn-primary" disabled={!!busy} onClick={() => act(d.id, 'confirm', true)}>{busy === `${d.id}-confirm-true` && <Loader2 className="h-4 w-4 animate-spin" />} Confirm & close newer</button>
              </div>
            ) : (
              <p className="mt-3 text-right text-xs text-slate-500">
                <span className={`font-bold ${d.status === 'confirmed' ? 'text-amber-700' : 'text-slate-600'}`}>{d.status === 'confirmed' ? 'Confirmed' : 'Dismissed'}</span>
                {d.reviewed_by_name ? ` by ${d.reviewed_by_name}` : ''} · {fmtDateTime(d.reviewed_at)}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
