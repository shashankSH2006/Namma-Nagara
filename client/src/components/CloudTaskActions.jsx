import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../context/AppContext.jsx';

function useAction(onDone) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const toast = useToast();
  async function run(action, message) {
    setBusy(true);
    setError('');
    try {
      await action();
      toast(message);
      onDone();
      return true;
    } catch (e) {
      setError(e.message);
      if (e.status === 409) onDone();
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}
export function CloudAdminActions({ c, meta, onDone }) {
  const { busy, error, run } = useAction(onDone);
  const [users, setUsers] = useState([]),
    [accountError, setAccountError] = useState('');
  const [dept, setDept] = useState(c.department_id || c.suggested_department_id),
    [staff, setStaff] = useState(c.assigned_staff_id || '');
  const [priority, setPriority] = useState(c.priority),
    [note, setNote] = useState(''),
    [deadline, setDeadline] = useState('');
  useEffect(() => {
    let active = true;
    api
      .get('/users?role=department')
      .then((d) => {
        if (active) setUsers(d.items.filter((p) => p.is_active));
      })
      .catch((e) => {
        if (active) setAccountError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const candidates = users.filter((p) => !p.department_id || p.department_id === dept);
  const closed = ['Resolved', 'Rejected'].includes(c.status);
  const pending = c.raw_status === 'completion_requested';
  const endpoint = '/complaints/' + c.complaint_code;
  const change = (status, message) =>
    run(() => api.post(endpoint + '/status', { status, note, version: c.version }), message);
  return (
    <section className="card space-y-3 p-5" aria-label="Admin actions">
      <h3 className="font-bold text-navy-900">Admin actions</h3>
      {(error || accountError) && (
        <p className="field-error" role="alert">
          {error || accountError}
        </p>
      )}
      {closed ? (
        <p className="text-sm">This report is {c.status.toLowerCase()}.</p>
      ) : (
        <>
          {c.status === 'Submitted' && (
            <button
              className="btn-brand w-full"
              disabled={busy}
              onClick={() => change('Under Review', 'Review started.')}
            >
              Start review
            </button>
          )}
          {!pending && (
            <div className="space-y-2">
              <label className="label">
                Department
                <select
                  className="input mt-1"
                  value={dept}
                  onChange={(e) => {
                    setDept(Number(e.target.value));
                    setStaff('');
                  }}
                >
                  {meta.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="label">
                Assigned staff member
                <select className="input mt-1" value={staff} onChange={(e) => setStaff(e.target.value)}>
                  <option value="">Choose staff</option>
                  {candidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.email}
                    </option>
                  ))}
                </select>
              </label>
              {!candidates.length && (
                <p className="text-xs text-slate-500">
                  Grant a confirmed account department access in Users &amp; staff.
                </p>
              )}
              <label className="label">
                Priority
                <select className="input mt-1" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  {meta.priorities.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="label">
                Deadline (optional)
                <input
                  className="input mt-1"
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
              </label>
              <p className="text-xs text-slate-500">
                Leave the deadline blank to use the category and priority target.
              </p>
            </div>
          )}
          {pending && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm">
              <strong>Completion requested</strong>
              <br />
              {c.work_summary}
            </p>
          )}
          <label className="label">
            {pending ? 'Review note' : 'Instructions or reason'}
            <textarea
              className="input mt-1"
              rows={3}
              value={note}
              maxLength={1000}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {pending ? (
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-brand"
                disabled={busy}
                onClick={() => change('Resolved', 'Repair verified.')}
              >
                Verify completion
              </button>
              <button
                className="btn-outline"
                disabled={busy || !note.trim()}
                onClick={() => change('Return for work', 'Returned to staff.')}
              >
                Return for more work
              </button>
            </div>
          ) : (
            <button
              className="btn-primary w-full"
              disabled={busy || !candidates.some((p) => p.id === staff)}
              onClick={() =>
                run(
                  () =>
                    api.post(endpoint + '/assign', {
                      department_id: dept,
                      staff_id: staff,
                      priority,
                      deadline: deadline ? new Date(deadline).toISOString() : null,
                      note,
                      version: c.version,
                    }),
                  'Staff assignment saved.',
                )
              }
            >
              {c.assigned_staff_id ? 'Update assignment' : 'Assign task'}
            </button>
          )}
          <button
            className="btn-danger w-full"
            disabled={busy || !note.trim()}
            onClick={() => change('Rejected', 'Report rejected.')}
          >
            Reject with reason
          </button>
        </>
      )}
    </section>
  );
}

export function CloudStaffActions({ c, onDone }) {
  const { busy, error, run } = useAction(onDone);
  const [note, setNote] = useState(''),
    [progress, setProgress] = useState(c.progress),
    [kind, setKind] = useState('after'),
    [file, setFile] = useState(null),
    [reset, setReset] = useState(0);
  const path = '/complaints/' + c.complaint_code,
    stage = c.raw_status;
  const send = (body, message) =>
    run(() => api.post(path + '/status', { ...body, version: c.version }), message);
  const upload = async () => {
    const fd = new FormData();
    fd.append('kind', kind);
    fd.append('version', c.version);
    fd.append('proof', file);
    if (await run(() => api.post(path + '/proof', fd), 'Evidence saved.')) {
      setFile(null);
      setReset((v) => v + 1);
    }
  };
  return (
    <section className="card space-y-3 p-5" aria-label="Department actions">
      <h3 className="font-bold text-navy-900">Department actions</h3>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {stage === 'assigned' && (
        <button
          disabled={busy}
          className="btn-brand w-full"
          onClick={() => send({ action: 'accept' }, 'Work order accepted.')}
        >
          Accept task
        </button>
      )}
      {stage === 'acknowledged' && (
        <button
          disabled={busy}
          className="btn-brand w-full"
          onClick={() => send({ status: 'In Progress' }, 'Work started.')}
        >
          Start work
        </button>
      )}
      {['acknowledged', 'in_progress'].includes(stage) && (
        <>
          <label className="label">
            Evidence type
            <select className="input mt-1" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="before">Before repair</option>
              <option value="after">After repair</option>
            </select>
          </label>
          <label className="label">
            Evidence photo
            <input
              key={reset}
              type="file"
              className="input mt-1"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setFile(e.target.files[0])}
            />
          </label>
          <button className="btn-outline w-full" disabled={!file || busy} onClick={upload}>
            Upload evidence
          </button>
        </>
      )}
      {stage === 'in_progress' && (
        <>
          <label className="label">
            Progress (%)
            <input
              className="input mt-1"
              type="number"
              min={c.progress}
              max={99}
              value={progress}
              onChange={(e) => setProgress(e.target.value)}
            />
          </label>
          <label className="label">
            Progress note or work summary
            <textarea
              className="input mt-1"
              rows={3}
              value={note}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <button
            className="btn-outline w-full"
            disabled={!note.trim() || busy}
            onClick={() => send({ action: 'progress', progress: Number(progress), note }, 'Progress saved.')}
          >
            Save progress
          </button>
          <button
            className="btn-primary w-full"
            disabled={!note.trim() || busy}
            onClick={() =>
              send(
                { status: 'Resolved', resolution_notes: note },
                'Sent to the administrator for verification.',
              )
            }
          >
            Request completion
          </button>
        </>
      )}
      {stage === 'completion_requested' && (
        <p className="text-sm text-amber-800">
          Completion requested. The administrator will review your evidence.
        </p>
      )}
      {stage === 'verified' && (
        <p className="text-sm text-emerald-800">The administrator verified this repair.</p>
      )}
    </section>
  );
}
