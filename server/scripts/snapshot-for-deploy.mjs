// Packages the CURRENT database and photos into deploy/initial-data, which the cloud server copies onto its
// persistent disk the first time it starts. Safe to run while the site is running (consistent SQLite snapshot).
// Usage:  npm run deploy:snapshot
import '../src/env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbFile = path.resolve(serverRoot, process.env.DB_PATH || 'data/namma-nagara.db');
const uploads = path.resolve(serverRoot, process.env.UPLOAD_DIR || 'uploads');
const out = path.resolve(serverRoot, '..', 'deploy', 'initial-data');

if (!fs.existsSync(dbFile)) { console.error(`No database at ${dbFile}. Run npm run seed first.`); process.exit(1); }
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'uploads'), { recursive: true });

const target = path.join(out, 'namma-nagara.db');
new DatabaseSync(dbFile, { readOnly: true }).exec(`VACUUM INTO '${target.replace(/\\/g, '/').replace(/'/g, "''")}'`);
const snap = new DatabaseSync(target, { readOnly: true });
const users = snap.prepare('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0').get().n;
const complaints = snap.prepare('SELECT COUNT(*) AS n FROM complaints').get().n;
// Only copy photos the database actually references.
const names = new Set(snap.prepare('SELECT stored_name FROM complaint_attachments').all().map((r) => path.basename(r.stored_name)));
snap.close();
let copied = 0;
for (const n of names) {
  const src = path.join(uploads, n);
  if (fs.existsSync(src)) { fs.copyFileSync(src, path.join(out, 'uploads', n)); copied++; }
}
console.log(`Packaged for deploy: ${complaints} complaints, ${users} login accounts, ${copied} photos → deploy/initial-data`);
console.log('Note: the cloud copies this only on its FIRST start (empty disk). Later changes stay on the cloud disk.');
