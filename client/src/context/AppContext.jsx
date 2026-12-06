import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, X, Radio } from 'lucide-react';
import { api, setUnauthorizedHandler } from '../lib/api.js';

const AuthCtx = createContext(null);
const MetaCtx = createContext(null);
const ToastCtx = createContext(null);
const LiveCtx = createContext({ connected: false, version: 0, lastEvent: null, subscribe: () => () => {} });

export const homeFor = (user) => (user?.role === 'admin' ? '/admin' : user?.role === 'department' ? '/department' : '/citizen');

// Tabs of the same browser tell each other about login/logout so they stay in sync instantly.
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('namma-nagara-auth') : null;

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [meta, setMeta] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [signedOutReason, setSignedOutReason] = useState('');
  const [live, setLiveRaw] = useState({ connected: false, everConnected: false, version: 0, lastEvent: null });
  const setLive = useCallback((fn) => setLiveRaw((l) => {
    const n = fn(l);
    return n.connected && !n.everConnected ? { ...n, everConnected: true } : n;
  }), []);
  const listeners = useRef(new Set());
  const idRef = useRef(0);
  const userRef = useRef(null);
  userRef.current = user;

  const toast = useCallback((message, type = 'success') => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const clearSignedOutReason = useCallback(() => setSignedOutReason(''), []);
  const refreshMe = useCallback(() => api.get('/auth/me').then((d) => { setUser(d.user); return d.user; }), []);

  useEffect(() => {
    // Retry briefly if the API is unreachable (e.g. the dev server is restarting) so users aren't logged out by a blip.
    const withRetry = (fn, tries = 4) => fn().catch((err) => (err.status === 0 && tries > 1 ? new Promise((r) => setTimeout(r, 1500)).then(() => withRetry(fn, tries - 1)) : Promise.reject(err)));
    withRetry(() => api.get('/auth/me')).then((d) => setUser(d.user)).catch(() => setUser(null)).finally(() => setAuthLoading(false));
    withRetry(() => api.get('/meta')).then(setMeta).catch(() => setMeta(null));
  }, []);

  // Session expired / revoked on any API call → sign out in the UI with a clear reason.
  useEffect(() => {
    setUnauthorizedHandler((data) => {
      if (!userRef.current) return;
      setUser(null);
      setSignedOutReason(data?.error || 'Your session has expired. Please log in again.');
    });
  }, []);

  // Cross-tab sync.
  useEffect(() => {
    if (!channel) return undefined;
    const onMsg = (e) => {
      if (e.data === 'logout') { setUser(null); setSignedOutReason('You logged out in another tab.'); }
      if (e.data === 'login') refreshMe().catch(() => {});
    };
    channel.addEventListener('message', onMsg);
    return () => channel.removeEventListener('message', onMsg);
  }, [refreshMe]);

  // ---------- Real-time connection (Server-Sent Events) ----------
  useEffect(() => {
    if (!meta || !user || user.must_change_password) { setLive((l) => ({ ...l, connected: false })); return undefined; }
    let es;
    let closed = false;
    let retryTimer;
    let helloTimer;
    let mode = 'sse';
    const bump = (lastEvent) => {
      setLive((l) => ({ ...l, version: l.version + 1, lastEvent }));
      listeners.current.forEach((fn) => fn(lastEvent));
    };
    // One handler for both transports.
    const dispatch = (type, data) => {
      if (type === 'hello') return;
      if (type === 'notification') { toast(data.message, 'info'); bump({ type, ...data }); return; }
      if (type === 'session') {
        refreshMe().catch(() => { setUser(null); setSignedOutReason('You were signed out because your password changed or you logged out on all devices.'); });
        return;
      }
      bump({ type, ...data });
    };

    if (meta.backend === 'supabase') {
      let last, fetching = false;
      const pollChanges = async () => {
        if (closed || fetching || document.hidden) return;
        fetching = true;
        try {
          const {version, role, department_id} = await api.get('/events/version');
          if (!closed) {
            setLive(l => l.connected ? l : {...l, connected:true});
            if (userRef.current?.role !== role || userRef.current?.department_id !== department_id) await refreshMe();
            if (!closed && last !== version) bump({type:'complaint'});
            last = version;
          }
        } catch {
          if (!closed) setLive(l => ({...l, connected:false}));
        } finally { fetching = false; }
      };
      pollChanges();
      const timer = setInterval(pollChanges, 8000);
      document.addEventListener('visibilitychange',pollChanges);
      window.addEventListener('focus',pollChanges);
      return () => {
        closed = true; clearInterval(timer);
        document.removeEventListener('visibilitychange',pollChanges);
        window.removeEventListener('focus',pollChanges);
      };
    }

    // Transport 2: long-polling (works through any proxy, e.g. Cloudflare quick tunnels that block SSE).
    const poll = async () => {
      mode = 'poll';
      try { sessionStorage.setItem('nn-transport', 'poll'); } catch { /* storage unavailable */ }
      let after = null;
      while (!closed) {
        try {
          const d = await api.get(`/events/poll${after == null ? '' : `?after=${after}`}`);
          if (closed) return;
          setLive((l) => (l.connected ? l : { ...l, connected: true }));
          d.events.forEach((e) => dispatch(e.type, e.data));
          after = d.latest;
        } catch (err) {
          if (closed) return;
          setLive((l) => ({ ...l, connected: false }));
          if (err.status === 401) { setUser(null); setSignedOutReason(err.message); return; }
          await new Promise((r) => { retryTimer = setTimeout(r, 3000); });
        }
      }
    };

    // Transport 1: Server-Sent Events (preferred, lowest overhead).
    const connect = () => {
      let gotHello = false;
      es = new EventSource('/api/events', { withCredentials: true });
      // If the stream doesn't open within 3 s, a proxy is probably buffering it: switch to long-polling.
      helloTimer = setTimeout(() => { if (!gotHello && !closed) { es.close(); poll(); } }, 3000);
      es.addEventListener('hello', () => { gotHello = true; clearTimeout(helloTimer); setLive((l) => ({ ...l, connected: true })); });
      ['complaint', 'public', 'notification', 'session'].forEach((t) => es.addEventListener(t, (e) => dispatch(t, JSON.parse(e.data))));
      es.onerror = () => {
        setLive((l) => ({ ...l, connected: false }));
        es.close();
        clearTimeout(helloTimer);
        if (closed || mode === 'poll') return;
        if (!gotHello) { poll(); return; }
        // Was connected before: check the session is still valid, then reconnect.
        retryTimer = setTimeout(() => {
          api.get('/auth/me').then(() => !closed && connect()).catch((err) => {
            if (err.status === 401) { setUser(null); setSignedOutReason(err.message); }
            else if (!closed) retryTimer = setTimeout(connect, 3000);
          });
        }, 2000);
      };
    };
    // This browser tab already learned that SSE is blocked on this network → go straight to long-polling.
    let preferPoll = false;
    try { preferPoll = sessionStorage.getItem('nn-transport') === 'poll'; } catch { /* storage unavailable */ }
    if (preferPoll) poll(); else connect();
    return () => { closed = true; clearTimeout(retryTimer); clearTimeout(helloTimer); es?.close(); };
  }, [user?.id, user?.must_change_password, meta?.backend, toast, refreshMe]);

  const subscribe = useCallback((fn) => { listeners.current.add(fn); return () => listeners.current.delete(fn); }, []);
  const liveValue = useMemo(() => ({ ...live, subscribe }), [live, subscribe]);

  const auth = useMemo(
    () => ({
      user,
      loading: authLoading,
      setUser,
      signedOutReason,
      clearSignedOutReason,
      // One common login: the server picks the dashboard from the account (admins also send an access code).
      login: async (identifier, password, remember, accessCode) => {
        const d = await api.post('/auth/login', { identifier, password, remember, ...(accessCode ? { accessCode } : {}) });
        setSignedOutReason('');
        setUser(d.user);
        channel?.postMessage('login');
        return d.user;
      },
      register: async (body) => {
        const d = await api.post('/auth/register', body);
        if (d.confirmationRequired) return null;
        setUser(d.user);
        channel?.postMessage('login');
        return d.user;
      },
      logout: async () => {
        await api.post('/auth/logout').catch(() => {});
        setUser(null);
        channel?.postMessage('logout');
      },
      logoutAll: async () => {
        await api.post('/auth/logout-all');
        setUser(null);
        setSignedOutReason('You have been logged out on all devices.');
        channel?.postMessage('logout');
      },
    }),
    [user, authLoading, signedOutReason]
  );

  const metaValue = useMemo(() => {
    if (!meta) return null;
    const catLabel = (k) => meta.categories.find((c) => c.key === k)?.label || k;
    const deptName = (id) => meta.departments.find((d) => d.id === id)?.name || '—';
    return { ...meta, catLabel, deptName };
  }, [meta]);

  return (
    <AuthCtx.Provider value={auth}>
      <MetaCtx.Provider value={metaValue}>
        <ToastCtx.Provider value={toast}>
          <LiveCtx.Provider value={liveValue}>
            {children}
          </LiveCtx.Provider>
          <div className="pointer-events-none fixed right-4 bottom-4 z-[2000] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className={`pointer-events-auto flex animate-slide-up items-start gap-3 rounded-xl border bg-white p-3.5 shadow-lg ${t.type === 'error' ? 'border-rose-200' : t.type === 'info' ? 'border-sky-200' : 'border-emerald-200'}`}>
                {t.type === 'error' ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" /> : t.type === 'info' ? <Radio className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />}
                <p className="flex-1 text-sm font-medium text-slate-700">{t.message}</p>
                <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </ToastCtx.Provider>
      </MetaCtx.Provider>
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
export const useMeta = () => useContext(MetaCtx);
export const useToast = () => useContext(ToastCtx);
export const useLive = () => useContext(LiveCtx);

/** Re-runs `refresh` whenever a relevant real-time event arrives (debounced). */
export function useLiveRefresh(refresh, filter) {
  const { subscribe } = useLive();
  const ref = useRef(refresh);
  ref.current = refresh;
  const filterRef = useRef(filter);
  filterRef.current = filter;
  useEffect(() => {
    let t;
    const unsub = subscribe((evt) => {
      if (filterRef.current && !filterRef.current(evt)) return;
      clearTimeout(t);
      t = setTimeout(() => ref.current(evt), 250);
    });
    return () => { clearTimeout(t); unsub(); };
  }, [subscribe]);
}
