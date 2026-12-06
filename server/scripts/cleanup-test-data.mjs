// Removes everything created by the automated test (accounts ending in @test.local and their complaints/files).
import '../src/env.js';
import fs from 'node:fs';
import path from 'node:path';
import { db, tx } from '../src/db.js';
import { UPLOAD_DIR } from '../src/upload.js';

const users = db.prepare("SELECT id FROM users WHERE email LIKE '%@test.local'").all().map((u) => u.id);
if (!users.length) { console.log('Test cleanup: nothing to remove.'); process.exit(0); }
const marks = users.map(() => '?').join(',');

const result = tx(() => {
  const complaints = db.prepare(`SELECT id FROM complaints WHERE citizen_id IN (${marks})`).all(...users).map((c) => c.id);
  const cMarks = complaints.map(() => '?').join(',') || 'NULL';
  const files = complaints.length
    ? db.prepare(`SELECT stored_name FROM complaint_attachments WHERE complaint_id IN (${cMarks})`).all(...complaints)
    : [];
  db.prepare(`DELETE FROM civic_credit WHERE citizen_id IN (${marks}) OR verified_by IN (${marks})`).run(...users,...users);
  for (const table of ['civic_enrollment','civic_pledge','civic_coupon']) {
    db.prepare(`DELETE FROM ${table} WHERE citizen_id IN (${marks})`).run(...users);
  }
  // Detach any references from other rows, then delete (child tables cascade from complaints).
  if (complaints.length) {
    db.prepare(`UPDATE complaints SET duplicate_of_id = NULL WHERE duplicate_of_id IN (${cMarks})`).run(...complaints);
    db.prepare(`DELETE FROM complaints WHERE id IN (${cMarks})`).run(...complaints);
  }
  // Actions the test users took on other complaints (none expected) are re-attributed to "system".
  db.prepare(`UPDATE complaint_status_history SET changed_by = NULL WHERE changed_by IN (${marks})`).run(...users);
  db.prepare(`DELETE FROM notifications WHERE user_id IN (${marks})`).run(...users);
  db.prepare(`UPDATE duplicate_suggestions SET reviewed_by = NULL WHERE reviewed_by IN (${marks})`).run(...users);
  db.prepare(`DELETE FROM complaint_attachments WHERE uploaded_by IN (${marks})`).run(...users);
  db.prepare(`DELETE FROM complaint_assignments WHERE assigned_by IN (${marks})`).run(...users);
  db.prepare(`DELETE FROM resolution_records WHERE resolved_by IN (${marks})`).run(...users);
  db.prepare(`DELETE FROM users WHERE id IN (${marks})`).run(...users);
  return { complaints: complaints.length, files };
});
for (const f of result.files) {
  try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(f.stored_name))); } catch { /* already gone */ }
}
console.log(`Test cleanup: removed ${users.length} test accounts, ${result.complaints} test complaints, ${result.files.length} files.`);
