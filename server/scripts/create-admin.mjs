// Create an administrator, or reset an existing account's password, from the command line.
// Useful if the setup code is lost or the admin forgets their password.
//
//   npm run create-admin -- --email you@example.com --name "Your Name" --password "Secret123"
//
// If the email already exists, its password is reset (and it becomes an active admin).
import '../src/env.js';
import bcrypt from 'bcryptjs';
import { db, nowIso, nextStaffId } from '../src/db.js';
import { LOCALITY } from '../src/config.js';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), [])
);
const email = String(args.email || '').trim().toLowerCase();
const name = String(args.name || 'Administrator').trim();
const password = String(args.password || '');

if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
  console.error('\n  Usage: npm run create-admin -- --email you@example.com --name "Your Name" --password "Secret123"');
  console.error('  Password: 8+ characters with a letter and a number.\n');
  process.exit(1);
}

const hash = bcrypt.hashSync(password, 10);
const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
if (existing) {
  const staffId = existing.role === 'admin' && existing.staff_id ? existing.staff_id : nextStaffId('ADM');
  db.prepare("UPDATE users SET password_hash = ?, role = 'admin', department_id = NULL, staff_id = ?, is_active = 1, is_demo = 0, must_change_password = 0, token_version = token_version + 1 WHERE id = ?").run(hash, staffId, existing.id);
  console.log(`\n  ✔ Password reset. ${email} is an active administrator. Staff ID: ${staffId}\n`);
} else {
  const staffId = nextStaffId('ADM');
  db.prepare("INSERT INTO users (name, email, password_hash, role, staff_id, locality, created_at) VALUES (?, ?, ?, 'admin', ?, ?, ?)").run(name, email, hash, staffId, LOCALITY.name, nowIso());
  console.log(`\n  ✔ Administrator created. Sign in on the Department / Admin login with Staff ID ${staffId} (or ${email}).\n`);
}
