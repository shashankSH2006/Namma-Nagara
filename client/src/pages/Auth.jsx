import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, MapPin, ShieldCheck, Building2, Eye, EyeOff, AlertTriangle, Check, X, Info, Lock, Mail, KeyRound, User, BadgeCheck, HardHat } from 'lucide-react';
import { Logo } from '../components/Layout.jsx';
import { Modal } from '../components/ui.jsx';
import { useAuth, useToast, useMeta, homeFor } from '../context/AppContext.jsx';
import { api } from '../lib/api.js';
import { timeAgo } from '../lib/format.js';
import { pathsFor } from '../lib/paths.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STAFF_ID_RE = /^NN-[A-Z]{2,6}-\d{3,}$/;

function AuthShell({ title, subtitle, children }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-navy-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="bg-grid absolute inset-0" />
        <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-brand-500/25 blur-3xl" />
        <div className="relative"><Logo light /></div>
        <div className="relative">
          <p className="text-4xl leading-tight font-extrabold">Your area.<br />Your voice.<br /><span className="text-brand-300">Your change.</span></p>
          <p className="mt-4 flex items-center gap-2 text-navy-200"><MapPin className="h-4 w-4" /> Bengaluru, Karnataka</p>
          <ul className="mt-8 space-y-2 text-sm text-navy-100">
            {['Account-based sign-in', 'Status updates as work progresses', 'Track every complaint from report to resolution'].map((t) => (
              <li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 text-brand-300" />{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-navy-300">Community reporting prototype for the hackathon.</p>
      </div>
      <div className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md animate-slide-up">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h1 className="text-2xl font-extrabold text-navy-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Password input with show/hide toggle and Caps Lock warning. */
function PasswordInput({ id, value, onChange, autoComplete, invalid, placeholder }) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const checkCaps = (e) => setCaps(e.getModifierState?.('CapsLock'));
  return (
    <div>
      <div className="relative">
        <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} placeholder={placeholder}
          className={`input pr-11 pl-10 ${invalid ? 'input-error' : ''}`} value={value} onChange={onChange} onKeyUp={checkCaps} onKeyDown={checkCaps} />
        <button type="button" onClick={() => setShow((s) => !s)} className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {caps && <p className="mt-1 flex items-center gap-1 text-xs font-medium text-amber-600"><AlertTriangle className="h-3.5 w-3.5" /> Caps Lock is on</p>}
    </div>
  );
}

function passwordChecks(pw) {
  return [
    { ok: pw.length >= 8, label: 'At least 8 characters' },
    { ok: /[A-Za-z]/.test(pw), label: 'Contains a letter' },
    { ok: /\d/.test(pw), label: 'Contains a number' },
    { ok: /[^A-Za-z0-9]/.test(pw) || pw.length >= 12, label: 'Symbol or 12+ characters (stronger)', optional: true },
  ];
}

// The three dashboards reached from the ONE common login.
const ROLE_INFO = {
  citizen: { label: 'Citizen', icon: User, cls: 'bg-brand-50 text-brand-700 border-brand-200', how: 'Any registered email' },
  department: { label: 'Department', icon: HardHat, cls: 'bg-amber-50 text-amber-800 border-amber-200', how: 'Authorised department email' },
  admin: { label: 'Admin', icon: ShieldCheck, cls: 'bg-navy-50 text-navy-800 border-navy-200', how: 'Authorised admin email' },
};

/** Demo credentials (served by the API only when SHOW_DEMO_LOGINS is on). One click fills the form. */
function DemoAccounts({ onPick, role }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(true);
  useEffect(() => { api.get('/auth/demo-accounts').then(setData).catch(() => setData({ enabled: false })); }, []);
  if (!data?.enabled || !data.accounts?.length) return null;
  return (
    <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between text-left">
        <span className="flex items-center gap-2 text-sm font-bold text-navy-900"><KeyRound className="h-4 w-4 text-brand-600" /> Demo accounts (hackathon)</span>
        <span className="text-xs font-semibold text-brand-600">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <>
          <p className="mt-1 text-xs text-slate-500">Click one to fill the form, then press <strong>Sign in</strong>. Synthetic demo accounts only.</p>
          <ul className="mt-3 space-y-1.5">
            {data.accounts.filter(a => !role || a.role === role).map((a) => {
              const R = ROLE_INFO[a.role];
              return (
                <li key={a.email}>
                  <button type="button" onClick={() => onPick(a)}
                    className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-brand-300 hover:bg-brand-50/40">
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${R.cls}`}><R.icon className="h-3 w-3" />{R.label}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-700">{a.department || a.label}</span>
                      <span className="block truncate font-mono text-[11px] text-slate-500">{a.email}</span>
                    </span>
                    <span className="shrink-0 text-right font-mono text-[10px] leading-tight text-slate-400">{a.password}{a.accessCode && <><br />code {a.accessCode}</>}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

export function Login() {
  const cloud=useMeta()?.backend==='supabase';
  const [recoveryMessage,setRecoveryMessage]=useState('');
  const [sendingLink,setSendingLink]=useState(false);
  const { login, signedOutReason, clearSignedOutReason } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '', accessCode: '', remember: true });
  const [touched, setTouched] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState(null);
  const [forgot, setForgot] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  // Set when the server recognises a privileged account and asks for its access code.
  const [codeFor, setCodeFor] = useState(null);
  const codeRef = useRef(null);

  useEffect(() => () => clearSignedOutReason(), [clearSignedOutReason]);
  useEffect(() => { api.get('/setup/status').then((d) => setNeedsSetup(d.needsSetup)).catch(() => {}); }, []);
  useEffect(() => { if (codeFor) codeRef.current?.focus(); }, [codeFor]);

  const id = form.email.trim();
  const looksStaffId = STAFF_ID_RE.test(id.toUpperCase());
  const idValid = looksStaffId || EMAIL_RE.test(id);
  const emailError = touched.email && !idValid ? 'Enter a valid email address (staff may also use their Staff ID).' : '';
  const pwError = touched.password && !form.password ? 'Enter your password.' : '';
  const codeError = touched.accessCode && codeFor && !form.accessCode.trim() ? 'Enter the access code.' : '';

  const submit = async (e) => {
    e?.preventDefault();
    setTouched({ email: true, password: true, accessCode: !!codeFor });
    if (!idValid || !form.password || (codeFor && !form.accessCode.trim())) return;
    setBusy(true);
    setError('');
    try {
      const u = await login(looksStaffId ? id.toUpperCase() : id, form.password, form.remember, codeFor ? form.accessCode.trim() : undefined);
      const roleName = ROLE_INFO[u.role]?.label || 'Citizen';
      toast(`Welcome, ${u.name.split(' ')[0]}! Opening the ${roleName} dashboard.${u.last_login_at ? ` Last login ${timeAgo(u.last_login_at)}.` : ''}`);
      const next = params.get('next') || location.state?.from;
      // Only return to a page inside the user's OWN dashboard (or an old shared link that redirects there).
      const allowed = next && next.startsWith('/') && !next.startsWith('//') &&
        (next.startsWith(pathsFor(u.role).home) || next.startsWith('/complaints/') || next === '/map' || next === '/profile');
      if (u.must_change_password) { navigate('/change-password', { replace: true }); return; }
      navigate(allowed ? next : homeFor(u), { replace: true });
    } catch (err) {
      const code = err.data?.code;
      if (code === 'ACCESS_CODE_REQUIRED') {
        setCodeFor(err.data.role);
        setError('');
      } else if (code === 'ACCESS_CODE_INVALID') {
        setCodeFor(err.data.role);
        setError(err.message);
        setForm((f) => ({ ...f, accessCode: '' }));
      } else {
        setError(err.message);
        setCodeFor(null);
        setForm((f) => ({ ...f, password: '', accessCode: '' }));
        setTouched({ email: true });
      }
    } finally {
      setBusy(false);
    }
  };

  // Editing the email starts over (the code step belonged to the previous account).
  const setEmail = (v) => { setForm((f) => ({ ...f, email: v, accessCode: '' })); if (codeFor) setCodeFor(null); };
  const pickDemo = (a) => {
    setForm((f) => ({ ...f, email: a.email, password: a.password, accessCode: a.accessCode || '' }));
    setCodeFor(a.accessCode ? a.role : null);
    setError(''); setTouched({});
  };
  const R = codeFor ? ROLE_INFO[codeFor] : null;

  return (
    <AuthShell title="Sign in to Namma Nagara" subtitle="Sign in with your account to open your resident, staff or administrator dashboard.">
      <div className="mb-5 grid grid-cols-3 gap-2" aria-label="Dashboards">
        {Object.entries(ROLE_INFO).map(([key, r]) => (
          <button type="button" aria-pressed={role === key} onClick={() => { setRole(key); setEmail(''); setForm(f => ({ ...f, password: '' })); setError(''); }} key={key} className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center transition ${role === key ? `${r.cls} ring-2 ring-offset-1 ring-current` : 'border-slate-200 bg-white text-slate-600'}`}>
            <r.icon className="h-5 w-5" />
            <span className="text-sm font-bold">{r.label}</span>
            <span className="text-[10px] leading-tight text-slate-400">{r.how}</span>
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {signedOutReason && !error && (
          <div className="flex gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-800" role="status"><Info className="mt-0.5 h-4 w-4 shrink-0" />{signedOutReason}</div>
        )}
        {error && (
          <div className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span>
          </div>
        )}
        <div>
          <label className="label" htmlFor="email">Email</label>
          <div className="relative">
            {looksStaffId ? <BadgeCheck className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" /> : <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />}
            <input id="email" type="text" inputMode="email" autoComplete="username" autoFocus autoCapitalize="none" spellCheck={false}
              placeholder="you@example.com" className={`input pl-10 ${looksStaffId ? 'font-mono tracking-wide uppercase' : ''} ${emailError ? 'input-error' : ''}`}
              value={form.email} onChange={(e) => setEmail(e.target.value)} onBlur={() => setTouched((t) => ({ ...t, email: true }))} />
          </div>
          {emailError && <p className="field-error">{emailError}</p>}
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <PasswordInput id="password" autoComplete="current-password" value={form.password} invalid={!!pwError}
            onChange={(e) => setForm({ ...form, password: e.target.value })} />
          {pwError && <p className="field-error">{pwError}</p>}
        </div>
        {codeFor && (
          <div className={`animate-slide-up rounded-xl border p-3.5 ${R.cls}`}>
            <p className="flex items-center gap-1.5 text-sm font-bold"><R.icon className="h-4 w-4" /> {R.label} account recognised</p>
            <p className="mt-0.5 text-xs opacity-80">For security, {codeFor === 'admin' ? 'administrators' : 'department staff'} must also enter their access code.</p>
            <label className="label mt-3" htmlFor="accessCode">{R.label} access code</label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input id="accessCode" ref={codeRef} type="password" autoComplete="one-time-code" placeholder="NN-XXXX-0000"
                className={`input pl-10 font-mono tracking-widest uppercase ${codeError ? 'input-error' : ''}`}
                value={form.accessCode} onChange={(e) => setForm({ ...form, accessCode: e.target.value })} />
            </div>
            {codeError && <p className="field-error">{codeError}</p>}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="h-4 w-4 accent-navy-900" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} />
            Keep me logged in
          </label>
          <button type="button" onClick={() => {setRecoveryMessage('');setForgot(true);}} className="text-sm font-semibold text-brand-600 hover:underline">Forgot password?</button>
        </div>
        <button className="btn-primary w-full py-3" disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} {busy ? 'Signing in…' : codeFor ? `Verify & open ${R.label} dashboard` : 'Sign in'}
        </button>
        <p className="text-center text-xs text-slate-400">On a shared computer, untick "Keep me logged in".</p>
      </form>
      <p className="mt-5 text-center text-sm text-slate-500">
        New resident? <Link to="/register" className="font-semibold text-brand-600 hover:underline">Create a citizen account</Link>
      </p>

      <DemoAccounts role={role} onPick={pickDemo} />

      {needsSetup && (
        <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-bold"><ShieldCheck className="h-4 w-4" /> No administrator account yet</p>
          <p className="mt-1 text-amber-800">The first administrator is created with the one-time setup code shown in the server window.</p>
          <Link to="/setup" className="btn-primary mt-3 w-full">Set up administrator</Link>
        </div>
      )}
      <div className="mt-6 rounded-2xl bg-slate-100/70 p-4 text-xs text-slate-500">
        <p className="flex items-center gap-1.5 font-semibold text-slate-600"><Building2 className="h-3.5 w-3.5" /> How your dashboard is chosen</p>
        {cloud ? <p className="mt-1">Use your Supabase account email and password. Your saved role opens your portal. New accounts start as citizens.</p> : <p className="mt-1">Residents sign in with the email they registered. Department staff and administrators use the authorised email (or Staff ID) issued by the administrator; administrators additionally confirm an access code. Public registration always creates a citizen account.</p>}
      </div>
      <p className="mt-6 text-center"><Link to="/" className="text-sm text-slate-500 hover:text-navy-900">← Back to home</Link></p>

      <Modal open={forgot} onClose={() => setForgot(false)} title="Forgot your password?"
        footer={<button className="btn-primary" onClick={() => setForgot(false)}>Got it</button>}>
        {cloud ? <form className="space-y-3" onSubmit={async e=>{
          e.preventDefault();setSendingLink(true);
          try {await api.post('/auth/forgot',{email:form.email});setRecoveryMessage('If this account can receive email, check its inbox for a recovery link.');}
          catch(err){setRecoveryMessage(err.message);}finally{setSendingLink(false);}
        }}>
          <label className="label">Account email<input type="email" required className="input" value={form.email} onChange={e=>setEmail(e.target.value)}/></label>
          <button className="btn-brand" disabled={sendingLink}>Send recovery link</button>
          <p role="status" className="text-sm">{recoveryMessage}</p>
        </form> : <p>Ask the administrator of this local installation to reset your password.</p>}
      </Modal>
    </AuthShell>
  );
}

export function Register() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirm: '', agree: false });
  const [touched, setTouched] = useState({});
  const [serverFields, setServerFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setServerFields((s) => ({ ...s, [k]: undefined })); };
  const blur = (k) => () => setTouched((t) => ({ ...t, [k]: true }));

  const checks = passwordChecks(form.password);
  const strength = checks.filter((c) => c.ok).length;
  const clientErrors = {
    name: form.name.trim().length < 2 ? 'Enter your full name.' : '',
    email: !EMAIL_RE.test(form.email.trim()) ? 'Enter a valid email address.' : '',
    phone: form.phone && !/^[+\d][\d\s-]{7,15}$/.test(form.phone) ? 'Enter a valid phone number.' : '',
    password: checks.slice(0, 3).some((c) => !c.ok) ? 'Password does not meet the requirements.' : '',
    confirm: form.confirm !== form.password ? 'Passwords do not match.' : '',
    agree: !form.agree ? 'Please confirm to continue.' : '',
  };
  const err = (k) => serverFields[k] || (touched[k] ? clientErrors[k] : '');

  const submit = async (e) => {
    e.preventDefault();
    setTouched({ name: true, email: true, phone: true, password: true, confirm: true, agree: true });
    setError('');
    if (Object.values(clientErrors).some(Boolean)) { setError('Please fix the highlighted fields.'); return; }
    setBusy(true);
    try {
      const u = await register({ name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), password: form.password });
      if (!u) { toast('Check your email to confirm your account, then sign in.', 'info'); navigate('/login', {replace:true}); return; }
      toast(`Welcome to Namma Nagara, ${u.name.split(' ')[0]}! Your account is ready.`);
      navigate('/citizen', { replace: true });
    } catch (ex) {
      setError(ex.message);
      setServerFields(ex.data?.fields || {});
    } finally {
      setBusy(false);
    }
  };

  const field = (id, label, type, auto, placeholder) => (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} type={type} autoComplete={auto} placeholder={placeholder} className={`input ${err(id) ? 'input-error' : ''}`} value={form[id]} onChange={set(id)} onBlur={blur(id)} />
      {err(id) && <p className="field-error">{err(id)}</p>}
    </div>
  );

  const barColor = ['bg-slate-200', 'bg-rose-500', 'bg-amber-500', 'bg-emerald-500', 'bg-emerald-600'][strength];

  return (
    <AuthShell title="Create your citizen account" subtitle="Residents of Bengaluru can report and track local civic issues.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <div className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700" role="alert"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {field('name', 'Full name', 'text', 'name', 'e.g. Priya Sharma')}
        {field('email', 'Email', 'email', 'email', 'you@example.com')}
        {field('phone', 'Phone (optional)', 'tel', 'tel', '+91 98xxx xxxxx')}
        <div>
          <label className="label" htmlFor="password">Password</label>
          <PasswordInput id="password" autoComplete="new-password" value={form.password} invalid={!!err('password')} onChange={set('password')} />
          {form.password && (
            <div className="mt-2">
              <div className="flex gap-1">{[0, 1, 2, 3].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < strength ? barColor : 'bg-slate-200'}`} />)}</div>
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                {checks.map((c) => (
                  <li key={c.label} className={`flex items-center gap-1 text-[11px] ${c.ok ? 'text-emerald-700' : c.optional ? 'text-slate-400' : 'text-slate-500'}`}>
                    {c.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}{c.label}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {err('password') && !form.password && <p className="field-error">{err('password')}</p>}
        </div>
        <div>
          <label className="label" htmlFor="confirm">Confirm password</label>
          <PasswordInput id="confirm" autoComplete="new-password" value={form.confirm} invalid={!!err('confirm')} onChange={set('confirm')} />
          {form.confirm && form.confirm === form.password ? (
            <p className="mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700"><Check className="h-3.5 w-3.5" /> Passwords match</p>
          ) : err('confirm') && <p className="field-error">{err('confirm')}</p>}
        </div>
        <div className="rounded-xl bg-brand-50 px-3.5 py-2.5 text-xs text-brand-800">
          <MapPin className="mr-1 inline h-3.5 w-3.5" /> Your locality is set to <strong>Bengaluru</strong>.
        </div>
        <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-600">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-navy-900" checked={form.agree} onChange={(e) => setForm({ ...form, agree: e.target.checked })} />
          <span>I understand this is a hackathon demo, not an official government service.</span>
        </label>
        {err('agree') && <p className="field-error -mt-2">{err('agree')}</p>}
        <button className="btn-primary w-full py-3" disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} {busy ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-500">
        Already registered? <Link to="/login" className="font-semibold text-brand-600 hover:underline">Log in</Link>
      </p>
    </AuthShell>
  );
}

/** First-time setup: create the first administrator using the one-time code printed by the server. */
export function Setup() {
  const { setUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [form, setForm] = useState({ setupCode: '', name: '', email: '', password: '', confirm: '' });
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/setup/status').then(setStatus).catch(() => setStatus({ needsSetup: false })); }, []);
  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setFields((f) => ({ ...f, [k]: undefined })); };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const f = {};
    if (!form.setupCode.trim()) f.setupCode = 'Enter the setup code from the server window.';
    if (form.name.trim().length < 2) f.name = 'Enter your full name.';
    if (!EMAIL_RE.test(form.email.trim())) f.email = 'Enter a valid email address.';
    if (passwordChecks(form.password).slice(0, 3).some((c) => !c.ok)) f.password = '8+ characters with a letter and a number.';
    if (form.confirm !== form.password) f.confirm = 'Passwords do not match.';
    setFields(f);
    if (Object.keys(f).length) return;
    setBusy(true);
    try {
      const d = await api.post('/setup', { setupCode: form.setupCode.trim(), name: form.name.trim(), email: form.email.trim(), password: form.password });
      setUser(d.user);
      toast('Administrator account created. Welcome!');
      navigate('/admin/users', { replace: true });
    } catch (err) {
      setError(err.message);
      setFields(err.data?.fields || {});
    } finally { setBusy(false); }
  };

  if (status && !status.needsSetup) {
    return (
      <AuthShell title="Setup is complete" subtitle="An administrator account already exists.">
        <Link to="/login" className="btn-primary w-full py-3">Go to login</Link>
      </AuthShell>
    );
  }
  const input = (id, label, type = 'text', auto) => (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} type={type} autoComplete={auto} className={`input ${fields[id] ? 'input-error' : ''} ${id === 'setupCode' ? 'font-mono tracking-widest uppercase' : ''}`} value={form[id]} onChange={set(id)} />
      {fields[id] && <p className="field-error">{fields[id]}</p>}
    </div>
  );
  return (
    <AuthShell title="Set up the administrator" subtitle="Create the first admin account for Namma Nagara. This page only works once.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <div className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700" role="alert"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        <div className="flex gap-2 rounded-xl bg-navy-50 px-3.5 py-2.5 text-xs text-navy-700"><KeyRound className="mt-0.5 h-4 w-4 shrink-0" />The setup code is printed in the terminal window where the server is running. It stops strangers who find your link from taking over the admin account.</div>
        {input('setupCode', 'Setup code')}
        {input('name', 'Your full name', 'text', 'name')}
        {input('email', 'Admin email', 'email', 'email')}
        <div>
          <label className="label" htmlFor="password">Password</label>
          <PasswordInput id="password" autoComplete="new-password" value={form.password} invalid={!!fields.password} onChange={set('password')} />
          {fields.password && <p className="field-error">{fields.password}</p>}
        </div>
        <div>
          <label className="label" htmlFor="confirm">Confirm password</label>
          <PasswordInput id="confirm" autoComplete="new-password" value={form.confirm} invalid={!!fields.confirm} onChange={set('confirm')} />
          {fields.confirm && <p className="field-error">{fields.confirm}</p>}
        </div>
        <button className="btn-primary w-full py-3" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Create administrator</button>
      </form>
    </AuthShell>
  );
}

/** Forced on first login for accounts created/reset by an admin with a temporary password. */
export function ChangePassword() {
  const { user, setUser, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const checks = passwordChecks(form.next);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (checks.slice(0, 3).some((c) => !c.ok)) { setError('New password must be 8+ characters with a letter and a number.'); return; }
    if (form.next !== form.confirm) { setError('New passwords do not match.'); return; }
    setBusy(true);
    try {
      const d = await api.patch('/auth/me', { currentPassword: form.current, newPassword: form.next });
      setUser(d.user);
      toast('Password set. Welcome to Namma Nagara!');
      navigate(homeFor(d.user), { replace: true });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <AuthShell title="Set your own password" subtitle={`Hi ${user?.name?.split(' ')[0] || ''}, your account was created with a temporary password. Choose a new one to continue.`}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <div className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700" role="alert"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        <div><label className="label" htmlFor="current">Temporary password</label><PasswordInput id="current" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} /></div>
        <div>
          <label className="label" htmlFor="next">New password</label>
          <PasswordInput id="next" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
          {form.next && (
            <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
              {checks.slice(0, 3).map((c) => <li key={c.label} className={`flex items-center gap-1 text-[11px] ${c.ok ? 'text-emerald-700' : 'text-slate-500'}`}>{c.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}{c.label}</li>)}
            </ul>
          )}
        </div>
        <div><label className="label" htmlFor="confirm">Confirm new password</label><PasswordInput id="confirm" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></div>
        <button className="btn-primary w-full py-3" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save password</button>
        <button type="button" className="btn-ghost w-full" onClick={async () => { await logout(); navigate('/login'); }}>Log out</button>
      </form>
    </AuthShell>
  );
}
