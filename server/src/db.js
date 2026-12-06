import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..');

const dbPath = path.resolve(SERVER_ROOT, process.env.DB_PATH || 'data/namma-nagara.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS departments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT,
  is_sample   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('citizen','admin','department')),
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  locality      TEXT NOT NULL DEFAULT 'Kumaraswamy Layout',
  is_demo       INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (role <> 'department' OR department_id IS NOT NULL)
);


 CREATE TABLE IF NOT EXISTS civic_campaign(
 id TEXT PRIMARY KEY, title TEXT NOT NULL, purpose TEXT NOT NULL, goal_rupees INTEGER NOT NULL);
 INSERT OR IGNORE INTO civic_campaign VALUES
 ('cleanup','Neighbourhood clean-up','Raise funds for collection bags, gloves and sorting supplies.',5000),
 ('tree-care','Community tree care','Raise funds for tree guards and watering equipment.',8000);
 CREATE TABLE IF NOT EXISTS civic_enrollment(
 id INTEGER PRIMARY KEY, campaign TEXT NOT NULL REFERENCES civic_campaign, citizen_id INTEGER NOT NULL REFERENCES users,
 UNIQUE(campaign,citizen_id));
 CREATE TABLE IF NOT EXISTS civic_pledge(
 campaign TEXT NOT NULL REFERENCES civic_campaign,citizen_id INTEGER NOT NULL REFERENCES users,
 amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 100000),PRIMARY KEY(campaign,citizen_id));
 CREATE TABLE IF NOT EXISTS civic_credit(
 id INTEGER PRIMARY KEY, citizen_id INTEGER NOT NULL REFERENCES users, verified_by INTEGER NOT NULL REFERENCES users,
 enrollment_id INTEGER UNIQUE REFERENCES civic_enrollment, complaint_id INTEGER UNIQUE REFERENCES complaints,
 created_at TEXT NOT NULL, CHECK((enrollment_id IS NULL) <> (complaint_id IS NULL)));
 CREATE TABLE IF NOT EXISTS civic_coupon(
 id TEXT PRIMARY KEY,citizen_id INTEGER NOT NULL REFERENCES users,code TEXT UNIQUE NOT NULL,created_at TEXT NOT NULL,used_at TEXT);

CREATE TABLE IF NOT EXISTS id_counters (
  scope      TEXT PRIMARY KEY,   -- e.g. 'KSL-2026'
  last_value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS complaints (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_code          TEXT NOT NULL UNIQUE,
  citizen_id              INTEGER NOT NULL REFERENCES users(id),
  title                   TEXT NOT NULL,
  description             TEXT NOT NULL,
  category                TEXT NOT NULL,
  priority                TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High','Critical')),
  status                  TEXT NOT NULL DEFAULT 'Submitted'
                          CHECK (status IN ('Submitted','Under Review','Assigned','In Progress','Resolved','Rejected')),
  locality                TEXT NOT NULL,
  ward                    TEXT,
  pincode                 TEXT,
  location_text           TEXT NOT NULL,
  latitude                REAL,
  longitude               REAL,
  distance_from_center_m  REAL,
  suggested_department_id INTEGER REFERENCES departments(id),
  department_id           INTEGER REFERENCES departments(id),
  sla_hours               REAL NOT NULL,
  sla_deadline            TEXT NOT NULL,
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL,
  assigned_at             TEXT,
  resolved_at             TEXT,
  duplicate_of_id         INTEGER REFERENCES complaints(id),
  is_synthetic            INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_complaints_citizen ON complaints(citizen_id);
CREATE INDEX IF NOT EXISTS idx_complaints_dept ON complaints(department_id);
CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status);
CREATE INDEX IF NOT EXISTS idx_complaints_created ON complaints(created_at);

CREATE TABLE IF NOT EXISTS complaint_attachments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id  INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  uploaded_by   INTEGER NOT NULL REFERENCES users(id),
  kind          TEXT NOT NULL CHECK (kind IN ('complaint','resolution')),
  stored_name   TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type     TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS complaint_assignments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id  INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  assigned_by   INTEGER NOT NULL REFERENCES users(id),
  note          TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS complaint_status_history (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  from_status  TEXT,
  to_status    TEXT NOT NULL,
  changed_by   INTEGER REFERENCES users(id),
  note         TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_complaint ON complaint_status_history(complaint_id);

CREATE TABLE IF NOT EXISTS duplicate_suggestions (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id           INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  possible_duplicate_id  INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  score                  REAL NOT NULL,
  text_similarity        REAL NOT NULL,
  distance_m             REAL,
  reasons                TEXT,
  status                 TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','dismissed')),
  citizen_acknowledged   INTEGER NOT NULL DEFAULT 0,
  reviewed_by            INTEGER REFERENCES users(id),
  reviewed_at            TEXT,
  created_at             TEXT NOT NULL,
  UNIQUE (complaint_id, possible_duplicate_id)
);

CREATE TABLE IF NOT EXISTS resolution_records (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id  INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  department_id INTEGER REFERENCES departments(id),
  resolved_by   INTEGER NOT NULL REFERENCES users(id),
  notes         TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  complaint_id INTEGER REFERENCES complaints(id) ON DELETE CASCADE,
  message      TEXT NOT NULL,
  is_read      INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
`;

db.exec(SCHEMA);

// Lightweight migrations for databases created by older versions.
export function migrate() {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('token_version')) db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('last_login_at')) db.exec('ALTER TABLE users ADD COLUMN last_login_at TEXT');
  if (!cols.includes('is_active')) db.exec('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
  if (!cols.includes('must_change_password')) db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('staff_id')) db.exec('ALTER TABLE users ADD COLUMN staff_id TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_staff_id ON users(staff_id) WHERE staff_id IS NOT NULL');

  const aCols = db.prepare('PRAGMA table_info(complaint_assignments)').all().map((c) => c.name);
  if (!aCols.includes('work_order_no')) db.exec('ALTER TABLE complaint_assignments ADD COLUMN work_order_no TEXT');

  if (!db.prepare('PRAGMA table_info(civic_credit)').all().some(c=>c.name==='points'))
    db.exec('ALTER TABLE civic_credit ADD COLUMN points INTEGER NOT NULL DEFAULT 2');
  const cCols = db.prepare('PRAGMA table_info(complaints)').all().map((c) => c.name);
  for (const col of ['capture_lat','capture_lng']) if (!cCols.includes(col)) db.exec('ALTER TABLE complaints ADD COLUMN '+col+' REAL');
  if (!cCols.includes('zone')) db.exec('ALTER TABLE complaints ADD COLUMN zone TEXT');
  if (!cCols.includes('feedback_at')) db.exec('ALTER TABLE complaints ADD COLUMN feedback_at TEXT');
  if (!cCols.includes('feedback_rating')) db.exec('ALTER TABLE complaints ADD COLUMN feedback_rating INTEGER');
  if (!cCols.includes('reopen_count')) db.exec('ALTER TABLE complaints ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0');

  db.exec(`CREATE TABLE IF NOT EXISTS citizen_feedback (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
    citizen_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    resolved_ok  INTEGER NOT NULL,
    rating       INTEGER CHECK (rating BETWEEN 1 AND 5),
    comment      TEXT,
    created_at   TEXT NOT NULL
  )`);

  // Back-fill work order numbers for assignments made before work orders existed.
  const noWo = db.prepare(
    'SELECT a.id, a.created_at, d.code FROM complaint_assignments a JOIN departments d ON d.id = a.department_id WHERE a.work_order_no IS NULL ORDER BY a.id'
  ).all();
  for (const a of noWo) {
    const prefix = `WO-${a.code}-${new Date(a.created_at).getUTCFullYear()}-`;
    const last = db.prepare('SELECT work_order_no FROM complaint_assignments WHERE work_order_no LIKE ? ORDER BY id DESC LIMIT 1').get(`${prefix}%`);
    const n = (last ? Number(last.work_order_no.slice(prefix.length)) : 0) + 1;
    db.prepare('UPDATE complaint_assignments SET work_order_no = ? WHERE id = ?').run(`${prefix}${String(n).padStart(4, '0')}`, a.id);
  }

  // Give every existing staff account (admin/department) an official Staff ID.
  const staffless = db.prepare("SELECT u.id, u.role, d.code FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.role IN ('admin','department') AND u.staff_id IS NULL AND u.is_demo = 0 ORDER BY u.id").all();
  for (const s of staffless) db.prepare('UPDATE users SET staff_id = ? WHERE id = ?').run(nextStaffId(s.role === 'admin' ? 'ADM' : s.code || 'DEPT'), s.id);
}

/** Next Staff ID for a unit code, e.g. NN-ROADS-003. */
export function nextStaffId(unit) {
  const prefix = `NN-${unit}-`;
  const rows = db.prepare('SELECT staff_id FROM users WHERE staff_id LIKE ?').all(`${prefix}%`);
  const max = rows.reduce((m, r) => Math.max(m, Number(r.staff_id.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}
migrate();

// Re-entrant transaction helper: nested calls join the outer transaction.
let txDepth = 0;
export function tx(fn) {
  if (txDepth > 0) {
    txDepth++;
    try { return fn(); } finally { txDepth--; }
  }
  db.exec('BEGIN IMMEDIATE');
  txDepth = 1;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    txDepth = 0;
  }
}

export const nowIso = () => new Date().toISOString();
