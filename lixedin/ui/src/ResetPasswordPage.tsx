import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import AuthShell from './AuthShell';
import { authErrorOf, authResetPassword } from './api';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : 'This link is missing its token.');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (password !== again) { setError('The two passwords do not match.'); return; }
    setError(null);
    setLoading(true);
    try {
      await authResetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(authErrorOf(err, 'This link is invalid or has expired.').message);
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    return (
      <AuthShell title="Password changed" centered>
        <CheckCircle2 size={40} className="auth-success-icon" />
        <p className="auth-footer">Your password is updated. Sign in with the new one.</p>
        <Link to="/sign-in" className="auth-link">Sign in</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password">
      <form onSubmit={submit} className="auth-form">
        <label className="auth-label">
          New password
          <input className="auth-input" type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} placeholder="At least 8 characters" autoFocus autoComplete="new-password" />
        </label>
        <label className="auth-label">
          Repeat it
          <input className="auth-input" type="password" value={again} onChange={e => setAgain(e.target.value)} required minLength={8} autoComplete="new-password" />
        </label>
        {error && <div className="auth-error">{error}</div>}
        <button type="submit" className="auth-submit" disabled={loading || !token}>
          {loading ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
          Change password
        </button>
      </form>
      <p className="auth-footer"><Link to="/forgot-password" className="auth-link">Send me a new link</Link></p>
    </AuthShell>
  );
}
