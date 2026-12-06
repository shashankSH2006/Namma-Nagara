// Loads server/.env (if present) before anything else reads process.env.
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });

if (process.env.NN_BACKEND !== 'sqlite') {
  throw Error('This command is for the optional SQLite demo. For Supabase use npm run check:supabase and npm run website.');
}

// ---------- Cloud hosting (Railway etc.): keep the database and photos on a persistent disk ----------
// Set DATA_DIR (or attach a Railway volume, which provides RAILWAY_VOLUME_MOUNT_PATH) and the app stores
// data/namma-nagara.db and uploads/ there instead of inside the app folder, so they survive redeploys.
const dataDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH;
if (dataDir) {
  process.env.DB_PATH ||= path.join(dataDir, 'namma-nagara.db');
  process.env.UPLOAD_DIR ||= path.join(dataDir, 'uploads');
  fs.mkdirSync(path.dirname(path.resolve(root, process.env.DB_PATH)), { recursive: true });
  fs.mkdirSync(path.resolve(root, process.env.UPLOAD_DIR), { recursive: true });
  if (process.env.NODE_ENV === 'production' && !process.env.RAILWAY_VOLUME_MOUNT_PATH && !process.env.DATA_DIR_IS_PERSISTENT) {
    console.warn(`[data] Storing data in ${dataDir}. If no persistent volume is mounted there, data is lost on every redeploy.`);
  }
}

// First start on an empty disk: copy the bundled starting data (deploy/initial-data) so the site
// opens with the same complaints, accounts and photos as the laptop. Never overwrites an existing database.
const dbFile = path.resolve(root, process.env.DB_PATH || 'data/namma-nagara.db');
const initial = path.resolve(root, '..', 'deploy', 'initial-data');
if (dataDir && !fs.existsSync(dbFile) && fs.existsSync(path.join(initial, 'namma-nagara.db'))) {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  fs.copyFileSync(path.join(initial, 'namma-nagara.db'), dbFile);
  const up = path.resolve(root, process.env.UPLOAD_DIR || 'uploads');
  fs.mkdirSync(up, { recursive: true });
  const src = path.join(initial, 'uploads');
  let n = 0;
  if (fs.existsSync(src)) {
    for (const f of fs.readdirSync(src)) {
      if (!fs.existsSync(path.join(up, f))) { fs.copyFileSync(path.join(src, f), path.join(up, f)); n++; }
    }
  }
  console.log(`[data] First start: copied starting database and ${n} photos from deploy/initial-data.`);
}
