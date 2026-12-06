import { CATEGORIES, STATUSES, OPEN_STATUSES } from '../config.js';
import { slaState } from './sla.js';

const hoursBetween = (a, b) => (new Date(b).getTime() - new Date(a).getTime()) / 3600000;
const avg = (arr) => (arr.length ? Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10 : null);
const dayKey = (iso) => iso.slice(0, 10);

export function summarize(rows, departments, query, user) {
  const now = Date.now();
  rows.forEach((r) => (r.sla = slaState(r, now)));

  const isOpen = (r) => OPEN_STATUSES.includes(r.status);
  const resolved = rows.filter((r) => r.status === 'Resolved' && r.resolved_at);
  const resolutionHours = resolved.map((r) => hoursBetween(r.created_at, r.resolved_at));
  const responseHours = rows.filter((r) => r.assigned_at).map((r) => hoursBetween(r.created_at, r.assigned_at));

  const summary = {
    total: rows.length,
    pending: rows.filter((r) => ['Submitted', 'Under Review'].includes(r.status)).length,
    submitted: rows.filter((r) => r.status === 'Submitted').length,
    under_review: rows.filter((r) => r.status === 'Under Review').length,
    assigned: rows.filter((r) => r.status === 'Assigned').length,
    in_progress: rows.filter((r) => r.status === 'In Progress').length,
    resolved: resolved.length,
    rejected: rows.filter((r) => r.status === 'Rejected').length,
    open: rows.filter(isOpen).length,
    overdue: rows.filter((r) => r.sla === 'overdue').length,
    due_soon: rows.filter((r) => r.sla === 'due_soon').length,
    on_track: rows.filter((r) => r.sla === 'on_track').length,
    resolved_on_time: rows.filter((r) => r.sla === 'met').length,
    resolved_late: rows.filter((r) => r.sla === 'breached').length,
    unassigned_open: rows.filter((r) => isOpen(r) && !r.department_id).length,
    avg_resolution_hours: avg(resolutionHours),
    avg_response_hours: avg(responseHours),
  };
  summary.sla_compliance = resolved.length ? Math.round((summary.resolved_on_time / resolved.length) * 100) : null;
  // Workflow queues + citizen satisfaction.
  const rated = rows.filter((r) => r.feedback_rating);
  summary.awaiting_review = summary.submitted;
  summary.awaiting_assignment = summary.under_review;
  summary.with_department = summary.assigned + summary.in_progress;
  summary.awaiting_confirmation = rows.filter((r) => r.status === 'Resolved' && !r.feedback_at).length;
  summary.confirmed = rated.length;
  summary.reopened_open = rows.filter((r) => r.reopen_count > 0 && ['Assigned', 'In Progress'].includes(r.status)).length;
  summary.avg_rating = rated.length ? Math.round((rated.reduce((s, r) => s + r.feedback_rating, 0) / rated.length) * 10) / 10 : null;

  const byCategory = CATEGORIES.map((c) => {
    const rs = rows.filter((r) => r.category === c.key);
    return {
      key: c.key, label: c.label, total: rs.length, open: rs.filter(isOpen).length,
      resolved: rs.filter((r) => r.status === 'Resolved').length, overdue: rs.filter((r) => r.sla === 'overdue').length,
    };
  });
  const byStatus = STATUSES.map((s) => ({ status: s, count: rows.filter((r) => r.status === s).length }));

  const scopedDepts = user.role === 'department' ? departments.filter((d) => d.id === user.department_id || rows.some(r => r.department_id === d.id)) : departments;
  const byDepartment = scopedDepts.map((d) => {
    const rs = rows.filter((r) => r.department_id === d.id);
    const res = rs.filter((r) => r.status === 'Resolved' && r.resolved_at);
    const met = rs.filter((r) => r.sla === 'met').length;
    const dRated = rs.filter((r) => r.feedback_rating);
    return {
      avg_rating: dRated.length ? Math.round((dRated.reduce((s, r) => s + r.feedback_rating, 0) / dRated.length) * 10) / 10 : null,
      reopened: rs.filter((r) => r.reopen_count > 0).length,
      id: d.id, code: d.code, name: d.name, total: rs.length, open: rs.filter(isOpen).length,
      in_progress: rs.filter((r) => r.status === 'In Progress').length, resolved: res.length,
      overdue: rs.filter((r) => r.sla === 'overdue').length,
      avg_resolution_hours: avg(res.map((r) => hoursBetween(r.created_at, r.resolved_at))),
      on_time_rate: res.length ? Math.round((met / res.length) * 100) : null,
    };
  });
  if (user.role === 'admin') {
    const un = rows.filter((r) => !r.department_id);
    byDepartment.push({ id: null, code: 'NONE', name: 'Not yet assigned', total: un.length, open: un.filter(isOpen).length, in_progress: 0, resolved: 0, overdue: un.filter((r) => r.sla === 'overdue').length, avg_resolution_hours: null, on_time_rate: null });
  }

  // Trend: submitted vs resolved per day across the selected range (default last 30 days).
  const end = query.to ? new Date(`${query.to}T00:00:00Z`) : new Date();
  let start = query.from ? new Date(`${query.from}T00:00:00Z`) : new Date(end.getTime() - 29 * 86400000);
  if ((end - start) / 86400000 > 180) start = new Date(end.getTime() - 180 * 86400000);
  const trend = [];
  const sub = new Map();
  const resd = new Map();
  rows.forEach((r) => sub.set(dayKey(r.created_at), (sub.get(dayKey(r.created_at)) || 0) + 1));
  resolved.forEach((r) => resd.set(dayKey(r.resolved_at), (resd.get(dayKey(r.resolved_at)) || 0) + 1));
  for (let t = new Date(start); t <= end; t = new Date(t.getTime() + 86400000)) {
    const k = t.toISOString().slice(0, 10);
    trend.push({ date: k, submitted: sub.get(k) || 0, resolved: resd.get(k) || 0 });
  }

  // Heat points + grid hotspots (~250 m cells) from stored complaint coordinates.
  const located = rows.filter((r) => r.latitude != null && r.longitude != null);
  const heatPoints = located.map((r) => ({
    lat: r.latitude, lng: r.longitude, open: isOpen(r), status: r.status, category: r.category,
  }));
  const CELL = 0.0025;
  const cells = new Map();
  for (const r of located) {
    const key = `${Math.floor(r.latitude / CELL)}:${Math.floor(r.longitude / CELL)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(r);
  }
  const hotspots = [...cells.values()]
    .map((rs) => {
      const catCount = {};
      const locCount = {};
      rs.forEach((r) => {
        catCount[r.category] = (catCount[r.category] || 0) + 1;
        locCount[r.location_text] = (locCount[r.location_text] || 0) + 1;
      });
      const topCat = Object.entries(catCount).sort((a, b) => b[1] - a[1])[0][0];
      const topLoc = Object.entries(locCount).sort((a, b) => b[1] - a[1])[0][0];
      return {
        lat: rs.reduce((s, r) => s + r.latitude, 0) / rs.length,
        lng: rs.reduce((s, r) => s + r.longitude, 0) / rs.length,
        total: rs.length,
        open: rs.filter(isOpen).length,
        overdue: rs.filter((r) => r.sla === 'overdue').length,
        top_category: topCat,
        top_category_label: CATEGORIES.find((c) => c.key === topCat)?.label,
        sample_location: topLoc,
        codes: rs.slice(0, 6).map((r) => r.complaint_code),
      };
    })
    .sort((a, b) => b.open - a.open || b.total - a.total)
    .slice(0, 8);

  const overdueList = rows
    .filter((r) => r.sla === 'overdue')
    .sort((a, b) => a.sla_deadline.localeCompare(b.sla_deadline))
    .slice(0, 10)
    .map((r) => ({
      complaint_code: r.complaint_code, title: r.title, category: r.category, status: r.status, priority: r.priority,
      department_name: r.department_name, sla_deadline: r.sla_deadline, hours_overdue: Math.round(hoursBetween(r.sla_deadline, new Date().toISOString())),
    }));

  return { summary, byCategory, byStatus, byDepartment, trend, heatPoints, hotspots, overdueList, generated_at: new Date().toISOString() };
}
