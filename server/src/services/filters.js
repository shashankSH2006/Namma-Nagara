import { STATUSES, CATEGORIES, PRIORITIES } from '../config.js';
import { OVERDUE_SQL } from './sla.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Builds a role-scoped WHERE clause for complaints (aliased as c) from query-string filters.
 * Role scoping is ALWAYS applied server-side, regardless of the filters requested.
 */
export function buildComplaintFilters(query = {}, user) {
  const where = ['1=1'];
  const params = {};

  if (user?.role === 'citizen' && !query._publicMap) {
    where.push('c.citizen_id = :scopeCitizen');
    params.scopeCitizen = user.id;
  } else if (user?.role === 'department') {
    where.push('c.department_id = :scopeDept');
    params.scopeDept = user.department_id;
  }

  const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

  const statuses = list(query.status).filter((s) => STATUSES.includes(s));
  if (statuses.length) {
    where.push(`c.status IN (${statuses.map((_, i) => `:st${i}`).join(',')})`);
    statuses.forEach((s, i) => (params[`st${i}`] = s));
  }
  const cats = list(query.category).filter((k) => CATEGORIES.some((c) => c.key === k));
  if (cats.length) {
    where.push(`c.category IN (${cats.map((_, i) => `:cat${i}`).join(',')})`);
    cats.forEach((s, i) => (params[`cat${i}`] = s));
  }
  if (query.department && user?.role === 'admin') {
    if (query.department === 'unassigned') where.push('c.department_id IS NULL');
    else {
      where.push('c.department_id = :dept');
      params.dept = Number(query.department);
    }
  }
  if (query.priority && PRIORITIES.includes(query.priority)) {
    where.push('c.priority = :priority');
    params.priority = query.priority;
  }
  if (query.from && DATE_RE.test(query.from)) {
    where.push('c.created_at >= :from');
    params.from = `${query.from}T00:00:00.000Z`;
  }
  if (query.to && DATE_RE.test(query.to)) {
    where.push('c.created_at <= :to');
    params.to = `${query.to}T23:59:59.999Z`;
  }
  if (query.overdue === '1' || query.overdue === 'true') where.push(OVERDUE_SQL);
  // Workflow stages (who must act next).
  const STAGES = {
    awaiting_review: "c.status = 'Submitted'",
    awaiting_assignment: "c.status = 'Under Review'",
    with_department: "c.status IN ('Assigned','In Progress')",
    awaiting_confirmation: "c.status = 'Resolved' AND c.feedback_at IS NULL",
    reopened: "c.reopen_count > 0 AND c.status IN ('Assigned','In Progress')",
    closed: "(c.status = 'Rejected' OR (c.status = 'Resolved' AND c.feedback_at IS NOT NULL))",
  };
  if (STAGES[query.stage]) where.push(STAGES[query.stage]);
  if (query.q) {
    where.push('(c.complaint_code LIKE :q OR c.title LIKE :q OR c.location_text LIKE :q OR c.description LIKE :q)');
    params.q = `%${String(query.q).slice(0, 80)}%`;
  }
  return { where: where.join(' AND '), params };
}
