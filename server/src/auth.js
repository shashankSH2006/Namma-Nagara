import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { db } from './db.js';

export const COOKIE_NAME = 'nn_token';

let secret = process.env.JWT_SECRET;
if (!secret || secret.length < 16) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set (16+ characters) in production. See .env.example');
  }
  secret = crypto.randomBytes(32).toString('hex');
  console.warn('[auth] JWT_SECRET not set — using a random secret for this run (you will be logged out on restart). Copy server/.env.example to server/.env to fix.');
}

const REMEMBER_MS = 30 * 24 * 3600 * 1000;
const SESSION_MS = 12 * 3600 * 1000;

/** remember=true → 30-day login; otherwise a browser-session cookie with a 12 h token. */
export function signToken(user, remember = false) {
  const em = crypto.createHash('sha256').update(String(user.email).toLowerCase()).digest('hex').slice(0, 16);
  return jwt.sign({ sub: user.id, em, role: user.role, tv: user.token_version ?? 0, rem: remember ? 1 : 0 }, secret, {
    expiresIn: remember ? '30d' : '12h',
  });
}

export function setAuthCookie(res, token, remember = false) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false',
    ...(remember ? { maxAge: REMEMBER_MS } : {}), // no maxAge = cleared when the browser closes
    path: '/',
  });
}
export const SESSION_HOURS = SESSION_MS / 3600000;

export function publicUser(u) {
  if (!u) return null;
  const dept = u.department_id ? db.prepare('SELECT id, code, name FROM departments WHERE id = ?').get(u.department_id) : null;
  return {
    id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, department: dept, locality: u.locality,
    created_at: u.created_at, last_login_at: u.last_login_at, must_change_password: !!u.must_change_password,
    staff_id: u.staff_id || null,
  };
}

/** Verifies the JWT (httpOnly cookie, or Bearer header) and loads the user fresh from the DB. */
export function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  const token = req.cookies?.[COOKIE_NAME] || (header?.startsWith('Bearer ') ? header.slice(7) : null);
  if (!token) return res.status(401).json({ error: 'Please log in to continue.' });
  try {
    const payload = jwt.verify(token, secret);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    // A token is bound to the account's email: if the database was reset and the ID now belongs to someone else, reject it.
    const em = crypto.createHash('sha256').update(String(user?.email || '').toLowerCase()).digest('hex').slice(0, 16);
    if (!user || payload.em !== em || user.is_demo) return res.status(401).json({ error: 'Please log in again.', code: 'SESSION_INVALID' });
    // Password change / "log out everywhere" bumps token_version, invalidating older tokens.
    if ((payload.tv ?? 0) !== (user.token_version ?? 0)) {
      return res.status(401).json({ error: 'You were signed out because your password changed or you logged out on all devices.', code: 'SESSION_REVOKED' });
    }
    if (!user.is_active) return res.status(401).json({ error: 'This account has been disabled. Contact the administrator.', code: 'ACCOUNT_DISABLED' });
    req.user = user;
    req.tokenPayload = payload;
    // Accounts created by an admin with a temporary password must set their own password first.
    const allowed = ['/api/auth/me', '/api/auth/logout', '/api/auth/logout-all', '/api/meta'];
    if (user.must_change_password && !allowed.includes(req.originalUrl.split('?')[0])) {
      return res.status(403).json({ error: 'Please set a new password before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' });
    }
    next();
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
  }
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ error: 'You do not have permission to perform this action.' });
  }
  next();
};

/** Server-side record-level authorization for a complaint row. */
export function canViewComplaint(user, c) {
  if (user.role === 'admin') return true;
  if (user.role === 'citizen') return c.citizen_id === user.id;
  if (user.role === 'department') return c.department_id != null && c.department_id === user.department_id;
  return false;
}
