import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import NotificationToast from './components/NotificationToast';
import { useAuthStore } from './store/authStore';
import type { UserRole } from './store/authStore';
import { rolesFor } from './lib/roleAccess';

const LoginPage = React.lazy(() => import('./pages/LoginPage'));
const RegisterPage = React.lazy(() => import('./pages/RegisterPage'));
const TermsPage = React.lazy(() => import('./pages/TermsPage'));
const VerifyEmailPage = React.lazy(() => import('./pages/VerifyEmailPage'));
const DashboardPage = React.lazy(() => import('./pages/DashboardPage'));
const HomePage = React.lazy(() => import('./pages/HomePage'));
const InsightsPage = React.lazy(() => import('./pages/InsightsPage'));
const AdminPage = React.lazy(() => import('./pages/AdminPage'));
const ReviewQueuePage = React.lazy(() => import('./pages/ReviewQueuePage'));
const RiskPage = React.lazy(() => import('./pages/RiskPage'));
const EngagementRoomPage = React.lazy(() => import('./pages/EngagementRoomPage'));
const TeamsPage = React.lazy(() => import('./pages/TeamsPage'));
const AgentCommandCenter = React.lazy(() => import('./pages/AgentCommandCenter'));
const TaskPage = React.lazy(() => import('./pages/TaskPage'));
const WorkforcePage = React.lazy(() => import('./pages/WorkforcePage'));
const SkillsPage = React.lazy(() => import('./pages/SkillsPage'));
const PolicyHubPage = React.lazy(() => import('./pages/PolicyHubPage'));
const ToolsHubPage = React.lazy(() => import('./pages/ToolsHubPage'));
const WorkspacePage = React.lazy(() => import('./pages/WorkspacePage'));
const ExchangePage = React.lazy(() => import('./pages/ExchangePage'));
const ProfilePage = React.lazy(() => import('./pages/ProfilePage'));
const HelpPage = React.lazy(() => import('./pages/HelpPage'));
const LixedinSsoPage = React.lazy(() => import('./pages/LixedinSsoPage'));
const VerifyPendingPage = React.lazy(() => import('./pages/VerifyPendingPage'));
const ResetPasswordPage = React.lazy(() => import('./pages/ResetPasswordPage'));

// Protective Wrapper for authenticated routes
const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const authHydrated = useAuthHydrated();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const location = useLocation();
  if (!authHydrated) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location }} />;
  return <>{children}</>;
};

// Wrapper to prevent authenticated users from accessing auth pages
const GuestRoute = ({ children }: { children: React.ReactNode }) => {
  const authHydrated = useAuthHydrated();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const location = useLocation();
  if (!authHydrated) return null;
  if (isAuthenticated) {
    const fromParam = new URLSearchParams(location.search).get('from');
    const to = fromParam && fromParam.startsWith('/') && !fromParam.startsWith('//')
      ? fromParam
      : getAuthRedirect(location.state);
    return <Navigate to={to} replace />;
  }
  return <>{children}</>;
};

// Blocks authenticated-but-unverified users from reaching app pages
const VerifiedRoute = ({ children }: { children: React.ReactNode }) => {
  const user = useAuthStore((state) => state.user);
  if (user?.verificationRequired !== false && !user?.emailVerified && !user?.phoneVerified) return <Navigate to="/verify-pending" replace />;
  return <>{children}</>;
};

// Role-Based Wrapper
const RoleRoute = ({ children, allowedRoles }: { children: React.ReactNode, allowedRoles: readonly UserRole[] }) => {
  const user = useAuthStore((state) => state.user);
  if (!user || !allowedRoles.some(role => role.toUpperCase() === user.role.toUpperCase())) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

const useAuthHydrated = () => {
  const [hydrated, setHydrated] = React.useState(() => useAuthStore.persist.hasHydrated());

  React.useEffect(() => {
    if (useAuthStore.persist.hasHydrated()) {
      setHydrated(true);
      return undefined;
    }
    return useAuthStore.persist.onFinishHydration(() => setHydrated(true));
  }, []);

  return hydrated;
};

function getAuthRedirect(state: unknown) {
  if (!state || typeof state !== 'object' || !('from' in state)) return '/';
  const from = (state as { from?: { pathname?: unknown; search?: unknown } }).from;
  if (!from || typeof from.pathname !== 'string' || from.pathname === '/login') return '/';
  const search = typeof from.search === 'string' ? from.search : '';
  return `${from.pathname}${search}`;
}

const App: React.FC = () => {
  const activeOrgId = useAuthStore((state) => state.activeOrgId || state.user?.orgId || null);

  return (
    <Router>
      <NotificationToast />

      <React.Suspense fallback={null}>
      <Routes key={activeOrgId || 'no-active-tenant'}>
        {/* Auth Routes - Only accessible when NOT logged in */}
        <Route path="/login" element={<GuestRoute><LoginPage /></GuestRoute>} />
        <Route path="/register" element={<GuestRoute><RegisterPage /></GuestRoute>} />

        {/* Public static pages */}
        <Route path="/terms" element={<TermsPage onAccept={() => {}} />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Public — email verification landing (server redirects here) */}
        <Route path="/verify-email" element={<VerifyEmailPage />} />

        <Route path="/lixedin-sso" element={<LixedinSsoPage />} />

        {/* Authenticated but unverified — gate page, no VerifiedRoute */}
        <Route path="/verify-pending" element={<ProtectedRoute><VerifyPendingPage /></ProtectedRoute>} />

        {/* Protected Application Routes — require authentication AND verified email */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <HomePage />
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('dashboard')}>
                  <DashboardPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/review-queue"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('auditQueue')}>
                  <ReviewQueuePage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/risk"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('risk')}>
                  <RiskPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/engagement-room"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={['CLIENT']}>
                  <EngagementRoomPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/engagement-room/:id"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={['CLIENT']}>
                  <EngagementRoomPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/insights"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('insights')}>
                  <InsightsPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/teams"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('clusters')}>
                  <TeamsPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('admin')}>
                  <AdminPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/tasks/:taskId"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('workforce')}>
                  <TaskPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/command-center"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('commandCenter')}>
                  <AgentCommandCenter />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/workforce"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('workforce')}>
                  <WorkforcePage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />


        <Route
          path="/skills"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('skills')}>
                  <SkillsPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/policy-hub"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('policies')}>
                  <PolicyHubPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/exchange"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('exchange')}>
                  <ExchangePage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/tools-hub"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('tools')}>
                  <ToolsHubPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/workspace"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('workspace')}>
                  <WorkspacePage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <ProfilePage />
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/help"
          element={
            <ProtectedRoute>
              <VerifiedRoute>
                <RoleRoute allowedRoles={rolesFor('help')}>
                  <HelpPage />
                </RoleRoute>
              </VerifiedRoute>
            </ProtectedRoute>
          }
        />

        {/* Catch all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </React.Suspense>
    </Router>
  );
};

export default App;
