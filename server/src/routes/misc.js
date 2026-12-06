import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { db } from '../db.js';
import { requireAuth, canViewComplaint } from '../auth.js';
import { LOCALITY, CATEGORIES, DEPARTMENTS, STATUSES, PRIORITIES, PRIORITY_SLA_FACTOR, DUPLICATE, UPLOADS, OPEN_STATUSES, STAFF, categoryByKey } from '../config.js';
import { buildComplaintFilters } from '../services/filters.js';
import { slaState } from '../services/sla.js';
import { UPLOAD_DIR } from '../upload.js';

export const metaRouter = Router();
export const attachmentsRouter = Router();
export const mapRouter = Router();
export const notificationsRouter = Router();
export const publicRouter = Router();

// ---------- Meta (public) ----------
metaRouter.get('/', (_req, res) => {
  const depts = db.prepare('SELECT id, code, name, description, is_sample FROM departments ORDER BY id').all();
  res.json({
    locality: LOCALITY,
    categories: CATEGORIES.map((c) => ({
      key: c.key, label: c.label, slaHours: c.slaHours, defaultPriority: c.defaultPriority,
      departmentCode: c.department, departmentId: depts.find((d) => d.code === c.department)?.id,
    })),
    departments: depts.length ? depts : DEPARTMENTS,
    statuses: STATUSES,
    priorities: PRIORITIES,
    prioritySlaFactor: PRIORITY_SLA_FACTOR,
    duplicate: DUPLICATE,
    uploads: { maxBytes: UPLOADS.maxBytes, allowedExt: UPLOADS.allowedExt },
    staff: { emailDomain: STAFF.emailDomain, idExample: 'NN-ROADS-001' },
    disclaimer: 'Demo platform for RG Hackfest 2026. All complaints, departments, SLA values and statistics are synthetic. Not an official government portal and not connected to BBMP, BWSSB, BESCOM or any government body.',
  });
});

// ---------- Attachments (permission-checked, never publicly listed) ----------
attachmentsRouter.get('/:id', requireAuth, (req, res) => {
  const a = db.prepare('SELECT * FROM complaint_attachments WHERE id = ?').get(Number(req.params.id));
  if (!a) return res.status(404).json({ error: 'File not found.' });
  const c = db.prepare('SELECT * FROM complaints WHERE id = ?').get(a.complaint_id);
  if (!c || !canViewComplaint(req.user, c)) return res.status(403).json({ error: 'You do not have access to this file.' });
  const filePath = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File is missing on the server.' });
  res.setHeader('Content-Type', a.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

// ---------- Map data (role-scoped; citizens see a privacy-safe public view) ----------
mapRouter.get('/', requireAuth, (req, res) => {
  const user = req.user;
  const isCitizen = user.role === 'citizen';
  const q = { ...req.query, _publicMap: isCitizen && req.query.scope !== 'mine' };
  const { where, params } = buildComplaintFilters(q, user);
  const extra = isCitizen ? " AND c.status <> 'Rejected'" : '';
  const rows = db
    .prepare(
      `SELECT c.id, c.complaint_code, c.title, c.category, c.status, c.priority, c.latitude, c.longitude, c.location_text,
              c.created_at, c.updated_at, c.sla_deadline, c.resolved_at, c.citizen_id, c.is_synthetic, d.name AS department_name
         FROM complaints c LEFT JOIN departments d ON d.id = c.department_id
        WHERE ${where} AND c.latitude IS NOT NULL ${extra}
        ORDER BY c.created_at DESC`
    )
    .all(params);
  const items = rows.map((r) => {
    const base = {
      complaint_code: r.complaint_code, category: r.category, category_label: categoryByKey(r.category)?.label, status: r.status,
      latitude: r.latitude, longitude: r.longitude, location_text: r.location_text, created_at: r.created_at,
      department_name: r.department_name, is_synthetic: r.is_synthetic,
    };
    if (isCitizen) {
      const mine = r.citizen_id === user.id;
      return { ...base, mine, title: mine ? r.title : undefined, can_open: mine };
    }
    return { ...base, title: r.title, priority: r.priority, sla_state: slaState(r), can_open: true };
  });
  res.json({ items, locality: LOCALITY });
});

// ---------- Notifications ----------
notificationsRouter.use(requireAuth);
notificationsRouter.get('/', (req, res) => {
  const items = db
    .prepare(
      `SELECT n.*, c.complaint_code FROM notifications n LEFT JOIN complaints c ON c.id = n.complaint_id
        WHERE n.user_id = ? ORDER BY n.created_at DESC, n.id DESC LIMIT 30`
    )
    .all(req.user.id);
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id).n;
  res.json({ items, unread });
});
notificationsRouter.post('/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});
notificationsRouter.post('/:id/read', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

// ---------- Public (no login): landing stats + limited status tracking by complaint ID ----------
publicRouter.get('/stats', (_req, res) => {
  const rows = db.prepare('SELECT status, category, created_at, resolved_at FROM complaints').all();
  const resolved = rows.filter((r) => r.status === 'Resolved' && r.resolved_at);
  const avgH = resolved.length
    ? Math.round(resolved.reduce((s, r) => s + (new Date(r.resolved_at) - new Date(r.created_at)) / 3600000, 0) / resolved.length)
    : null;
  res.json({
    synthetic: true,
    total: rows.length,
    resolved: resolved.length,
    open: rows.filter((r) => OPEN_STATUSES.includes(r.status)).length,
    avg_resolution_hours: avgH,
    departments: db.prepare('SELECT COUNT(*) AS n FROM departments').get().n,
    by_category: CATEGORIES.map((c) => ({ key: c.key, label: c.label, total: rows.filter((r) => r.category === c.key).length })),
  });
});

// Anyone with a complaint ID can see its status — but no personal details, description, images or exact location.
publicRouter.get('/track/:code', (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!/^NN-[A-Z]{2,5}-\d{4}-\d{4,}$/.test(code)) return res.status(400).json({ error: 'Enter a valid complaint ID, e.g. NN-KSL-2026-0001.' });
  const c = db
    .prepare(
      `SELECT c.id, c.complaint_code, c.category, c.status, c.locality, c.created_at, c.updated_at, c.resolved_at, c.sla_deadline,
              d.name AS department_name
         FROM complaints c LEFT JOIN departments d ON d.id = c.department_id WHERE c.complaint_code = ?`
    )
    .get(code);
  if (!c) return res.status(404).json({ error: `No complaint found with ID ${code}.` });
  const timeline = db
    .prepare('SELECT to_status, created_at FROM complaint_status_history WHERE complaint_id = ? AND (from_status IS NULL OR from_status <> to_status) ORDER BY created_at, id')
    .all(c.id);
  const { id, ...pub } = c;
  res.json({ complaint: { ...pub, category_label: categoryByKey(c.category)?.label, sla_state: slaState(c) }, timeline });
});
