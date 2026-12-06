import './env.js';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import multer from 'multer';
import { SERVER_ROOT } from './db.js';
import communityRouter from './routes/community.js';
import authRouter from './routes/auth.js';
import complaintsRouter from './routes/complaints.js';
import duplicatesRouter from './routes/duplicates.js';
import analyticsRouter from './routes/analytics.js';
import { metaRouter, attachmentsRouter, mapRouter, notificationsRouter, publicRouter } from './routes/misc.js';
import { db } from './db.js';

import { requireAuth } from './auth.js';
import { addClient, onlineCount, waitForEvents, latestEventId, markPolling } from './events.js';
import { setupRouter, usersRouter, ensureSetupCode } from './routes/accounts.js';
import { ensureDemoAccounts } from './demoAccounts.js';
import { DEMO_ACCOUNTS, DEPARTMENTS } from './config.js';

const app = express();
// Behind a cloud host's proxy set TRUST_PROXY=1 so login rate-limits see the visitor's real IP.
const trustProxy = process.env.TRUST_PROXY;
app.set('trust proxy', trustProxy ? (/^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy) : 'loopback');
app.disable('x-powered-by');
// CSP disabled so the built React app can load OpenStreetMap tiles; other helmet protections stay on.
// Referrer policy must send the origin: map tile servers (OpenStreetMap/CARTO) reject tile requests without a Referer.
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, referrerPolicy: { policy: 'strict-origin-when-cross-origin' } }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/health', (_req, res) => res.json({ ok: true, complaints: db.prepare('SELECT COUNT(*) AS n FROM complaints').get().n }));
app.use('/api/community', communityRouter);
app.use('/api/auth', authRouter);
app.use('/api/setup', setupRouter);
app.use('/api/users', usersRouter);
app.use('/api/meta', metaRouter);
app.use('/api/public', publicRouter);
app.use('/api/complaints', complaintsRouter);
app.use('/api/duplicates', duplicatesRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/map', mapRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/attachments', attachmentsRouter);

// Real-time event stream (Server-Sent Events). One connection per logged-in tab.
app.get('/api/events', requireAuth, (req, res) => {
  // setHeader (not res.set) so Express doesn't append "; charset=utf-8": proxies such as
  // Cloudflare Tunnel only stream unbuffered when the type is exactly text/event-stream.
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  req.socket.setNoDelay(true);
  // 2 KB comment padding pushes the stream past any proxy's initial buffer.
  res.write(`:${' '.repeat(2048)}\n\nretry: 3000\n\n`);
  const remove = addClient(req.user, res);
  res.write(`event: hello\ndata: ${JSON.stringify({ user_id: req.user.id, online: onlineCount() })}\n\n`);
  req.on('close', remove);
});

// Long-poll fallback for networks/proxies that block SSE. Returns as soon as an event arrives (or after ~25 s).
app.get('/api/events/poll', requireAuth, async (req, res) => {
  markPolling(req.user.id);
  res.setHeader('Cache-Control', 'no-store');
  const after = Number(req.query.after);
  if (!Number.isFinite(after) || after < 0) return res.json({ events: [], latest: latestEventId() });
  let closed = false;
  req.on('close', () => { closed = true; });
  const events = await waitForEvents(req.user.id, after);
  if (closed) return;
  res.json({ events, latest: events.length ? events[events.length - 1].id : Math.max(after, 0) });
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));

// Serve the built frontend (npm run build) from the same port in production / demo mode.
const clientDist = path.resolve(SERVER_ROOT, '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

// Central error handler — consistent JSON errors, no stack traces leaked.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Image is too large. Maximum size is 5 MB.'
      : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'You can upload up to 3 images.'
      : err.message;
    return res.status(400).json({ error: msg });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message, ...(err.extra || {}) });
});

const PORT = Number(process.env.PORT || 4000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  Namma Nagara API running at http://localhost:${PORT}`);
  if (fs.existsSync(clientDist)) {
    console.log(`  Website (one address for everything): http://localhost:${PORT}`);
  }
  if (DEMO_ACCOUNTS.enabled && !db.prepare('SELECT 1 FROM departments LIMIT 1').get()) {
    const insert = db.prepare('INSERT OR IGNORE INTO departments (code, name, description, is_sample) VALUES (?, ?, ?, 1)');
    for (const dept of DEPARTMENTS) insert.run(dept.code, dept.name, dept.description);
  }
  ensureDemoAccounts(); // creates the documented demo logins if they are missing (never touches real data)
  if (DEMO_ACCOUNTS.enabled) {
    console.log(`  Common login page: http://localhost:${fs.existsSync(clientDist) ? PORT : 5173}/login`);
    console.log(`  Demo logins: ${DEMO_ACCOUNTS.citizen.email} | ${DEMO_ACCOUNTS.admin.email} (+ admin access code) | roads@… sanitation@… water@… streetlights@… infra@staff.nammanagara.in  (see README)`);
  }
  ensureSetupCode(); // prints the one-time setup code if no administrator exists yet
  console.log('');
});
