import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Loader2, Mail } from 'lucide-react';
import AuthShell from './AuthShell';
import { authErrorOf, authForgotPassword } from './api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await authForgotPassword(email);
      setDone(true);
    } catch (err) {
      setError(authErrorOf(err, 'Could not send the email. Please try again.').message);
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    return (
      <AuthShell title="Check your email" centered>
        <CheckCircle2 size={40} className="auth-success-icon" />
        <p className="auth-footer">If an account exists for <strong>{email}</strong>, a reset link is on its way. It works for one hour.</p>
        <Link to="/sign-in" className="auth-link">Back to sign in</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Reset your password">
      <form onSubmit={submit} className="auth-form">
        <label className="auth-label">
          Email
          <input className="auth-input" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoFocus autoComplete="email" />
        </label>
        {error && <div className="auth-error">{error}</div>}
        <button type="submit" className="auth-submit" disabled={loading}>
          {loading ? <Loader2 size={16} className="spin" /> : <Mail size={16} />}
          Send reset link
        </button>
      </form>
      <p className="auth-footer"><Link to="/sign-in" className="auth-link">Back to sign in</Link></p>
    </AuthShell>
  );
}
