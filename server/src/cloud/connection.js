const endpoint = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
if (!endpoint || !key || endpoint.includes('YOUR_') || key.includes('YOUR_')) {
  throw Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in server/.env. See START-HERE.md.');
}
const url = new URL(endpoint);
if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
  throw Error('Supabase needs an HTTPS URL.');
if (url.origin !== endpoint || key.startsWith('sb_secret_'))
  throw Error('Use the project origin and its publishable key.');
if (key.includes('.')) {
  try {
    if (JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role !== 'anon') throw Error();
  } catch {
    throw Error('Use a publishable key or the legacy anon key.');
  }
}

export class Problem extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export async function call(path, { token, method = 'GET', body, bytes, type, binary = false } = {}) {
  const headers = { apikey: key };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined || bytes) headers['Content-Type'] = type || 'application/json';
  let result;
  try {
    result = await fetch(endpoint + path, {
      method,
      headers,
      body: bytes ?? JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    throw new Problem(503, 'Could not reach Supabase. Check the project URL and network connection.');
  }
  if (binary && result.ok) return Buffer.from(await result.arrayBuffer());
  const raw = await result.text();
  let data;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    throw new Problem(502, 'Supabase returned an unexpected response.');
  }
  if (!result.ok) {
    let status = result.status;
    let msg =
      data?.message || data?.msg || data?.error_description || data?.error || 'Supabase request failed.';
    if (data?.code === '42501') status = 403;
    if (data?.code === 'P0002') {
      status = 404;
      msg = 'Record unavailable for this account.';
    }
    if (data?.code === 'P0001') status = /refresh|changed|already/i.test(msg) ? 409 : 400;
    if (data?.code === 'PGRST202' || data?.code === 'PGRST205') {
      status = 503;
      msg = path.endsWith('/nn_public_stats')
        ? 'Base schema unavailable. Check the project URL and run supabase/01-connect-existing-project.sql.'
        : 'Supabase schema unavailable. Apply the database migrations in START-HERE.md.';
    }
    if (data?.error_code === 'invalid_credentials') {
      status = 401;
      msg = 'The email or password is incorrect.';
    }
    throw new Problem(status, String(msg), {
      upstreamCode: data?.code || data?.error_code || data?.statusCode || data?.error,
    });
  }
  return data;
}
export const rpc = (token, name, args = {}) =>
  call('/rest/v1/rpc/' + name, { method: 'POST', token, body: args });
export async function checkSchema() {
  const stats = await rpc(null, 'nn_public_stats');
  try {
    if (await rpc(null, 'nn_community_schema_version') !== 2) {
      throw new Problem(503, 'Unexpected community schema version.');
    }
  } catch (error) {
    if (['PGRST202', 'PGRST205'].includes(error.details?.upstreamCode)) {
      throw new Problem(503, 'Base schema found. Run the bundled supabase/02-community-and-areas.sql in this same project.');
    }
    throw error;
  }
  return stats;
}
export const read = (token, table, filters = {}) =>
  call('/rest/v1/' + table + '?' + new URLSearchParams(filters), { token });

// A project may configure a lower row cap than the usual 1,000. Continue until an empty page.
export async function pages(token, table, filters = {}) {
  const rows = [];
  for (;;) {
    const page = await read(token, table, { ...filters, limit: 500, offset: rows.length });
    if (!page.length) return rows;
    rows.push(...page);
  }
}
export function requireRole(req, ...roles) {
  if (!roles.includes(req.user?.role)) throw new Problem(403, 'This action is unavailable for your account.');
}
export const uuid = (v) =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
