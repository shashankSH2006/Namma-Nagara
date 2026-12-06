import { categoryByKey, PRIORITY_SLA_FACTOR } from '../config.js';

export function computeSlaHours(category, priority) {
  const cat = categoryByKey(category) || categoryByKey('other');
  const factor = PRIORITY_SLA_FACTOR[priority] ?? 1;
  return Math.round(cat.slaHours * factor * 10) / 10;
}

export function computeDeadline(createdAtIso, slaHours) {
  return new Date(new Date(createdAtIso).getTime() + slaHours * 3600 * 1000).toISOString();
}

/**
 * SLA state for a complaint row:
 *  - 'overdue'   open and past the deadline
 *  - 'due_soon'  open with less than 25% of the window remaining
 *  - 'on_track'  open, plenty of time
 *  - 'met'       resolved before deadline
 *  - 'breached'  resolved after deadline
 *  - 'closed'    rejected
 */
export function slaState(c, now = Date.now()) {
  const deadline = new Date(c.sla_deadline).getTime();
  if (c.status === 'Rejected') return 'closed';
  if (c.status === 'Resolved') {
    return c.resolved_at && new Date(c.resolved_at).getTime() <= deadline ? 'met' : 'breached';
  }
  if (now > deadline) return 'overdue';
  const total = deadline - new Date(c.created_at).getTime();
  if (total > 0 && (deadline - now) / total < 0.25) return 'due_soon';
  return 'on_track';
}

// SQL fragment: open & past deadline. Uses ISO strings, which sort lexicographically.
export const OVERDUE_SQL = `(c.status IN ('Submitted','Under Review','Assigned','In Progress') AND c.sla_deadline < strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
