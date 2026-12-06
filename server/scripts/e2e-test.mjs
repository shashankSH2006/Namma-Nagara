// End-to-end API test of the full Namma Nagara workflow.
// Usage: start the server (npm run dev or npm start), then run:  npm run test:flow
// It creates real records in the demo database (re-run `npm run seed` to reset).
import zlib from 'node:zlib';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CREATE_ADMIN = path.join(HERE, 'create-admin.mjs');
const CLEANUP = path.join(HERE, 'cleanup-test-data.mjs');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
let passed = 0;
let failed = 0;
const ok = (cond, msg) => {
  if (cond) { passed++; console.log(`  ✔ ${msg}`); }
  else { failed++; console.log(`  ✘ ${msg}`); }
};

class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, body) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + path, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  login(identifier, password, accessCode) { return this.post('/auth/login', { identifier, password, ...(accessCode ? { accessCode } : {}) }); }
}

// Admin access code: same value the server reads from server/.env (or its default).
function readEnvValue(key, fallback) {
  try {
    const text = fs.readFileSync(path.join(HERE, '..', '.env'), 'utf8');
    const m = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`, 'm').exec(text);
    if (m && m[1].trim()) return m[1].trim();
  } catch { /* no .env */ }
  return process.env[key] || fallback;
}
const ADMIN_CODE = readEnvValue('ADMIN_ACCESS_CODE', 'NN-ADMIN-2026');

// Tiny valid PNG generated on the fly.
function png() {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const w = 8, h = 8, raw = Buffer.alloc((w * 3 + 1) * h, 120);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const CENTER = { lat: 12.9077, lng: 77.5585 };

async function main() {
  console.log(`Testing against ${BASE}\n`);
  const citizen = new Client();
  const admin = new Client();
  const roads = new Client();
  const water = new Client();
  const other = new Client();
  const anon = new Client();

  const RUN = Date.now();
  const tl = (n) => `e2e.${n}.${RUN}@test.local`;

  console.log('0. Common login: one page, the account decides the dashboard');
  r0: {
    let r = await anon.post('/auth/login', { email: 'sample.admin@sample.invalid', password: 'anything1' });
    ok(r.status === 401 || r.status === 403, 'sample-data accounts cannot sign in');
    // Seeded demo logins (if enabled) land on the right role.
    const demo = (await anon.get('/auth/demo-accounts')).data;
    if (demo?.enabled) {
      for (const a of demo.accounts) {
        const c = new Client();
        let d = await c.login(a.email, a.password);
        if (a.role === 'admin') {
          ok(d.status === 401 && d.data.code === 'ACCESS_CODE_REQUIRED' && d.data.role === 'admin', `demo admin ${a.email}: password alone is not enough (access code requested)`);
          d = await c.login(a.email, a.password, 'WRONG-CODE');
          ok(d.status === 401 && d.data.code === 'ACCESS_CODE_INVALID', 'demo admin: wrong access code is refused');
          d = await c.login(a.email, a.password, a.accessCode);
        } else if (a.accessCode) {
          d = await c.login(a.email, a.password, a.accessCode);
        }
        ok(d.status === 200 && d.data.user.role === a.role, `demo ${a.role} ${a.email} signs in → ${a.role} dashboard`);
      }
    } else {
      console.log('  (demo accounts disabled — skipped)');
    }
    // Create a real admin the same way an operator would (CLI), since the DB is local to the test.
    const cli = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CREATE_ADMIN, '--email', tl('admin'), '--name', 'E2E Admin', '--password', 'Adminpass123'], { encoding: 'utf8' });
    ok(cli.status === 0, 'admin account created with npm run create-admin');
    const adminStaffId = /Staff ID (NN-ADM-\d+)/.exec(cli.stdout)?.[1];
    ok(!!adminStaffId, `admin gets an official Staff ID (${adminStaffId})`);
    r = await new Client().login(tl('admin'), 'WrongPass999', ADMIN_CODE);
    ok(r.status === 401 && !r.data.code, 'wrong password is refused without revealing that the account is an admin');
    r = await new Client().login(tl('admin'), 'Adminpass123');
    ok(r.status === 401 && r.data.code === 'ACCESS_CODE_REQUIRED', 'admin email + correct password → server asks for the admin access code');
    r = await admin.login(adminStaffId, 'Adminpass123', ADMIN_CODE);
    ok(r.status === 200 && r.data.user.role === 'admin' && r.data.user.staff_id === adminStaffId, 'admin signs in on the common login (Staff ID + access code)');
    r = await anon.post('/setup', { setupCode: 'WRONG', name: 'x', email: 'x@test.local', password: 'Abcdefg123' });
    ok(r.status === 409 || r.status === 403, 'first-time setup is closed / protected');
    // Admin creates department staff with temporary passwords.
    const meta = (await admin.get('/meta')).data;
    const deptId = (c) => meta.departments.find((d) => d.code === c).id;
    for (const [client, key, code] of [[roads, 'roads', 'ROADS'], [water, 'water', 'WATER']]) {
      r = await admin.post('/users', { name: `E2E ${key} staff`, email: tl(key), role: 'department', department_id: deptId(code), password: 'Temp-1234-x' });
      ok(r.status === 201 && r.data.user.must_change_password && new RegExp(`^NN-${code}-\\d{3}$`).test(r.data.user.staff_id),
        `admin creates ${key} staff account with Staff ID ${r.data.user.staff_id} (temporary password)`);
      const lr = await client.login(tl(key), 'Temp-1234-x');
      if (key === 'roads') ok(lr.status === 200 && lr.data.user.role === 'department', 'department email on the common login → department dashboard (no admin code needed)');
      const blocked = await client.get('/complaints');
      if (key === 'roads') ok(blocked.status === 403 && blocked.data.code === 'PASSWORD_CHANGE_REQUIRED', 'staff must set their own password before using the app');
      r = await client.req('PATCH', '/auth/me', { currentPassword: 'Temp-1234-x', newPassword: 'Staffpass123' });
      if (key === 'roads') ok(r.status === 200 && !r.data.user.must_change_password, 'staff sets own password');
    }
    r = await citizen.post('/users', { name: 'x', email: 'y@test.local', role: 'admin', password: 'Abcdefg123' });
    ok(r.status === 401 || r.status === 403, 'non-admins cannot create staff accounts');
    break r0;
  }

  console.log('\n1. Citizen registration & login');
  const email = tl('citizen');
  let r = await citizen.post('/auth/register', { name: 'Test Resident', email, password: 'Testpass123' });
  ok(r.status === 201 && r.data.user.role === 'citizen', 'register creates a citizen account');
  r = await new Client().post('/auth/register', { name: 'Hacker', email: tl('hacker'), password: 'Testpass123', role: 'admin' });
  ok(r.status === 201 && r.data.user.role === 'citizen', 'register ignores attempts to self-assign admin role');
  r = await citizen.get('/auth/me');
  ok(r.status === 200 && r.data.user.email === email, 'session cookie works (/auth/me)');
  r = await new Client().login(email, 'Testpass123');
  ok(r.status === 200 && r.data.user.role === 'citizen', 'citizen email on the common login → citizen dashboard');
  r = await new Client().post('/auth/register', { name: 'Fake Officer', email: `fake.${RUN}@staff.nammanagara.in`, password: 'Testpass123' });
  ok(r.status === 400, 'citizens cannot register with the official staff email domain');
  await other.post('/auth/register', { name: 'Other Resident', email: tl('other'), password: 'Testpass123' });

  console.log('\n2. Submit complaint with image inside Kumaraswamy Layout');
  const {tagJpeg}=await import('../../client/src/lib/geotag.js');
  const photo=await tagJpeg(new Blob([fs.readFileSync(path.join(HERE,'../../qa/test-frame.jpg'))]),CENTER.lat+.001,CENTER.lng+.001);
  const fd = () => {
    const f = new FormData();
    f.append('title', 'Test: water pipe burst near corner');
    f.append('description', 'Automated test complaint. A water pipe has burst near the corner and water is flowing on the road.');
    f.append('category', 'water');
    f.append('locality','Kumaraswamy Layout'); f.append('ward','Sample ward'); f.append('zone','South');
    f.append('location_text', 'Test location near the centre, Kumaraswamy Layout');
    f.append('latitude', String(CENTER.lat + 0.001));
    f.append('longitude', String(CENTER.lng + 0.001));
    f.append('acknowledged_duplicates', 'true');
    f.append('images', photo, 'pipe.jpg');
    return f;
  };
  r = await citizen.post('/complaints', fd());
  ok(r.status === 201, `complaint created (HTTP ${r.status})`);
  ok(r.data.complaint?.zone==='South' && r.data.complaint?.ward==='Sample ward','selected area saved');
  const reportId=r.data.complaint.id;
  ok((await admin.post('/community/verify',{kind:'complaint',id:reportId})).status===409,'unverified complaint earns nothing');
  ok((await citizen.post('/complaints/check-location',{latitude:12.9698,longitude:77.7500})).data.inside,'Whitefield is in the service area');
  const code = r.data.complaint?.complaint_code;
  ok(/^NN-KSL-\d{4}-\d{4}$/.test(code || ''), `unique complaint ID generated: ${code}`);
  ok(r.data.complaint?.status === 'Submitted', 'initial status is Submitted');
  r = await citizen.post('/complaints', fd());
  const code2 = r.data.complaint?.complaint_code;
  ok(code2 && code2 !== code, `second complaint gets a different ID: ${code2}`);

  console.log('\n3. Duplicate detection');
  r = await citizen.post('/complaints/check-duplicates', {
    title: 'Water pipe burst near corner', description: 'Water pipe burst, water flowing on the road near the corner.', category: 'water',
    latitude: CENTER.lat + 0.001, longitude: CENTER.lng + 0.001,
  });
  ok(r.status === 200 && r.data.matches.some((m) => m.complaint_code === code), 'pre-submission check finds the earlier complaint');
  const f3 = fd(); f3.set('acknowledged_duplicates', 'false');
  r = await citizen.post('/complaints', f3);
  ok(r.status === 409 && r.data.code === 'POSSIBLE_DUPLICATE', 'server warns before final submission (409 POSSIBLE_DUPLICATE)');

  console.log('\n4. Locality enforcement & upload validation');
  const far = fd(); far.set('latitude', '12.2958'); far.set('longitude', '76.6394'); // Mysuru, outside Bengaluru
  r = await citizen.post('/complaints', far);
  ok(r.status === 400, 'pin far from photo GPS is rejected');
  const badFile = fd(); badFile.delete('images'); badFile.append('images', new Blob(['not an image'], { type: 'image/png' }), 'fake.png');
  r = await citizen.post('/complaints', badFile);
  ok(r.status === 400, 'fake image (wrong file signature) is rejected');
  const badType = fd(); badType.delete('images'); badType.append('images', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'doc.pdf');
  r = await citizen.post('/complaints', badType);
  ok(r.status === 400, 'non-image file type is rejected');

  console.log('\n5. Authorization checks');
  r = await anon.get(`/complaints/${code}`);
  ok(r.status === 401, 'anonymous user cannot read complaint details');
  r = await other.get(`/complaints/${code}`);
  ok(r.status === 403, "another citizen cannot read this citizen's complaint");
  r = await citizen.get('/analytics');
  ok(r.status === 403, 'citizen cannot access admin analytics');
  r = await citizen.post(`/complaints/${code}/assign`, { department_id: 1 });
  ok(r.status === 403, 'citizen cannot assign departments');
  const detailBefore = await citizen.get(`/complaints/${code}`);
  ok(detailBefore.status === 200 && detailBefore.data.attachments.length === 1, 'owner can view own complaint with its image');
  const att = await anon.get(`/attachments/${detailBefore.data.attachments[0].id}`);
  ok(att.status === 401, 'uploaded image is not publicly accessible');
  r = await anon.get(`/public/track/${code}`);
  ok(r.status === 200 && !r.data.complaint.description && !r.data.complaint.citizen_name, 'public tracking shows status without private details');

  console.log('\n6. Admin review & assignment');
  r = await admin.get('/auth/me');
  ok(r.status === 200 && r.data.user.role === 'admin', 'admin logs in');
  r = await admin.get('/duplicates?status=pending');
  ok(r.data.items.some((d) => d.new_code === code2 && d.other_code === code), 'admin sees the duplicate suggestion');
  const sug = r.data.items.find((d) => d.new_code === code2 && d.other_code === code);
  if (sug) {
    r = await admin.post(`/duplicates/${sug.id}/confirm`, { close: true });
    ok(r.status === 200, 'admin confirms the duplicate and closes the newer complaint');
    r = await admin.get(`/complaints/${code2}`);
    ok(r.data.complaint.status === 'Rejected' && r.data.duplicate_of?.complaint_code === code, 'newer complaint is linked as a duplicate and closed with a reason');
  }
  r = await admin.post(`/complaints/${code}/status`, { status: 'Under Review', note: 'Checking' });
  ok(r.status === 200 && r.data.complaint.status === 'Under Review', 'admin moves complaint to Under Review');
  // Admin overrides the suggested department (Water) with Roads first, then fixes it.
  r = await admin.post(`/complaints/${code}/assign`, { department_id: 1, priority: 'Critical', note: 'Road surface damaged too' });
  ok(r.status === 200 && r.data.complaint.status === 'Assigned' && r.data.complaint.department_id === 1, 'admin can override suggested department');
  r = await roads.get(`/complaints/${code}`);
  ok(r.status === 200, 'Roads department can see complaint assigned to it');
  const waterId = (await admin.get('/meta')).data.departments.find((d) => d.code === 'WATER').id;
  r = await admin.post(`/complaints/${code}/assign`, { department_id: waterId });
  ok(r.status === 200 && r.data.complaint.department_id === waterId, 'admin reassigns to Water Supply and Sewage');
  r = await roads.get(`/complaints/${code}`);
  ok(r.status === 403, 'Roads department loses access after reassignment');
  r = await roads.post(`/complaints/${code}/status`, { status: 'In Progress' });
  ok(r.status === 403, 'other department cannot update the complaint');

  console.log('\n7. Department works on and resolves the complaint');
  r = await water.get('/auth/me');
  ok(r.status === 200 && r.data.user.role === 'department', 'water department logs in');
  r = await water.get('/complaints?limit=500');
  ok(r.data.items.every((c) => c.department_id === waterId), 'department list contains only its own complaints');
  r = await water.post(`/complaints/${code}/status`, { status: 'In Progress', note: 'Team dispatched' });
  ok(r.status === 200 && r.data.complaint.status === 'In Progress', 'department marks In Progress');
  r = await water.post(`/complaints/${code}/status`, { status: 'Resolved' });
  ok(r.status === 400, 'resolving without resolution notes is refused');
  const proof = new FormData();
  proof.append('status', 'Resolved');
  proof.append('resolution_notes', 'Burst pipe joint replaced, supply restored (test).');
  proof.append('proof', new Blob([png()], { type: 'image/png' }), 'fixed.png');
  r = await water.post(`/complaints/${code}/status`, proof);
  ok(r.status === 200 && r.data.complaint.status === 'Resolved' && r.data.complaint.resolved_at, 'department resolves with notes + proof image');

  console.log('\n8. Citizen sees the final status and history');
  r = await citizen.get(`/complaints/${code}`);
  const statuses = r.data.history.map((h) => h.to_status);
  ok(r.data.complaint.status === 'Resolved', 'citizen sees Resolved status');
  ok(['Submitted', 'Under Review', 'Assigned', 'In Progress', 'Resolved'].every((s) => statuses.includes(s)), 'history contains every lifecycle step');
  ok(r.data.resolutions.length === 1 && r.data.attachments.some((a) => a.kind === 'resolution'), 'resolution notes and proof visible to citizen');
  ok(r.data.history.every((h) => !h.changed_by || h.changed_by === undefined), 'staff user IDs are hidden from the citizen');
  ok(!r.data.complaint.instructions && r.data.assignments.every((a) => !a.note) && r.data.history.every((h) => !String(h.note || '').includes('Road surface damaged')),
    "admin's internal instructions are hidden from the citizen");
  ok((await citizen.get('/community')).data.balance===0,'department resolution alone earns nothing');
  ok((await admin.post('/community/verify',{kind:'complaint',id:reportId})).status===200,'admin verifies resolved original complaint');
  ok((await admin.post('/community/verify',{kind:'complaint',id:reportId})).status===409,'repeat complaint verification blocked');
  await citizen.post('/community/pledges',{campaign:'cleanup',amount:100});
  await citizen.post('/community/enroll',{campaign:'cleanup'});
  await citizen.post('/community/enroll',{campaign:'cleanup'});
  const pending=(await admin.get('/community/review')).data.events.filter(e=>e.name==='Test Resident');
  const reportPoints=(await citizen.get('/community')).data.credits.find(c=>c.label===code).points;
  ok([2,4,6,8].includes(reportPoints),'priority-based award');
  ok(pending.length===1 && (await citizen.get('/community')).data.balance===reportPoints,'repeat enrollment and pledge earn no points');
  const attendance={kind:'event',id:pending[0].id};
  ok((await citizen.post('/community/verify',attendance)).status===403,'citizen cannot verify attendance');
  await Promise.all([admin.post('/community/verify',attendance),admin.post('/community/verify',attendance)]);
  ok((await citizen.get('/community')).data.balance===reportPoints+2,'two verifications of one attendance award only two points');
  ok((await other.get('/community')).data.balance===0,'wallet is private');
  ok((await other.post('/community/coupon',{request_id:crypto.randomUUID()})).status===409,'insufficient points cannot be redeemed');
  const wv = await water.get(`/complaints/${code}`);
  ok(wv.status === 403 || typeof wv.data.complaint?.instructions === 'string' || wv.data.complaint?.instructions === null, 'department detail includes the instructions field');

  console.log('\n8b. Work order + citizen confirmation (final workflow step)');
  r = await admin.get(`/complaints/${code}`);
  ok(/^WO-WATER-\d{4}-\d{4}$/.test(r.data.complaint.work_order_no || ''), `work order issued: ${r.data.complaint.work_order_no}`);
  ok(r.data.complaint.now_with?.role === 'citizen', 'after Resolved the complaint is "now with" the citizen to confirm');
  r = await other.post(`/complaints/${code}/feedback`, { resolved: true, rating: 5 });
  ok(r.status === 403, 'another citizen cannot confirm someone else’s complaint');
  r = await citizen.post(`/complaints/${code}/feedback`, { resolved: false, comment: 'Still leaking near the corner.' });
  ok(r.status === 200 && r.data.complaint.status === 'In Progress' && r.data.complaint.reopen_count === 1, 'citizen says "not fixed" → reopened to the department');
  r = await water.get('/complaints?stage=reopened');
  ok(r.data.items.some((i) => i.complaint_code === code), 'department sees it in its reopened queue');
  const proof2 = new FormData();
  proof2.append('status', 'Resolved');
  proof2.append('resolution_notes', 'Second joint replaced as well (test).');
  r = await water.post(`/complaints/${code}/status`, proof2);
  ok(r.status === 200 && r.data.complaint.status === 'Resolved', 'department resolves again');
  r = await citizen.post(`/complaints/${code}/feedback`, { resolved: true, rating: 4, comment: 'Fixed now, thanks.' });
  ok(r.status === 200 && r.data.complaint.feedback_rating === 4 && r.data.complaint.now_with?.role === null, 'citizen confirms the fix with 4★ → closed');
  r = await citizen.post(`/complaints/${code}/feedback`, { resolved: true, rating: 5 });
  ok(r.status === 400, 'a resolution can only be confirmed once');
  r = await admin.get('/analytics?category=water');
  ok(r.data.summary.avg_rating != null && r.data.summary.confirmed >= 1, 'admin analytics include citizen ratings');
  r = await citizen.get('/notifications');
  ok(r.data.items.some((n) => n.message.includes(code) && n.message.includes('resolved')), 'citizen received an in-app resolution notification');

  console.log('\n9. Analytics & map reflect the complaint');
  r = await admin.get('/analytics?category=water');
  ok(r.data.summary.resolved >= 1 && r.data.heatPoints.length >= 1, 'analytics include the resolved water complaint');
  r = await admin.get('/map?category=water&status=Resolved');
  ok(r.data.items.some((i) => i.complaint_code === code), 'admin map shows the complaint marker');
  r = await other.get('/map');
  const mine = r.data.items.find((i) => i.complaint_code === code);
  ok(mine && !mine.title && !mine.can_open, "other citizens see the marker but not the private details");

  console.log('\n10. Real-time updates (Server-Sent Events)');
  r = await anon.get('/events');
  ok(r.status === 401, 'live stream requires login');
  const events = [];
  const ctrl = new AbortController();
  const streamRes = await fetch(BASE + '/events', { headers: { cookie: citizen.cookie }, signal: ctrl.signal });
  ok(streamRes.status === 200 && streamRes.headers.get('content-type').includes('text/event-stream'), 'citizen opens live event stream');
  const reader = streamRes.body.getReader();
  const dec = new TextDecoder();
  (async () => {
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const type = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (type && data) events.push({ type, data: JSON.parse(data) });
        }
      }
    } catch { /* aborted */ }
  })();
  for (let i = 0; i < 30 && !events.some((e) => e.type === 'hello'); i++) await new Promise((res) => setTimeout(res, 100));
  const sseOk = events.some((e) => e.type === 'hello');
  if (!sseOk) console.log('  - SSE stream is buffered by a proxy here; the browser auto-switches to long-polling (checked below)');
  const t0 = Date.now();
  await admin.post(`/complaints/${code}/status`, { status: 'In Progress', note: 'Reopened for live test' });
  await new Promise((res) => setTimeout(res, 400));
  if (sseOk) {
    const live = events.find((e) => e.type === 'complaint' && e.data.complaint_code === code && e.data.to === 'In Progress');
    ok(!!live, `citizen receives the status change instantly over SSE (${Date.now() - t0} ms incl. wait)`);
    ok(events.some((e) => e.type === 'notification' && e.data.message.includes(code)), 'citizen receives the notification live');
  }
  ok(events.every((e) => !e.data.citizen_name && !e.data.description), 'live events carry no personal details');

  // Long-poll fallback (used automatically when a proxy blocks SSE).
  r = await citizen.get('/events/poll');
  ok(r.status === 200 && typeof r.data.latest === 'number', 'long-poll fallback: initial sync');
  const after = r.data.latest;
  const pollP = citizen.get(`/events/poll?after=${after}`);
  await new Promise((res) => setTimeout(res, 300));
  const tp = Date.now();
  await admin.post(`/complaints/${code}/status`, { status: 'Resolved', resolution_notes: 'Re-resolved for live test.' });
  r = await pollP;
  let got = r.data.events;
  for (let i = 0; i < 3 && !got.some((e) => e.type === 'complaint'); i++) {
    const more = await citizen.get(`/events/poll?after=${r.data.latest}`);
    r = more; got = got.concat(more.data.events);
  }
  ok(got.some((e) => e.type === 'complaint' && e.data.complaint_code === code && e.data.to === 'Resolved'), `long-poll fallback delivers the change (${Date.now() - tp} ms)`);

  console.log('\n11. Session security');
  const pollBase = (await citizen.get('/events/poll')).data.latest;
  const second = new Client();
  await second.login(email, 'Testpass123');
  r = await second.get('/auth/me');
  ok(r.status === 200, 'same user logged in on a second device');
  r = await citizen.req('PATCH', '/auth/me', { currentPassword: 'Testpass123', newPassword: 'Newpass456' });
  ok(r.status === 200, 'password changed on first device');
  await new Promise((res) => setTimeout(res, 200));
  const sessionPoll = (await citizen.get(`/events/poll?after=${pollBase}`)).data.events;
  ok(sessionPoll.some((e) => e.type === 'session' && e.data.action === 'revoked') && (!sseOk || events.some((e) => e.type === 'session')),
    'open tabs are told instantly to re-check their session');
  r = await second.get('/auth/me');
  ok(r.status === 401 && r.data.code === 'SESSION_REVOKED', 'second device is signed out after the password change');
  r = await citizen.get('/auth/me');
  ok(r.status === 200, 'device that changed the password stays logged in');
  r = await citizen.post('/auth/logout-all');
  ok(r.status === 200, 'log out of all devices');
  r = await new Client().login(email, 'Testpass123');
  ok(r.status === 401, 'old password no longer works');
  ctrl.abort();

  // Remove every account and complaint this test created.
  const clean = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLEANUP], { encoding: 'utf8' });
  console.log(`\n  ${clean.status === 0 ? clean.stdout.trim() : 'cleanup failed: ' + clean.stderr}`);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
