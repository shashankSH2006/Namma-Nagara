// Real-time updates via Server-Sent Events (SSE).
// Each logged-in browser tab keeps one open GET /api/events connection. When data changes,
// the server pushes a small event ONLY to users who are allowed to see that complaint.
import { db } from './db.js';

const clients = new Map(); // userId -> Set<res>

export function addClient(user, res) {
  if (!clients.has(user.id)) clients.set(user.id, new Set());
  clients.get(user.id).add(res);
  return () => {
    const set = clients.get(user.id);
    if (!set) return;
    set.delete(res);
    if (!set.size) clients.delete(user.id);
  };
}

// Fallback transport: long-polling. Some proxies (e.g. Cloudflare quick tunnels) don't pass SSE through,
// so each user also has a short in-memory queue of recent events that GET /api/events/poll can wait on.
let seq = 0;
const queues = new Map(); // userId -> [{id, type, data}]
const waiters = new Map(); // userId -> Set<fn>
const QUEUE_MAX = 100;

function send(userId, type, data) {
  const evt = { id: ++seq, type, data };
  const q = queues.get(userId) || [];
  q.push(evt);
  if (q.length > QUEUE_MAX) q.splice(0, q.length - QUEUE_MAX);
  queues.set(userId, q);
  const ws = waiters.get(userId);
  // Wait a moment so related events (e.g. a notification + its status change) are delivered together.
  if (ws) { waiters.delete(userId); setTimeout(() => ws.forEach((fn) => fn()), 30); }

  const set = clients.get(userId);
  if (!set) return;
  const payload = `id: ${evt.id}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try { res.write(payload); } catch { /* connection closed */ }
  }
}

export const latestEventId = () => seq;

/** Long-poll: resolves with events newer than `after`, waiting up to `timeoutMs` for one to arrive. */
export function waitForEvents(userId, after, timeoutMs = 25000) {
  const pending = () => (queues.get(userId) || []).filter((e) => e.id > after);
  const now = pending();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      waiters.get(userId)?.delete(finish);
      resolve(pending());
    };
    const timer = setTimeout(finish, timeoutMs);
    if (!waiters.has(userId)) waiters.set(userId, new Set());
    waiters.get(userId).add(finish);
    finish.cancel = () => { done = true; clearTimeout(timer); waiters.get(userId)?.delete(finish); };
  });
}

// Count long-poll users as "online" too.
const pollSeen = new Map(); // userId -> last poll time
export function markPolling(userId) { pollSeen.set(userId, Date.now()); }
const isPolling = (id) => Date.now() - (pollSeen.get(id) || 0) < 40000;

export const onlineCount = () => new Set([...clients.keys(), ...[...pollSeen.keys()].filter(isPolling)]).size;
const connectedUserIds = () => new Set([...clients.keys(), ...[...pollSeen.keys()].filter(isPolling)]);

/**
 * Broadcast a complaint change to everyone entitled to it:
 * the reporting citizen, all admins, and staff of the assigned department(s).
 * Other citizens get only a minimal "map changed" ping without private details.
 */
export function publishComplaintChange(complaintId, action, extra = {}) {
  const c = db.prepare('SELECT id, complaint_code, citizen_id, department_id, status, category FROM complaints WHERE id = ?').get(complaintId);
  if (!c) return;
  const data = { action, complaint_code: c.complaint_code, status: c.status, category: c.category, at: new Date().toISOString(), ...extra };
  const targets = new Set([c.citizen_id]);
  db.prepare("SELECT id FROM users WHERE role = 'admin'").all().forEach((u) => targets.add(u.id));
  const deptIds = [c.department_id, extra.previous_department_id].filter(Boolean);
  for (const d of deptIds) {
    db.prepare("SELECT id FROM users WHERE role = 'department' AND department_id = ?").all(d).forEach((u) => targets.add(u.id));
  }
  for (const id of targets) send(id, 'complaint', data);
  // Privacy-safe ping for everyone else (public map / landing counts may refresh).
  for (const id of connectedUserIds()) if (!targets.has(id)) send(id, 'public', { action: 'map', at: data.at });
}

/** Session events (e.g. 'revoked') — each tab re-checks /auth/me and signs out if its token is no longer valid. */
export function publishSession(userId, action, extra = {}) {
  send(userId, 'session', { action, ...extra });
}

export function publishNotification(userId, notification) {
  send(userId, 'notification', notification);
}

// Keep connections alive through proxies.
setInterval(() => {
  for (const set of clients.values()) for (const res of set) {
    try { res.write(': ping\n\n'); } catch { /* ignore */ }
  }
}, 25000).unref();
