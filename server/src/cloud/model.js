import {
  CATEGORIES,
  DEPARTMENTS,
  DUPLICATE,
  LOCALITY,
  OPEN_STATUSES,
  PRIORITIES,
  PRIORITY_SLA_FACTOR,
  STATUSES,
  UPLOADS,
  actionOwner,
  categoryByKey,
} from '../config.js';
import { computeDeadline, computeSlaHours, slaState } from '../services/sla.js';
import { pages, Problem, read } from './connection.js';

export const departments = DEPARTMENTS.map((d, i) => ({ ...d, id: i + 1 }));
export const department = (id) => departments.find((d) => d.id === Number(id));
export const meta = {
  backend: 'supabase',
  locality: LOCALITY,
  categories: CATEGORIES.map((c) => ({
    ...c,
    departmentCode: c.department,
    departmentId: departments.find((d) => d.code === c.department)?.id,
  })),
  departments,
  statuses: STATUSES,
  priorities: PRIORITIES,
  prioritySlaFactor: PRIORITY_SLA_FACTOR,
  duplicate: { ...DUPLICATE, maxDistanceMeters: 100 },
  uploads: { maxBytes: UPLOADS.maxBytes, allowedExt: UPLOADS.allowedExt },
  staff: { emailDomain: '', idExample: '' },
};
export const profile = (p) => ({
  id: p.id,
  name: p.display_name,
  role: p.role === 'staff' ? 'department' : p.role,
  email: p.email,
  phone: p.nn_phone || '',
  is_active: p.nn_active,
  department_id: p.nn_department,
  department: department(p.nn_department),
  created_at: p.created_at,
  last_login_at: p.last_login_at,
  complaints: p.complaints || 0,
  must_change_password: false,
  cloud: true,
});
const legacyCategories = {
  'road damage': 'roads',
  'water leak': 'water',
  streetlight: 'streetlights',
  sanitation: 'garbage',
};
export const categoryKey = (v) => legacyCategories[v.toLowerCase()] || v.toLowerCase();
export const phase = {
  submitted: 'Submitted',
  review: 'Under Review',
  assigned: 'Assigned',
  acknowledged: 'Assigned',
  in_progress: 'In Progress',
  completion_requested: 'In Progress',
  verified: 'Resolved',
  rejected: 'Rejected',
  returned: 'In Progress',
  confirmed: 'Resolved',
};
export const codeOf = (c) =>
  'NN-KSL-' + new Date(c.created_at).getUTCFullYear() + '-' + String(c.reference).padStart(4, '0');
export function referenceOf(code) {
  const match = /^(?:NN-KSL-\d{4}-|CP-)(\d+)$/i.exec(code);
  if (!match || !Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1)
    throw new Problem(400, 'Enter a valid complaint ID.');
  return Number(match[1]);
}
export function ticket(row, user) {
  const category = categoryKey(row.category),
    cat = categoryByKey(category) || categoryByKey('other');
  const suggested = departments.find((d) => d.code === cat.department);
  const dept = row.assigned_staff_id ? department(row.nn_department) || suggested : null;
  const priority = { Urgent: 'Critical', High: 'High', Normal: row.nn_low_priority ? 'Low' : 'Medium' }[
    row.priority
  ];
  const status =
    row.nn_review === 'rejected'
      ? 'Rejected'
      : row.status === 'submitted' && row.nn_review === 'review'
        ? 'Under Review'
        : phase[row.status];
  const sla_hours = computeSlaHours(category, priority);
  const c = {
    id: row.id,
    complaint_code: codeOf(row),
    version: row.version,
    cloud: true,
    raw_status: row.status,
    status,
    category,
    category_label: cat.label,
    title: row.nn_title || row.landmark || cat.label,
    description: row.description,
    location_text: row.landmark,
    latitude: row.latitude,
    longitude: row.longitude,
    locality: row.nn_area?.locality || LOCALITY.name,
    ward: row.nn_area?.ward, zone: row.nn_area?.zone,
    pincode: LOCALITY.pincode,
    priority,
    sla_hours,
    created_at: row.created_at,
    updated_at: row.updated_at,
    assigned_at: row.nn_assigned_at,
    assigned_staff_id: row.assigned_staff_id,
    department_id: dept?.id || null,
    department_name: dept?.name,
    suggested_department_id: suggested.id,
    suggested_department_name: suggested.name,
    resolved_at: row.status === 'verified' ? row.nn_verified_at || row.updated_at : null,
    feedback_at: row.nn_feedback_at,
    feedback_rating: row.nn_rating,
    reopen_count: row.nn_reopened || 0,
    sla_deadline: row.deadline || computeDeadline(row.created_at, sla_hours),
    progress: row.progress,
    work_summary: row.work_summary,
    capture_lat: row.nn_capture_lat,
    capture_lng: row.nn_capture_lng,
    capture_accuracy: row.nn_accuracy,
    captured_at: row.nn_captured_at,
    thumb_id: row.thumb_id,
    pending_duplicates: Number(row.pending_duplicates) || 0,
    original_id: row.nn_original,
  };
  if (user.role !== 'citizen')
    Object.assign(c, {
      citizen_name: row.reporter_name || 'Resident',
      instructions: row.instructions,
      work_order_no: row.order_id ? 'WO-' + row.order_id : null,
    });
  c.sla_state = slaState(c);
  c.now_with =
    row.status === 'completion_requested' && status !== 'Rejected'
      ? { role: 'admin', label: 'Administrator', task: 'Verify the repair evidence' }
      : actionOwner(c, c.department_name);
  return c;
}
function scope(user) {
  if (user.role === 'department') return { assigned_staff_id: 'eq.' + user.id };
  if (user.role === 'citizen') return { citizen_id: 'eq.' + user.id };
  return {};
}
export async function getTicket(req) {
  const input = req.params.code.toUpperCase();
  const [row] = await read(req.token, 'nn_area_cases', {
    ...scope(req.user),
    select: '*',
    reference: 'eq.' + referenceOf(input),
    limit: 1,
  });
  if (!row || (!input.startsWith('CP-') && codeOf(row) !== input))
    throw new Problem(404, 'Complaint unavailable for this account.');
  return ticket(row, req.user);
}
export async function listTickets(req) {
  const rows = await pages(req.token, 'nn_area_cases', {
    ...scope(req.user),
    select: '*',
    order: 'reference.asc',
  });
  return rows.map((c) => ticket(c, req.user));
}
export function filterTickets(items, q) {
  const statuses = String(q.status || '')
      .split(',')
      .filter(Boolean),
    cats = String(q.category || '')
      .split(',')
      .filter(Boolean);
  return items.filter((c) => {
    if ((statuses.length && !statuses.includes(c.status)) || (cats.length && !cats.includes(c.category)))
      return false;
    if (
      q.department === 'unassigned' ? c.department_id : q.department && Number(q.department) !== c.department_id
    )
      return false;
    if (
      (q.priority && q.priority !== c.priority) ||
      (['1', 'true'].includes(q.overdue) && c.sla_state !== 'overdue')
    )
      return false;
    const day = c.created_at.slice(0, 10);
    if ((q.from && day < q.from) || (q.to && day > q.to)) return false;
    const stages = {
      awaiting_review: c.status === 'Submitted',
      awaiting_assignment: c.status === 'Under Review',
      with_department: ['Assigned', 'In Progress'].includes(c.status),
      awaiting_confirmation: c.status === 'Resolved' && !c.feedback_at,
      reopened: c.reopen_count > 0 && OPEN_STATUSES.includes(c.status),
      closed: c.status === 'Rejected' || Boolean(c.feedback_at),
      verification: c.raw_status === 'completion_requested',
    };
    if (q.stage in stages && !stages[q.stage]) return false;
    return (
      !q.q ||
      [c.complaint_code, c.title, c.location_text, c.description].some((v) =>
        v.toLowerCase().includes(String(q.q).toLowerCase()),
      )
    );
  });
}
export function version(body) {
  const value = Number(body?.version);
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Problem(409, 'Refresh the complaint before making changes.');
  return value;
}
