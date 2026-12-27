import LinkedInButton from './LinkedInButton';
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, UserPlus, Loader2, CheckCircle2 } from 'lucide-react';
import { getAuthConfig, authErrorOf, authRegister, authResendVerification, type RegisterResult } from './api';

export default function SignUpPage() {
  const [linkedin, setLinkedin] = useState(false);
  useEffect(() => {
    getAuthConfig().then(config => setLinkedin(config.linkedinLogin)).catch(() => setLinkedin(false));
  }, []);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<RegisterResult | null>(null);
  const [resent, setResent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      setDone(await authRegister(displayName, email, password));
    } catch (err) {
      setError(authErrorOf(err, 'Registration failed. Please try again.').message);
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    return (
      <div className="auth-page">
        <div className="auth-card auth-card-center">
          <CheckCircle2 size={40} className="auth-success-icon" />
          {done.verified ? (
            <>
              <h2 className="auth-title">Account created</h2>
              <p className="auth-footer">This server does not send email, so your account is already active.</p>
            </>
          ) : (
            <>
              <h2 className="auth-title">{done.verifyEmailSent ? 'Check your email' : 'Almost there'}</h2>
              <p className="auth-footer">
                {done.verifyEmailSent
                  ? <>A confirmation link has been sent to <strong>{email}</strong>.<br />Open it to activate your account.</>
                  : <>We could not send the confirmation email to <strong>{email}</strong>.</>}
              </p>
              {resent
                ? <p className="auth-footer">A new link is on its way.</p>
                : <button type="button" className="auth-link" onClick={() => authResendVerification(email).then(() => setResent(true))}>
                    {done.verifyEmailSent ? 'Send it again' : 'Try sending it again'}
                  </button>}
            </>
          )}
          <p className="auth-footer" style={{ marginTop: '12px' }}>
            <Link to="/sign-in" className="auth-link">Back to sign in</Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Link to="/" className="auth-brand">
          <span className="brand-mark"><ShieldCheck size={24} /></span>
          <span>LixedIn Exchange</span>
        </Link>
        <h2 className="auth-title">Create account</h2>
        {linkedin && <>
          <LinkedInButton label="Sign up with LinkedIn" disabled={loading} />
          <div className="auth-divider"><span>or sign up with email</span></div>
        </>}
        <form onSubmit={submit} className="auth-form">
          <label className="auth-label">
            Full name
            <input
              className="auth-input"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              minLength={2}
              autoComplete="name"
            />
          </label>
          <label className="auth-label">
            Email
            <input
              className="auth-input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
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
              minLength={8}
              placeholder="At least 8 characters"
              autoComplete="new-password"
            />
          </label>
          {error && <div className="auth-error">{error}</div>}
          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}
            Create account
          </button>
        </form>
        <p className="auth-footer">
          Already have an account?{' '}
          <Link to="/sign-in" className="auth-link">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
