import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db, nowIso } from '../db.js';
import { signToken, setAuthCookie, publicUser, requireAuth, COOKIE_NAME } from '../auth.js';
import { LOCALITY, STAFF, ACCESS, DEMO_ACCOUNTS } from '../config.js';
import { publishSession } from '../events.js';

const router = Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Tiny in-memory brute-force guard for login (per IP+email).
const attempts = new Map();
function tooManyAttempts(key) {
  const now = Date.now();
  const rec = attempts.get(key) || { count: 0, first: now };
  if (now - rec.first > 15 * 60 * 1000) { rec.count = 0; rec.first = now; }
  rec.count += 1;
  attempts.set(key, rec);
  return rec.count > 10;
}

router.post('/register', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');

  const errors = {};
  if (name.length < 2 || name.length > 80) errors.name = 'Enter your full name (2–80 characters).';
  if (!EMAIL_RE.test(email)) errors.email = 'Enter a valid email address.';
  if (phone && !/^[+\d][\d\s-]{7,15}$/.test(phone)) errors.phone = 'Enter a valid phone number.';
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.password = 'Password must be at least 8 characters and include a letter and a number.';
  }
  if (!errors.email && email.endsWith(`@${STAFF.emailDomain}`)) {
    errors.email = 'This is an official staff email domain. Staff accounts are created by the administrator.';
  }
  if (Object.keys(errors).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });

  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
    return res.status(409).json({ error: 'An account with this email already exists.', fields: { email: 'Email already registered.' } });
  }
  // Public registration always creates a CITIZEN. Admin / department accounts are provisioned by the seed script.
  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare("INSERT INTO users (name, email, phone, password_hash, role, locality, created_at) VALUES (?, ?, ?, ?, 'citizen', ?, ?)")
    .run(name, email, phone || null, hash, LOCALITY.name, nowIso());
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), Number(info.lastInsertRowid));
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
  setAuthCookie(res, signToken(user, true), true);
  res.status(201).json({ user: publicUser(user) });
});

/**
 * ONE common login for everyone. The account decides the dashboard:
 *  - citizen email                        → Citizen dashboard
 *  - authorised department email/Staff ID → Department dashboard (+ optional department access code)
 *  - authorised admin email/Staff ID      → Admin dashboard, only with the admin ACCESS CODE
 * The access-code step is only revealed AFTER the password is verified, so it never leaks who is an admin.
 */
const codeMatches = (given, expected) => {
  const a = Buffer.from(String(given || '').trim().toUpperCase());
  const b = Buffer.from(String(expected).trim().toUpperCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

router.post('/login', (req, res) => {
  const identifier = String(req.body?.identifier ?? req.body?.email ?? '').trim();
  const password = String(req.body?.password || '');
  const accessCode = String(req.body?.accessCode || '').trim();
  if (!identifier || !password) return res.status(400).json({ error: 'Enter your email and password.' });
  const upper = identifier.toUpperCase();
  const lower = identifier.toLowerCase();
  const isStaffId = STAFF.idPattern.test(upper);

  if (tooManyAttempts(`${req.ip}|${lower}`)) {
    return res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes and try again.' });
  }
  const user = isStaffId
    ? db.prepare('SELECT * FROM users WHERE staff_id = ?').get(upper)
    : db.prepare('SELECT * FROM users WHERE email = ?').get(lower);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }
  if (user.is_demo) return res.status(403).json({ error: 'This is a sample data account and cannot sign in.' });
  if (!user.is_active) return res.status(403).json({ error: 'This account has been disabled. Contact the administrator.' });

  // Second factor for privileged roles: the access code.
  const requiredCode = user.role === 'admin' ? ACCESS.adminCode : user.role === 'department' ? ACCESS.departmentCode : '';
  if (requiredCode) {
    const label = user.role === 'admin' ? 'Administrator' : 'Department';
    if (!accessCode) {
      return res.status(401).json({
        error: `${label} account recognised. Enter the ${label.toLowerCase()} access code to continue.`,
        code: 'ACCESS_CODE_REQUIRED', role: user.role,
      });
    }
    if (!codeMatches(accessCode, requiredCode)) {
      return res.status(401).json({ error: `Incorrect ${label.toLowerCase()} access code.`, code: 'ACCESS_CODE_INVALID', role: user.role });
    }
  }
  attempts.delete(`${req.ip}|${lower}`);
  const remember = req.body?.remember === true;
  const previousLogin = user.last_login_at;
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), user.id);
  setAuthCookie(res, signToken(user, remember), remember);
  res.json({ user: { ...publicUser(user), last_login_at: previousLogin }, remember });
});

// Demo credentials for the hackathon presentation (quick-fill on the login page).
// Turn off with SHOW_DEMO_LOGINS=false in server/.env before sharing a public link.
router.get('/demo-accounts', (_req, res) => {
  if (!DEMO_ACCOUNTS.enabled || !DEMO_ACCOUNTS.showOnLogin) return res.json({ enabled: false, accounts: [] });
  const exists = db.prepare('SELECT u.email, u.staff_id, d.name AS department FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.email = ? AND u.is_active = 1 AND u.is_demo = 0');
  const out = [];
  const add = (role, acc, password, extra = {}) => {
    const row = exists.get(acc.email);
    if (row) out.push({ role, label: extra.label || acc.name, email: acc.email, password, staff_id: row.staff_id, department: row.department, ...extra });
  };
  add('citizen', DEMO_ACCOUNTS.citizen, DEMO_ACCOUNTS.citizen.password, { label: 'Citizen' });
  add('admin', DEMO_ACCOUNTS.admin, DEMO_ACCOUNTS.admin.password, { label: 'Administrator', accessCode: ACCESS.adminCode });
  for (const d of DEMO_ACCOUNTS.departments) {
    add('department', d, DEMO_ACCOUNTS.departmentPassword, ACCESS.departmentCode ? { accessCode: ACCESS.departmentCode } : {});
  }
  res.json({ enabled: true, accounts: out });
});

router.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

// Ends every session of this user on every device (bumps token_version), and tells open tabs instantly.
router.post('/logout-all', requireAuth, (req, res) => {
  db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.user.id);
  publishSession(req.user.id, 'revoked');
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.patch('/me', requireAuth, (req, res) => {
  const name = req.body?.name != null ? String(req.body.name).trim() : req.user.name;
  const phone = req.body?.phone != null ? String(req.body.phone).trim() : req.user.phone;
  if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'Enter a valid name (2–80 characters).' });
  if (phone && !/^[+\d][\d\s-]{7,15}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number.' });

  if (req.body?.newPassword) {
    const np = String(req.body.newPassword);
    if (!bcrypt.compareSync(String(req.body.currentPassword || ''), req.user.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    if (np.length < 8 || !/[A-Za-z]/.test(np) || !/\d/.test(np)) {
      return res.status(400).json({ error: 'New password must be at least 8 characters and include a letter and a number.' });
    }
    // New password → all other sessions are signed out; this one gets a fresh token.
    if (bcrypt.compareSync(np, req.user.password_hash)) {
      return res.status(400).json({ error: 'Choose a new password that is different from the current one.' });
    }
    db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1, must_change_password = 0 WHERE id = ?').run(bcrypt.hashSync(np, 10), req.user.id);
    const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const remember = req.tokenPayload?.rem === 1;
    setAuthCookie(res, signToken(fresh, remember), remember);
    publishSession(req.user.id, 'revoked', { except_new_token: true });
  }
  db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, phone || null, req.user.id);
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});

export default router;
