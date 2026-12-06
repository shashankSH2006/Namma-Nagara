// Starts the Namma Nagara website AND a free public HTTPS link (Cloudflare quick tunnel) with one command.
// Usage (from the project folder):  npm run public
// Needs cloudflared:  winget install --id Cloudflare.cloudflared -e
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 4000);

function findCloudflared() {
  const candidates = [
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cloudflared'], { encoding: 'utf8' });
  if (probe.status === 0) return probe.stdout.split(/\r?\n/)[0].trim();
  return null;
}

const cloudflared = findCloudflared();
if (!cloudflared) {
  console.error('\n  cloudflared is not installed. Install it once with:\n\n    winget install --id Cloudflare.cloudflared -e\n\n  then run  npm run public  again.\n');
  process.exit(1);
}

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/index.js'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
server.stdout.on('data', (d) => process.stdout.write(d));

let tunnel;
let announced = false;
const startTunnel = () => {
  tunnel = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  const onData = (d) => {
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(d.toString());
    if (m && !announced) {
      announced = true;
      const line = '='.repeat(68);
      console.log(`\n${line}\n  NAMMA NAGARA IS LIVE ON THE INTERNET\n\n  Public link:  ${m[0]}\n\n  Share it with judges and teammates. It works while this window stays open.\n  Press Ctrl + C to stop. (A new link is created each time you start.)\n${line}\n`);
    }
  };
  tunnel.stdout.on('data', onData);
  tunnel.stderr.on('data', onData);
  tunnel.on('exit', (code) => { if (!stopping) { console.error(`cloudflared stopped (code ${code}).`); shutdown(1); } });
};
setTimeout(startTunnel, 1500);

let stopping = false;
function shutdown(code = 0) {
  stopping = true;
  try { tunnel?.kill(); } catch { /* ignore */ }
  try { server.kill(); } catch { /* ignore */ }
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
server.on('exit', (code) => { if (!stopping) { console.error(`Website server stopped (code ${code}).`); shutdown(1); } });
