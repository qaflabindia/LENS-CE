import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, LogIn, Loader2, Zap } from 'lucide-react';
import { useAuth } from './AuthContext';
import LinkedInButton from './LinkedInButton';
import { authErrorOf, authResendVerification, getAuthConfig, type AuthConfig } from './api';

export default function SignInPage() {
  const { login, loginWithLens, session } = useAuth();
  const navigate = useNavigate();
  const next = new URLSearchParams(location.search).get('next') || '';
  const destination = /^\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/i.test(next) ? next : '/me';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lensLoading, setLensLoading] = useState(false);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    const refused = new URLSearchParams(window.location.search).get('linkedin_error');
    if (refused) {
      setError(`LinkedIn: ${refused}`);
      window.history.replaceState(null, '', '/sign-in');
    }
  }, []);

  useEffect(() => {
    getAuthConfig().then(setConfig).catch(() => setConfig({ lensLogin: true, emailDelivery: true, linkedinLogin: false }));
  }, []);

  useEffect(() => {
    if (session) navigate(destination, { replace: true });
  }, [session, navigate, destination]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setUnverified(false);
    setResent(false);
    setLoading(true);
    try {
      await login(email, password);
      navigate(destination, { replace: true });
    } catch (err) {
      const failure = authErrorOf(err, 'Invalid email or password.');
      setError(failure.message);
      setUnverified(failure.code === 'EMAIL_NOT_VERIFIED');
    } finally {
      setLoading(false);
    }
  };

  const handleLensLogin = async () => {
    setError(null);
    setLensLoading(true);
    try {
      await loginWithLens();
      navigate(destination, { replace: true });
    } catch (err) {
      setError(authErrorOf(err, 'LENS login failed.').message);
    } finally {
      setLensLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Link to="/" className="auth-brand">
          <span className="brand-mark"><ShieldCheck size={24} /></span>
          <span>LixedIn Exchange</span>
        </Link>
        <h2 className="auth-title">Sign in</h2>

        {config?.linkedinLogin && <LinkedInButton destination={destination} disabled={loading} />}
        {config?.lensLogin && (
          <>
            <button
              type="button"
              className="lens-sso-btn"
              onClick={handleLensLogin}
              disabled={lensLoading || loading}
            >
              {lensLoading ? <Loader2 size={16} className="spin" /> : <Zap size={16} />}
              Login with LENS
            </button>

          </>
        )}
        {(config?.lensLogin || config?.linkedinLogin) && <div className="auth-divider"><span>or continue with email</span></div>}

        <form onSubmit={submit} className="auth-form">
          <label className="auth-label">
            Email
            <input
              className="auth-input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
              autoComplete="email"
            />
          </label>
          <label className="auth-label">
            Password
            <input
              className="auth-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </label>
          {error && <div className="auth-error">{error}</div>}
          {unverified && (
            resent
              ? <div className="auth-footer">A new link is on its way to {email}.</div>
              : <button type="button" className="auth-link" onClick={() => authResendVerification(email).then(() => setResent(true))}>Send the confirmation link again</button>
          )}
          <button type="submit" className="auth-submit" disabled={loading || lensLoading}>
            {loading ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />}
            Sign in
          </button>
        </form>
        <p className="auth-footer">
          <Link to="/forgot-password" className="auth-link">Forgot your password?</Link>
        </p>
        <p className="auth-footer">
          No account?{' '}
          <Link to="/sign-up" className="auth-link">Create one</Link>
        </p>
      </div>
    </div>
  );
}
