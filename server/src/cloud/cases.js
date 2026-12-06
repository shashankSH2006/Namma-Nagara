import { Router } from 'express';
import { upload, digest, jpegGPS, putPhoto, staffPhoto } from './photos.js';
import { call, pages, Problem, read, requireRole, rpc, uuid } from './connection.js';
import {
  codeOf,
  department,
  filterTickets,
  getTicket,
  listTickets,
  phase,
  ticket,
  version,
} from './model.js';
import { haversineMeters, checkLocality } from '../services/geo.js';
import { computeDeadline, computeSlaHours } from '../services/sla.js';
import { categoryByKey, reportArea, PRIORITIES } from '../config.js';

const router = Router();
const role =
  (...roles) =>
  (req, res, next) => {
    requireRole(req, ...roles);
    next();
  };
const coord = (value, min, max) => {
  if (
    value === null ||
    value === undefined ||
    String(value).trim() === '' ||
    !Number.isFinite(Number(value)) ||
    Number(value) < min ||
    Number(value) > max
  )
    throw new Problem(400, 'Choose a valid map location.');
  return Number(value);
};
const point = (b) => ({ lat: coord(b.latitude, -90, 90), lng: coord(b.longitude, -180, 180) });
const matchScore = (distance) => Math.max(0.5, 1 - distance / 200);
async function nearby(token, cat, loc) {
  const matches = await rpc(token, 'nn_nearby', { p_category: cat, p_lat: loc.lat, p_lng: loc.lng });
  return matches.map((m) => ({
    ...m,
    title: categoryByKey(m.category)?.label || m.category,
    location_text: 'Nearby report',
    score: matchScore(m.distance_m),
    reasons: ['Same category', m.distance_m + ' m away'],
  }));
}

router.get('/', async (req, res) => {
  const rows = filterTickets(await listTickets(req), req.query);
  const order = req.query.sort;
  rows.sort((a, b) =>
    order === 'deadline'
      ? Date.parse(a.sla_deadline) - Date.parse(b.sla_deadline)
      : order === 'oldest'
        ? Date.parse(a.created_at) - Date.parse(b.created_at)
        : Date.parse(order === 'updated' ? b.updated_at : b.created_at) -
          Date.parse(order === 'updated' ? a.updated_at : a.created_at),
  );
  const offset = Math.max(0, Number(req.query.offset) || 0),
    limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
  res.json({ total: rows.length, items: rows.slice(offset, offset + limit) });
});
router.post('/check-location', (req, res) => {
  const { lat, lng } = point(req.body);
  res.json(checkLocality(lat, lng));
});
router.post('/check-duplicates', role('citizen', 'admin'), async (req, res) =>
  res.json({ matches: await nearby(req.token, req.body.category, point(req.body)) }),
);
router.post('/', role('citizen'), upload.single('images'), async (req, res) => {
  const b = req.body || {},
    id = b.request_id,
    file = req.file;
  if (!uuid(id) || !file) throw new Problem(400, 'Take a live photo and try submitting again.');
  const loc = point(b),
    area = checkLocality(loc.lat, loc.lng);
  if (!area.inside) throw new Problem(400, area.message);
  const selectedArea = reportArea(b);
  const title = String(b.title || '').trim(),
    description = String(b.description || '').trim(),
    landmark = String(b.location_text || '').trim();
  if (
    title.length < 5 ||
    title.length > 120 ||
    description.length < 15 ||
    description.length > 2000 ||
    landmark.length < 3 ||
    landmark.length > 200 ||
    !categoryByKey(b.category)
  )
    throw new Problem(400, 'Check the title, category, description and location.');
  const gps = jpegGPS(file.buffer),
    accuracy = Number(b.capture_accuracy);
  if (
    !b.capture_accuracy ||
    !Number.isFinite(accuracy) ||
    accuracy < 0 ||
    !Number.isFinite(Date.parse(b.captured_at))
  )
    throw new Problem(400, 'Retake the photo to record its time and GPS accuracy.');
  if (haversineMeters(loc.lat,loc.lng,gps.lat,gps.lng)>5) throw new Problem(400,"Pin must be within 5 metres of the photo GPS.");
  const hash = digest(file.buffer),
    path = 'incoming/' + req.user.id + '/' + id + '/' + hash + '.jpg';
  const [committed] = await read(req.token, 'complaints', { select: 'id', id: 'eq.' + id, limit: 1 });
  if (!committed) await putPhoto(req.token, path, file.buffer, 'image/jpeg');
  try {
    await rpc(req.token, 'nn_submit_area_report', {
      p_area: selectedArea,
      p_id: id,
      p_title: title,
      p_category: b.category,
      p_description: description,
      p_landmark: landmark,
      p_lat: loc.lat,
      p_lng: loc.lng,
      p_capture_lat: gps.lat,
      p_capture_lng: gps.lng,
      p_accuracy: accuracy,
      p_captured_at: b.captured_at,
      p_hash: hash,
      p_ack: b.acknowledged_duplicates === 'true',
    });
  } catch (err) {
    if (err.status >= 400 && err.status < 500) {
      // Storage RLS permits deletion only while this object has no committed evidence row.
      await call('/storage/v1/object/complaint-evidence', {
        method: 'DELETE',
        token: req.token,
        body: { prefixes: [path] },
      }).catch(() => {});
    }
    if (err.message === 'POSSIBLE_DUPLICATE')
      throw new Problem(409, 'A similar complaint already exists.', {
        code: 'POSSIBLE_DUPLICATE',
        matches: await nearby(req.token, b.category, loc),
      });
    throw err;
  }
  const [row] = await read(req.token, 'nn_area_cases', { select: '*', id: 'eq.' + id });
  res.status(201).json({ complaint: ticket(row, req.user) });
});

export async function duplicates(token, filters = {}) {
  const rows = await pages(token, 'nn_duplicate_queue', { ...filters, order: 'id.desc' });
  return rows.map((d) => ({
    ...d,
    score: matchScore(d.distance_m),
    reasons: 'Same category · ' + d.distance_m + ' m apart',
  }));
}
router.get('/:code', async (req, res) => {
  const c = await getTicket(req),
    filter = { complaint_id: 'eq.' + c.id };
  const [events, photos, orders, feedback, dups, linked] = await Promise.all([
    pages(req.token, 'complaint_history', { ...filter, order: 'created_at.asc,id.asc' }),
    pages(req.token, 'complaint_evidence', {
      ...filter,
      select: 'id,kind,created_at,mime',
      ready_at: 'not.is.null',
      order: 'created_at.asc,id.asc',
    }),
    req.user.role === 'citizen' ? [] : pages(req.token, 'nn_work_orders', { ...filter, order: 'id.desc' }),
    pages(req.token, 'nn_feedback', { ...filter, order: 'id.desc' }),
    req.user.role === 'admin' ? duplicates(req.token, filter) : [],
    c.original_id
      ? read(req.token, 'complaints', {
          select: 'reference,created_at,status,nn_review',
          id: 'eq.' + c.original_id,
        })
      : [],
  ]);
  let previous = null;
  const history = events.map((h) => {
    const to = phase[h.event] || previous || 'Submitted';
    const actor = ['assigned', 'verified', 'review', 'rejected', 'duplicate_review'].includes(h.event)
      ? 'Administrator'
      : h.actor_id === req.user.id
        ? 'You'
        : h.event === 'submitted' || h.event === 'confirmed'
          ? 'Resident'
          : 'Field team';
    const entry = {
      id: h.id,
      from_status: previous,
      to_status: to,
      created_at: h.created_at,
      changed_by_name: actor,
      note:
        h.event === 'assigned' && req.user.role === 'citizen'
          ? 'A work order was assigned.'
          : h.note || h.event.replaceAll('_', ' '),
    };
    previous = to;
    return entry;
  });
  res.json({
    complaint: c,
    history,
    attachments: photos.map((p) => ({
      ...p,
      original_name: p.kind + ' photo',
      kind: p.kind === 'reported' ? 'complaint' : 'resolution',
    })),
    resolutions: events
      .filter((h) => h.event === 'completion_requested')
      .map((h) => ({ id: h.id, notes: h.note, created_at: h.created_at })),
    assignments: orders.map((o) => ({
      ...o,
      work_order_no: 'WO-' + o.id,
      department_name: department(o.department)?.name,
      assigned_by_name: 'Administrator',
    })),
    duplicates: dups,
    duplicate_of: linked[0] ? { complaint_code: codeOf(linked[0]), status: phase[linked[0].status] } : null,
    feedback,
  });
});
router.post('/:code/assign', role('admin'), async (req, res) => {
  const c = await getTicket(req),
    b = req.body,
    priority = b.priority;
  if (!PRIORITIES.includes(priority) || !department(b.department_id) || !uuid(b.staff_id))
    throw new Problem(400, 'Select a department, staff member and priority.');
  const deadline = b.deadline
    ? new Date(b.deadline)
    : new Date(computeDeadline(new Date().toISOString(), computeSlaHours(c.category, priority)));
  if (!Number.isFinite(deadline.getTime())) throw new Problem(400, 'Enter a valid deadline.');
  await rpc(req.token, 'nn_admin_update', {
    p_id: c.id,
    p_version: version(b),
    p_action: 'assign',
    p_staff: b.staff_id,
    p_department: Number(b.department_id),
    p_priority: priority,
    p_deadline: deadline.toISOString(),
    p_note: String(b.note || ''),
  });
  res.json({ ok: true });
});
router.post('/:code/status', role('admin', 'department'), upload.array('proof', 3), async (req, res) => {
  const b = req.body,
    c = await getTicket(req),
    v = version(b),
    note = String(b.note || b.resolution_notes || '').trim();
  if (c.version !== v) throw new Problem(409, 'Complaint changed. Refresh and retry.');
  if (req.user.role === 'admin') {
    const action = {
      'Under Review': 'review',
      Rejected: 'reject',
      Resolved: 'verify',
      'Return for work': 'return',
    }[b.status];
    if (!action) throw new Problem(400, 'Choose a valid administrator action.');
    await rpc(req.token, 'nn_admin_update', { p_id: c.id, p_version: v, p_action: action, p_note: note });
  } else if (b.status === 'In Progress') {
    await rpc(req.token, 'nn_start', { p_id: c.id, p_version: v, p_note: note });
  } else if (b.status === 'Resolved') {
    for (const file of req.files || []) await staffPhoto(req, c, file, 'after');
    await rpc(req.token, 'cp_staff_action', {
      p_id: c.id,
      p_expected_version: v,
      p_action: 'submit',
      p_note: note,
    });
  } else if (['accept', 'progress'].includes(b.action)) {
    await rpc(req.token, 'cp_staff_action', {
      p_id: c.id,
      p_expected_version: v,
      p_action: b.action,
      p_note: note,
      p_progress: b.action === 'progress' ? Number(b.progress) : null,
    });
  } else throw new Problem(400, 'Choose a valid staff action.');
  res.json({ ok: true });
});
router.post('/:code/proof', role('department'), upload.array('proof', 3), async (req, res) => {
  const c = await getTicket(req),
    kind = req.body.kind;
  if (version(req.body) !== c.version) throw new Problem(409, 'Refresh the task and retry.');
  if (!['before', 'after'].includes(kind) || !req.files.length)
    throw new Problem(400, 'Select a before or after photo.');
  for (const file of req.files) await staffPhoto(req, c, file, kind);
  res.status(201).json({ ok: true, uploaded: req.files.length });
});
router.post('/:code/feedback', role('citizen'), async (req, res) => {
  const c = await getTicket(req),
    b = req.body;
  await rpc(req.token, 'nn_citizen_feedback', {
    p_id: c.id,
    p_version: version(b),
    p_resolved: b.resolved,
    p_rating: b.resolved ? Number(b.rating) : null,
    p_comment: String(b.comment || ''),
  });
  res.json({ ok: true });
});
export default router;
