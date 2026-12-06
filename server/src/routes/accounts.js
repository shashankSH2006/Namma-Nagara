import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db, nowIso, tx, nextStaffId } from '../db.js';
import { requireAuth, requireRole, publicUser, signToken, setAuthCookie } from '../auth.js';
import { publishSession } from '../events.js';
import { LOCALITY, STAFF } from '../config.js';

export const setupRouter = Router();
export const usersRouter = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const strongEnough = (pw) => pw.length >= 8 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
const PW_RULE = 'Password must be at least 8 characters and include a letter and a number.';

// ---------- First-time setup: create the first administrator ----------
// Protected by a one-time SETUP CODE that is printed in the server terminal (or set via SETUP_CODE in .env),
// so a stranger who finds the public link cannot claim the admin account.
export const needsSetup = () =>
  !db.prepare("SELECT 1 FROM users WHERE role = 'admin' AND is_demo = 0 AND is_active = 1 LIMIT 1").get();

let setupCode = null;
export function ensureSetupCode() {
  if (!needsSetup()) { setupCode = null; return null; }
  if (!setupCode) {
    setupCode = process.env.SETUP_CODE || crypto.randomInt(100000, 999999).toString() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    printSetupCode(setupCode);
  }
  return setupCode;
}

function printSetupCode(code) {
  console.log('\n  ============================================================');
  console.log('   FIRST-TIME SETUP: no administrator account exists yet.');
  console.log('   Open the website, click "Set up administrator" and enter');
  console.log(`   this one-time SETUP CODE:   ${code}`);
  console.log('  ============================================================\n');
}

let setupAttempts = 0;
setupRouter.get('/status', (_req, res) => {
  const needed = needsSetup();
  if (needed) ensureSetupCode(); // make sure a code exists (and is printed) once someone needs it
  res.json({ needsSetup: needed });
});

setupRouter.post('/', (req, res) => {
  if (!needsSetup()) return res.status(409).json({ error: 'Setup is already complete. Log in with the administrator account.' });
  if (++setupAttempts > 20) return res.status(429).json({ error: 'Too many attempts. Restart the server to get a new setup code.' });
  const code = String(req.body?.setupCode || '').trim().toUpperCase();
  const expected = ensureSetupCode();
  if (!expected || code.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(code), Buffer.from(expected.toUpperCase()))) {
    return res.status(403).json({ error: 'Setup code is incorrect. It is printed in the server terminal window.', fields: { setupCode: 'Incorrect setup code.' } });
  }
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const fields = {};
  if (name.length < 2) fields.name = 'Enter your full name.';
  if (!EMAIL_RE.test(email)) fields.email = 'Enter a valid email address.';
  if (!strongEnough(password)) fields.password = PW_RULE;
  if (Object.keys(fields).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'That email is already registered.', fields: { email: 'Already registered.' } });

  const info = db.prepare(
    "INSERT INTO users (name, email, password_hash, role, staff_id, locality, created_at, last_login_at) VALUES (?, ?, ?, 'admin', ?, ?, ?, ?)"
  ).run(name, email, bcrypt.hashSync(password, 10), nextStaffId('ADM'), LOCALITY.name, nowIso(), nowIso());
  setupCode = null;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
  setAuthCookie(res, signToken(user, true), true);
  console.log(`\n  ✔ Administrator account created for ${email}. Setup is complete.\n`);
  res.status(201).json({ user: publicUser(user) });
});

// ---------- Admin: manage staff & users ----------
usersRouter.use(requireAuth, requireRole('admin'));

usersRouter.get('/', (req, res) => {
  const where = ['u.is_demo = 0'];
  const params = [];
  if (['citizen', 'admin', 'department'].includes(req.query.role)) { where.push('u.role = ?'); params.push(req.query.role); }
  if (req.query.q) { where.push('(u.name LIKE ? OR u.email LIKE ? OR u.staff_id LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`); }
  const rows = db.prepare(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.department_id, u.staff_id, u.is_active, u.must_change_password, u.created_at, u.last_login_at,
            d.name AS department_name,
            (SELECT COUNT(*) FROM complaints c WHERE c.citizen_id = u.id) AS complaints
       FROM users u LEFT JOIN departments d ON d.id = u.department_id
      WHERE ${where.join(' AND ')}
      ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'department' THEN 1 ELSE 2 END, u.name`
  ).all(...params);
  const counts = db.prepare("SELECT role, COUNT(*) AS n FROM users WHERE is_demo = 0 GROUP BY role").all();
  res.json({ items: rows, counts: Object.fromEntries(counts.map((c) => [c.role, c.n])) });
});

/** Creates a staff account with an official Staff ID and (unless given) an official email. Returns the user row. */
function createStaff({ name, email, role, departmentId, password }) {
  const unit = role === 'admin' ? 'ADM' : db.prepare('SELECT code FROM departments WHERE id = ?').get(departmentId).code;
  const staffId = nextStaffId(unit);
  const loginEmail = email || `${staffId.toLowerCase()}@${STAFF.emailDomain}`;
  const info = db.prepare(
    'INSERT INTO users (name, email, password_hash, role, department_id, staff_id, locality, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)'
  ).run(name, loginEmail, bcrypt.hashSync(password, 10), role, role === 'department' ? departmentId : null, staffId, LOCALITY.name, nowIso());
  return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
}

usersRouter.post('/', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase(); // optional: blank → official staff email
  const role = req.body?.role;
  const departmentId = req.body?.department_id ? Number(req.body.department_id) : null;
  const password = String(req.body?.password || '');
  const fields = {};
  if (name.length < 2) fields.name = 'Enter a name.';
  if (email && !EMAIL_RE.test(email)) fields.email = 'Enter a valid email, or leave blank to use the official staff email.';
  if (!['admin', 'department'].includes(role)) fields.role = 'Choose a role.';
  if (role === 'department' && !db.prepare('SELECT 1 FROM departments WHERE id = ?').get(departmentId)) fields.department_id = 'Choose a department.';
  if (!strongEnough(password)) fields.password = PW_RULE;
  if (Object.keys(fields).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });
  if (email && db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'That email is already registered.', fields: { email: 'Already registered.' } });
  const user = createStaff({ name, email, role, departmentId, password });
  res.status(201).json({ user: publicUser(user) });
});

// One click: create one staff account for every department that has no active staff yet.
usersRouter.post('/bulk-departments', (_req, res) => {
  const depts = db.prepare(
    `SELECT d.* FROM departments d
      WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.department_id = d.id AND u.role = 'department' AND u.is_active = 1 AND u.is_demo = 0)
      ORDER BY d.id`
  ).all();
  const created = tx(() => depts.map((d) => {
    const password = `${d.code.charAt(0)}${d.code.slice(1).toLowerCase()}-${crypto.randomInt(1000, 9999)}-${crypto.randomBytes(2).toString('hex')}`;
    const u = createStaff({ name: `${d.name.replace(' Department', '')} Officer`, email: '', role: 'department', departmentId: d.id, password });
    return { name: u.name, department: d.name, staff_id: u.staff_id, email: u.email, password };
  }));
  res.status(201).json({ created });
});

function loadUser(id) {
  const u = db.prepare('SELECT * FROM users WHERE id = ? AND is_demo = 0').get(Number(id));
  if (!u) { const e = new Error('User not found.'); e.status = 404; throw e; }
  return u;
}
const activeAdminCount = () => db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1 AND is_demo = 0").get().n;

usersRouter.patch('/:id', (req, res) => {
  const u = loadUser(req.params.id);
  if (req.body?.is_active !== undefined) {
    const active = req.body.is_active ? 1 : 0;
    if (!active && u.id === req.user.id) return res.status(400).json({ error: 'You cannot disable your own account.' });
    if (!active && u.role === 'admin' && activeAdminCount() <= 1) return res.status(400).json({ error: 'At least one active administrator is required.' });
    db.prepare('UPDATE users SET is_active = ?, token_version = token_version + ? WHERE id = ?').run(active, active ? 0 : 1, u.id);
    if (!active) publishSession(u.id, 'revoked');
  }
  if (req.body?.department_id !== undefined && u.role === 'department') {
    const d = Number(req.body.department_id);
    if (!db.prepare('SELECT 1 FROM departments WHERE id = ?').get(d)) return res.status(400).json({ error: 'Invalid department.' });
    db.prepare('UPDATE users SET department_id = ? WHERE id = ?').run(d, u.id);
    publishSession(u.id, 'revoked'); // their visible data changes; make the app re-load the session
  }
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) });
});

// Admin sets a temporary password; the user must change it at next login. All their sessions end.
usersRouter.post('/:id/reset-password', (req, res) => {
  const u = loadUser(req.params.id);
  const password = String(req.body?.password || '');
  if (!strongEnough(password)) return res.status(400).json({ error: PW_RULE });
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1 WHERE id = ?').run(bcrypt.hashSync(password, 10), u.id);
  publishSession(u.id, 'revoked');
  res.json({ ok: true });
});
