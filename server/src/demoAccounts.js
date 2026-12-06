// Demo LOGIN accounts for the hackathon presentation (one per role, plus one per sample department).
// Created if missing every time the server starts, and recreated with the documented passwords by `npm run seed`.
// They never touch real accounts or real complaints. Disable with SEED_DEMO_ACCOUNTS=false in server/.env.
import bcrypt from 'bcryptjs';
import { db, nextStaffId, nowIso } from './db.js';
import { DEMO_ACCOUNTS, LOCALITY } from './config.js';

export const demoEmails = () => [DEMO_ACCOUNTS.citizen.email, DEMO_ACCOUNTS.admin.email, ...DEMO_ACCOUNTS.departments.map((d) => d.email)];

/** Creates any missing demo login account. Returns the demo citizen row (or null when disabled). */
export function ensureDemoAccounts({ quiet = false } = {}) {
  if (!DEMO_ACCOUNTS.enabled) return null;
  const deptId = Object.fromEntries(db.prepare('SELECT id, code FROM departments').all().map((d) => [d.code, d.id]));
  if (!Object.keys(deptId).length) return null; // database not seeded yet

  const find = db.prepare('SELECT * FROM users WHERE email = ?');
  const ins = db.prepare(
    'INSERT INTO users (name, email, phone, password_hash, role, department_id, locality, staff_id, is_demo, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)'
  );
  const at = new Date(Date.now() - 50 * 86400000).toISOString();
  const created = [];
  const make = (acc, password, role, deptCode, phone = null) => {
    if (find.get(acc.email)) return;
    if (role === 'department' && !deptId[deptCode]) return;
    const staffId = role === 'citizen' ? null : nextStaffId(role === 'admin' ? 'ADM' : deptCode);
    ins.run(acc.name, acc.email, phone, bcrypt.hashSync(password, 10), role, role === 'department' ? deptId[deptCode] : null, LOCALITY.name, staffId, at);
    created.push(acc.email);
  };
  make(DEMO_ACCOUNTS.citizen, DEMO_ACCOUNTS.citizen.password, 'citizen', null, '+91 90000 00001');
  make(DEMO_ACCOUNTS.admin, DEMO_ACCOUNTS.admin.password, 'admin');
  for (const d of DEMO_ACCOUNTS.departments) make(d, DEMO_ACCOUNTS.departmentPassword, 'department', d.code);

  const citizen = find.get(DEMO_ACCOUNTS.citizen.email);
  // A brand-new demo citizen adopts a few SYNTHETIC complaints (never real ones) so the dashboard has history.
  if (created.includes(DEMO_ACCOUNTS.citizen.email)) {
    const picks = db.prepare(`
      SELECT c.id FROM complaints c JOIN users u ON u.id = c.citizen_id
      WHERE c.is_synthetic = 1 AND u.is_demo = 1 AND c.duplicate_of_id IS NULL
      ORDER BY CASE c.status WHEN 'Resolved' THEN 0 WHEN 'In Progress' THEN 1 WHEN 'Assigned' THEN 2 ELSE 3 END, c.created_at DESC
    `).all();
    // Take a spread of statuses: up to 2 resolved, 1 in progress, 1 assigned, 1 submitted/under review.
    const byStatus = db.prepare('SELECT id, status FROM complaints WHERE id = ?');
    const quota = { Resolved: 2, 'In Progress': 1, Assigned: 1, Submitted: 1, 'Under Review': 1 };
    const move = db.prepare('UPDATE complaints SET citizen_id = ? WHERE id = ?');
    const moveFb = db.prepare('UPDATE citizen_feedback SET citizen_id = ? WHERE complaint_id = ?');
    for (const { id } of picks) {
      const row = byStatus.get(id);
      if (quota[row.status] > 0) { quota[row.status]--; move.run(citizen.id, id); moveFb.run(citizen.id, id); }
    }
  }
  if (created.length && !quiet) console.log(`[demo] Created demo login accounts: ${created.join(', ')} (${nowIso()})`);
  return citizen || null;
}
