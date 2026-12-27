import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from './AuthContext';

export default function SsoPage() {
  const navigate = useNavigate();
  const { completeLensSso, session } = useAuth();
  const handledRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;

    const searchParams = new URLSearchParams(window.location.search);
    const next = safeNextPath(searchParams.get('next'));

    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const token = hashParams.get('token') ?? searchParams.get('token');
    window.history.replaceState(null, '', '/sso');

    if (!token) {
      if (session) {
        navigate(next, { replace: true });
        return;
      }
      setError('LENS sign-in token was missing.');
      return;
    }

    completeLensSso(token)
      .then(() => navigate(next, { replace: true }))
      .catch(() => setError('LENS sign-in failed. Please try again.'));
  }, [completeLensSso, navigate, session]);

  return (
    <div className="auth-page">
      <div className="auth-card auth-card-center">
        <Link to="/" className="auth-brand">
          <span className="brand-mark"><ShieldCheck size={24} /></span>
          <span>LixedIn Exchange</span>
        </Link>
        {error ? (
          <>
            <div className="auth-error">{error}</div>
            <Link to="/sign-in" className="auth-link">Back to sign in</Link>
          </>
        ) : (
          <>
            <Loader2 size={24} className="spin" />
            <h2 className="auth-title">Completing LENS sign in</h2>
          </>
        )}
      </div>
    </div>
  );
}

function safeNextPath(rawNext: string | null) {
  if (!rawNext || !rawNext.startsWith('/') || rawNext.startsWith('//')) return '/';
  return rawNext;
}
