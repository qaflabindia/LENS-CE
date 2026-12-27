import { Portrait } from './Directory';
import { Studio } from './Studio';
import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  ExternalLink,
  Edit3,
  Check,
  X,
  Loader2,
  BadgeCheck,
  Award,
  Layers,
  Users,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { authErrorOf, getProfile, updateMyProfile, type LixedinProfile } from './api';

export default function MePage() {
  const { session } = useAuth();
  const navigate = useNavigate();

  const [profile, setProfile] = useState<LixedinProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editFields, setEditFields] = useState({ displayName: '', headline: '', location: '', summary: '' });

  useEffect(() => {
    if (!session) {
      navigate('/sign-in', { replace: true });
      return;
    }
    getProfile(session.profile.handle)
      .then(setProfile)
      .catch(() => setError('Could not load your profile. Try refreshing.'))
      .finally(() => setLoading(false));
  }, [session, navigate]);

  const startEdit = () => {
    if (!profile) return;
    setEditFields({
      displayName: profile.header.displayName,
      headline: profile.header.headline ?? '',
      location: profile.header.location ?? '',
      summary: profile.header.summary ?? '',
    });
    setSaveError(null);
    setEditing(true);
  };

  const saveEdit = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await updateMyProfile(editFields);
      setProfile((p) => (p ? { ...p, header: { ...p.header, ...editFields } } : p));
      setEditing(false);
    } catch (err) {
      setSaveError(authErrorOf(err, 'Save failed. Try again.').message);
    } finally {
      setSaving(false);
    }
  };

  if (!session) return null;
  return (
    <div>
      <main className="page me-page">
        {loading && (
          <div className="loading-container">
            <Loader2 className="spin" size={24} /> Loading your profile
          </div>
        )}
        {error && <div className="error-container">{error}</div>}

        {!loading && profile && (
          <div className="me-layout">
            {/* Hero */}
            <div className="profile-hero">
              <div className="cover" />
              <div className="profile-heading">
                <Portrait profile={profile} />
                <div className="profile-title-area">
                  {editing ? (
                    <input
                      className="me-edit-input"
                      value={editFields.displayName}
                      onChange={(e) => setEditFields((f) => ({ ...f, displayName: e.target.value }))}
                      placeholder="Display name"
                    />
                  ) : (
                    <h1>
                      {profile.header.displayName}
                      {profile.header.verificationStatus !== 'SELF_DECLARED' && (
                        <BadgeCheck size={20} className="text-cyan-400" />
                      )}
                    </h1>
                  )}
                  <p>
                    @{profile.handle} · {session.profile.type}
                  </p>
                </div>
              </div>

              {editing ? (
                <input
                  className="me-edit-input"
                  value={editFields.headline}
                  onChange={(e) => setEditFields((f) => ({ ...f, headline: e.target.value }))}
                  placeholder="Headline (e.g. Senior Engineer at Acme)"
                  style={{ margin: '8px 26px 0' }}
                />
              ) : (
                <div className="profile-headline">
                  {profile.header.headline || (
                    <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      No headline — click Edit to add one
                    </span>
                  )}
                </div>
              )}

              {editing && (
                <input
                  className="me-edit-input"
                  value={editFields.location}
                  onChange={(e) => setEditFields((f) => ({ ...f, location: e.target.value }))}
                  placeholder="Location (e.g. Mumbai, India)"
                  style={{ margin: '8px 26px 0' }}
                />
              )}

              {editing && (
                <textarea
                  aria-label="About"
                  className="me-edit-input"
                  rows={6}
                  maxLength={2600}
                  value={editFields.summary}
                  placeholder="About"
                  onChange={(e) => setEditFields({ ...editFields, summary: e.target.value })}
                />
              )}
              {saveError && (
                <div className="auth-error" style={{ margin: '8px 26px 0' }}>
                  {saveError}
                </div>
              )}

              <div className="profile-actions-row">
                {editing ? (
                  <>
                    <button
                      className="btn-hero-primary"
                      onClick={saveEdit}
                      disabled={saving}
                      style={{ cursor: 'pointer' }}
                    >
                      {saving ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                      Save changes
                    </button>
                    <button
                      className="btn-hero-secondary"
                      onClick={() => setEditing(false)}
                      style={{ cursor: 'pointer' }}
                    >
                      <X size={14} />
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button className="btn-hero-primary" onClick={startEdit} style={{ cursor: 'pointer' }}>
                      <Edit3 size={14} />
                      Edit profile
                    </button>
                    <Link
                      to={`/${profile.handle}`}
                      className="btn-hero-secondary"
                      style={{
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <ExternalLink size={14} />
                      View public profile
                    </Link>
                    <Link
                      to="/me/audience"
                      className="btn-hero-secondary"
                      style={{
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <Users size={14} />
                      Know your audience
                    </Link>
                    <Link className="btn-hero-secondary" to="/me/chakra">Career Constellation</Link>
                    <Link className="btn-hero-secondary" to="/me/cv">Infographic CV</Link>
                  </>
                )}
              </div>
            </div>

            <Studio />
            {/* Account summary */}
            <div className="section-card">
              <h3>
                <ShieldCheck size={16} /> Account overview
              </h3>
              <div className="spec-row-grid">
                <div className="spec-row">
                  <span className="spec-label">Handle</span>
                  <span className="spec-value">@{profile.handle}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-label">Type</span>
                  <span className="spec-value">{session.profile.type}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-label">Verification</span>
                  <span className="spec-value">{profile.header.verificationStatus.replace(/_/g, ' ')}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-label">Trust badges</span>
                  <span className="spec-value">{profile.trust.badges.length}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-label">DLT anchors</span>
                  <span className="spec-value">{profile.trust.anchors.length}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-label">Network layer</span>
                  <span className="spec-value">{profile.network?.label ?? 'Not connected'}</span>
                </div>
              </div>
            </div>

            {/* Trust badges */}
            {profile.trust.badges.length > 0 && (
              <div className="section-card">
                <h3>
                  <Award size={16} /> Trust attestations
                </h3>
                <div className="section-list">
                  {profile.trust.badges.map((badge) => (
                    <div key={badge.id} className="trust-badge-item">
                      <BadgeCheck size={14} />
                      <div>
                        <div>{badge.type.replace(/_/g, ' ')}</div>
                        <div className="text-[10px] text-teal-300 font-medium">
                          Issued by {badge.issuer}
                          {badge.issuedAt && ` · ${new Date(badge.issuedAt).toLocaleDateString()}`}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Affiliations */}
            {profile.affiliations.length > 0 && (
              <div className="section-card">
                <h3>
                  <Layers size={16} /> Affiliations
                </h3>
                <div className="section-list">
                  {profile.affiliations.map((aff) => (
                    <div key={aff.id} className="affiliation-item">
                      <div className="item-title">{aff.tenantName}</div>
                      {aff.role && <div className="item-subtitle">{aff.role}</div>}
                      <div className="item-date">
                        <span className={`status-pill ${aff.status === 'ACTIVE' ? 'active' : 'historical'}`}>
                          {aff.status}
                        </span>
                        {aff.issuedAt && ` · Since ${new Date(aff.issuedAt).getFullYear()}`}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
