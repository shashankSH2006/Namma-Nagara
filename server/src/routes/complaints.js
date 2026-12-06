import fsPhoto from 'node:fs';
import {jpegGPS} from '../services/photoGPS.js';
import {haversineMeters} from '../services/geo.js';
import { Router } from 'express';
import { db, nowIso } from '../db.js';
import { requireAuth, requireRole, canViewComplaint } from '../auth.js';
import { imageUpload, verifyUploadedImages, discardFiles } from '../upload.js';
import { STATUSES, PRIORITIES, categoryByKey, reportArea, LOCALITY, actionOwner } from '../config.js';
import { createComplaint, changeStatus, assignDepartment, citizenFeedback, HttpError, getComplaintById } from '../services/complaints.js';
import { findPossibleDuplicates } from '../services/duplicates.js';
import { checkLocality } from '../services/geo.js';
import { slaState, computeSlaHours, computeDeadline } from '../services/sla.js';
import { buildComplaintFilters } from '../services/filters.js';
import { publishComplaintChange } from '../events.js';

const router = Router();
router.use(requireAuth);

const LIST_SELECT = `
  SELECT c.*, d.name AS department_name, d.code AS department_code,
         sd.name AS suggested_department_name, u.name AS citizen_name,
         (SELECT a.id FROM complaint_attachments a WHERE a.complaint_id = c.id AND a.kind = 'complaint' ORDER BY a.id LIMIT 1) AS thumb_id,
         (SELECT COUNT(*) FROM duplicate_suggestions ds WHERE ds.complaint_id = c.id AND ds.status = 'pending') AS pending_duplicates,
         (SELECT ca.note FROM complaint_assignments ca WHERE ca.complaint_id = c.id ORDER BY ca.id DESC LIMIT 1) AS instructions,
         (SELECT ca.work_order_no FROM complaint_assignments ca WHERE ca.complaint_id = c.id ORDER BY ca.id DESC LIMIT 1) AS work_order_no,
         (SELECT u2.name FROM complaint_assignments ca JOIN users u2 ON u2.id = ca.assigned_by WHERE ca.complaint_id = c.id ORDER BY ca.id DESC LIMIT 1) AS instructions_by
    FROM complaints c
    LEFT JOIN departments d ON d.id = c.department_id
    LEFT JOIN departments sd ON sd.id = c.suggested_department_id
    LEFT JOIN users u ON u.id = c.citizen_id`;

export function decorate(c, user) {
  const out = {
    ...c, sla_state: slaState(c), category_label: categoryByKey(c.category)?.label || c.category,
    now_with: actionOwner(c, c.department_name),
  };
  if (user.role === 'citizen') {
    // Internal admin → department instructions are not shown to citizens.
    delete out.citizen_name;
    delete out.instructions;
    delete out.instructions_by;
  }
  return out;
}

function parseCoord(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function loadByCode(req) {
  const code = String(req.params.code || '').toUpperCase();
  const c = db.prepare('SELECT * FROM complaints WHERE complaint_code = ?').get(code);
  if (!c) throw new HttpError(404, `No complaint found with ID ${code}.`);
  if (!canViewComplaint(req.user, c)) throw new HttpError(403, 'You do not have access to this complaint.');
  return c;
}

// ---------- List (role-scoped) ----------
router.get('/', (req, res) => {
  const { where, params } = buildComplaintFilters(req.query, req.user);
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const sort = { oldest: 'c.created_at ASC', deadline: 'c.sla_deadline ASC', updated: 'c.updated_at DESC' }[req.query.sort] || 'c.created_at DESC';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM complaints c WHERE ${where}`).get(params).n;
  const rows = db.prepare(`${LIST_SELECT} WHERE ${where} ORDER BY ${sort} LIMIT ${limit} OFFSET ${offset}`).all(params);
  res.json({ total, items: rows.map((r) => decorate(r, req.user)) });
});

// ---------- Locality + duplicate pre-checks (used before final submission) ----------
router.post('/check-location', (req, res) => {
  const lat = parseCoord(req.body?.latitude);
  const lng = parseCoord(req.body?.longitude);
  if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) return res.status(400).json({ error: 'Latitude and longitude are required.' });
  res.json(checkLocality(lat, lng));
});

router.post('/check-duplicates', requireRole('citizen', 'admin'), (req, res) => {
  const { title = '', description = '', category, location_text = '' } = req.body || {};
  const latitude = parseCoord(req.body?.latitude);
  const longitude = parseCoord(req.body?.longitude);
  if (!categoryByKey(category)) return res.status(400).json({ error: 'Select a valid category.' });
  const matches = findPossibleDuplicates({
    title, description, category, location_text,
    latitude: Number.isNaN(latitude) ? null : latitude,
    longitude: Number.isNaN(longitude) ? null : longitude,
  });
  res.json({ matches });
});

// ---------- Submit ----------
router.post('/', requireRole('citizen'), imageUpload.array('images', 3), (req, res) => {
  const files = req.files || [];
  try {
    verifyUploadedImages(files);
    const b = req.body || {};
    const title = String(b.title || '').trim();
    const description = String(b.description || '').trim();
    const category = String(b.category || '');
    const location_text = String(b.location_text || '').trim();
    const latitude = parseCoord(b.latitude);
    const longitude = parseCoord(b.longitude);

    if (!files.length || latitude == null || longitude == null) throw new HttpError(400,'A photo with GPS and an issue pin are required.');
    let photoGps;
    for (const file of files) {
      const gps = jpegGPS(fsPhoto.readFileSync(file.path));
      photoGps ??= gps;
      if (haversineMeters(latitude,longitude,gps.lat,gps.lng)>5) throw new HttpError(400,'Pin must be within 5 metres of the photo GPS.');
    }
    const fields = {};
    if (title.length < 5 || title.length > 120) fields.title = 'Title must be 5–120 characters.';
    if (description.length < 15 || description.length > 2000) fields.description = 'Description must be 15–2000 characters.';
    if (!categoryByKey(category)) fields.category = 'Select a category.';
    if (location_text.length < 3 || location_text.length > 200) fields.location_text = 'Describe the location (3–200 characters).';
    if (Number.isNaN(latitude) || Number.isNaN(longitude) || (latitude == null) !== (longitude == null)) fields.location = 'Invalid map coordinates.';
    if (Object.keys(fields).length) throw new HttpError(400, 'Please fix the highlighted fields.', { fields });

    // Server-side duplicate warning: citizen must explicitly acknowledge before we accept.
    const acknowledged = b.acknowledged_duplicates === 'true' || b.acknowledged_duplicates === true;
    if (!acknowledged) {
      const matches = findPossibleDuplicates({ title, description, category, location_text, latitude, longitude });
      if (matches.length) throw new HttpError(409, 'Possible duplicate complaints found.', { code: 'POSSIBLE_DUPLICATE', matches });
    }

    const complaint = createComplaint({
      photoGps, area: reportArea(b), citizenId: req.user.id, title, description, category, location_text, latitude, longitude, acknowledgedDuplicates: acknowledged,
    });
    const ins = db.prepare(
      "INSERT INTO complaint_attachments (complaint_id, uploaded_by, kind, stored_name, original_name, mime_type, size_bytes, created_at) VALUES (?, ?, 'complaint', ?, ?, ?, ?, ?)"
    );
    files.forEach((f) => ins.run(complaint.id, req.user.id, f.filename, f.originalname.slice(0, 200), f.mimetype, f.size, nowIso()));
    res.status(201).json({ complaint: decorate(complaint, req.user) });
  } catch (err) {
    discardFiles(files);
    throw err;
  }
});

// ---------- Detail ----------
router.get('/:code', (req, res) => {
  const c = loadByCode(req);
  const user = req.user;
  const full = db.prepare(`${LIST_SELECT} WHERE c.id = ?`).get(c.id);
  const history = db
    .prepare(
      `SELECT h.*, u.name AS changed_by_name, u.role AS changed_by_role
         FROM complaint_status_history h LEFT JOIN users u ON u.id = h.changed_by
        WHERE h.complaint_id = ? ORDER BY h.created_at ASC, h.id ASC`
    )
    .all(c.id);
  const attachments = db
    .prepare('SELECT id, kind, original_name, mime_type, size_bytes, created_at FROM complaint_attachments WHERE complaint_id = ? ORDER BY id')
    .all(c.id);
  const assignments = db
    .prepare(
      `SELECT a.*, d.name AS department_name, u.name AS assigned_by_name FROM complaint_assignments a
         JOIN departments d ON d.id = a.department_id LEFT JOIN users u ON u.id = a.assigned_by
        WHERE a.complaint_id = ? ORDER BY a.created_at`
    )
    .all(c.id);
  const resolutions = db
    .prepare(
      `SELECT r.*, u.name AS resolved_by_name FROM resolution_records r LEFT JOIN users u ON u.id = r.resolved_by
        WHERE r.complaint_id = ? ORDER BY r.created_at`
    )
    .all(c.id);

  let duplicates = [];
  if (user.role === 'admin') {
    duplicates = db
      .prepare(
        `SELECT ds.*, o.complaint_code AS other_code, o.title AS other_title, o.status AS other_status, o.category AS other_category
           FROM duplicate_suggestions ds JOIN complaints o ON o.id = ds.possible_duplicate_id
          WHERE ds.complaint_id = ? ORDER BY ds.score DESC`
      )
      .all(c.id);
  }
  const feedback = db.prepare('SELECT resolved_ok, rating, comment, created_at FROM citizen_feedback WHERE complaint_id = ? ORDER BY id').all(c.id);
  const duplicateOf = c.duplicate_of_id ? db.prepare('SELECT complaint_code, status FROM complaints WHERE id = ?').get(c.duplicate_of_id) : null;

  // Hide staff identities from citizens, show role labels instead.
  const roleLabel = { citizen: 'You', admin: 'Administrator', department: 'Department staff' };
  const safeHistory = history.map((h) =>
    user.role === 'citizen' ? { ...h, changed_by_name: roleLabel[h.changed_by_role] || 'System', changed_by: undefined } : h
  );

  res.json({
    complaint: decorate(full, user),
    history: safeHistory,
    attachments,
    assignments: user.role === 'citizen' ? assignments.map(({ assigned_by_name, assigned_by, note, ...a }) => a) : assignments,
    resolutions: user.role === 'citizen' ? resolutions.map(({ resolved_by_name, resolved_by, ...r }) => r) : resolutions,
    duplicates,
    duplicate_of: duplicateOf,
    feedback,
  });
});

// ---------- Status updates (admin + department), with optional proof upload ----------
router.post('/:code/status', requireRole('admin', 'department'), imageUpload.array('proof', 3), (req, res) => {
  const files = req.files || [];
  try {
    verifyUploadedImages(files);
    const c = loadByCode(req);
    const status = String(req.body?.status || '');
    if (!STATUSES.includes(status)) throw new HttpError(400, 'Invalid status.');
    const note = req.body?.note ? String(req.body.note).trim().slice(0, 1000) : null;
    const resolutionNotes = req.body?.resolution_notes ? String(req.body.resolution_notes).trim().slice(0, 2000) : null;
    const updated = changeStatus({ complaintId: c.id, toStatus: status, user: req.user, note, resolutionNotes });
    const ins = db.prepare(
      "INSERT INTO complaint_attachments (complaint_id, uploaded_by, kind, stored_name, original_name, mime_type, size_bytes, created_at) VALUES (?, ?, 'resolution', ?, ?, ?, ?, ?)"
    );
    files.forEach((f) => ins.run(c.id, req.user.id, f.filename, f.originalname.slice(0, 200), f.mimetype, f.size, nowIso()));
    res.json({ complaint: decorate(updated, req.user) });
  } catch (err) {
    discardFiles(files);
    throw err;
  }
});

// Upload proof of resolution without changing status.
router.post('/:code/proof', requireRole('admin', 'department'), imageUpload.array('proof', 3), (req, res) => {
  const files = req.files || [];
  try {
    verifyUploadedImages(files);
    const c = loadByCode(req);
    if (!files.length) throw new HttpError(400, 'Choose at least one image to upload.');
    const ins = db.prepare(
      "INSERT INTO complaint_attachments (complaint_id, uploaded_by, kind, stored_name, original_name, mime_type, size_bytes, created_at) VALUES (?, ?, 'resolution', ?, ?, ?, ?, ?)"
    );
    files.forEach((f) => ins.run(c.id, req.user.id, f.filename, f.originalname.slice(0, 200), f.mimetype, f.size, nowIso()));
    db.prepare('UPDATE complaints SET updated_at = ? WHERE id = ?').run(nowIso(), c.id);
    publishComplaintChange(c.id, 'proof', { count: files.length });
    res.status(201).json({ ok: true, uploaded: files.length });
  } catch (err) {
    discardFiles(files);
    throw err;
  }
});

// ---------- Citizen confirmation of the fix (final workflow step) ----------
router.post('/:code/feedback', requireRole('citizen'), (req, res) => {
  const c = loadByCode(req);
  const updated = citizenFeedback({
    complaintId: c.id, user: req.user, resolved: req.body?.resolved === true || req.body?.resolved === 'true',
    rating: req.body?.rating, comment: req.body?.comment,
  });
  res.json({ complaint: decorate(updated, req.user) });
});

// ---------- Assignment (admin only) ----------
router.post('/:code/assign', requireRole('admin'), (req, res) => {
  const c = loadByCode(req);
  const departmentId = Number(req.body?.department_id);
  const priority = req.body?.priority && PRIORITIES.includes(req.body.priority) ? req.body.priority : undefined;
  const note = req.body?.note ? String(req.body.note).trim().slice(0, 1000) : null;
  if (!departmentId) throw new HttpError(400, 'Select a department.');
  const updated = assignDepartment({ complaintId: c.id, departmentId, user: req.user, note, priority });
  res.json({ complaint: decorate(updated, req.user) });
});

// ---------- Priority (admin only) ----------
router.patch('/:code/priority', requireRole('admin'), (req, res) => {
  const c = loadByCode(req);
  const priority = req.body?.priority;
  if (!PRIORITIES.includes(priority)) throw new HttpError(400, 'Invalid priority.');
  const slaHours = computeSlaHours(c.category, priority);
  const deadline = computeDeadline(c.created_at, slaHours);
  const at = nowIso();
  db.prepare('UPDATE complaints SET priority = ?, sla_hours = ?, sla_deadline = ?, updated_at = ? WHERE id = ?').run(priority, slaHours, deadline, at, c.id);
  db.prepare('INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    c.id, c.status, c.status, req.user.id, `Priority changed from ${c.priority} to ${priority}. New demo SLA: ${slaHours} h.`, at
  );
  publishComplaintChange(c.id, 'priority', { priority });
  res.json({ complaint: decorate(getComplaintById(c.id), req.user) });
});

export const localityInfo = LOCALITY;
export default router;
