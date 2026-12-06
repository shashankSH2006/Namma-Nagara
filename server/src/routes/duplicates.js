import { Router } from 'express';
import { db, tx, nowIso } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { changeStatus, HttpError } from '../services/complaints.js';
import { publishComplaintChange } from '../events.js';

const router = Router();
router.use(requireAuth, requireRole('admin'));

router.get('/', (req, res) => {
  const status = ['pending', 'confirmed', 'dismissed'].includes(req.query.status) ? req.query.status : null;
  const rows = db
    .prepare(
      `SELECT ds.*,
              n.complaint_code AS new_code, n.title AS new_title, n.description AS new_description, n.category AS new_category,
              n.status AS new_status, n.location_text AS new_location, n.created_at AS new_created_at,
              o.complaint_code AS other_code, o.title AS other_title, o.description AS other_description, o.category AS other_category,
              o.status AS other_status, o.location_text AS other_location, o.created_at AS other_created_at,
              r.name AS reviewed_by_name
         FROM duplicate_suggestions ds
         JOIN complaints n ON n.id = ds.complaint_id
         JOIN complaints o ON o.id = ds.possible_duplicate_id
         LEFT JOIN users r ON r.id = ds.reviewed_by
        ${status ? 'WHERE ds.status = ?' : ''}
        ORDER BY CASE ds.status WHEN 'pending' THEN 0 ELSE 1 END, ds.created_at DESC`
    )
    .all(...(status ? [status] : []));
  const counts = db.prepare('SELECT status, COUNT(*) AS n FROM duplicate_suggestions GROUP BY status').all();
  res.json({ items: rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) });
});

function loadPending(id) {
  const s = db.prepare('SELECT * FROM duplicate_suggestions WHERE id = ?').get(Number(id));
  if (!s) throw new HttpError(404, 'Suggestion not found.');
  if (s.status !== 'pending') throw new HttpError(400, `This suggestion was already ${s.status}.`);
  return s;
}

// Human admin confirms the duplicate. Optionally closes the newer complaint as a duplicate (with history).
router.post('/:id/confirm', (req, res) => {
  const s = loadPending(req.params.id);
  const close = req.body?.close === true || req.body?.close === 'true';
  const result = tx(() => {
    const at = nowIso();
    const other = db.prepare('SELECT complaint_code FROM complaints WHERE id = ?').get(s.possible_duplicate_id);
    const target = db.prepare('SELECT * FROM complaints WHERE id = ?').get(s.complaint_id);
    db.prepare("UPDATE duplicate_suggestions SET status = 'confirmed', reviewed_by = ?, reviewed_at = ? WHERE id = ?").run(req.user.id, at, s.id);
    db.prepare('UPDATE complaints SET duplicate_of_id = ?, updated_at = ? WHERE id = ?').run(s.possible_duplicate_id, at, s.complaint_id);
    db.prepare(
      'INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(s.complaint_id, target.status, target.status, req.user.id, `Admin confirmed this as a duplicate of ${other.complaint_code}.`, at);
    if (close && !['Resolved', 'Rejected'].includes(target.status)) {
      changeStatus({
        complaintId: s.complaint_id, toStatus: 'Rejected', user: req.user,
        note: `Closed as duplicate of ${other.complaint_code}. Progress will be tracked on that complaint.`,
      });
    }
    return { ok: true };
  });
  publishComplaintChange(s.complaint_id, 'duplicate', { decision: 'confirmed' });
  res.json(result);
});

router.post('/:id/dismiss', (req, res) => {
  const s = loadPending(req.params.id);
  db.prepare("UPDATE duplicate_suggestions SET status = 'dismissed', reviewed_by = ?, reviewed_at = ? WHERE id = ?").run(req.user.id, nowIso(), s.id);
  publishComplaintChange(s.complaint_id, 'duplicate', { decision: 'dismissed' });
  res.json({ ok: true });
});

export default router;
