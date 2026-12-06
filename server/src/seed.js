// Seeds Namma Nagara with SYNTHETIC demo data for Kumaraswamy Layout, Bengaluru.
// Every complaint, person and statistic created here is fictional and for the hackathon demo only.
// Run:  npm run seed     (WARNING: wipes and recreates the demo database)
import './env.js';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { db, SCHEMA, migrate } from './db.js';
import { DEPARTMENTS, CATEGORIES, LOCALITY, DEMO_ACCOUNTS, ACCESS } from './config.js';
import { ensureDemoAccounts } from './demoAccounts.js';
import { createComplaint, assignDepartment, changeStatus, citizenFeedback } from './services/complaints.js';
import { UPLOAD_DIR } from './upload.js';

// ---------- deterministic randomness so every seed looks the same ----------
let seed = 20260078;
const rand = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => a + rand() * (b - a);

// ---------- safety: never silently delete real complaints ----------
try {
  const real = db.prepare('SELECT COUNT(*) AS n FROM complaints WHERE is_synthetic = 0').get().n;
  const activity = db.prepare('SELECT (SELECT count(*) FROM civic_enrollment)+(SELECT count(*) FROM civic_pledge)+(SELECT count(*) FROM civic_credit)+(SELECT count(*) FROM civic_coupon) AS n').get().n;
  if ((real > 0 || activity > 0) && !process.argv.includes('--force')) {
    console.error(`\n  Stopped: the database has ${real} real complaint(s) and ${activity} community record(s).`);
    console.error('  Resetting would delete them. To reset anyway, run:  npm run seed -- --force\n');
    process.exit(1);
  }
} catch { /* first run: no complaints table yet */ }

// ---------- keep REAL accounts (admins, staff and citizens who registered) across a reset ----------
let realUsers = [];
try {
  // Accounts created by the automated test (@test.local / @example.com) are not kept.
  realUsers = db.prepare("SELECT * FROM users WHERE is_demo = 0 AND email NOT LIKE '%@test.local' AND email NOT LIKE '%@example.com'").all();
} catch { /* first run: no users table yet */ }

// ---------- reset ----------
console.log('Resetting sample complaint data…');
db.exec('PRAGMA foreign_keys = OFF;');
for (const t of ['civic_credit','civic_coupon','civic_enrollment','civic_pledge','civic_campaign','citizen_feedback', 'notifications', 'resolution_records', 'duplicate_suggestions', 'complaint_status_history', 'complaint_assignments',
  'complaint_attachments', 'complaints', 'id_counters', 'users', 'departments']) {
  db.exec(`DROP TABLE IF EXISTS ${t};`);
}
db.exec('PRAGMA foreign_keys = ON;');
db.exec(SCHEMA);
migrate();
for (const f of fs.readdirSync(UPLOAD_DIR)) {
  if (f !== '.gitkeep') fs.rmSync(path.join(UPLOAD_DIR, f), { force: true });
}

// ---------- departments ----------
const insDept = db.prepare('INSERT INTO departments (code, name, description, is_sample) VALUES (?, ?, ?, 1)');
DEPARTMENTS.forEach((d) => insDept.run(d.code, d.name, d.description));
const dept = Object.fromEntries(db.prepare('SELECT id, code FROM departments').all().map((d) => [d.code, d.id]));

// ---------- restore real accounts with their original IDs ----------
// Demo login accounts are always recreated fresh (so their passwords are reset to the documented ones).
const demoEmails = new Set([DEMO_ACCOUNTS.citizen.email, DEMO_ACCOUNTS.admin.email, ...DEMO_ACCOUNTS.departments.map((d) => d.email)]);
realUsers = realUsers.filter((u) => !demoEmails.has(u.email));
const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
for (const u of realUsers) {
  const cols = userCols.filter((c) => c in u);
  db.prepare(`INSERT INTO users (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => u[c]));
}
migrate(); // gives restored staff accounts a Staff ID if they don't have one yet

// ---------- demo LOGIN accounts for all three roles (documented in README) ----------
const demoCitizen = ensureDemoAccounts({ quiet: true });

// ---------- sample data accounts (own the synthetic complaints; they CANNOT sign in) ----------
const created = new Date(Date.now() - 60 * 86400000).toISOString();
const insUser = db.prepare(
  'INSERT INTO users (name, email, phone, password_hash, role, department_id, locality, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)'
);
// Random, never-revealed password + is_demo=1 → login is refused for these accounts.
const LOCKED = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10);

insUser.run('Sample Admin', 'sample.admin@sample.invalid', null, LOCKED, 'admin', null, LOCALITY.name, created);
const deptStaff = [
  ['Roads sample staff', 'sample.roads@sample.invalid', 'ROADS'],
  ['Sanitation sample staff', 'sample.sanitation@sample.invalid', 'SWM'],
  ['Water sample staff', 'sample.water@sample.invalid', 'WATER'],
  ['Streetlights sample staff', 'sample.streetlight@sample.invalid', 'ELEC'],
  ['Infrastructure sample staff', 'sample.infra@sample.invalid', 'INFRA'],
];
deptStaff.forEach(([n, e, code]) => insUser.run(n, e, null, LOCKED, 'department', dept[code], LOCALITY.name, created));
const citizens = ['Sample Resident A', 'Sample Resident B', 'Sample Resident C', 'Sample Resident D', 'Sample Resident E', 'Sample Resident F'];
citizens.forEach((n, i) => insUser.run(n, `sample.resident${i + 1}@sample.invalid`, null, LOCKED, 'citizen', null, LOCALITY.name, created));

const users = db.prepare('SELECT * FROM users WHERE is_demo = 1').all();
const admin = users.find((u) => u.role === 'admin');
const citizenUsers = users.filter((u) => u.role === 'citizen');
const staffByDept = Object.fromEntries(users.filter((u) => u.role === 'department').map((u) => [u.department_id, u]));

// ---------- synthetic sample spots (approximate coordinates inside the demo area) ----------
// Offsets in metres from the configured locality centre. Labels are deliberately generic sample descriptions.
const M_LAT = 1 / 111320;
const M_LNG = 1 / (111320 * Math.cos((LOCALITY.center.lat * Math.PI) / 180));
const spot = (label, dx, dy) => ({ label, lat: LOCALITY.center.lat + dy * M_LAT, lng: LOCALITY.center.lng + dx * M_LNG });
const SPOTS = [
  spot('1st Stage – residential cross street (sample spot A)', -550, 420),
  spot('1st Stage – near a neighbourhood park (sample spot B)', -300, 650),
  spot('1st Stage – inner lane behind shops (sample spot C)', -750, 150),
  spot('2nd Stage – main road stretch (sample spot D)', 420, -380),
  spot('2nd Stage – near a bus stop (sample spot E)', 650, -120),
  spot('2nd Stage – residential block (sample spot F)', 250, -720),
  spot('Near a school zone (sample spot G)', -120, -260),
  spot('Near a local market area (sample spot H)', 80, 220),
  spot('Near a community hall (sample spot I)', 820, 380),
  spot('Near a vacant plot corner (sample spot J)', -880, -450),
  spot('Near a temple junction (sample spot K)', 380, 820),
  spot('Near a water tank / pump house (sample spot L)', -420, -820),
];
// Hotspots: these indices get extra complaints so the heatmap shows clear clusters.
const HOT = [0, 3, 7];

// ---------- complaint templates ----------
const T = {
  roads: [
    ['Deep pothole on residential road', 'A large pothole has formed in the middle of the road. Two-wheelers are swerving to avoid it and it fills with water when it rains.'],
    ['Multiple potholes after rain', 'Several potholes have opened up after last week’s rain. The road surface is broken and loose gravel is spreading.'],
    ['Damaged speed breaker', 'The speed breaker is broken and has sharp edges. It is unpainted and not visible at night.'],
    ['Broken footpath slabs', 'Footpath slabs are broken and tilted, making it unsafe for elderly people and children to walk.'],
  ],
  garbage: [
    ['Garbage piling up near corner', 'Household garbage is being dumped at the corner and has not been cleared for several days. Strong smell and stray dogs.'],
    ['Overflowing garbage point', 'The garbage collection point is overflowing onto the road. Plastic waste is blocking the side drain.'],
    ['Missed door-to-door collection', 'Door-to-door garbage collection has been missed for three days in this street.'],
    ['Construction debris dumped', 'Someone has dumped construction debris on the roadside, narrowing the road.'],
  ],
  streetlights: [
    ['Streetlight not working', 'The streetlight has not been working for a week. The stretch is completely dark at night and feels unsafe.'],
    ['Flickering streetlights', 'Two streetlights keep flickering on and off through the night.'],
    ['Streetlight pole leaning', 'A streetlight pole is leaning dangerously towards the road after strong winds.'],
  ],
  water: [
    ['Water pipeline leakage', 'Clean water is leaking continuously from a pipeline joint and flowing onto the road.'],
    ['No water supply for two days', 'There has been no water supply in this block for two days. No prior notice was given.'],
    ['Burst pipe flooding road', 'A pipe has burst and water is gushing onto the road, creating a large puddle.'],
  ],
  drainage: [
    ['Blocked drain overflowing', 'The roadside drain is blocked with silt and plastic. Dirty water overflows onto the road whenever it rains.'],
    ['Open manhole cover', 'A manhole cover is missing and the opening is a serious hazard for pedestrians and two-wheelers.'],
    ['Sewage smell from drain', 'There is a strong sewage smell from the storm drain. Water is stagnant and mosquitoes are breeding.'],
  ],
  infrastructure: [
    ['Broken bench in park', 'Two benches in the park are broken with exposed nails. Children play nearby.'],
    ['Damaged bus shelter roof', 'The bus shelter roof is damaged and commuters get wet when it rains.'],
    ['Fallen signboard', 'A road name signboard has fallen and is lying on the footpath.'],
  ],
  other: [
    ['Stray cattle blocking road', 'Stray cattle regularly sit in the middle of the road in the evening, causing traffic jams.'],
    ['Illegal banners on footpath', 'Several large banners are tied across the footpath, blocking pedestrians.'],
  ],
};

const INSTRUCTIONS = {
  roads: 'Inspect the spot, barricade the pothole if deep, and fill with cold-mix. Upload a photo after repair.',
  garbage: 'Clear the pile today, sweep and apply lime powder. Check if the collection vehicle is skipping this street.',
  streetlights: 'Check the fixture and wiring; replace with LED if faulty. Area is dark at night, so please prioritise.',
  water: 'Locate the leaking joint and isolate the line before repair. Inform residents if supply will be off.',
  drainage: 'Desilt the drain and remove plastic blockage. If a manhole cover is missing, barricade immediately.',
  infrastructure: 'Inspect the damaged fixture and repair or remove sharp parts. Share a photo when done.',
  other: 'Visit the location, assess the issue, and update the status with your findings.',
};

const RESOLUTION_NOTES = {
  roads: 'Pothole filled with cold-mix asphalt and compacted. Surface levelled (demo resolution).',
  garbage: 'Garbage cleared, area swept and lime powder applied. Collection schedule reinforced (demo resolution).',
  streetlights: 'Faulty fixture replaced with LED unit and wiring checked (demo resolution).',
  water: 'Leaking joint replaced and supply restored. Road patch to follow (demo resolution).',
  drainage: 'Drain desilted, blockage removed and cover replaced (demo resolution).',
  infrastructure: 'Damaged fixture repaired and repainted (demo resolution).',
  other: 'Issue addressed with the concerned team (demo resolution).',
};

// ---------- small PNG generator for illustrative (synthetic) photos ----------
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function makePng(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
function illustration(category, variant) {
  const W = 480, H = 320;
  const noise = (x, y) => (Math.sin(x * 12.9898 + y * 78.233 + variant * 3.1) * 43758.5453) % 1;
  return makePng(W, H, (x, y) => {
    const n = noise(x, y) * 18;
    const cx = W / 2 + Math.sin(variant) * 60, cy = H * 0.6;
    const d = Math.hypot((x - cx) / 1.8, y - cy);
    switch (category) {
      case 'roads': {
        if (y < H * 0.3) return [clamp(150 + y / 3), clamp(185 + y / 4), 220];
        if (d < 55) return [clamp(45 + n), clamp(40 + n), clamp(35 + n)];
        if (d < 62) return [clamp(110 + n), clamp(100 + n), clamp(90 + n)];
        if (Math.abs(x - W / 2) < 4 && y % 40 < 22) return [235, 225, 180];
        return [clamp(95 + n), clamp(95 + n), clamp(100 + n)];
      }
      case 'garbage': {
        if (y < H * 0.35) return [clamp(170 + y / 4), 200, 225];
        const blob = Math.sin(x / 13 + variant) * Math.cos(y / 11) > 0.3 && d < 120;
        if (blob) return [clamp(80 + (x % 60) * 2), clamp(120 + n * 2), clamp(60 + (y % 50) * 2)];
        return [clamp(150 + n), clamp(135 + n), clamp(110 + n)];
      }
      case 'streetlights': {
        const glow = Math.max(0, 1 - Math.hypot(x - W * 0.6, y - H * 0.25) / 140);
        if (Math.abs(x - W * 0.6) < 5 && y > H * 0.25) return [60, 60, 70];
        return [clamp(15 + glow * 60 + n / 3), clamp(25 + glow * 50 + n / 3), clamp(55 + glow * 10)];
      }
      case 'water': {
        const ripple = Math.sin(d / 6) * 25;
        if (y < H * 0.3) return [clamp(160 + y / 3), 195, 225];
        if (d < 110) return [clamp(70 + ripple), clamp(130 + ripple), clamp(190 + ripple)];
        return [clamp(110 + n), clamp(110 + n), clamp(115 + n)];
      }
      case 'drainage': {
        if (Math.abs(y - H * 0.55) < 40) return [clamp(70 + n + Math.sin(x / 9) * 10), clamp(65 + n), clamp(45 + n)];
        if (Math.abs(y - H * 0.55) < 48) return [150, 150, 145];
        return [clamp(120 + n), clamp(118 + n), clamp(110 + n)];
      }
      default: {
        if (y < H * 0.45) return [clamp(150 + y / 3), clamp(195 + y / 5), 225];
        if (Math.abs(x - cx) < 90 && Math.abs(y - cy) < 14) return [130, 85, 50];
        return [clamp(70 + n), clamp(140 + n), clamp(70 + n)];
      }
    }
  });
}
function attachIllustration(complaintId, userId, category, variant, at) {
  const name = `${crypto.randomUUID()}.png`;
  const buf = illustration(category, variant);
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  db.prepare(
    "INSERT INTO complaint_attachments (complaint_id, uploaded_by, kind, stored_name, original_name, mime_type, size_bytes, created_at) VALUES (?, ?, 'complaint', ?, ?, 'image/png', ?, ?)"
  ).run(complaintId, userId, name, `synthetic-illustration-${category}.png`, buf.length, at);
}

// ---------- build the complaint plan ----------
const DAY = 86400000;
const now = Date.now();
const plan = [];
const catKeys = CATEGORIES.map((c) => c.key);
const catWeights = { roads: 9, garbage: 9, streetlights: 7, water: 6, drainage: 7, infrastructure: 4, other: 2 };
const weighted = catKeys.flatMap((k) => Array(catWeights[k]).fill(k));

for (let i = 0; i < 44; i++) {
  const category = pick(weighted);
  const spotIdx = rand() < 0.45 ? pick(HOT) : Math.floor(rand() * SPOTS.length);
  const ageDays = Math.pow(rand(), 1.25) * 45 + 0.2;
  plan.push({ category, spotIdx, at: now - ageDays * DAY, tpl: pick(T[category]) });
}
// Intentional possible-duplicate pairs (same issue, same spot, a few days apart).
plan.push({ category: 'roads', spotIdx: 0, at: now - 3.2 * DAY, tpl: T.roads[0] });
plan.push({ category: 'roads', spotIdx: 0, at: now - 2.1 * DAY, tpl: ['Big pothole on the residential road', 'There is a big pothole in the middle of this residential road, vehicles swerve dangerously and it fills with rain water.'], dup: true });
plan.push({ category: 'garbage', spotIdx: 7, at: now - 1.6 * DAY, tpl: T.garbage[1] });
plan.push({ category: 'garbage', spotIdx: 7, at: now - 0.7 * DAY, tpl: ['Garbage point overflowing onto road', 'Garbage collection point near the market is overflowing onto the road and plastic waste is blocking the drain.'], dup: true });
plan.push({ category: 'drainage', spotIdx: 3, at: now - 5.5 * DAY, tpl: T.drainage[0] });
plan.push({ category: 'drainage', spotIdx: 3, at: now - 4.8 * DAY, tpl: ['Drain blocked, dirty water on road', 'Roadside drain is fully blocked with plastic and silt, dirty water overflowing onto the road when it rains.'], dup: true });

plan.sort((a, b) => a.at - b.at);

// ---------- create complaints with realistic lifecycles ----------
const iso = (t) => new Date(Math.min(t, now - 60000)).toISOString();
let n = 0;
for (const [idx, p] of plan.entries()) {
  const s = SPOTS[p.spotIdx];
  const jitter = () => between(-60, 60);
  // About 1 in 6 synthetic complaints belong to the demo citizen login, so their dashboard has history to show.
  const citizen = demoCitizen && !p.dup && rand() < 0.17 ? demoCitizen : pick(citizenUsers);
  const c = createComplaint(
    {
      citizenId: citizen.id, title: p.tpl[0], description: p.tpl[1], category: p.category,
      location_text: `${s.label}, ${LOCALITY.name}`,
      latitude: s.lat + jitter() * M_LAT, longitude: s.lng + jitter() * M_LNG,
      acknowledgedDuplicates: !!p.dup,
    },
    { at: iso(p.at), synthetic: true, silent: false }
  );
  n++;
  if (rand() < 0.7) attachIllustration(c.id, citizen.id, p.category, idx, iso(p.at));

  const ageH = (now - p.at) / 3600000;
  const slaH = c.sla_hours;
  // Decide how far along the lifecycle this complaint got.
  const roll = rand();
  let stage;
  if (p.dup) stage = 0;
  else if (ageH < 10) stage = roll < 0.6 ? 0 : 1;
  else if (roll < 0.05) stage = -1; // rejected
  else if (roll < 0.14) stage = 1;
  else if (roll < 0.3) stage = 2;
  else if (roll < 0.47) stage = 3;
  else stage = 4;
  if (ageH < 30 && stage > 3) stage = 3;
  // Most old complaints have been closed by now; a few stay open (and overdue) for the demo.
  if (ageH > slaH * 2.5 && stage >= 0 && stage < 4 && rand() < 0.75) stage = 4;

  let t = p.at + between(1, 8) * 3600000;
  if (stage === -1) {
    changeStatus({ complaintId: c.id, toStatus: 'Under Review', user: admin, at: iso(t), silent: true });
    changeStatus({ complaintId: c.id, toStatus: 'Rejected', user: admin, note: 'Location is a private property; not under civic jurisdiction (demo).', at: iso(t + 3 * 3600000) });
    continue;
  }
  if (stage >= 1) changeStatus({ complaintId: c.id, toStatus: 'Under Review', user: admin, note: 'Reviewing the complaint details.', at: iso(t), silent: true });
  if (stage >= 2) {
    t += between(2, 20) * 3600000;
    const deptId = c.suggested_department_id;
    assignDepartment({ complaintId: c.id, departmentId: deptId, user: admin, note: INSTRUCTIONS[p.category], at: iso(t) });
    const staff = staffByDept[deptId];
    if (stage >= 3) {
      t += between(3, 30) * 3600000;
      changeStatus({ complaintId: c.id, toStatus: 'In Progress', user: staff, note: 'Field team inspected the site.', at: iso(t) });
    }
    if (stage >= 4) {
      // ~70% resolved within the demo SLA, the rest late.
      const target = rand() < 0.7 ? between(0.35, 0.95) * slaH : between(1.1, 1.8) * slaH;
      t = Math.max(t + 2 * 3600000, p.at + target * 3600000);
      if (t < now - 3600000) {
        changeStatus({ complaintId: c.id, toStatus: 'Resolved', user: staff, resolutionNotes: RESOLUTION_NOTES[p.category], note: 'Work completed.', at: iso(t) });
        // Final step: most citizens confirm the fix with a rating; a few say it is not fixed (reopens to the department).
        const ft = t + between(2, 30) * 3600000;
        const citizenUser = db.prepare('SELECT * FROM users WHERE id = ?').get(c.citizen_id);
        const roll2 = rand();
        if (ft < now - 1800000 && roll2 < 0.62) {
          const rating = pick([5, 5, 4, 4, 4, 3, 5, 2]);
          citizenFeedback({ complaintId: c.id, user: citizenUser, resolved: true, rating, comment: rating >= 4 ? pick(['Fixed properly, thank you.', 'Quick work!', 'Looks good now.', '']) : 'Fixed, but took a while.', at: iso(ft) });
        } else if (ft < now - 1800000 && roll2 < 0.7) {
          citizenFeedback({ complaintId: c.id, user: citizenUser, resolved: false, comment: 'The problem is back after the rain. Please check again.', at: iso(ft) });
        }
      }
    }
  }
}

// Older duplicate suggestions are shown as already reviewed by the admin (mix of confirmed / dismissed),
// so only recent ones wait in the review queue.
const oldSugs = db.prepare('SELECT id, score FROM duplicate_suggestions WHERE created_at < ? ORDER BY id').all(new Date(now - 6 * DAY).toISOString());
oldSugs.forEach((s, i) => {
  const st = s.score >= 0.7 && i % 2 === 0 ? 'confirmed' : 'dismissed';
  db.prepare('UPDATE duplicate_suggestions SET status = ?, reviewed_by = ?, reviewed_at = created_at WHERE id = ?').run(st, admin.id, s.id);
  if (st === 'confirmed') {
    db.prepare('UPDATE complaints SET duplicate_of_id = (SELECT possible_duplicate_id FROM duplicate_suggestions WHERE id = ?) WHERE id = (SELECT complaint_id FROM duplicate_suggestions WHERE id = ?)').run(s.id, s.id);
  }
});

// Sample-data notifications are not useful to real users; keep the bell clean.
// Demo login accounts keep their last few days of notifications (older ones marked read) so the bell has something to show.
const demoIds = db.prepare(`SELECT id FROM users WHERE email IN (${[...demoEmails].map(() => '?').join(',')})`).all(...demoEmails).map((r) => r.id);
const keepClause = demoIds.length ? `user_id NOT IN (${demoIds.map(() => '?').join(',')})` : '1 = 1';
db.prepare(`DELETE FROM notifications WHERE ${keepClause} OR created_at < ?`).run(...demoIds, new Date(now - 10 * DAY).toISOString());
db.prepare('UPDATE notifications SET is_read = 1 WHERE created_at < ?').run(new Date(now - 2 * DAY).toISOString());

const counts = db.prepare('SELECT status, COUNT(*) AS n FROM complaints GROUP BY status').all();
const dups = db.prepare("SELECT COUNT(*) AS n FROM duplicate_suggestions WHERE status = 'pending'").get().n;
console.log(`Seeded ${n} synthetic complaints for ${LOCALITY.name}:`, Object.fromEntries(counts.map((c) => [c.status, c.n])));
console.log(`Possible-duplicate suggestions awaiting admin review: ${dups}`);
console.log(`Real accounts kept: ${realUsers.length}. Sample-data accounts cannot sign in.`);
if (DEMO_ACCOUNTS.enabled) {
  console.log('\nDemo logins (one common login page at /login):');
  console.log(`  Citizen     ${DEMO_ACCOUNTS.citizen.email}  /  ${DEMO_ACCOUNTS.citizen.password}`);
  console.log(`  Admin       ${DEMO_ACCOUNTS.admin.email}  /  ${DEMO_ACCOUNTS.admin.password}  + access code ${ACCESS.adminCode}`);
  for (const d of DEMO_ACCOUNTS.departments) console.log(`  Department  ${d.email}  /  ${DEMO_ACCOUNTS.departmentPassword}  (${d.code})`);
  console.log('');
} else if (!realUsers.some((u) => u.role === 'admin' && u.is_active)) {
  console.log('\nNo administrator yet: start the server and complete first-time setup with the code it prints.\n');
}
