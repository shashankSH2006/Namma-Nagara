import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell, AreaChart, Area, Legend,
} from 'recharts';
import { CATEGORY_COLORS, STATUS_STYLES } from '../lib/format.js';

const axis = { fontSize: 11, fill: '#64748b' };
const tooltipStyle = { borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 8px 24px rgba(15,23,42,.12)', fontSize: 12 };

export function ChartCard({ title, subtitle, children, action, className = '' }) {
  return (
    <div className={`card p-5 ${className}`}>
      <div className="mb-4 flex items-start justify-between gap-2">
        <div>
          <h3 className="font-bold text-navy-900">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

export function CategoryBar({ data, height = 260 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid horizontal={false} stroke="#f1f5f9" />
        <XAxis type="number" allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="label" width={150} tick={axis} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#f8fafc' }} />
        <Bar dataKey="open" name="Open" stackId="a" fill="#f59e0b" radius={[0, 0, 0, 0]} />
        <Bar dataKey="resolved" name="Resolved" stackId="a" fill="#14a191" />
        <Bar dataKey="other" name="Rejected" stackId="a" fill="#cbd5e1" radius={[0, 6, 6, 0]} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function StatusDonut({ data, height = 260 }) {
  const rows = data.filter((d) => d.count > 0);
  const total = rows.reduce((s, r) => s + r.count, 0);
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative" style={{ width: 200, height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={rows} dataKey="count" nameKey="status" innerRadius={62} outerRadius={92} paddingAngle={2} stroke="none">
              {rows.map((r) => <Cell key={r.status} fill={STATUS_STYLES[r.status]?.dot} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-extrabold text-navy-900">{total}</span>
          <span className="text-xs text-slate-500">complaints</span>
        </div>
      </div>
      <ul className="w-full flex-1 space-y-2" style={{ maxHeight: height }}>
        {data.map((r) => (
          <li key={r.status} className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_STYLES[r.status]?.dot }} />{r.status}</span>
            <span className="font-semibold text-slate-700 tabular-nums">{r.count}<span className="ml-1.5 text-xs font-normal text-slate-400">{total ? Math.round((r.count / total) * 100) : 0}%</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TrendArea({ data, height = 260 }) {
  const fmt = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: -16, right: 8 }}>
        <defs>
          <linearGradient id="gSub" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2f5690" stopOpacity={0.3} /><stop offset="100%" stopColor="#2f5690" stopOpacity={0} /></linearGradient>
          <linearGradient id="gRes" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#14a191" stopOpacity={0.3} /><stop offset="100%" stopColor="#14a191" stopOpacity={0} /></linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#f1f5f9" />
        <XAxis dataKey="date" tickFormatter={fmt} tick={axis} axisLine={false} tickLine={false} minTickGap={24} />
        <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={fmt} />
        <Area type="monotone" dataKey="submitted" name="Submitted" stroke="#2f5690" strokeWidth={2} fill="url(#gSub)" />
        <Area type="monotone" dataKey="resolved" name="Resolved" stroke="#14a191" strokeWidth={2} fill="url(#gRes)" />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function DepartmentBar({ data, height = 280 }) {
  const rows = data.map((d) => ({ ...d, short: d.name.replace(' Department', '').replace(' and ', ' & ') }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ left: -16, right: 8 }}>
        <CartesianGrid vertical={false} stroke="#f1f5f9" />
        <XAxis dataKey="short" tick={{ ...axis, fontSize: 10 }} axisLine={false} tickLine={false} interval={0} height={50} angle={-12} textAnchor="end" />
        <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#f8fafc' }} />
        <Bar dataKey="resolved" name="Resolved" fill="#14a191" radius={[6, 6, 0, 0]} />
        <Bar dataKey="open" name="Open" fill="#f59e0b" radius={[6, 6, 0, 0]} />
        <Bar dataKey="overdue" name="Overdue" fill="#e11d48" radius={[6, 6, 0, 0]} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ResolvedPie({ resolved, unresolved, height = 220 }) {
  const rows = [{ name: 'Resolved', value: resolved, color: '#14a191' }, { name: 'Unresolved (open)', value: unresolved, color: '#f59e0b' }];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={rows} dataKey="value" nameKey="name" outerRadius={80} innerRadius={45} stroke="none" label={({ value }) => value}>
          {rows.map((r) => <Cell key={r.name} fill={r.color} />)}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export const categoryColor = (k) => CATEGORY_COLORS[k] || '#94a3b8';
