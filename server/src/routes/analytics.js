import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { CATEGORIES, STATUSES, OPEN_STATUSES } from '../config.js';
import { buildComplaintFilters } from '../services/filters.js';
import { summarize } from '../services/analytics.js';

const router = Router();
router.use(requireAuth);

/** All analytics are computed from live database rows, scoped by role (admin: all; department: own). */
export function computeAnalytics(query, user) {
  const { where, params } = buildComplaintFilters(query, user);
  const rows = db
    .prepare(
      `SELECT c.id, c.complaint_code, c.title, c.category, c.status, c.priority, c.department_id, c.created_at, c.assigned_at,
              c.resolved_at, c.sla_deadline, c.latitude, c.longitude, c.location_text, c.feedback_at, c.feedback_rating, c.reopen_count,
              d.name AS department_name
         FROM complaints c LEFT JOIN departments d ON d.id = c.department_id
        WHERE ${where}`
    )
    .all(params);
  const departments = db.prepare('SELECT id, code, name FROM departments ORDER BY id').all();
  return summarize(rows, departments, query, user);
}

router.get('/', requireRole('admin', 'department'), (req, res) => res.json(computeAnalytics(req.query, req.user)));

// Citizen personal summary.
router.get('/mine', requireRole('citizen'), (req, res) => {
  const rows = db.prepare('SELECT status, created_at, resolved_at, sla_deadline, feedback_at FROM complaints WHERE citizen_id = ?').all(req.user.id);
  res.json({
    awaiting_confirmation: rows.filter((r) => r.status === 'Resolved' && !r.feedback_at).length,
    total: rows.length,
    open: rows.filter((r) => OPEN_STATUSES.includes(r.status)).length,
    in_progress: rows.filter((r) => r.status === 'In Progress').length,
    resolved: rows.filter((r) => r.status === 'Resolved').length,
    rejected: rows.filter((r) => r.status === 'Rejected').length,
  });
});

export default router;
