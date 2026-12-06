// Three separate applications, one per role, sharing only small building blocks (logo, live badge, bell):
//   CitizenShell     – Citizen portal      (/citizen/…)    light, top menu + phone tab bar
//   AdminShell       – Admin console       (/admin/…)      dark navy sidebar
//   DepartmentShell  – Department workspace (/department/…) dark field-ops bar, amber accent
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, PlusCircle, ListChecks, Map, User, LogOut, Bell, Menu, X, Search, Copy, BarChart3, Building2, ClipboardList,
  MapPin, Users, BadgeCheck, KanbanSquare, HardHat, ShieldCheck, ChevronDown, Home, CalendarDays, Gift,
} from 'lucide-react';
import { useAuth, useMeta, useLive, useLiveRefresh } from '../context/AppContext.jsx';
import { api } from '../lib/api.js';
import { pathsFor } from '../lib/paths.js';
import { timeAgo } from '../lib/format.js';

export function Logo({ light = false, compact = false, to = '/', sub = 'Bengaluru' }) {
  return (
    <Link to={to} className="flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" className="h-9 w-9 shrink-0" aria-hidden="true">
        <rect width="64" height="64" rx="16" fill={light ? '#ffffff' : '#0b2545'} />
        <path d="M32 12c-8.3 0-15 6.5-15 14.6C17 37.5 32 52 32 52s15-14.5 15-25.4C47 18.5 40.3 12 32 12z" fill="#14a191" />
        <path d="M24 30l5 5 11-11" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {!compact && (
        <div className="leading-tight">
          <p className={`text-[17px] font-extrabold tracking-tight ${light ? 'text-white' : 'text-navy-900'}`}>Namma Nagara</p>
          <p className={`text-[11px] font-medium ${light ? 'text-navy-200' : 'text-slate-500'}`}>{sub}</p>
        </div>
      )}
    </Link>
  );
}

export function LiveBadge({ dark = false }) {
  const { connected, everConnected } = useLive();
  const label = connected ? 'Live' : everConnected ? 'Reconnecting…' : 'Connecting…';
  const cls = connected
    ? dark ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-emerald-200 bg-emerald-50 text-emerald-700'
    : dark ? 'border-white/15 bg-white/5 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-500';
  return (
    <span title={connected ? 'Connected: updates appear instantly' : 'Connecting to live updates…'}
      className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold sm:inline-flex ${cls}`}>
      <span className="relative flex h-2 w-2">
        {connected && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
      </span>
      {label}
    </span>
  );
}

export function NotificationBell({ dark = false }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const ref = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const paths = pathsFor(user?.role);

  const load = () => api.get('/notifications').then(setData).catch(() => {});
  useEffect(() => { load(); }, [location.pathname]);
  useLiveRefresh(load, (e) => e.type === 'notification');
  useEffect(() => {
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const openItem = async (n) => {
    setOpen(false);
    if (!n.is_read) await api.post(`/notifications/${n.id}/read`).catch(() => {});
    load();
    if (n.complaint_code) navigate(paths.complaint(n.complaint_code));
  };

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-label={`Notifications (${data.unread} unread)`}
        className={`relative rounded-xl border p-2.5 ${dark ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
        <Bell className="h-5 w-5" />
        {data.unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold text-white">
            {data.unread > 9 ? '9+' : data.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-[1200] mt-2 w-[min(360px,calc(100vw-2rem))] animate-slide-up overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="font-bold text-navy-900">Updates</p>
            {data.unread > 0 && (
              <button className="text-xs font-semibold text-brand-600 hover:underline" onClick={() => api.post('/notifications/read-all').then(load)}>Mark all as read</button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {data.items.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">No updates yet.</p>}
            {data.items.map((n) => (
              <button key={n.id} onClick={() => openItem(n)} className={`flex w-full gap-3 border-b border-slate-50 px-4 py-3 text-left hover:bg-slate-50 ${n.is_read ? '' : 'bg-brand-50/50'}`}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.is_read ? 'bg-slate-200' : 'bg-brand-500'}`} />
                <span>
                  <span className="block text-sm text-slate-700">{n.message}</span>
                  <span className="mt-0.5 block text-xs text-slate-400">{timeAgo(n.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const initials = (name = '') => name.split(' ').map((p) => p[0]).slice(0, 2).join('');

function useLogout(loginPath) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  return async () => { await logout(); navigate(loginPath); };
}

/** Avatar dropdown (profile + logout) used by the citizen and department apps. */
function UserMenu({ dark = false, subtitle, profilePath, loginPath }) {
  const { user } = useAuth();
  const doLogout = useLogout(loginPath);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className={`flex items-center gap-2 rounded-xl p-1 pr-2 ${dark ? 'hover:bg-white/10' : 'hover:bg-slate-100'}`} aria-label="Account menu">
        <span className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${dark ? 'bg-amber-400 text-slate-900' : 'bg-navy-900 text-white'}`}>{initials(user?.name)}</span>
        <span className="hidden text-left md:block">
          <span className={`block max-w-[160px] truncate text-sm font-bold ${dark ? 'text-white' : 'text-slate-800'}`}>{user?.name}</span>
          <span className={`block max-w-[160px] truncate text-[11px] ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{subtitle}</span>
        </span>
        <ChevronDown className={`hidden h-4 w-4 md:block ${dark ? 'text-slate-400' : 'text-slate-400'}`} />
      </button>
      {open && (
        <div className="absolute right-0 z-[1200] mt-2 w-56 animate-slide-up overflow-hidden rounded-2xl border border-slate-200 bg-white py-1 text-slate-700 shadow-xl">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-bold text-slate-800">{user?.name}</p>
            <p className="truncate text-xs text-slate-500">{user?.staff_id || user?.email}</p>
          </div>
          <Link to={profilePath} onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-slate-50"><User className="h-4 w-4" /> Profile & password</Link>
          <button onClick={doLogout} className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-rose-600 hover:bg-rose-50"><LogOut className="h-4 w-4" /> Log out</button>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 1. CITIZEN PORTAL
// ============================================================================
const CITIZEN_NAV = [
  { to: '/citizen', label: 'Home', icon: Home, end: true },
  { to: '/citizen/report', label: 'Report issue', icon: PlusCircle },
  { to: '/citizen/complaints', label: 'My complaints', icon: ListChecks },
  { to: '/citizen/track', label: 'Track by ID', icon: Search },
  { to: '/citizen/map', label: 'Area map', icon: Map },
  { to: '/citizen/events', label: 'Events', icon: CalendarDays },
  { to: '/citizen/rewards', label: 'Rewards', icon: Gift },
];

export function CitizenShell() {
  return (
    <div className="min-h-screen bg-slate-50 pb-20 lg:pb-0">
      <a className="skip-link" href="#citizen-main">Skip to content</a>
      <div className="bg-navy-900 px-4 py-1.5 text-center text-xs font-medium text-white">Bengaluru · Independent civic project</div>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-2.5 sm:px-6">
          <Logo to="/citizen" sub="Citizen portal" />
          <nav className="hidden min-w-0 flex-1 overflow-x-auto whitespace-nowrap items-center gap-1 lg:flex" aria-label="Citizen menu">
            {CITIZEN_NAV.map((it) => (
              <NavLink key={it.to} to={it.to} end={it.end}
                className={({ isActive }) => `rounded-md px-2 py-2 text-sm font-semibold transition ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-navy-900'}`}>
                {it.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <LiveBadge />
            <NotificationBell />
            <UserMenu subtitle="Citizen" profilePath="/citizen/profile" loginPath="/login" />
          </div>
        </div>
      </header>
      <main id="citizen-main" tabIndex={-1} className="mx-auto max-w-6xl animate-fade-in px-4 py-6 sm:px-6">
        <Outlet />
      </main>
      {/* Phone tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-7 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Citizen tabs">
        {CITIZEN_NAV.map((it) => (
          <NavLink key={it.to} to={it.to} end={it.end}
            className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[10px] font-semibold ${isActive ? 'text-brand-600' : 'text-slate-500'}`}>
            <it.icon className="h-5 w-5" />{it.label.replace('My complaints', 'Mine').replace('Report issue', 'Report').replace('Track by ID', 'Track').replace('Area map', 'Map')}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

// ============================================================================
// 2. ADMIN CONSOLE
// ============================================================================
const ADMIN_NAV = [
  { section: 'Operations', items: [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/admin/complaints', label: 'Complaint inbox', icon: ClipboardList },
    { to: '/admin/participation', label: 'Participation review', icon: CalendarDays },
    { to: '/admin/duplicates', label: 'Duplicate review', icon: Copy, badgeKey: 'dups' },
  ] },
  { section: 'Monitoring', items: [
    { to: '/admin/analytics', label: 'Analytics & heatmap', icon: BarChart3 },
    { to: '/admin/map', label: 'Locality map', icon: Map },
  ] },
  { section: 'Administration', items: [
    { to: '/admin/departments', label: 'Departments', icon: Building2 },
    { to: '/admin/users', label: 'Users & staff', icon: Users },
    { to: '/admin/profile', label: 'My profile', icon: User },
  ] },
];

export function AdminShell() {
  const { user } = useAuth();
  const meta = useMeta();
  const location = useLocation();
  const doLogout = useLogout('/login');
  const [drawer, setDrawer] = useState(false);
  const [dupCount, setDupCount] = useState(0);
  useEffect(() => { setDrawer(false); }, [location.pathname]);
  const loadDups = () => { api.get('/duplicates?status=pending').then((d) => setDupCount(d.items.length)).catch(() => {}); };
  useEffect(loadDups, [location.pathname]);
  useLiveRefresh(loadDups, (e) => e.type === 'complaint');

  const sidebar = (
    <div className="flex h-full flex-col bg-navy-950 text-navy-100">
      <div className="px-5 pt-5 pb-3"><Logo light to="/admin" sub="Admin console" /></div>
      <div className="mx-4 mb-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-semibold text-navy-200">
        <p className="flex items-center gap-1.5 text-white"><ShieldCheck className="h-3.5 w-3.5 text-brand-300" /> Administration</p>
        <p className="mt-0.5 flex items-center gap-1.5"><MapPin className="h-3 w-3" /> {meta?.locality?.name || 'Bengaluru'}</p>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3" aria-label="Admin menu">
        {ADMIN_NAV.map((g) => (
          <div key={g.section}>
            <p className="mb-1.5 px-3 text-[10px] font-bold tracking-widest text-navy-400 uppercase">{g.section}</p>
            <div className="space-y-0.5">
              {g.items.map((it) => (
                <NavLink key={it.to} to={it.to} end={it.end}
                  className={({ isActive }) => `flex items-center gap-3 rounded-md px-2 py-2 text-sm font-semibold transition ${isActive ? 'bg-white text-navy-900' : 'text-navy-100 hover:bg-white/10'}`}>
                  <it.icon className="h-[18px] w-[18px]" />
                  <span className="flex-1">{it.label}</span>
                  {it.badgeKey === 'dups' && dupCount > 0 && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-amber-950">{dupCount}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="m-3 rounded-xl border border-white/10 bg-white/5 p-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">{initials(user?.name)}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-white">{user?.name}</p>
            <p className="truncate font-mono text-[11px] text-navy-300">{user?.staff_id || 'Administrator'}</p>
          </div>
          <button onClick={doLogout} className="rounded-lg p-2 text-navy-300 hover:bg-rose-500/20 hover:text-rose-300" title="Log out" aria-label="Log out"><LogOut className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-100/70">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>
      {drawer && (
        <div className="fixed inset-0 z-[1300] lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 animate-slide-up shadow-xl">
            <button className="absolute top-5 right-3 z-10 rounded-lg p-1.5 text-navy-200" onClick={() => setDrawer(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur sm:px-6">
          <button className="rounded-lg p-2 text-slate-600 lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <span className="hidden items-center gap-2 rounded-lg bg-navy-900 px-2.5 py-1 text-xs font-bold tracking-wide text-white uppercase sm:inline-flex"><BadgeCheck className="h-3.5 w-3.5" /> Admin console</span>
          <div className="ml-auto flex items-center gap-2">
            <LiveBadge />
            <NotificationBell />
          </div>
        </header>
        <main className="mx-auto max-w-[1440px] animate-fade-in px-4 py-6 sm:px-6 lg:px-8"><Outlet /></main>
      </div>
    </div>
  );
}

// ============================================================================
// 3. DEPARTMENT WORKSPACE
// ============================================================================
const DEPT_NAV = [
  { to: '/department', label: 'Job board', icon: KanbanSquare, end: true },
  { to: '/department/jobs', label: 'All jobs', icon: ClipboardList },
  { to: '/department/map', label: 'Jobs map', icon: Map },
];

export function DepartmentShell() {
  const { user } = useAuth();
  const deptShort = user?.department?.name?.replace(' Department', '') || 'Department';
  return (
    <div className="min-h-screen bg-stone-100">
      <header className="sticky top-0 z-30 bg-slate-900 text-white shadow-md">
        <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-4 py-2.5 sm:px-6">
          <Logo light compact to="/department" />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-widest text-amber-400 uppercase"><HardHat className="h-3.5 w-3.5" /> Department workspace</p>
            <p className="truncate text-sm font-bold sm:text-base">{deptShort}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <LiveBadge dark />
            <NotificationBell dark />
            <UserMenu dark subtitle={user?.staff_id} profilePath="/department/profile" loginPath="/login" />
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto px-3 sm:px-5" aria-label="Department menu">
          {DEPT_NAV.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end}
              className={({ isActive }) => `flex items-center gap-2 border-b-[3px] px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition ${isActive ? 'border-amber-400 text-white' : 'border-transparent text-slate-400 hover:text-white'}`}>
              <it.icon className="h-4 w-4" />{it.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-[1440px] animate-fade-in px-4 py-6 sm:px-6"><Outlet /></main>
    </div>
  );
}
