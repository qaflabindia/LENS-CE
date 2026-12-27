import { Shell } from './Shell';
import { Network, Notifications, Messages } from './Workspace';
import PrivacyDashboard from './PrivacyDashboard';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './AuthContext';
import App from './App';
import SignInPage from './SignInPage';
import SignUpPage from './SignUpPage';
import VerifyEmailPage from './VerifyEmailPage';
import ForgotPasswordPage from './ForgotPasswordPage';
import ResetPasswordPage from './ResetPasswordPage';
import LinkedInSignInPage from './LinkedInSignInPage';
import SsoPage from './SsoPage';
import MePage from './MePage';
const AudiencePage = React.lazy(() => import('./AudiencePage'));
const Chakra = React.lazy(() => import('./career/Chakra'));
const Infographic = React.lazy(() => import('./cv/Infographic'));
import './styles.css';
import './exchange.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/sign-in" element={<SignInPage />} />
          <Route path="/sign-up" element={<SignUpPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/sso" element={<SsoPage />} />
          <Route path="/linkedin-signin" element={<LinkedInSignInPage />} />
          <Route element={<Shell />}>
            <Route path="/me/network" element={<Network />} />
            <Route path="/me/messages" element={<Messages />} />
            <Route path="/me/notifications" element={<Notifications />} />
            <Route path="/me" element={<MePage />} />
            <Route
              path="/me/audience"
              element={
                <React.Suspense fallback={<p className="page">Loading audience…</p>}>
                  <AudiencePage />
                </React.Suspense>
              }
            />
            <Route
              path="/me/chakra"
              element={
                <React.Suspense fallback={<p className="page">Loading Career Constellation…</p>}>
                  <Chakra />
                </React.Suspense>
              }
            />
            <Route
              path="/me/cv"
              element={
                <React.Suspense fallback={<p className="page">Loading CV studio…</p>}>
                  <Infographic />
                </React.Suspense>
              }
            />
            <Route
              path="/privacy"
              element={
                <main className="page">
                  <PrivacyDashboard />
                </main>
              }
            />
            <Route path="/:handle?" element={<App />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
