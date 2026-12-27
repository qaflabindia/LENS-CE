import LinkedInProfileSetup from './LinkedInProfileSetup';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import AuthShell from './AuthShell';
import { useAuth } from './AuthContext';
import { authErrorOf, exchangeLinkedInSignIn, type LinkedInDraft } from './api';

export default function LinkedInSignInPage() {
  const navigate = useNavigate();
  const { acceptLinkedInSession } = useAuth();
  const [draft, setDraft] = useState<LinkedInDraft | null>(null);
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('code');
    window.history.replaceState(null, '', '/linkedin-signin');
    if (!code) {
      setError('The LinkedIn sign-in code was missing.');
      return;
    }
    const next = sessionStorage.getItem('linkedin-next') ?? '';
    sessionStorage.removeItem('linkedin-next');
    exchangeLinkedInSignIn(code)
      .then((result) => {
        if ('registration' in result) {
          setDraft(result);
          return;
        }
        acceptLinkedInSession(result);
        navigate(/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/i.test(next) ? next : '/me', { replace: true });
      })
      .catch((err) => setError(authErrorOf(err, 'LinkedIn sign-in failed. Please try again.').message));
  }, [acceptLinkedInSession, navigate]);

  if (draft) return <LinkedInProfileSetup draft={draft} />;

  return (
    <AuthShell title={error ? 'Sign-in failed' : 'Signing you in with LinkedIn'} centered>
      {error ? (
        <>
          <div className="auth-error">{error}</div>
          <Link to="/sign-in" className="auth-link">
            Back to sign in
          </Link>
        </>
      ) : (
        <Loader2 size={24} className="spin" />
      )}
    </AuthShell>
  );
}
