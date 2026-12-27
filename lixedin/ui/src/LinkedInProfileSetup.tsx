import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, UserPlus } from 'lucide-react';
import AuthShell from './AuthShell';
import { useAuth } from './AuthContext';
import { authErrorOf, registerLinkedIn, type LinkedInDraft } from './api';

export default function LinkedInProfileSetup({ draft }: { draft: LinkedInDraft }) {
  const navigate = useNavigate();
  const { acceptLinkedInSession } = useAuth();
  const [displayName, setName] = useState(draft.displayName);
  const [handle, setHandle] = useState(
    draft.displayName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32),
  );
  const [headline, setHeadline] = useState('');
  const [location, setLocation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await registerLinkedIn({
        registration: draft.registration,
        displayName,
        handle,
        headline,
        location,
      });
      acceptLinkedInSession(result);
      navigate('/me', { replace: true });
    } catch (err) {
      setError(authErrorOf(err, 'Could not create your profile. Start again with LinkedIn.').message);
      setSaving(false);
    }
  }
  return (
    <AuthShell title="Create your profile">
      <p className="auth-footer">
        Signed in with LinkedIn. Review the details that will appear on your public LixedIn profile.
      </p>
      <form className="auth-form" onSubmit={create}>
        <label className="auth-label">
          Display name
          <input
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
            className="auth-input"
            value={displayName}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="auth-label">
          Profile address
          <input
            required
            pattern="[a-z0-9][a-z0-9\-]{2,31}"
            title="Use 3–32 lowercase letters, numbers or hyphens. Start with a letter or number."
            maxLength={32}
            className="auth-input"
            value={handle}
            onChange={(e) => setHandle(e.target.value.toLowerCase())}
          />
          <small>/{handle} · A number will be added if taken.</small>
        </label>
        <label className="auth-label">
          Headline (optional)
          <input
            className="auth-input"
            maxLength={220}
            value={headline}
            placeholder="Role, company or area of expertise"
            onChange={(e) => setHeadline(e.target.value)}
          />
        </label>
        <label className="auth-label">
          Location (optional)
          <input
            className="auth-input"
            maxLength={100}
            value={location}
            placeholder="City, country"
            onChange={(e) => setLocation(e.target.value)}
          />
        </label>
        {error && (
          <div role="alert" className="auth-error">
            {error}{' '}
            <Link className="auth-link" to="/sign-up">
              Start again
            </Link>
          </div>
        )}
        <button className="auth-submit rounded-xl" disabled={saving || displayName.trim().length < 2}>
          {saving ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}Create public profile
        </button>
      </form>
      {!saving && (
        <Link className="auth-link" to="/sign-up">
          Cancel setup
        </Link>
      )}
    </AuthShell>
  );
}
