import { CloudAdminActions, CloudStaffActions } from '../components/CloudTaskActions.jsx';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Marker } from 'react-leaflet';
import {
  ArrowLeft, MapPin, Calendar, Building2, Tag, Clock, User, ImageIcon, Loader2, CheckCircle2, Copy, AlertTriangle, Wrench, Upload, X, ShieldCheck, FileCheck2,
  ClipboardList, Navigation, RotateCcw, UserCheck, ThumbsUp, ThumbsDown, Star, ArrowRightCircle, HardHat,
} from 'lucide-react';
import { api, attachmentUrl } from '../lib/api.js';
import { useMeta, useToast, useLiveRefresh } from '../context/AppContext.jsx';
import { usePaths } from '../lib/paths.js';
import { StatusBadge, PriorityBadge, SlaBadge, Spinner, ErrorBox, Modal } from '../components/ui.jsx';
import { ProgressSteps, HistoryLog } from '../components/Timeline.jsx';
import { BaseMap, pinIcon, statusColor } from '../components/map/MapParts.jsx';
import { fmtDateTime, fmtHours, deadlineText, timeAgo } from '../lib/format.js';

const QUICK_INSTRUCTIONS = [
  'Visit the site today.',
  'Safety hazard: barricade first.',
  'Upload a photo after the fix.',
  'Inform nearby residents before work.',
  'Coordinate with traffic police if needed.',
];

export const directionsUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;

// Mirrors server-side transition rules (the server is the source of truth and re-validates).
const ADMIN_NEXT = {
  Submitted: ['Under Review', 'Rejected'],
  'Under Review': ['Submitted', 'Rejected'],
  Assigned: ['Under Review', 'In Progress', 'Resolved', 'Rejected'],
  'In Progress': ['Assigned', 'Resolved', 'Rejected'],
  Resolved: ['In Progress', 'Under Review'],
  Rejected: ['Under Review'],
};

function Gallery({ items, title }) {
  const [open, setOpen] = useState(null);
  if (!items.length) return null;
  return (
    <div>
      <p className="mb-2 text-xs font-bold tracking-wide text-slate-500 uppercase">{title}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((a) => (
          <button key={a.id} onClick={() => setOpen(a)} className="group overflow-hidden rounded-xl border border-slate-200">
            <img src={attachmentUrl(a.id)} alt={a.original_name} className="aspect-[4/3] w-full object-cover transition group-hover:scale-105" loading="lazy" />
          </button>
        ))}
      </div>
      {items.some((a) => a.original_name.startsWith('synthetic-illustration')) && (
        <p className="mt-1.5 text-[11px] text-amber-700">Computer-generated illustration for a synthetic demo complaint, not a real photo.</p>
      )}
      {open && (
        <div className="fixed inset-0 z-[1600] flex animate-fade-in items-center justify-center bg-slate-950/85 p-4" onClick={() => setOpen(null)}>
          <button className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white" aria-label="Close"><X className="h-6 w-6" /></button>
          <img src={attachmentUrl(open.id)} alt={open.original_name} className="max-h-[90vh] max-w-full rounded-xl" />
        </div>
      )}
    </div>
  );
}

function AdminActions({ c, meta, onDone }) {
  const toast = useToast();
  const [dept, setDept] = useState(c.department_id || c.suggested_department_id || '');
  const [priority, setPriority] = useState(c.priority);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [busy, setBusy] = useState('');
  const canAssign = !['Resolved', 'Rejected'].includes(c.status);

  useEffect(() => { setDept(c.department_id || c.suggested_department_id || ''); setPriority(c.priority); }, [c]);

  const run = async (key, fn, msg) => {
    setBusy(key);
    try { await fn(); toast(msg); onDone(); setNote(''); setStatus(''); setStatusNote(''); }
    catch (err) { toast(err.message, 'error'); }
    finally { setBusy(''); }
  };

  return (
    <div className="card space-y-5 p-5">
      <h3 className="flex items-center gap-2 font-bold text-navy-900"><ShieldCheck className="h-5 w-5 text-brand-600" /> Admin actions</h3>

      {c.status === 'Submitted' && (
        <button className="btn-brand w-full" disabled={!!busy}
          onClick={() => run('review', () => api.post(`/complaints/${c.complaint_code}/status`, { status: 'Under Review', note: 'Admin started reviewing the complaint.' }), 'Marked as Under Review.')}>
          {busy === 'review' && <Loader2 className="h-4 w-4 animate-spin" />} Start review
        </button>
      )}

      {canAssign && (
        <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5">
          <p className="text-sm font-bold text-slate-700">{c.department_id ? 'Reassign department' : 'Assign to department'}</p>
          <select className="input" value={dept} onChange={(e) => setDept(Number(e.target.value))} aria-label="Department">
            <option value="">Select a department</option>
            {meta.departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}{d.id === c.suggested_department_id ? ' (suggested)' : ''}</option>
            ))}
          </select>
          <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
            {meta.priorities.map((p) => <option key={p} value={p}>{p} priority</option>)}
          </select>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="instr">Instructions for the department</label>
            <textarea id="instr" rows={3} className="input resize-y" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="What should the team do? Exact spot, safety concerns, materials, deadline…" />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {QUICK_INSTRUCTIONS.map((q) => (
                <button key={q} type="button" onClick={() => setNote((n) => (n ? `${n.trim()} ${q}` : q))}
                  className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:border-brand-400 hover:bg-brand-50">+ {q}</button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Only admins and the department see these instructions, not the citizen.</p>
          </div>
          <p className="text-[11px] text-slate-400">Suggested by category: {meta.deptName(c.suggested_department_id)}. Priority changes recalculate the target date.</p>
          <button className="btn-primary w-full" disabled={!dept || !!busy || (dept === c.department_id && priority === c.priority && !note.trim())}
            onClick={() => run('assign', () => api.post(`/complaints/${c.complaint_code}/assign`, { department_id: dept, priority, note }), 'Department assignment saved.')}>
            {busy === 'assign' && <Loader2 className="h-4 w-4 animate-spin" />} <Building2 className="h-4 w-4" /> {c.department_id ? 'Update assignment' : 'Assign department'}
          </button>
        </div>
      )}

      <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5">
        <p className="text-sm font-bold text-slate-700">Change status</p>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="New status">
          <option value="">Select new status</option>
          {(ADMIN_NEXT[c.status] || []).filter((s) => !(s === 'In Progress' || s === 'Resolved') || c.department_id).map((s) => <option key={s}>{s}</option>)}
        </select>
        {status && (
          <textarea className="input" rows={2} placeholder={status === 'Rejected' ? 'Reason for rejection (required)' : status === 'Resolved' ? 'Resolution notes (required)' : 'Note (optional)'}
            value={statusNote} onChange={(e) => setStatusNote(e.target.value)} />
        )}
        <button className={status === 'Rejected' ? 'btn-danger w-full' : 'btn-outline w-full'} disabled={!status || !!busy || ((status === 'Rejected' || status === 'Resolved') && !statusNote.trim())}
          onClick={() => run('status', () => api.post(`/complaints/${c.complaint_code}/status`, { status, note: statusNote, resolution_notes: status === 'Resolved' ? statusNote : undefined }), `Status changed to ${status}.`)}>
          {busy === 'status' && <Loader2 className="h-4 w-4 animate-spin" />} Update status
        </button>
      </div>
    </div>
  );
}

function DepartmentActions({ c, onDone }) {
  const toast = useToast();
  const [mode, setMode] = useState(null);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);

  const send = async (status) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('status', status);
      if (status === 'Resolved') fd.append('resolution_notes', note); else if (note) fd.append('note', note);
      files.forEach((f) => fd.append('proof', f));
      await api.post(`/complaints/${c.complaint_code}/status`, fd);
      toast(`Complaint marked as ${status}.`);
      setMode(null); setNote(''); setFiles([]);
      onDone();
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const uploadProof = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('proof', f));
      await api.post(`/complaints/${c.complaint_code}/proof`, fd);
      toast('Proof uploaded.'); setFiles([]); setMode(null); onDone();
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const fileInput = (
    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-sm text-slate-600 hover:border-brand-400">
      <Upload className="h-4 w-4" /> {files.length ? `${files.length} image(s) selected` : 'Attach proof photos (optional)'}
      <input type="file" multiple accept=".jpg,.jpeg,.png,.webp" className="sr-only" onChange={(e) => setFiles([...e.target.files].slice(0, 3))} />
    </label>
  );

  return (
    <div className="card space-y-3 p-5">
      <h3 className="flex items-center gap-2 font-bold text-navy-900"><Wrench className="h-5 w-5 text-brand-600" /> Department actions</h3>
      {c.status === 'Assigned' && (
        <button className="btn-brand w-full" onClick={() => setMode('progress')}>Start work (In Progress)</button>
      )}
      {['Assigned', 'In Progress'].includes(c.status) && (
        <button className="btn-primary w-full" onClick={() => setMode('resolve')}><CheckCircle2 className="h-4 w-4" /> Mark as resolved</button>
      )}
      {c.status === 'Resolved' && (
        <button className="btn-outline w-full" onClick={() => setMode('reopen')}>Reopen (back to In Progress)</button>
      )}
      <button className="btn-ghost w-full" onClick={() => setMode('proof')}><Upload className="h-4 w-4" /> Upload proof photos</button>
      {!['Assigned', 'In Progress', 'Resolved'].includes(c.status) && <p className="text-xs text-slate-500">No status actions available for "{c.status}".</p>}

      <Modal open={!!mode} onClose={() => setMode(null)} title={{ progress: 'Start work', resolve: 'Resolve complaint', reopen: 'Reopen complaint', proof: 'Upload proof of resolution' }[mode] || ''}
        footer={
          <>
            <button className="btn-outline" onClick={() => setMode(null)}>Cancel</button>
            {mode === 'proof' ? (
              <button className="btn-primary" disabled={busy || !files.length} onClick={uploadProof}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Upload</button>
            ) : (
              <button className="btn-primary" disabled={busy || (mode === 'resolve' && note.trim().length < 5)}
                onClick={() => send(mode === 'resolve' ? 'Resolved' : 'In Progress')}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Confirm
              </button>
            )}
          </>
        }>
        <div className="space-y-3">
          {mode !== 'proof' && (
            <div>
              <label className="label">{mode === 'resolve' ? 'Resolution notes (required)' : 'Note for the record'}</label>
              <textarea className="input" rows={4} value={note} onChange={(e) => setNote(e.target.value)}
                placeholder={mode === 'resolve' ? 'What was done to fix the issue?' : 'e.g. Field team inspected the site, work scheduled for tomorrow.'} />
            </div>
          )}
          {(mode === 'resolve' || mode === 'proof' || mode === 'progress') && fileInput}
          <p className="text-xs text-slate-500">The citizen sees status changes, notes and proof photos on their complaint timeline.</p>
        </div>
      </Modal>
    </div>
  );
}

/** Final workflow step for the citizen: confirm the fix with a rating, or reopen it. */
function CitizenConfirm({ c, onDone }) {
  const toast = useToast();
  const [mode, setMode] = useState(null); // 'yes' | 'no'
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api.post(`/complaints/${c.complaint_code}/feedback`, { resolved: mode === 'yes', rating, comment, version: c.version });
      toast(mode === 'yes' ? 'Thank you! Complaint closed with your rating.' : 'Reopened. The department has been told it is not fixed.');
      onDone();
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };
  return (
    <div className="card border-sky-200 p-5 ring-2 ring-sky-100">
      <h3 className="flex items-center gap-2 font-bold text-navy-900"><UserCheck className="h-5 w-5 text-sky-600" /> Is the issue really fixed?</h3>
      <p className="mt-1 text-sm text-slate-500">The {c.department_name || 'department'} marked this complaint as resolved. Please check and confirm.</p>
      {!mode && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn-brand" onClick={() => setMode('yes')}><ThumbsUp className="h-4 w-4" /> Yes, fixed</button>
          <button className="btn-outline text-rose-600" onClick={() => setMode('no')}><ThumbsDown className="h-4 w-4" /> Not fixed</button>
        </div>
      )}
      {mode === 'yes' && (
        <div className="mt-4 space-y-3">
          <div>
            <p className="label">Rate the work</p>
            <div className="flex gap-1" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(n)}>
                  <Star className={`h-8 w-8 ${n <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                </button>
              ))}
            </div>
          </div>
          <textarea className="input" rows={2} placeholder="Comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => setMode(null)}>Back</button>
            <button className="btn-primary flex-1" disabled={!rating || busy} onClick={send}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Confirm & close</button>
          </div>
        </div>
      )}
      {mode === 'no' && (
        <div className="mt-4 space-y-3">
          <textarea className="input" rows={3} placeholder="What is still wrong? (required)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <p className="text-xs text-slate-500">This reopens the complaint and sends it back to the same department, and alerts the administrator.</p>
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => setMode(null)}>Back</button>
            <button className="btn-danger flex-1" disabled={comment.trim().length < 5 || busy} onClick={send}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Reopen complaint</button>
          </div>
        </div>
      )}
    </div>
  );
}

function FeedbackLog({ items }) {
  return (
    <div className="card p-5">
      <h3 className="mb-3 font-bold text-navy-900">Citizen confirmation</h3>
      <ul className="space-y-3">
        {[...items].reverse().map((f, i) => (
          <li key={i} className={`rounded-xl p-3 text-sm ${f.resolved_ok ? 'bg-emerald-50' : 'bg-rose-50'}`}>
            {f.resolved_ok ? (
              <p className="flex items-center gap-1 font-semibold text-emerald-800">
                Confirmed fixed {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={`h-3.5 w-3.5 ${n <= f.rating ? 'fill-amber-400 text-amber-400' : 'text-emerald-200'}`} />)}
              </p>
            ) : (
              <p className="flex items-center gap-1.5 font-semibold text-rose-700"><RotateCcw className="h-3.5 w-3.5" /> Reported not fixed: reopened</p>
            )}
            {f.comment && <p className="mt-1 text-slate-600">"{f.comment}"</p>}
            <p className="mt-1 text-xs text-slate-400">{fmtDateTime(f.created_at)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DuplicatePanel({ items, onDone, paths }) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  if (!items.length) return null;
  const act = async (id, action, close) => {
    setBusy(id);
    try {
      await api.post(`/duplicates/${id}/${action}`, { close });
      toast(action === 'confirm' ? 'Duplicate confirmed.' : 'Suggestion dismissed.');
      onDone();
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(null); }
  };
  return (
    <div className="card p-5">
      <h3 className="flex items-center gap-2 font-bold text-navy-900"><Copy className="h-5 w-5 text-amber-500" /> Possible duplicates</h3>
      <p className="mt-1 text-xs text-slate-500">System suggestions only. An admin decides.</p>
      <ul className="mt-3 space-y-3">
        {items.map((d) => (
          <li key={d.id} className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center justify-between gap-2">
              <Link to={paths.complaint(d.other_code)} className="font-mono text-xs font-bold text-navy-700 hover:underline">{d.other_code}</Link>
              <StatusBadge status={d.other_status} />
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-700">{d.other_title}</p>
            <p className="mt-1 text-xs text-slate-500">Score {Math.round(d.score * 100)}% · {d.reasons}</p>
            {d.status === 'pending' ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button className="btn-outline btn-sm" disabled={busy === d.id} onClick={() => act(d.id, 'confirm', false)}>Confirm</button>
                <button className="btn-outline btn-sm" disabled={busy === d.id} onClick={() => act(d.id, 'confirm', true)}>Confirm & close</button>
                <button className="btn-ghost btn-sm" disabled={busy === d.id} onClick={() => act(d.id, 'dismiss')}>Dismiss</button>
              </div>
            ) : (
              <p className={`mt-2 text-xs font-semibold ${d.status === 'confirmed' ? 'text-amber-700' : 'text-slate-400'}`}>{d.status === 'confirmed' ? 'Confirmed duplicate' : 'Dismissed'}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------
function useComplaint(code) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    setError(null);
    api.get(`/complaints/${code}`).then(setData).catch(setError);
  }, [code]);
  useEffect(() => { setData(null); load(); }, [load]);
  // Live: refresh the moment anyone (citizen, admin or department) changes this complaint.
  useLiveRefresh(load, (e) => e.type === 'complaint' && (!e.complaint_code || e.complaint_code === code?.toUpperCase()));
  return { data, error, load };
}

function NowWithBar({ c }) {
  if (!c.now_with) return null;
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-5 py-3 text-sm sm:px-6 ${c.now_with.role ? 'border-navy-100 bg-navy-50/60' : 'border-emerald-100 bg-emerald-50/60'}`}>
      <span className="flex items-center gap-2 font-bold text-navy-900">
        {c.now_with.role ? <ArrowRightCircle className="h-4 w-4 text-navy-600" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
        {c.now_with.role ? <>Now with: {c.now_with.label}</> : c.now_with.task}
      </span>
      {c.now_with.role && <span className="text-slate-600">Next step: {c.now_with.task}</span>}
    </div>
  );
}

function AlertBars({ c, data, paths, portal }) {
  return (
    <>
      {data.duplicate_of && (
        <div className="flex items-center gap-2 border-t border-amber-100 bg-amber-50 px-6 py-2.5 text-sm text-amber-800">
          <Copy className="h-4 w-4" /> Confirmed as a duplicate of{' '}
          <Link className="font-bold underline" to={portal === 'citizen' ? paths.track(data.duplicate_of.complaint_code) : paths.complaint(data.duplicate_of.complaint_code)}>{data.duplicate_of.complaint_code}</Link> ({data.duplicate_of.status})
        </div>
      )}
      {c.sla_state === 'overdue' && (
        <div className="flex items-center gap-2 border-t border-rose-100 bg-rose-50 px-6 py-2.5 text-sm font-medium text-rose-700">
          <AlertTriangle className="h-4 w-4" /> Past its target resolution time ({deadlineText(c.sla_deadline, c.sla_state)}).
        </div>
      )}
    </>
  );
}

function DetailsCard({ c, showReporter }) {
  return (
    <div className="card space-y-5 p-5 sm:p-6">
      <div>
        <p className="mb-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">Description</p>
        <p className="whitespace-pre-line text-slate-700">{c.description}</p>
      </div>
      <dl className="grid gap-x-8 border-t border-slate-100 pt-2 text-sm md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        {[
          [Tag, 'Category', c.category_label],
          [Building2, 'Department', c.department_name || <span className="text-slate-500">Not assigned yet</span>],
          [MapPin, 'Locality', `${[c.locality,c.ward,c.zone].filter(Boolean).join(', ')}${c.pincode ? `, ${c.pincode}` : ''}`],
          ...(showReporter ? [[User, 'Reported by', c.citizen_name]] : []),
          [Calendar, 'Submitted', fmtDateTime(c.created_at)],
          [Calendar, 'Assigned', c.assigned_at ? fmtDateTime(c.assigned_at) : '—'],
          [Clock, 'Target date', <span key="t">{fmtDateTime(c.sla_deadline)} <span className="text-xs font-normal text-slate-400">({fmtHours(c.sla_hours)})</span></span>],
          [CheckCircle2, 'Resolved', c.resolved_at ? fmtDateTime(c.resolved_at) : '—'],
        ].map(([Icon, l, v]) => (
          <div key={l} className="flex items-start justify-between gap-4 border-b border-slate-100 py-2.5 last:border-0">
            <dt className="flex shrink-0 items-center gap-2 text-slate-500"><Icon className="h-4 w-4 text-slate-400" />{l}</dt>
            <dd className="text-right font-semibold text-slate-800">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function PhotosAndMap({ c, photos }) {
  return (
    <div className="card space-y-5 p-5 sm:p-6">
      {photos.length ? <Gallery items={photos} title="Photos from citizen" /> : (
        <div className="flex items-center gap-2 text-sm text-slate-400"><ImageIcon className="h-4 w-4" /> No photos were attached.</div>
      )}
      {c.latitude != null && (
        <div>
          <p className="mb-2 text-xs font-bold tracking-wide text-slate-500 uppercase">Location</p>
          <BaseMap center={{ lat: c.latitude, lng: c.longitude }} zoom={16} height={260}>
            <Marker position={[c.latitude, c.longitude]} icon={pinIcon(statusColor(c.status), { size: 34 })} />
          </BaseMap>
          {c.capture_lat != null && <p className="mt-1.5 text-xs text-slate-500">Photo GPS {c.capture_lat.toFixed(5)}, {c.capture_lng.toFixed(5)} {c.capture_accuracy != null && '±'+Math.round(c.capture_accuracy)+' m'} {c.captured_at && fmtDateTime(c.captured_at)}</p>}
          <p className="mt-1.5 text-xs text-slate-500">{c.location_text}{c.is_synthetic ? ' · approximate sample location' : ''}</p>
        </div>
      )}
    </div>
  );
}

function ResolutionCard({ data, proofs }) {
  if (!data.resolutions.length && !proofs.length) return null;
  return (
    <div className="card space-y-4 p-5 sm:p-6">
      <h3 className="flex items-center gap-2 font-bold text-navy-900"><FileCheck2 className="h-5 w-5 text-emerald-600" /> Resolution by department</h3>
      {data.resolutions.map((r) => (
        <div key={r.id} className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-sm text-slate-700">{r.notes}</p>
          <p className="mt-1 text-xs text-slate-500">{r.resolved_by_name ? `${r.resolved_by_name} · ` : ''}{fmtDateTime(r.created_at)}</p>
        </div>
      ))}
      <Gallery items={proofs} title="Proof photos" />
    </div>
  );
}

function ProgressCard({ c, events }) {
  return (
    <div className="card p-5">
      <h3 className="mb-4 font-bold text-navy-900">Workflow</h3>
      <ProgressSteps status={c.status} events={events} confirmedAt={c.feedback_at} departmentName={c.department_name} />
      {c.reopen_count > 0 && <p className="mt-4 flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"><RotateCcw className="h-3.5 w-3.5" /> Reopened by the citizen {c.reopen_count} time{c.reopen_count === 1 ? '' : 's'}</p>}
    </div>
  );
}

function HistoryCard({ data, showAssignments }) {
  return (
    <div className="card p-5">
      <h3 className="mb-4 font-bold text-navy-900">Activity log</h3>
      <HistoryLog history={data.history} />
      {showAssignments && data.assignments.length > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="mb-2 text-xs font-bold tracking-wide text-slate-500 uppercase">Work orders</p>
          <ul className="space-y-1.5 text-xs text-slate-600">
            {data.assignments.map((a) => <li key={a.id}><span className="font-mono font-semibold">{a.work_order_no || '—'}</span> · {a.department_name} · by {a.assigned_by_name} · {timeAgo(a.created_at)}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function InstructionsPanel({ c, title = 'Instructions from administrator' }) {
  return (
    <div className="card flex flex-col gap-4 border-navy-200 bg-navy-50/60 p-5 md:flex-row md:items-center">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-xs font-bold tracking-wide text-navy-700 uppercase"><ClipboardList className="h-4 w-4" /> {title}</p>
        <p className="mt-1.5 whitespace-pre-line text-slate-800">{c.instructions || 'No special instructions. Follow the complaint description.'}</p>
        {c.instructions_by && <p className="mt-1 text-xs text-slate-500">From {c.instructions_by}</p>}
      </div>
      {c.latitude != null && (
        <a href={directionsUrl(c.latitude, c.longitude)} target="_blank" rel="noopener noreferrer" className="btn-brand shrink-0">
          <Navigation className="h-4 w-4" /> Get directions
        </a>
      )}
    </div>
  );
}

function CopyCode({ code, toast }) {
  return (
    <button className="text-slate-400 hover:text-navy-700" aria-label="Copy ID" onClick={() => navigator.clipboard?.writeText(code).then(() => toast('Copied.', 'info'))}>
      <Copy className="h-3.5 w-3.5" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// One page per portal
// ---------------------------------------------------------------------------
export default function ComplaintDetail({ portal }) {
  const { code } = useParams();
  const meta = useMeta();
  const toast = useToast();
  const paths = usePaths();
  const { data, error, load } = useComplaint(code);

  const backLabel = { citizen: 'My complaints', admin: 'Complaint inbox', department: 'All jobs' }[portal];
  const back = <Link to={paths.list} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-navy-900"><ArrowLeft className="h-4 w-4" /> {backLabel}</Link>;

  if (error) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <ErrorBox error={error} />
        <div className="mt-4">{back}</div>
      </div>
    );
  }
  if (!data || !meta) return <Spinner label="Loading…" />;

  const c = data.complaint;
  const photos = data.attachments.filter((a) => a.kind === 'complaint');
  const proofs = data.attachments.filter((a) => a.kind === 'resolution');
  const events = data.history.filter((h) => h.from_status !== h.to_status);

  // ---------------- Citizen: "Your complaint" ----------------
  if (portal === 'citizen') {
    return (
      <div className="space-y-6">
        {back}
        <div className="card overflow-hidden">
          <div className="flex flex-col gap-3 p-5 sm:p-6 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-xs font-bold tracking-wide text-brand-700 uppercase">Your complaint · <span className="font-mono">{c.complaint_code}</span> <CopyCode code={c.complaint_code} toast={toast} /></p>
              <h1 className="mt-1 text-xl font-extrabold tracking-tight text-navy-900 sm:text-2xl">{c.title}</h1>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500"><MapPin className="h-4 w-4" /> {c.location_text}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2"><StatusBadge status={c.status} className="px-3 py-1 text-sm" /><SlaBadge state={c.sla_state} /></div>
          </div>
          <NowWithBar c={c} />
          <AlertBars c={c} data={data} paths={paths} portal={portal} />
        </div>
        <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
          <div className="space-y-6">
            {c.status === 'Resolved' && !c.feedback_at && <CitizenConfirm c={c} onDone={load} />}
            <ProgressCard c={c} events={events} />
            {data.feedback?.length > 0 && <FeedbackLog items={data.feedback} />}
          </div>
          <div className="space-y-6">
            <ResolutionCard data={data} proofs={proofs} />
            <DetailsCard c={c} showReporter={false} />
            <PhotosAndMap c={c} photos={photos} />
            <HistoryCard data={data} showAssignments={false} />
          </div>
        </div>
      </div>
    );
  }

  // ---------------- Department: "Work order" ----------------
  if (portal === 'department') {
    return (
      <div className="space-y-6">
        {back}
        <div className="card overflow-hidden border-slate-300">
          <div className="flex flex-col gap-3 bg-slate-900 p-5 text-white sm:p-6 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-amber-400 uppercase"><HardHat className="h-4 w-4" /> Work order</p>
              <p className="mt-1 flex items-center gap-2 font-mono text-2xl font-extrabold tracking-tight">{c.work_order_no || 'Pending'} <CopyCode code={c.work_order_no || c.complaint_code} toast={toast} /></p>
              <h1 className="mt-1 text-lg font-bold text-slate-100">{c.title}</h1>
              <p className="mt-0.5 text-xs text-slate-400">Complaint <span className="font-mono">{c.complaint_code}</span> · {c.category_label}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <StatusBadge status={c.status} className="px-3 py-1 text-sm" />
              <PriorityBadge priority={c.priority} />
              <SlaBadge state={c.sla_state} />
            </div>
          </div>
          <NowWithBar c={c} />
          <AlertBars c={c} data={data} paths={paths} portal={portal} />
          {c.reopen_count > 0 && ['Assigned', 'In Progress'].includes(c.status) && (
            <div className="flex items-center gap-2 border-t border-rose-200 bg-rose-50 px-6 py-2.5 text-sm font-semibold text-rose-700">
              <RotateCcw className="h-4 w-4" /> Reopened by the citizen: they reported the issue is not fixed. See the confirmation log below.
            </div>
          )}
        </div>
        <InstructionsPanel c={c} />
        <div className="grid gap-6 xl:grid-cols-[1fr_1.5fr]">
          <div className="space-y-6">
            {c.cloud ? <CloudStaffActions key={c.id} c={c} onDone={load} /> : <DepartmentActions c={c} onDone={load} />}
            <ProgressCard c={c} events={events} />
            {data.feedback?.length > 0 && <FeedbackLog items={data.feedback} />}
          </div>
          <div className="space-y-6">
            <PhotosAndMap c={c} photos={photos} />
            <DetailsCard c={c} showReporter />
            <ResolutionCard data={data} proofs={proofs} />
            <HistoryCard data={data} showAssignments />
          </div>
        </div>
      </div>
    );
  }

  // ---------------- Admin: "Case file" ----------------
  return (
    <div className="space-y-6">
      {back}
      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 p-5 sm:p-6 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-xs font-bold tracking-wide text-navy-600 uppercase">
              Case file · <span className="font-mono">{c.complaint_code}</span> <CopyCode code={c.complaint_code} toast={toast} />
              {c.work_order_no && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 normal-case">{c.work_order_no}</span>}
              {c.is_synthetic ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500 normal-case">Sample data</span> : null}
            </p>
            <h1 className="mt-1 text-xl font-extrabold tracking-tight text-navy-900 sm:text-2xl">{c.title}</h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500"><MapPin className="h-4 w-4" /> {c.location_text}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <StatusBadge status={c.status} className="px-3 py-1 text-sm" />
            <PriorityBadge priority={c.priority} />
            <SlaBadge state={c.sla_state} />
          </div>
        </div>
        <NowWithBar c={c} />
        <AlertBars c={c} data={data} paths={paths} portal={portal} />
      </div>
      {c.department_id && <InstructionsPanel c={c} title={`Instructions sent to ${c.department_name?.replace(' Department', '') || 'department'}`} />}
      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <DetailsCard c={c} showReporter />
          <section className="card space-y-1 p-4" aria-label="Photo verification">
            <h2 className="font-bold text-navy-900">Photo verification</h2>
            <p className="text-sm text-slate-600">Manual review · AI screening is not configured. Check whether the photo and location match before assigning this report.</p>
          </section>
          <PhotosAndMap c={c} photos={photos} />
          <ResolutionCard data={data} proofs={proofs} />
          {data.feedback?.length > 0 && <FeedbackLog items={data.feedback} />}
        </div>
        <div className="space-y-6">
          {c.cloud ? <CloudAdminActions key={c.id} c={c} meta={meta} onDone={load} /> : <AdminActions c={c} meta={meta} onDone={load} />}
          <DuplicatePanel items={data.duplicates} onDone={load} paths={paths} />
          <ProgressCard c={c} events={events} />
          <HistoryCard data={data} showAssignments />
        </div>
      </div>
    </div>
  );
}
