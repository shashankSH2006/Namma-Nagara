import fs from 'node:fs';

const supplied = process.argv[2]?.trim();
if (!supplied) {
  console.error('Usage: node server/scripts/set-app-url.mjs https://your-live-site.example');
  process.exit(1);
}

let url;
try {
  url = new URL(supplied);
} catch {
  console.error('Enter the full live website URL, starting with https://');
  process.exit(1);
}

if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
  console.error('Use only the HTTPS website origin, for example https://namma-nagara.onrender.com');
  process.exit(1);
}

const file = new URL('../../capacitor.config.json', import.meta.url);
const config = JSON.parse(fs.readFileSync(file, 'utf8'));
config.server.url = url.origin;
config.server.allowNavigation = [url.host];
fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
console.log(`Android app will load ${url.origin}`);
