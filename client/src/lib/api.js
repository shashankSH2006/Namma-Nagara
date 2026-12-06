// Small fetch wrapper. Auth uses an httpOnly cookie set by the server, so no token is stored in JS.
export class ApiError extends Error {
  constructor(status, data) {
    super(data?.error || `Request failed (${status})`);
    this.status = status;
    this.data = data || {};
  }
}

async function request(method, url, body) {
  const opts = { method, credentials: 'include', headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${url}`, opts);
  } catch {
    throw new ApiError(0, { error: 'Cannot reach the server. Is the backend running (npm run dev)?' });
  }
  const text = await res.text();
  let data = null;
  let isJson = true;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; isJson = false; }
  // A 5xx without our JSON error body means the dev proxy couldn't reach the API (e.g. it is restarting).
  if (!res.ok && res.status >= 500 && (!isJson || !text)) {
    throw new ApiError(0, { error: 'Cannot reach the server. Is the backend running (npm run dev)?' });
  }
  if (!res.ok) {
    // An expired or revoked session on any request (except the login attempt itself) signs the user out everywhere in the UI.
    if (res.status === 401 && !url.startsWith('/auth/login') && !url.startsWith('/auth/me') && unauthorizedHandler) unauthorizedHandler(data);
    throw new ApiError(res.status, data);
  }
  return data;
}

let unauthorizedHandler = null;
export const setUnauthorizedHandler = (fn) => { unauthorizedHandler = fn; };

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body ?? {}),
  patch: (url, body) => request('PATCH', url, body ?? {}),
};

export const qs = (obj) => {
  const p = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, v);
  });
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const attachmentUrl = (id) => `/api/attachments/${id}`;
