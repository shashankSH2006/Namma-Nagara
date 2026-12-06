// Central, editable demo configuration for Namma Nagara.
// Everything here is SAMPLE / DEMO configuration for the RG Hackfest 2026 MVP.
// None of these values are official government boundaries, ward numbers or service guarantees.

import { readFileSync } from 'node:fs';
const directory = JSON.parse(readFileSync(new URL('../areas.json', import.meta.url), 'utf8'));
export const LOCALITY = {
  key: 'KSL', // Retain the original tracking format for existing clients.
  name: 'Bengaluru', city: 'Bengaluru', state: 'Karnataka', country: 'India',
  pincode: '', ward: '', directory,
  center: { lat: 12.9716, lng: 77.5946 },
  radiusMeters: Number(process.env.BENGALURU_RADIUS_METERS || 50000),
  warnBeyondMeters: Number(process.env.BENGALURU_WARN_METERS || 45000),
};
export function reportArea(body) {
  const area = {};
  for (const key of ['zone','ward','locality']) {
    const value = body[key] ?? '';
    if (typeof value !== 'string' || value.length > 80) {
      throw Object.assign(new Error('Area names must be at most 80 characters.'), {status:400});
    }
    area[key] = value.trim();
  }
  return area;
}

// Complaint ID format: NN-KSL-2026-0001
export const ID_PREFIX = `NN-${LOCALITY.key}`;

export const STATUSES = ['Submitted', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Rejected'];
export const OPEN_STATUSES = ['Submitted', 'Under Review', 'Assigned', 'In Progress'];
export const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];

// Sample departments (NOT real government bodies).
export const DEPARTMENTS = [
  { code: 'ROADS', name: 'Roads and Engineering Department', description: 'Potholes, road surface damage, footpaths (sample department).' },
  { code: 'SWM', name: 'Solid Waste and Sanitation Department', description: 'Garbage collection, black spots, sanitation (sample department).' },
  { code: 'WATER', name: 'Water Supply and Sewage Department', description: 'Water supply, leakages, drainage and sewage (sample department).' },
  { code: 'ELEC', name: 'Streetlight and Electrical Department', description: 'Streetlights and public electrical fixtures (sample department).' },
  { code: 'INFRA', name: 'Public Infrastructure Department', description: 'Parks, benches, bus shelters, public facilities (sample department).' },
];

// Categories → suggested department + demo SLA (hours) + default priority.
export const CATEGORIES = [
  { key: 'roads', label: 'Roads and potholes', department: 'ROADS', slaHours: 120, defaultPriority: 'High', keywords: ['pothole', 'road', 'tar', 'asphalt', 'crater', 'footpath', 'speed breaker'] },
  { key: 'garbage', label: 'Garbage and sanitation', department: 'SWM', slaHours: 48, defaultPriority: 'Medium', keywords: ['garbage', 'waste', 'trash', 'dump', 'litter', 'smell', 'sanitation'] },
  { key: 'streetlights', label: 'Streetlights', department: 'ELEC', slaHours: 72, defaultPriority: 'Medium', keywords: ['streetlight', 'light', 'lamp', 'dark', 'pole', 'bulb'] },
  { key: 'water', label: 'Water supply and leakage', department: 'WATER', slaHours: 48, defaultPriority: 'High', keywords: ['water', 'leak', 'pipe', 'supply', 'tap', 'burst'] },
  { key: 'drainage', label: 'Drainage', department: 'WATER', slaHours: 72, defaultPriority: 'High', keywords: ['drain', 'sewage', 'overflow', 'clog', 'block', 'manhole'] },
  { key: 'infrastructure', label: 'Public infrastructure', department: 'INFRA', slaHours: 168, defaultPriority: 'Low', keywords: ['park', 'bench', 'shelter', 'railing', 'wall', 'toilet', 'signboard'] },
  { key: 'other', label: 'Other', department: 'INFRA', slaHours: 168, defaultPriority: 'Low', keywords: [] },
];

// Priority multiplies the category SLA (demo values).
export const PRIORITY_SLA_FACTOR = { Low: 1.5, Medium: 1, High: 0.75, Critical: 0.5 };

// Duplicate detection tuning (demo).
export const DUPLICATE = {
  lookbackDays: 30,
  maxDistanceMeters: 300,
  threshold: 0.55,
  minTextSimilarity: 0.15,
};

export const UPLOADS = {
  maxBytes: 5 * 1024 * 1024,
  allowedMime: ['image/jpeg', 'image/png', 'image/webp'],
  allowedExt: ['.jpg', '.jpeg', '.png', '.webp'],
};

export const categoryByKey = (key) => CATEGORIES.find((c) => c.key === key);

// Staff (admin + department) identity. Staff sign in on the Staff portal with a Staff ID or official email.
// No emails are ever sent to this domain; it only identifies official staff accounts.
export const STAFF = {
  emailDomain: (process.env.STAFF_EMAIL_DOMAIN || 'staff.nammanagara.in').toLowerCase(),
  idPrefix: 'NN',
  // Staff ID looks like NN-ADM-001 or NN-ROADS-001
  idPattern: /^NN-[A-Z]{2,6}-\d{3,}$/,
};

// Common login: one page for everyone. The server decides the dashboard from the account:
//  - citizen email                         → Citizen dashboard
//  - authorised department (staff) email   → Department dashboard
//  - authorised admin email + access code  → Admin dashboard
// Access codes are demo secrets read from .env (never hard-code production secrets).
export const ACCESS = {
  adminCode: process.env.ADMIN_ACCESS_CODE || 'NN-ADMIN-2026',
  // Optional: set DEPARTMENT_ACCESS_CODE in .env to also require a code for department staff.
  departmentCode: process.env.DEPARTMENT_ACCESS_CODE || '',
};

// Seeded demo login accounts (for the hackathon presentation). Disable with SEED_DEMO_ACCOUNTS=false.
export const DEMO_ACCOUNTS = {
  enabled: process.env.SEED_DEMO_ACCOUNTS !== 'false',
  showOnLogin: process.env.SHOW_DEMO_LOGINS !== 'false',
  // Fictional names, marked "(Demo)" so nobody mistakes them for real people.
  citizen: { name: 'Ananya (Demo Citizen)', email: 'citizen@nammanagara.in', password: 'Citizen@2026' },
  admin: { name: 'Kavya (Demo Admin)', email: 'admin@staff.nammanagara.in', password: 'Admin@2026' },
  departmentPassword: 'Dept@2026',
  departments: [
    { code: 'ROADS', name: 'Ravi (Demo Roads Engineer)', email: 'roads@staff.nammanagara.in' },
    { code: 'SWM', name: 'Meena (Demo Sanitation Officer)', email: 'sanitation@staff.nammanagara.in' },
    { code: 'WATER', name: 'Suresh (Demo Water Engineer)', email: 'water@staff.nammanagara.in' },
    { code: 'ELEC', name: 'Prakash (Demo Electrical Engineer)', email: 'streetlights@staff.nammanagara.in' },
    { code: 'INFRA', name: 'Lakshmi (Demo Infrastructure Officer)', email: 'infra@staff.nammanagara.in' },
  ],
};

// Who is responsible at each stage of the workflow.
export function actionOwner(c, departmentName) {
  if (c.status === 'Submitted' || c.status === 'Under Review') return { role: 'admin', label: 'Administrator', task: c.status === 'Submitted' ? 'Review the complaint' : 'Assign to a department' };
  if (c.status === 'Assigned') return { role: 'department', label: departmentName || 'Department', task: 'Start work on the site' };
  if (c.status === 'In Progress') return { role: 'department', label: departmentName || 'Department', task: 'Fix the issue and upload proof' };
  if (c.status === 'Resolved' && !c.feedback_at) return { role: 'citizen', label: 'Citizen', task: 'Confirm the fix' };
  return { role: null, label: 'Closed', task: c.status === 'Rejected' ? 'Closed without action' : 'Completed' };
}
