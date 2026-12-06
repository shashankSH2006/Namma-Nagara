// Each role has its own app ("portal") with its own URL space. These helpers build role-correct links.
import { useAuth } from '../context/AppContext.jsx';

export const portalOf = (role) => (role === 'admin' ? 'admin' : role === 'department' ? 'department' : 'citizen');
export const PORTAL_HOME = { citizen: '/citizen', admin: '/admin', department: '/department' };

export function pathsFor(role) {
  const p = portalOf(role);
  const base = PORTAL_HOME[p];
  return {
    portal: p,
    home: base,
    list: p === 'department' ? '/department/jobs' : `${base}/complaints`,
    complaint: (code) => (p === 'department' ? `/department/jobs/${code}` : `${base}/complaints/${code}`),
    map: `${base}/map`,
    profile: `${base}/profile`,
    track: (code) => (p === 'citizen' ? `/citizen/track${code ? `/${code}` : ''}` : `/track${code ? `/${code}` : ''}`),
  };
}

export function usePaths() {
  const { user } = useAuth();
  return pathsFor(user?.role);
}
