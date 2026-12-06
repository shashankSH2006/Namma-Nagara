import { Router } from 'express';
import { call, Problem, rpc } from './connection.js';
import { profile } from './model.js';

const names = { access: 'nn_cloud_access', refresh: 'nn_cloud_refresh', remember: 'nn_cloud_keep' };
function options(req) {
  return {
    path: '/api',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure || process.env.NODE_ENV === 'production',
  };
}
function save(req, res, session, remember) {
  const opts = options(req);
  if (remember) opts.maxAge = 30 * 86400000;
  res.cookie(names.access, session.access_token, opts);
  res.cookie(names.refresh, session.refresh_token, opts);
  res.cookie(names.remember, remember ? '1' : '0', opts);
}
function clear(req, res) {
  for (const name of Object.values(names)) res.clearCookie(name, options(req));
}
const rotations = new Map();
async function rotate(refresh) {
  // All concurrent requests from an expired browser session must share the same rotation.
  if (rotations.has(refresh)) return rotations.get(refresh);
  const task = call('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    body: { refresh_token: refresh },
  });
  rotations.set(refresh, task);
  try {
    return await task;
  } finally {
    setTimeout(() => rotations.delete(refresh), 5000).unref();
  }
}
async function sessionProfile(token, req, res) {
  try {
    return await rpc(token, 'nn_my_profile');
  } catch (err) {
    if (err.status === 403 && err.message === 'This account is disabled.') {
      clear(req, res);
      throw new Problem(401, err.message);
    }
    throw err;
  }
}
export async function session(req, res, next) {
  const refresh = req.cookies[names.refresh];
  let token = req.cookies[names.access],
    p;
  if (!token && !refresh) throw new Problem(401, 'Please sign in.');
  if (token) {
    try {
      p = await sessionProfile(token, req, res);
    } catch (err) {
      if (err.status !== 401 || err.message === 'This account is disabled.') throw err;
      if (!refresh) {
        clear(req, res);
        throw new Problem(401, 'Please sign in again.');
      }
    }
  }
  if (!p) {
    let s;
    try {
      s = await rotate(refresh);
    } catch (err) {
      if (![400, 401, 403].includes(err.status)) throw err;
      clear(req, res);
      throw new Problem(401, 'Your session ended. Sign in again.');
    }
    token = s.access_token;
    p = await sessionProfile(token, req, res);
    save(req, res, s, req.cookies[names.remember] === '1');
  }
  req.token = token;
  req.user = profile(p);
  next();
}

const auth = Router();
const passwordSession = (email, password) =>
  call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
const emailOf = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();
const emailValid = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const passwordValid = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 128;
auth.get('/demo-accounts', (_req, res) => res.json({ enabled: false, accounts: [] }));
auth.post('/login', async (req, res) => {
  const email = emailOf(req.body?.identifier || req.body?.email);
  if (!emailValid(email) || typeof req.body?.password !== 'string')
    throw new Problem(400, 'Enter the email and password for your Supabase account.');
  const s = await passwordSession(email, req.body.password);
  const p = await rpc(s.access_token, 'nn_my_profile');
  save(req, res, s, req.body.remember !== false);
  res.json({ user: profile(p) });
});
auth.post('/register', async (req, res) => {
  const { name, password, phone = '' } = req.body || {},
    email = emailOf(req.body?.email);
  if (
    !emailValid(email) ||
    typeof name !== 'string' ||
    name.trim().length < 2 ||
    name.length > 100 ||
    !passwordValid(password) ||
    String(phone).length > 24
  )
    throw new Problem(400, 'Enter a name, valid email, and password of 8–128 characters.');
  const s = await call('/auth/v1/signup', {
    method: 'POST',
    body: { email, password, data: { name: name.trim(), phone: String(phone) } },
  });
  if (!s.access_token) return res.status(202).json({ confirmationRequired: true });
  await rpc(s.access_token, 'nn_my_profile');
  await rpc(s.access_token, 'nn_edit_profile', { p_name: name.trim(), p_phone: String(phone) });
  save(req, res, s, true);
  res.status(201).json({ user: profile(await rpc(s.access_token, 'nn_my_profile')) });
});
auth.post('/forgot', async (req, res) => {
  const email = emailOf(req.body?.email);
  if (!emailValid(email)) throw new Problem(400, 'Enter the email used for your account.');
  const origin = process.env.APP_ORIGIN?.replace(/\/$/, '');
  const query = origin ? '?redirect_to=' + encodeURIComponent(origin + '/login') : '';
  await call('/auth/v1/recover' + query, { method: 'POST', body: { email } });
  res.json({ ok: true });
});
auth.post('/recover', async (req, res) => {
  const { accessToken, password } = req.body || {};
  if (!accessToken || !passwordValid(password))
    throw new Problem(400, 'Open your recovery email and enter a password of 8–128 characters.');
  await call('/auth/v1/user', { method: 'PUT', token: accessToken, body: { password } });
  await call('/auth/v1/logout?scope=global', { method: 'POST', token: accessToken }).catch(() => {});
  clear(req, res);
  res.json({ ok: true });
});
auth.get('/me', session, (req, res) => res.json({ user: req.user }));
auth.patch('/me', session, async (req, res) => {
  const { name = req.user.name, phone = req.user.phone, currentPassword, newPassword } = req.body || {};
  if (typeof name !== 'string' || name.trim().length < 2 || name.length > 100 || String(phone).length > 24)
    throw new Problem(400, 'Check the name and phone number.');
  if (newPassword) {
    if (!passwordValid(newPassword) || !currentPassword)
      throw new Problem(400, 'Enter your current password and a new password of 8–128 characters.');
    const s = await passwordSession(req.user.email, currentPassword);
    await call('/auth/v1/user', { method: 'PUT', token: s.access_token, body: { password: newPassword } });
    await call('/auth/v1/logout?scope=others', { method: 'POST', token: s.access_token });
    req.token = s.access_token;
    save(req, res, s, req.cookies[names.remember] === '1');
  }
  await rpc(req.token, 'nn_edit_profile', { p_name: name, p_phone: String(phone) });
  res.json({ user: profile(await rpc(req.token, 'nn_my_profile')) });
});
auth.post('/logout', async (req, res) => {
  const token = req.cookies[names.access];
  try {
    if (token) await call('/auth/v1/logout?scope=local', { method: 'POST', token });
  } finally {
    clear(req, res);
  }
  res.json({ ok: true });
});
auth.post('/logout-all', session, async (req, res) => {
  await call('/auth/v1/logout?scope=global', { method: 'POST', token: req.token });
  clear(req, res);
  res.json({ ok: true });
});
export default auth;
