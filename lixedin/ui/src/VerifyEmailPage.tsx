import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import AuthShell from './AuthShell';
import { authErrorOf, authVerifyEmail } from './api';

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const started = useRef(false);
  const [state, setState] = useState<'working' | 'done' | 'failed'>(token ? 'working' : 'failed');
  const [error, setError] = useState(token ? '' : 'This link is missing its token.');

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    authVerifyEmail(token)
      .then(() => setState('done'))
      .catch(err => { setError(authErrorOf(err, 'This link is invalid or has expired.').message); setState('failed'); });
  }, [token]);

  return (
    <AuthShell title={state === 'done' ? 'Email confirmed' : 'Confirm your email'} centered>
      {state === 'working' && <Loader2 size={24} className="spin" />}
      {state === 'done' && (
        <>
          <CheckCircle2 size={40} className="auth-success-icon" />
          <p className="auth-footer">Your account is active. You can sign in now.</p>
          <Link to="/sign-in" className="auth-link">Sign in</Link>
        </>
      )}
      {state === 'failed' && (
        <>
          <div className="auth-error">{error}</div>
          <p className="auth-footer">Sign in with your email and we will offer to send a new link.</p>
          <Link to="/sign-in" className="auth-link">Back to sign in</Link>
        </>
      )}
    </AuthShell>
  );
}
