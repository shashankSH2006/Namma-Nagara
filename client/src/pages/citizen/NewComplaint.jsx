import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import { Marker } from 'react-leaflet';
import {
  MapPin, Upload, X, Loader2, AlertTriangle, CheckCircle2, Copy, Building2, Clock, ArrowRight, Info,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { useMeta, useToast } from '../../context/AppContext.jsx';
import { PageHeader, Modal, StatusBadge } from '../../components/ui.jsx';
import ReportCamera from '../../components/ReportCamera.jsx';
import { BaseMap, pinIcon, FlyTo, ClickToPick } from '../../components/map/MapParts.jsx';
import { fmtHours, timeAgo } from '../../lib/format.js';

export default function NewComplaint() {
  const meta = useMeta();
  const toast = useToast();
  const [form, setForm] = useState({ title: '', description: '', category: '', location_text: '', zone: '', ward: '', locality: '' });
  const [requestId, setRequestId] = useState(null);
  const [point, setPoint] = useState(null);
  const [capture, setCapture] = useState(null);
  const [flyPoint, setFlyPoint] = useState(null);
  const [locCheck, setLocCheck] = useState(null);
  const [files, setFiles] = useState([]);
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dupMatches, setDupMatches] = useState(null);
  const [done, setDone] = useState(null);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const category = meta?.categories.find((c) => c.key === form.category);
  const previews = useMemo(() => files.map((f) => ({ f, url: URL.createObjectURL(f) })), [files]);
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);

  // Validate the picked point against the demo service area (server-side check).
  useEffect(() => {
    if (!point) { setLocCheck(null); return; }
    let current = true;
    api.post('/complaints/check-location', { latitude: point.lat, longitude: point.lng })
      .then(result => { if (current) setLocCheck(result); })
      .catch(() => { if (current) setLocCheck(null); });
    return () => { current = false; };
  }, [point]);

  function choosePin(next,marker) {
    if (!capture) return;
    if (L.latLng(capture.lat,capture.lng).distanceTo(next)>5) {
      marker?.setLatLng(point || capture);
      setError('Choose a pin within 5 metres of the photo GPS.');
      return;
    }
    setError(''); setPoint(next);
  }
  const validate = () => {
    const f = {};
    if (!point || !files.length) f.location = 'Take a live photo with location before submitting.';
    if (form.title.trim().length < 5) f.title = 'Add a short title (at least 5 characters).';
    if (form.description.trim().length < 15) f.description = 'Describe the issue in a bit more detail (at least 15 characters).';
    if (!form.locality.trim()) f.locality = 'Enter the locality of the issue.';
    if (!form.category) f.category = 'Choose a category.';
    if (form.location_text.trim().length < 3) f.location_text = 'Describe where the issue is (street, landmark).';
    if (locCheck && !locCheck.inside) f.location = 'The pinned location is outside the configured Bengaluru service area.';
    setFields(f);
    return Object.keys(f).length === 0;
  };

  const submitFinal = async (acknowledged) => {
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v.trim()));
      if (capture) {
        fd.append('request_id', requestId); fd.append('captured_at', capture.capturedAt);
        fd.append('capture_accuracy', String(capture.accuracy));
      }
      if (point) {
        fd.append('latitude', point.lat); fd.append('longitude', point.lng);
        
      }
      fd.append('acknowledged_duplicates', acknowledged ? 'true' : 'false');
      files.forEach((f) => fd.append('images', f));
      const res = await api.post('/complaints', fd);
      setDupMatches(null);
      setDone(res.complaint);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err.data?.code === 'POSSIBLE_DUPLICATE') setDupMatches(err.data.matches);
      else { setError(err.message); setFields(err.data?.fields || {}); setDupMatches(null); }
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!validate()) { setError('Please fix the highlighted fields.'); return; }
    setBusy(true);
    setError('');
    try {
      // Duplicate check BEFORE final submission.
      const { matches } = await api.post('/complaints/check-duplicates', {
        ...form, latitude: point?.lat, longitude: point?.lng,
      });
      if (matches.length) { setDupMatches(matches); setBusy(false); return; }
      await submitFinal(false);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="mx-auto max-w-xl animate-slide-up py-6 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
          <CheckCircle2 className="h-9 w-9" />
        </div>
        <h1 className="mt-5 text-2xl font-extrabold text-navy-900">Complaint submitted!</h1>
        <p className="mt-1 text-slate-500">Thank you for helping improve Bengaluru. Save your complaint ID to track progress.</p>
        <div className="card mt-6 p-6">
          <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">Your complaint ID</p>
          <div className="mt-2 flex items-center justify-center gap-3">
            <p className="font-mono text-2xl font-extrabold text-navy-900 sm:text-3xl">{done.complaint_code}</p>
            <button className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" title="Copy ID" aria-label="Copy complaint ID"
              onClick={() => navigator.clipboard?.writeText(done.complaint_code).then(() => toast('Complaint ID copied.', 'info'))}>
              <Copy className="h-5 w-5" />
            </button>
          </div>
          <div className="mt-5 grid gap-3 text-left text-sm sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Status</p><div className="mt-1"><StatusBadge status={done.status} /></div></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Category</p><p className="mt-1 font-semibold">{done.category_label}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Suggested department</p><p className="mt-1 font-semibold">{meta?.deptName(done.suggested_department_id)}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Target resolution</p><p className="mt-1 font-semibold">{fmtHours(done.sla_hours)}</p></div>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to={`/citizen/complaints/${done.complaint_code}`} className="btn-primary">Track this complaint <ArrowRight className="h-4 w-4" /></Link>
          <button className="btn-outline" onClick={() => { setDone(null); setForm({ title: '', description: '', category: '', location_text: '', zone: '', ward: '', locality: '' }); setFiles([]); setCapture(null); setPoint(null); }}>
            Report another issue
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Report an issue" subtitle="Tell us what's wrong and where, and we'll route it to the right (sample) department." />
      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[1fr_1.05fr]" noValidate>
        <div className="space-y-5">
          {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</div>}
          <div className="card space-y-4 p-5">
            <div>
              <label className="label" htmlFor="category">Category</label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" id="category">
                {meta?.categories.map((c) => (
                  <button type="button" key={c.key} role="radio" aria-checked={form.category === c.key} onClick={() => setForm((f) => ({ ...f, category: c.key }))}
                    className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${form.category === c.key ? 'border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-500/20' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                    {c.label}
                  </button>
                ))}
              </div>
              {fields.category && <p className="field-error">{fields.category}</p>}
              {category && (
                <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" /> Routed to: <strong>{meta.deptName(category.departmentId)}</strong></span>
                  <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> Target: ~{fmtHours(category.slaHours)}</span>
                </p>
              )}
            </div>
            <div>
              <label className="label" htmlFor="title">Complaint title</label>
              <input id="title" className={`input ${fields.title ? 'input-error' : ''}`} maxLength={120} placeholder="e.g. Deep pothole near the park gate" value={form.title} onChange={set('title')} />
              {fields.title && <p className="field-error">{fields.title}</p>}
            </div>
            <div>
              <label className="label" htmlFor="description">Description</label>
              <textarea id="description" rows={4} maxLength={2000} className={`input resize-y ${fields.description ? 'input-error' : ''}`}
                placeholder="What is the problem? Since when? Any safety risk?" value={form.description} onChange={set('description')} />
              <div className="flex justify-between">{fields.description ? <p className="field-error">{fields.description}</p> : <span />}<span className="mt-1 text-xs text-slate-400">{form.description.length}/2000</span></div>
            </div>
          </div>

          <div className="card p-5">
            <p className="label">Live evidence photo</p>
            <ReportCamera hasPhoto={files.length > 0} onCapture={(file, location) => {
              setLocCheck(null); setFiles([file]); setRequestId(crypto.randomUUID()); setCapture(location); setPoint(location); setFlyPoint(location);
            }} />
            {previews.length > 0 && (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {previews.map((p, i) => (
                  <div key={p.url} className="group relative overflow-hidden rounded-xl border border-slate-200">
                    <img src={p.url} alt={`Upload ${i + 1}`} className="aspect-square w-full object-cover" />
                    <button type="button" onClick={() => { setFiles([]); setCapture(null); setPoint(null); }} className="absolute top-1.5 right-1.5 rounded-full bg-white/90 p-1 text-slate-600 shadow hover:text-rose-600" aria-label="Remove image">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-5">
          <div className="card space-y-4 p-5">
            <div>
              <fieldset className="space-y-3">
                <legend className="font-bold text-navy-900">Area of Bengaluru</legend>
                <p className="text-sm text-slate-600">Select a suggestion or type an area name. The directory includes sample areas.</p>
                {['zone','ward','locality'].map((key,index) => {
                  const suggestions = (meta?.locality.directory || []).filter(row =>
                    (!index || !form.zone || row.zone === form.zone) &&
                    (index < 2 || !form.ward || row.ward === form.ward));
                  return <label key={key} className="label">{['Zone (optional)','Ward (optional)','Locality (required)'][index]}
                    <input className="input" maxLength={80} list={'area-'+key} value={form[key]} aria-invalid={!!fields[key]}
                      onChange={e => setForm(old => ({...old, ...(key==='zone'?{ward:'',locality:''}:key==='ward'?{locality:''}:{}),[key]:e.target.value}))}/>
                    <datalist id={'area-'+key}>{[...new Set(suggestions.map(row=>row[key]))].map(value=><option key={value} value={value}/>)}</datalist>
                    {fields[key] && <span className="field-error">{fields[key]}</span>}
                  </label>;
                })}
              </fieldset>
            </div>
            <div>
              <label className="label" htmlFor="location_text">Location description</label>
              <input id="location_text" className={`input ${fields.location_text ? 'input-error' : ''}`} maxLength={200} placeholder="e.g. 1st Stage, near the park entrance, opposite the bakery" value={form.location_text} onChange={set('location_text')} />
              {fields.location_text && <p className="field-error">{fields.location_text}</p>}
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <p className="label mb-0">Issue location</p>
              </div>
              <BaseMap center={meta?.locality.center}  height={360}>
                <ClickToPick onPick={next=>choosePin(next)} />
                <FlyTo point={flyPoint} zoom={19} />
                {point && <Marker draggable eventHandlers={{ dragend: e => choosePin(e.target.getLatLng(),e.target) }} position={[point.lat, point.lng]} icon={pinIcon('#14a191', { size: 34 })} />}
              </BaseMap>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><Info className="h-3.5 w-3.5" /> Place the pin within 5 metres of the photo GPS. {capture && `Photo GPS: ${capture.lat.toFixed(5)}, ${capture.lng.toFixed(5)} (±${Math.round(capture.accuracy)} m).`}</p>
              {point && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-slate-600">{point.lat.toFixed(5)}, {point.lng.toFixed(5)}</span>
                  <button type="button" className="font-semibold text-slate-500 hover:text-rose-600" onClick={() => setPoint(null)}>Clear pin</button>
                </div>
              )}
              {locCheck && !locCheck.inside && (
                <div className="mt-3 flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"><AlertTriangle className="h-4 w-4 shrink-0" />{locCheck.message}</div>
              )}
              {locCheck?.warn && (
                <div className="mt-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="h-4 w-4 shrink-0" />{locCheck.message}</div>
              )}
              {locCheck?.inside && !locCheck.warn && (
                <div className="mt-3 flex items-center gap-2 text-sm font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Valid map location</div>
              )}
              {fields.location && <p className="field-error">{fields.location}</p>}
            </div>
          </div>
          <button className="btn-primary w-full py-3.5 text-base" disabled={busy || (locCheck && !locCheck.inside)}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />} Submit complaint
          </button>
        </div>
      </form>

      <Modal open={!!dupMatches} onClose={() => setDupMatches(null)} title="Similar complaint already reported?" wide
        footer={
          <>
            <button className="btn-outline" onClick={() => setDupMatches(null)}>Go back and edit</button>
            <button className="btn-primary" onClick={() => submitFinal(true)} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} It's a different issue, submit anyway
            </button>
          </>
        }>
        <div className="mb-4 flex gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <p>We found {dupMatches?.length} recent complaint{dupMatches?.length === 1 ? '' : 's'} nearby that look similar. If it is the same issue, it is already being tracked. If yours is different, you can still submit. An administrator will review it.</p>
        </div>
        <ul className="space-y-3">
          {dupMatches?.map((m) => (
            <li key={m.complaint_code} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-sm font-bold text-navy-700">{m.complaint_code}</p>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{meta?.catLabel(m.category)}</span>
                  <StatusBadge status={m.status} />
                </div>
              </div>
              <p className="mt-1 font-semibold text-slate-800">{m.title}</p>
              <p className="text-xs text-slate-500">{m.location_text} · {timeAgo(m.created_at)}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">Match score {Math.round(m.score * 100)}%</span>
                {m.reasons.map((r) => <span key={r} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{r}</span>)}
              </div>
              <Link to={`/citizen/track/${m.complaint_code}`} target="_blank" className="mt-2 inline-block text-xs font-semibold text-brand-600 hover:underline">Track this complaint ↗</Link>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}
