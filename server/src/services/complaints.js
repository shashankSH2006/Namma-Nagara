import { db, tx, nowIso } from '../db.js';
import { LOCALITY, ID_PREFIX, categoryByKey, OPEN_STATUSES } from '../config.js';
import { computeSlaHours, computeDeadline } from './sla.js';
import { checkLocality } from './geo.js';
import { findPossibleDuplicates } from './duplicates.js';
import { publishComplaintChange, publishNotification } from '../events.js';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const deptIdByCode = (code) => db.prepare('SELECT id FROM departments WHERE code = ?').get(code)?.id ?? null;

export function notify(userId, complaintId, message, at = nowIso()) {
  const info = db.prepare('INSERT INTO notifications (user_id, complaint_id, message, created_at) VALUES (?, ?, ?, ?)').run(
    userId, complaintId, message, at
  );
  const code = complaintId ? db.prepare('SELECT complaint_code FROM complaints WHERE id = ?').get(complaintId)?.complaint_code : null;
  publishNotification(userId, { id: Number(info.lastInsertRowid), message, complaint_code: code, created_at: at, is_read: 0 });
}

function notifyDepartment(departmentId, complaintId, message, at) {
  const staff = db.prepare("SELECT id FROM users WHERE role = 'department' AND department_id = ?").all(departmentId);
  staff.forEach((u) => notify(u.id, complaintId, message, at));
}

function notifyAdmins(complaintId, message, at) {
  db.prepare("SELECT id FROM users WHERE role = 'admin'").all().forEach((u) => notify(u.id, complaintId, message, at));
}

/** Backend-generated, never-duplicated complaint code: NN-KSL-2026-0001. Must run inside a transaction. */
function nextComplaintCode(year) {
  const scope = `${LOCALITY.key}-${year}`;
  let row = db.prepare('SELECT last_value FROM id_counters WHERE scope = ?').get(scope);
  if (!row) {
    // Initialise from existing data, so the counter is safe even if the counter table was wiped.
    const max = db
      .prepare('SELECT MAX(CAST(substr(complaint_code, -4) AS INTEGER)) AS m FROM complaints WHERE complaint_code LIKE ?')
      .get(`${ID_PREFIX}-${year}-%`);
    db.prepare('INSERT INTO id_counters (scope, last_value) VALUES (?, ?)').run(scope, max?.m || 0);
    row = { last_value: max?.m || 0 };
  }
  const next = row.last_value + 1;
  db.prepare('UPDATE id_counters SET last_value = ? WHERE scope = ?').run(next, scope);
  return `${ID_PREFIX}-${year}-${String(next).padStart(4, '0')}`;
}

function addHistory(complaintId, from, to, userId, note, at) {
  db.prepare(
    'INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(complaintId, from, to, userId, note || null, at);
}

export function getComplaintById(id) {
  return db.prepare('SELECT * FROM complaints WHERE id = ?').get(id);
}

/**
 * Create a complaint. Validation of locality happens here so every entry point is protected.
 * opts.at / opts.synthetic / opts.silent are used by the seed script.
 */
export function createComplaint(input, opts = {}) {
  const at = opts.at || nowIso();
  const cat = categoryByKey(input.category);
  if (!cat) throw new HttpError(400, 'Invalid category.');

  let distance = null;
  if (input.latitude != null && input.longitude != null) {
    const loc = checkLocality(input.latitude, input.longitude);
    if (!loc.inside) throw new HttpError(422, loc.message, { code: 'OUTSIDE_LOCALITY', distance: loc.distance });
    distance = loc.distance;
  }

  const priority = input.priority || cat.defaultPriority;
  const slaHours = computeSlaHours(cat.key, priority);
  const deadline = computeDeadline(at, slaHours);
  const suggestedDept = deptIdByCode(cat.department);
  const year = new Date(at).getUTCFullYear();

  return tx(() => {
    const code = nextComplaintCode(year);
    const res = db
      .prepare(
        `INSERT INTO complaints (complaint_code, citizen_id, title, description, category, priority, status, capture_lat, capture_lng, zone, locality, ward, pincode,
           location_text, latitude, longitude, distance_from_center_m, suggested_department_id, sla_hours, sla_deadline,
           created_at, updated_at, is_synthetic)
         VALUES (?, ?, ?, ?, ?, ?, 'Submitted', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code, input.citizenId, input.title, input.description, cat.key, priority, input.photoGps?.lat ?? null, input.photoGps?.lng ?? null, input.area?.zone || null, input.area?.locality || LOCALITY.name, input.area?.ward || null, LOCALITY.pincode,
        input.location_text, input.latitude ?? null, input.longitude ?? null, distance, suggestedDept, slaHours, deadline,
        at, at, opts.synthetic ? 1 : 0
      );
    const id = Number(res.lastInsertRowid);
    addHistory(id, null, 'Submitted', input.citizenId, 'Complaint submitted by citizen.', at);

    // Duplicate suggestions for admin review (never auto-reject).
    const dups = findPossibleDuplicates({ ...input, category: cat.key, excludeId: id, before: at });
    for (const d of dups) {
      db.prepare(
        `INSERT OR IGNORE INTO duplicate_suggestions (complaint_id, possible_duplicate_id, score, text_similarity, distance_m, reasons, citizen_acknowledged, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, d.id, d.score, d.text_similarity, d.distance_m, d.reasons.join(' · '), input.acknowledgedDuplicates ? 1 : 0, at);
    }

    if (!opts.silent) {
      notify(input.citizenId, id, `Your complaint ${code} was submitted successfully.`, at);
      notifyAdmins(id, `New complaint ${code} (${cat.label}) needs review.${dups.length ? ' Possible duplicate flagged.' : ''}`, at);
      publishComplaintChange(id, 'created', { duplicates: dups.length });
    }
    return { ...getComplaintById(id), duplicate_count: dups.length };
  });
}

const ADMIN_ALLOWED = {
  Submitted: ['Under Review', 'Rejected'],
  'Under Review': ['Submitted', 'Rejected'], // 'Assigned' happens via assignDepartment
  Assigned: ['Under Review', 'In Progress', 'Resolved', 'Rejected'],
  'In Progress': ['Assigned', 'Resolved', 'Rejected'],
  Resolved: ['In Progress', 'Under Review'], // reopen
  Rejected: ['Under Review'], // reopen
};
const DEPT_ALLOWED = {
  Assigned: ['In Progress', 'Resolved'],
  'In Progress': ['Resolved'],
  Resolved: ['In Progress'], // reopen own work if needed
};

/**
 * Change complaint status with role-based transition rules and full history.
 * user = { id, role, department_id }
 */
export function changeStatus({ complaintId, toStatus, user, note, resolutionNotes, at = nowIso(), silent = false }) {
  return tx(() => {
    const c = getComplaintById(complaintId);
    if (!c) throw new HttpError(404, 'Complaint not found.');
    if (c.status === toStatus) throw new HttpError(400, `Complaint is already "${toStatus}".`);

    const rules = user.role === 'admin' ? ADMIN_ALLOWED : user.role === 'department' ? DEPT_ALLOWED : {};
    if (user.role === 'department' && c.department_id !== user.department_id) {
      throw new HttpError(403, 'This complaint is not assigned to your department.');
    }
    if (!(rules[c.status] || []).includes(toStatus)) {
      throw new HttpError(400, `Cannot change status from "${c.status}" to "${toStatus}" as ${user.role}.`);
    }
    if (toStatus === 'Rejected' && !note?.trim()) throw new HttpError(400, 'A reason is required to reject a complaint.');
    if (toStatus === 'Resolved' && !(resolutionNotes || note)?.trim()) {
      throw new HttpError(400, 'Resolution notes are required to mark a complaint as Resolved.');
    }
    if (['Assigned', 'In Progress', 'Resolved'].includes(toStatus) && !c.department_id) {
      throw new HttpError(400, 'Assign a department first.');
    }

    const resolvedAt = toStatus === 'Resolved' ? at : OPEN_STATUSES.includes(toStatus) ? null : c.resolved_at;
    // A new resolution starts a new citizen-confirmation cycle.
    db.prepare('UPDATE complaints SET status = ?, updated_at = ?, resolved_at = ?, feedback_at = CASE WHEN ? = \'Resolved\' THEN NULL ELSE feedback_at END WHERE id = ?')
      .run(toStatus, at, resolvedAt, toStatus, c.id);
    addHistory(c.id, c.status, toStatus, user.id, note, at);

    if (toStatus === 'Resolved') {
      db.prepare('INSERT INTO resolution_records (complaint_id, department_id, resolved_by, notes, created_at) VALUES (?, ?, ?, ?, ?)').run(
        c.id, c.department_id, user.id, (resolutionNotes || note).trim(), at
      );
    }
    if (!silent) {
      const msg = {
        'Under Review': `Your complaint ${c.complaint_code} is now under review.`,
        'In Progress': `Work has started on your complaint ${c.complaint_code}.`,
        Resolved: `Good news! Your complaint ${c.complaint_code} has been resolved.`,
        Rejected: `Your complaint ${c.complaint_code} was rejected. Reason: ${note}`,
        Assigned: `Your complaint ${c.complaint_code} is assigned to a department.`,
        Submitted: `Your complaint ${c.complaint_code} was moved back to Submitted.`,
      }[toStatus];
      notify(c.citizen_id, c.id, msg, at);
      if (user.role === 'department') notifyAdmins(c.id, `${c.complaint_code} updated to "${toStatus}" by department.`, at);
      publishComplaintChange(c.id, 'status', { from: c.status, to: toStatus, by_role: user.role });
    }
    return getComplaintById(c.id);
  });
}

/**
 * Final workflow step: the citizen confirms the fix (with a 1–5 rating) or reports it is NOT fixed,
 * which reopens the complaint to the same department (In Progress) and alerts the admin.
 */
export function citizenFeedback({ complaintId, user, resolved, rating, comment, at = nowIso(), silent = false }) {
  const notifyAdmins_ = silent ? () => {} : notifyAdmins;
  const notifyDepartment_ = silent ? () => {} : notifyDepartment;
  const result = tx(() => {
    const c = getComplaintById(complaintId);
    if (!c) throw new HttpError(404, 'Complaint not found.');
    if (c.citizen_id !== user.id) throw new HttpError(403, 'Only the person who reported this complaint can confirm it.');
    if (c.status !== 'Resolved') throw new HttpError(400, 'You can confirm only after the department marks the complaint as Resolved.');
    if (c.feedback_at) throw new HttpError(400, 'You have already responded to this resolution.');
    const text = (comment || '').trim().slice(0, 1000);
    const dept = c.department_id ? db.prepare('SELECT name FROM departments WHERE id = ?').get(c.department_id) : null;
    if (resolved) {
      const r = Number(rating);
      if (!Number.isInteger(r) || r < 1 || r > 5) throw new HttpError(400, 'Please give a rating from 1 to 5 stars.');
      db.prepare('INSERT INTO citizen_feedback (complaint_id, citizen_id, resolved_ok, rating, comment, created_at) VALUES (?, ?, 1, ?, ?, ?)').run(c.id, user.id, r, text || null, at);
      db.prepare('UPDATE complaints SET feedback_at = ?, feedback_rating = ?, updated_at = ? WHERE id = ?').run(at, r, at, c.id);
      addHistory(c.id, 'Resolved', 'Resolved', user.id, `Citizen confirmed the fix (${r}/5 stars).${text ? ` "${text}"` : ''} Complaint closed.`, at);
      notifyAdmins_(c.id, `Citizen confirmed ${c.complaint_code} is fixed (${r}/5).`, at);
      if (c.department_id) notifyDepartment_(c.department_id, c.id, `Citizen confirmed your fix for ${c.complaint_code} (${r}/5 stars).`, at);
      return { c, action: 'confirmed' };
    }
    if (text.length < 5) throw new HttpError(400, 'Please tell us what is still wrong (at least 5 characters).');
    db.prepare('INSERT INTO citizen_feedback (complaint_id, citizen_id, resolved_ok, comment, created_at) VALUES (?, ?, 0, ?, ?)').run(c.id, user.id, text, at);
    db.prepare("UPDATE complaints SET status = 'In Progress', resolved_at = NULL, feedback_at = NULL, reopen_count = reopen_count + 1, updated_at = ? WHERE id = ?").run(at, c.id);
    addHistory(c.id, 'Resolved', 'In Progress', user.id, `Citizen reported the issue is NOT fixed: "${text}". Reopened to ${dept?.name || 'the department'}.`, at);
    notifyAdmins_(c.id, `${c.complaint_code} was REOPENED by the citizen: "${text.slice(0, 80)}"`, at);
    if (c.department_id) notifyDepartment_(c.department_id, c.id, `${c.complaint_code} reopened by the citizen: "${text.slice(0, 80)}"`, at);
    return { c, action: 'reopened' };
  });
  publishComplaintChange(result.c.id, 'feedback', { decision: result.action, to: result.action === 'reopened' ? 'In Progress' : 'Resolved' });
  return getComplaintById(result.c.id);
}

/** Admin assigns (or reassigns) a complaint to a department. */
export function assignDepartment({ complaintId, departmentId, user, note, priority, at = nowIso(), silent = false }) {
  return tx(() => {
    const c = getComplaintById(complaintId);
    if (!c) throw new HttpError(404, 'Complaint not found.');
    if (['Resolved', 'Rejected'].includes(c.status)) throw new HttpError(400, `Cannot assign a ${c.status.toLowerCase()} complaint. Reopen it first.`);
    const dept = db.prepare('SELECT * FROM departments WHERE id = ?').get(departmentId);
    if (!dept) throw new HttpError(400, 'Invalid department.');

    let slaHours = c.sla_hours;
    let deadline = c.sla_deadline;
    let newPriority = c.priority;
    if (priority && priority !== c.priority) {
      newPriority = priority;
      slaHours = computeSlaHours(c.category, priority);
      deadline = computeDeadline(c.created_at, slaHours);
    }

    const fromStatus = c.status;
    const toStatus = ['Submitted', 'Under Review'].includes(c.status) ? 'Assigned' : c.status;
    db.prepare(
      'UPDATE complaints SET department_id = ?, status = ?, assigned_at = ?, updated_at = ?, priority = ?, sla_hours = ?, sla_deadline = ? WHERE id = ?'
    ).run(dept.id, toStatus, at, at, newPriority, slaHours, deadline, c.id);
    // Official work order number: WO-ROADS-2026-0007 (per department, per year).
    const year = new Date(at).getUTCFullYear();
    const woPrefix = `WO-${dept.code}-${year}-`;
    const lastWo = db.prepare('SELECT work_order_no FROM complaint_assignments WHERE work_order_no LIKE ? ORDER BY id DESC LIMIT 1').get(`${woPrefix}%`);
    const workOrder = `${woPrefix}${String((lastWo ? Number(lastWo.work_order_no.slice(woPrefix.length)) : 0) + 1).padStart(4, '0')}`;
    db.prepare('INSERT INTO complaint_assignments (complaint_id, department_id, assigned_by, note, work_order_no, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      c.id, dept.id, user.id, note || null, workOrder, at
    );
    const reassigned = c.department_id && c.department_id !== dept.id;
    addHistory(
      c.id, fromStatus, toStatus, user.id,
      // Instructions are internal (stored on the assignment), so they are not copied into the citizen-visible history.
      `${reassigned ? 'Reassigned' : 'Assigned'} to ${dept.name}. Work order ${workOrder} issued.`, at
    );
    if (!silent) {
      notify(c.citizen_id, c.id, `Your complaint ${c.complaint_code} has been assigned to the ${dept.name}.`, at);
      notifyDepartment(dept.id, c.id, `Work order ${workOrder} for ${c.complaint_code} (${newPriority} priority)${note ? `: "${note.length > 80 ? note.slice(0, 77) + '…' : note}"` : ''}`, at);
      publishComplaintChange(c.id, 'assigned', { department: dept.name, previous_department_id: c.department_id });
    }
    return getComplaintById(c.id);
  });
}
