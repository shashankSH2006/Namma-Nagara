import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import auth, { session } from './session.js';
import cases, { duplicates } from './cases.js';
import { checkSchema, Problem, pages, read, requireRole, rpc, uuid } from './connection.js';
import { department, departments, filterTickets, listTickets, meta, profile, referenceOf } from './model.js';
import { download } from './photos.js';
import { summarize } from '../services/analytics.js';
import { categoryByKey, LOCALITY, OPEN_STATUSES } from '../config.js';
import { slaState } from '../services/sla.js';

const app = express(),
  api = express.Router();
const trust = process.env.TRUST_PROXY;
app.set('trust proxy', trust && /^\d+$/.test(trust) ? Number(trust) : trust || 'loopback');
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }),
);
app.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
      const origin = req.headers.origin;
      const address = new URL(req.protocol + '://' + req.get('host'));
      const devOrigin =
        process.env.NODE_ENV !== 'production' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname) &&
        ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://[::1]:5173'].includes(origin);
      if (origin !== address.origin && origin !== process.env.APP_ORIGIN?.replace(/\/$/, '') && !devOrigin)
        throw new Problem(403, 'Open the app directly to submit this request.');
    }
    next();
  },
  express.json({ limit: '100kb' }),
  cookieParser(),
  api,
);

api.get('/health', async (_req, res) => {
  const stats = await checkSchema();
  res.json({ ok: true, backend: 'supabase', schemaVersion: 2, complaints: stats.total });
});
api.get('/meta', (_req, res) => res.json(meta));
api.get('/setup/status', (_req, res) => res.json({ needsSetup: false, backend: 'supabase' }));
api.get('/public/stats', async (_req, res) => res.json(await rpc(null, 'nn_public_stats')));
api.get('/public/track/:code', async (req, res) => {
  const code = req.params.code.toUpperCase(),
    record = await rpc(null, 'nn_track', { p_reference: referenceOf(code) });
  if (!record || (!code.startsWith('CP-') && record.complaint_code !== code))
    throw new Problem(404, 'Complaint ID not found.');
  const { timeline, ...c } = record;
  res.json({
    timeline,
    complaint: {
      ...c,
      locality: LOCALITY.name,
      category_label: categoryByKey(c.category)?.label || c.category,
      department_name: department(c.department_id)?.name,
      sla_state: c.sla_deadline ? slaState(c) : 'on_track',
    },
  });
});
api.use('/auth', auth);
api.use(session);
api.use('/complaints', cases);
api.get('/attachments/:id', async (req, res) => {
  if (!uuid(req.params.id)) throw new Problem(404, 'Photo unavailable.');
  const { bytes, mime } = await download(req.token, req.params.id);
  res.type(mime).send(bytes);
});
api.get('/analytics', async (req, res) => {
  requireRole(req, 'admin', 'department');
  const rows = filterTickets(await listTickets(req), req.query);
  const data = summarize(rows, departments, req.query, req.user);
  data.summary.verification = rows.filter(
    (c) => c.raw_status === 'completion_requested' && c.status !== 'Rejected',
  ).length;
  res.json(data);
});
api.get('/analytics/mine', async (req, res) => {
  requireRole(req, 'citizen');
  const rows = await listTickets(req),
    count = (status) => rows.filter((c) => c.status === status).length;
  res.json({
    total: rows.length,
    open: rows.filter((c) => OPEN_STATUSES.includes(c.status)).length,
    in_progress: count('In Progress'),
    resolved: count('Resolved'),
    rejected: count('Rejected'),
    awaiting_confirmation: rows.filter((c) => c.status === 'Resolved' && !c.feedback_at).length,
  });
});
api.get('/map', async (req, res) => {
  let rows;
  if (req.user.role === 'citizen' && req.query.scope !== 'mine') {
    rows = (await pages(req.token, 'rpc/nn_map', { order: 'created_at.desc,complaint_code.desc' })).map(
      (m) => ({ ...m, can_open: m.mine, category_label: categoryByKey(m.category)?.label || m.category }),
    );
  } else {
    rows = (await listTickets(req))
      .filter((c) => req.user.role !== 'citizen' || c.status !== 'Rejected')
      .map((c) => ({ ...c, mine: req.user.role === 'citizen', can_open: true }));
  }
  res.json({
    items: rows.filter(
      (c) =>
        (!req.query.category || c.category === req.query.category) &&
        (!req.query.status || c.status === req.query.status),
    ),
    locality: LOCALITY,
  });
});
api.get('/duplicates', async (req, res) => {
  requireRole(req, 'admin');
  const rows = await duplicates(req.token),
    counts = { pending: 0, confirmed: 0, dismissed: 0 };
  for (const r of rows) counts[r.status]++;
  res.json({ items: rows.filter((r) => !req.query.status || r.status === req.query.status), counts });
});
api.post('/duplicates/:id/:decision', async (req, res) => {
  requireRole(req, 'admin');
  if (!['confirm', 'dismiss'].includes(req.params.decision))
    throw new Problem(400, 'Select a review decision.');
  await rpc(req.token, 'nn_review_duplicate', {
    p_id: Number(req.params.id),
    p_confirm: req.params.decision === 'confirm',
    p_close: req.body?.close === true,
  });
  res.json({ ok: true });
});
api.get('/users', async (req, res) => {
  requireRole(req, 'admin');
  const rows = (await pages(req.token, 'rpc/nn_directory', { order: 'created_at.asc,id.asc' })).map(profile);
  const counts = { admin: 0, citizen: 0, department: 0, total: rows.length };
  for (const p of rows) counts[p.role]++;
  const q = String(req.query.q || '').toLowerCase();
  res.json({
    items: rows.filter(
      (p) =>
        (!req.query.role || req.query.role === p.role) &&
        (!q || [p.name, p.email].some((v) => v?.toLowerCase().includes(q))),
    ),
    counts,
  });
});
api.patch('/users/:id', async (req, res) => {
  requireRole(req, 'admin');
  const b = req.body || {};
  if (!uuid(req.params.id)) throw new Problem(400, 'Select a valid account.');
  await rpc(req.token, 'nn_set_account', {
    p_id: req.params.id,
    p_role: b.role === 'department' ? 'staff' : b.role || null,
    p_department: b.department_id ? Number(b.department_id) : null,
    p_active: typeof b.is_active === 'boolean' ? b.is_active : null,
  });
  res.json({ ok: true });
});
api.get('/notifications', async (req, res) => {
  const rows = await read(req.token, 'nn_notices', { order: 'created_at.desc,id.desc', limit: 30 });
  const items = rows.map((h) => ({ ...h, message: 'Complaint update · ' + h.event.replaceAll('_', ' ') }));
  res.json({ items, unread: items.filter((h) => !h.is_read).length });
});
api.post('/notifications/read-all', async (req, res) => {
  await rpc(req.token, 'nn_mark_read');
  res.json({ ok: true });
});
api.post('/notifications/:id/read', async (req, res) => {
  await rpc(req.token, 'nn_mark_read', { p_event: req.params.id });
  res.json({ ok: true });
});
api.get('/events/version', async (req, res) =>
  res.json({
    version: await rpc(req.token, 'nn_watermark'),
    role: req.user.role,
    department_id: req.user.department_id,
  }),
);
api.get('/community', async (req, res) => {
  requireRole(req, 'citizen');
  const [rewards, campaigns, pledges, reports, coupons, enrollments] = await Promise.all([
    pages(req.token, 'nn_rewards', { order: 'created_at.desc,complaint_id.asc' }),
    pages(req.token, 'nn_campaigns', { order: 'id.asc' }),
    pages(req.token, 'nn_pledges', { order: 'campaign_id.asc' }),
    listTickets(req),
    /* Coupon history and attendance are both scoped by database row policies. */
    pages(req.token, 'nn_coupons', { order: 'created_at.desc,id.asc' }),
    pages(req.token, 'nn_enrollment', { order: 'id.asc' }),
  ]);
  const verified = enrollments.filter(e => e.verified_at);
  const credits = [
    ...rewards.map(r => ({created_at:r.created_at, points:r.points, label:reports.find(c => c.id === r.complaint_id)?.complaint_code || 'Verified complaint'})),
    ...verified.map(e => ({created_at:e.verified_at, points:2, label:campaigns.find(c => c.id === e.campaign_id)?.title || 'Event participation'})),
  ];
  const earned = new Set(rewards.map((r) => r.complaint_id));
  res.json({
    reports: reports.length,
    credits,
    balance: 2 * verified.length + rewards.reduce((n, r) => n + r.points, 0) - coupons.reduce((n, c) => n + c.points_used, 0),
    earned: earned.size,
    coupons,
    campaigns: campaigns.map((c) => ({
      ...c,
      attendance: verified.some(e => e.campaign_id === c.id) ? 'Verified' : enrollments.some(e => e.campaign_id === c.id) ? 'Enrolled' : null,
      my_pledge: pledges.find((p) => p.campaign_id === c.id)?.rupees || 0,
    })),
  });
});
api.post('/community/enroll', async (req,res) => {
  requireRole(req,'citizen');
  await rpc(req.token,'nn_enroll',{p_campaign:String(req.body.campaign)});
  res.json({ok:true});
});
api.get('/community/review', async (req,res) => {
  requireRole(req,'admin');
  const events = await pages(req.token,'nn_attendance_queue',{order:'id.asc'});
  res.json({events, complaints:[]});
});
api.post('/community/verify', async (req,res) => {
  requireRole(req,'admin');
  if(req.body.kind!=='event'||!uuid(req.body.id)) throw new Problem(400,'Choose an enrollment.');
  await rpc(req.token,'nn_verify_enrollment',{p_id:req.body.id});
  res.json({ok:true});
});
api.post('/community/use-coupon', async (req,res) => {
  requireRole(req,'citizen');
  await rpc(req.token,'nn_use_coupon',{p_id:req.body.id});
  res.json({ok:true});
});
api.post('/community/coupon', async (req, res) => {
  requireRole(req, 'citizen');
  if (!uuid(req.body?.request_id)) throw new Problem(400, 'Invalid coupon request.');
  res.json({ code: await rpc(req.token, 'nn_claim_coupon', { p_request: req.body.request_id }) });
});
api.post('/community/pledges', async (req, res) => {
  requireRole(req, 'citizen');
  const amount = Number(req.body?.amount);
  if (!Number.isInteger(amount) || amount < 1 || amount > 100000)
    throw new Problem(400, 'Enter a pledge between ₹1 and ₹100,000.');
  await rpc(req.token, 'nn_pledge', { p_campaign: String(req.body.campaign), p_rupees: amount });
  res.json({ ok: true });
});
api.use((_req, res) => res.status(404).json({ error: 'API route unavailable.' }));
const dist = fileURLToPath(new URL('../../../client/dist/', import.meta.url));
app.use(express.static(dist));
app.get('/{*page}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError)
    return res.status(400).json({
      error:
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Choose a photo smaller than 5 MB.'
          : 'Check the number and type of uploaded files.',
    });
  const status = err.status || 500;
  if (status === 500) console.error('Unexpected server error:', err.name);
  res
    .status(status)
    .json({ error: status === 500 ? 'Unexpected server error.' : err.message, ...(err.details || {}) });
});
const port = Number(process.env.PORT) || 4000;
app.listen(port, '0.0.0.0', () => console.log('Namma Nagara · Supabase mode · http://localhost:' + port));
