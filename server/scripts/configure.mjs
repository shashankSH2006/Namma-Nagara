import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import dotenv from 'dotenv';
const target = new URL('../.env', import.meta.url);
let old = '';
try {
  old = await readFile(target, 'utf8');
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
const env = dotenv.parse(old);
const placeholder = (v) => !v || v.includes('YOUR_');
if (env.NN_BACKEND === 'sqlite') {
  console.error('This copy is configured for SQLite. Extract the Supabase ZIP into a fresh folder.');
  process.exit(1);
}
const rl = createInterface({ input: stdin, output: stdout });
try {
  if (placeholder(env.SUPABASE_URL) || placeholder(env.SUPABASE_PUBLISHABLE_KEY)) {
    const origin = placeholder(env.SUPABASE_URL)
      ? (await rl.question('Paste your Supabase project URL, then press Enter: ')).trim().replace(/\/$/, '')
      : env.SUPABASE_URL;
    const key = placeholder(env.SUPABASE_PUBLISHABLE_KEY)
      ? (await rl.question('Paste the publishable key, then press Enter: ')).trim()
      : env.SUPABASE_PUBLISHABLE_KEY;
    let validKey = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
    if (!validKey && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) {
      try {
        validKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon';
      } catch {}
    }
    if (!/^https:\/\/[a-zA-Z0-9][a-zA-Z0-9.-]+$/.test(origin) || !validKey)
      throw Error('Use the project HTTPS URL and its publishable key (or legacy anon key).');
    const updates = { NN_BACKEND: 'supabase', SUPABASE_URL: origin, SUPABASE_PUBLISHABLE_KEY: key };
    const lines = old
      .split(/\r?\n/)
      .filter((line) => !Object.keys(updates).some((k) => new RegExp('^\\s*' + k + '\\s*=').test(line)));
    for (const [k, v] of Object.entries(updates)) lines.push(k + '=' + v);
    if (!env.APP_ORIGIN) lines.push('APP_ORIGIN=http://localhost:4000');
    const temp = new URL('../.env.' + randomUUID(), import.meta.url);
    try {
      await writeFile(temp, lines.join('\n').trim() + '\n', { mode: 0o600, flag: 'wx' });
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  }
  console.log('Project configuration ready.');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  rl.close();
}
