import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Search, MapPin, Camera, ClipboardCheck, Building2, CheckCircle2, Construction, Trash2, Lightbulb, Droplets, Waves, Landmark,
  HelpCircle, ShieldCheck, BarChart3, Copy, Clock, Bell, Map,
} from 'lucide-react';
import { Logo } from '../components/Layout.jsx';
import { useAuth, homeFor } from '../context/AppContext.jsx';
import { api } from '../lib/api.js';

const CAT_ICONS = { roads: Construction, garbage: Trash2, streetlights: Lightbulb, water: Droplets, drainage: Waves, infrastructure: Landmark, other: HelpCircle };

export function PublicNav() {
  const { user } = useAuth();
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-1 sm:gap-2">
          <Link to="/track" className="btn-ghost hidden sm:inline-flex">Track complaint</Link>
          {user ? (
            <Link to={homeFor(user)} className="btn-primary">Open dashboard</Link>
          ) : (
            <>
              <Link to="/login" className="btn-ghost">Log in</Link>
              <Link to="/register" className="btn-primary">Register</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

export default function Landing() {
  const [stats, setStats] = useState(null);
  const { user } = useAuth();
  useEffect(() => {
    api.get('/public/stats').then(setStats).catch(() => {});
  }, []);
  const reportHref = user?.role === 'citizen' ? '/citizen/report' : user ? homeFor(user) : '/login?next=/citizen/report';

  return (
    <div className="min-h-screen bg-white">
      <PublicNav />

      {/* Hero */}
      <section className="relative overflow-hidden bg-navy-900 text-white">


        <div className="relative mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-[1.15fr_1fr]">
          <div className="animate-slide-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-brand-200">
              <MapPin className="h-3.5 w-3.5" /> Bengaluru, Karnataka
            </span>
            <h1 className="mt-5 text-4xl leading-[1.1] font-extrabold tracking-tight sm:text-5xl">
              Bengaluru civic services

            </h1>
            <p className="mt-5 max-w-xl text-lg text-navy-100">
              Namma Nagara lets residents of Bengaluru report potholes, garbage, broken streetlights, leaks and drainage issues, and
              follow every complaint from submission to resolution.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to={reportHref} className="btn bg-brand-500 px-5 py-3 text-base text-white hover:bg-brand-400">
                Report an issue <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/track" className="btn border border-white/25 bg-white/5 px-5 py-3 text-base text-white hover:bg-white/10">
                <Search className="h-4 w-4" /> Track complaint
              </Link>
            </div>
            <p className="mt-6 text-xs text-navy-200">
              Hackathon demo (RG Hackfest 2026). Not an official government portal and not connected to BBMP, BWSSB, BESCOM or any government department.
            </p>
          </div>

          {/* Illustrative status card */}
          <div className="relative hidden animate-fade-in lg:block">
            <div className="rounded-md bg-white p-5 text-slate-800 shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-navy-600">NN-KSL-2026-0042</p>
                  <p className="mt-0.5 font-bold">Deep pothole on residential road</p>
                </div>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">In Progress</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">1st Stage · Roads and potholes · Example only</p>
              <ol className="mt-5 space-y-3">
                {[
                  ['Submitted', 'Citizen reported with photo + map pin', true],
                  ['Under Review', 'Admin verified the complaint', true],
                  ['Assigned', 'Roads and Engineering (sample dept.)', true],
                  ['In Progress', 'Field team inspected the site', true],
                  ['Resolved', 'Pending', false],
                ].map(([s, d, done]) => (
                  <li key={s} className="flex items-start gap-3">
                    <span className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded-full ${done ? 'bg-brand-500 text-white' : 'border-2 border-slate-200'}`}>
                      {done && <CheckCircle2 className="h-3.5 w-3.5" />}
                    </span>
                    <span>
                      <span className={`block text-sm font-semibold ${done ? '' : 'text-slate-400'}`}>{s}</span>
                      <span className="block text-xs text-slate-500">{d}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <div className="mt-5 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                <Clock className="h-4 w-4" /> On track: 38 h left to target
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Demo stats */}
      <section className="mx-auto -mt-8 max-w-6xl px-4 sm:px-6">
        <div className="card relative grid grid-cols-2 gap-px overflow-hidden bg-slate-200 md:grid-cols-4">
          {[
            ['Complaints reported', stats?.total],
            ['Resolved', stats?.resolved],
            ['Open right now', stats?.open],
            ['Avg. resolution', stats?.avg_resolution_hours != null ? `${Math.round(stats.avg_resolution_hours / 24 * 10) / 10} days` : null],
          ].map(([l, v]) => (
            <div key={l} className="bg-white p-5 text-center">
              <p className="text-3xl font-extrabold text-navy-900 tabular-nums">{v ?? '—'}</p>
              <p className="mt-1 text-xs font-semibold text-slate-500 uppercase">{l}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-center text-xs text-slate-400">Live counts from the database (includes sample complaints for illustration).</p>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="text-center text-3xl font-extrabold tracking-tight text-navy-900">How it works</h2>
        <p className="mx-auto mt-2 max-w-2xl text-center text-slate-500">One connected workflow for citizens, administrators and department staff.</p>
        <div className="mt-10 grid gap-5 md:grid-cols-4">
          {[
            [Camera, 'Report', 'Snap a photo, pick a category and drop a pin anywhere in Bengaluru. You get a unique complaint ID.'],
            [ClipboardCheck, 'Review', 'An administrator verifies the complaint, checks possible duplicates and sets its priority.'],
            [Building2, 'Assign & act', 'The complaint is routed to the right sample department, which updates progress and uploads proof.'],
            [CheckCircle2, 'Resolve & track', 'Every status change is logged. You see the full timeline and get notified at each step.'],
          ].map(([Icon, t, d], i) => (
            <div key={t} className="card relative p-6">
              <span className="absolute top-5 right-5 text-4xl font-extrabold text-slate-100">0{i + 1}</span>
              <div className="w-fit rounded-xl bg-brand-50 p-2.5 text-brand-600"><Icon className="h-5 w-5" /></div>
              <h3 className="mt-4 font-bold text-navy-900">{t}</h3>
              <p className="mt-1.5 text-sm text-slate-500">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Categories */}
      <section className="bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 className="text-3xl font-extrabold tracking-tight text-navy-900">What you can report</h2>
          <p className="mt-2 text-slate-500">Each category is routed to the responsible department with a resolution target.</p>
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-7">
            {(stats?.by_category || Object.keys(CAT_ICONS).map((k) => ({ key: k, label: k }))).map((c) => {
              const Icon = CAT_ICONS[c.key] || HelpCircle;
              return (
                <div key={c.key} className="card flex flex-col items-center p-5 text-center">
                  <div className="rounded-2xl bg-navy-50 p-3 text-navy-700"><Icon className="h-6 w-6" /></div>
                  <p className="mt-3 text-sm font-bold text-slate-800">{c.label}</p>
                  {c.total != null && <p className="mt-0.5 text-xs text-slate-500">{c.total} reported</p>}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section className="mx-auto grid max-w-6xl gap-6 px-4 py-20 sm:px-6 md:grid-cols-2">
        <div className="card p-8">
          <p className="text-sm font-bold text-brand-600 uppercase">For citizens</p>
          <h3 className="mt-2 text-2xl font-extrabold text-navy-900">Be heard, and see what happens next</h3>
          <ul className="mt-5 space-y-3 text-sm text-slate-600">
            {[
              [MapPin, 'Pin the exact spot on a map of Bengaluru'],
              [Copy, 'Get a warning if someone nearby already reported the same issue'],
              [Bell, 'In-app updates at every stage, plus a full status timeline'],
              [Search, 'Track any complaint by its ID, with no login needed for basic status'],
            ].map(([I, t]) => <li key={t} className="flex gap-3"><I className="h-5 w-5 shrink-0 text-brand-500" />{t}</li>)}
          </ul>
        </div>
        <div className="card bg-navy-900 p-8 text-white">
          <p className="text-sm font-bold text-brand-300 uppercase">For administrators & departments</p>
          <h3 className="mt-2 text-2xl font-extrabold">Run the locality from one screen</h3>
          <ul className="mt-5 space-y-3 text-sm text-navy-100">
            {[
              [ShieldCheck, 'Role-based dashboards: departments only see their own complaints'],
              [Clock, 'SLA tracking highlights overdue and due-soon complaints'],
              [Map, 'Civic heatmap shows hotspots and unresolved clusters'],
              [BarChart3, 'Analytics by category, status, department and time'],
            ].map(([I, t]) => <li key={t} className="flex gap-3"><I className="h-5 w-5 shrink-0 text-brand-300" />{t}</li>)}
          </ul>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/login" className="btn bg-white text-navy-900 hover:bg-navy-50">Staff sign in <ArrowRight className="h-4 w-4" /></Link>
            <span className="self-center text-xs text-navy-200">Same login page: your account opens the right dashboard.</span>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-start md:justify-between">
          <div className="max-w-md">
            <Logo />
            <p className="mt-3 text-sm text-slate-500">
              A civic complaint management prototype built for RG Hackfest 2026 (FS-PS02), focused on Bengaluru, Karnataka.
            </p>
          </div>
          <div className="max-w-md text-xs leading-relaxed text-slate-500">
            <p className="font-semibold text-slate-700">Disclaimer</p>
            <p className="mt-1">
              The departments and target times are configured for this hackathon. This is not an official government portal and is not
              affiliated with or connected to BBMP, BWSSB, BESCOM or any government body. Map data © OpenStreetMap contributors.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
