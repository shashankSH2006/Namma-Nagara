import Recover from './pages/Recover.jsx';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useAuth, homeFor } from './context/AppContext.jsx';
import { CitizenShell, AdminShell, DepartmentShell } from './components/Layout.jsx';
import { Spinner } from './components/ui.jsx';
import { pathsFor } from './lib/paths.js';
import Landing from './pages/Landing.jsx';
import { Login, Register, Setup, ChangePassword } from './pages/Auth.jsx';
import TrackPage from './pages/Track.jsx';
import ComplaintsList from './pages/ComplaintsList.jsx';
import ComplaintDetail from './pages/ComplaintDetail.jsx';
import Profile from './pages/Profile.jsx';
import NotFound from './pages/NotFound.jsx';
// Citizen portal
import CitizenDashboard from './pages/citizen/CitizenDashboard.jsx';
import CommunityExtras from './pages/citizen/CommunityExtras.jsx';
import NewComplaint from './pages/citizen/NewComplaint.jsx';
// Admin console
import Participation from './pages/admin/Participation.jsx';
import AdminDashboard from './pages/admin/AdminDashboard.jsx';
import Duplicates from './pages/admin/Duplicates.jsx';
import Departments from './pages/admin/Departments.jsx';
import Users from './pages/admin/Users.jsx';
// Department workspace
import JobBoard from './pages/department/DepartmentDashboard.jsx';

// Map-heavy pages are code-split so the landing page loads fast.
const MapPage = lazy(() => import('./pages/MapPage.jsx'));
const Analytics = lazy(() => import('./pages/admin/Analytics.jsx'));

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** Each portal is locked to its own role. Anyone else is sent to their own portal. */
function RequireRole({ role, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner label="Checking your session…" className="min-h-screen" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (user.must_change_password) return <Navigate to="/change-password" replace />;
  if (user.role !== role) return <Navigate to={homeFor(user)} replace />;
  return children;
}

function GuestOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner className="min-h-screen" />;
  if (user) return <Navigate to={user.must_change_password ? '/change-password' : homeFor(user)} replace />;
  return children;
}

function MustChangeOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner className="min-h-screen" />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.must_change_password) return <Navigate to={homeFor(user)} replace />;
  return children;
}

/** Old shared URLs (/complaints/X, /map, /profile) → the right page in the user's own portal. */
function ToPortal({ to }) {
  const { user, loading } = useAuth();
  const { code } = useParams();
  const location = useLocation();
  if (loading) return <Spinner className="min-h-screen" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  const p = pathsFor(user.role);
  const target = to === 'complaint' ? p.complaint(code) : to === 'map' ? p.map : to === 'profile' ? p.profile : p.list;
  return <Navigate to={target + location.search} replace />;
}

export default function App() {
  return (
    <>
      <ScrollTop />
      <Suspense fallback={<Spinner className="min-h-[50vh]" />}>
        <Routes>
          {/* Public */}
          <Route path="/" element={<Landing />} />
          <Route path="/recover" element={<Recover />} />
          <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
          <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
          <Route path="/setup" element={<GuestOnly><Setup /></GuestOnly>} />
          <Route path="/change-password" element={<MustChangeOnly><ChangePassword /></MustChangeOnly>} />
          <Route path="/track/:code?" element={<TrackPage />} />

          {/* 1. Citizen portal */}
          <Route path="/citizen" element={<RequireRole role="citizen"><CitizenShell /></RequireRole>}>
            <Route index element={<CitizenDashboard />} />
            <Route path="community" element={<CommunityExtras />} />
            <Route path="events" element={<CommunityExtras section="events" />} />
            <Route path="rewards" element={<CommunityExtras section="rewards" />} />
            <Route path="report" element={<NewComplaint />} />
            <Route path="complaints" element={<ComplaintsList />} />
            <Route path="complaints/:code" element={<ComplaintDetail portal="citizen" />} />
            <Route path="track/:code?" element={<TrackPage embedded />} />
            <Route path="map" element={<MapPage />} />
            <Route path="profile" element={<Profile />} />
            <Route path="new" element={<Navigate to="/citizen/report" replace />} />
          </Route>

          {/* 2. Admin console */}
          <Route path="/admin" element={<RequireRole role="admin"><AdminShell /></RequireRole>}>
            <Route index element={<AdminDashboard />} />
            <Route path="participation" element={<Participation />} />
            <Route path="complaints" element={<ComplaintsList />} />
            <Route path="complaints/:code" element={<ComplaintDetail portal="admin" />} />
            <Route path="duplicates" element={<Duplicates />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="map" element={<MapPage />} />
            <Route path="departments" element={<Departments />} />
            <Route path="users" element={<Users />} />
            <Route path="profile" element={<Profile />} />
          </Route>

          {/* 3. Department workspace */}
          <Route path="/department" element={<RequireRole role="department"><DepartmentShell /></RequireRole>}>
            <Route index element={<JobBoard />} />
            <Route path="jobs" element={<ComplaintsList />} />
            <Route path="jobs/:code" element={<ComplaintDetail portal="department" />} />
            <Route path="map" element={<MapPage />} />
            <Route path="profile" element={<Profile />} />
            <Route path="complaints" element={<ToPortal to="list" />} />
          </Route>

          {/* Old shared links keep working */}
          <Route path="/complaints/:code" element={<ToPortal to="complaint" />} />
          <Route path="/map" element={<ToPortal to="map" />} />
          <Route path="/profile" element={<ToPortal to="profile" />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
}
