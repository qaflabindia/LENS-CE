import HumanProfileDetail from './HumanProfileDetail';
import PersonaPassportDetail from './PersonaPassportDetail';
import { Directory, Portrait } from './Directory';
import { Activity, PublicClaims } from './Workspace';
import { api } from './api';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from './AuthContext';
import {
  Award,
  BadgeCheck,
  Building2,
  ChevronRight,
  FolderKanban,
  LogIn,
  MapPin,
  Layers,
  Loader2,
  ShieldCheck,
  UserPlus,
  UserCheck,
  UserMinus,
  Users,
  Clock,
} from 'lucide-react';
import {
  getProfile,
  checkRelationship,
  followProfile,
  connectProfile,
  removeRelationship,
  type LixedinProfile,
  type RelationshipState,
} from './api';

export default function App() {
  const { handle = '' } = useParams();
  const navigate = useNavigate();
  const { session } = useAuth();
  // Selected Profile State
  const [profile, setProfile] = useState<LixedinProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Relationship state with the viewed profile
  const [relState, setRelState] = useState<RelationshipState | null>(null);
  const [relLoading, setRelLoading] = useState(false);

  // Load Selected Profile Details
  useEffect(() => {
    if (!handle) {
      setProfileLoading(false);
      setProfile(null);
      setProfileError(null);
      return;
    }
    let cancelled = false;
    setProfile(null);
    setProfileLoading(true);
    setProfileError(null);
    getProfile(handle)
      .then((nextProfile) => {
        if (cancelled) return;
        setProfile(nextProfile);
      })
      .catch((err) => {
        if (cancelled) return;
        setProfile(null);
        setProfileError('Profile not found.');
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [handle, session]);

  // Load relationship state when session + handle change
  useEffect(() => {
    if (!session || !handle || handle === session.profile.handle) {
      setRelState(null);
      return;
    }
    let cancelled = false;
    setRelState(null);
    setRelLoading(true);
    checkRelationship(handle)
      .then((state) => {
        if (!cancelled) setRelState(state);
      })
      .catch(() => {
        if (!cancelled) setRelState(null);
      })
      .finally(() => {
        if (!cancelled) setRelLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session, handle]);

  if (!handle) return <Directory />;
  return (
    <main className="page">
      <Link className="back-link" to="/">
        ← Directory
      </Link>
      <div className="dashboard-grid">
        <section className="profile-container">
          {profileLoading && (
            <div className="loading-container" style={{ minHeight: '300px' }}>
              <Loader2 className="spin" size={24} /> Loading credentials
            </div>
          )}

          {profileError && <div className="error-container">{profileError}</div>}

          {!profileLoading && !profileError && profile && (
            <>
              {/* Hero Header */}
              <div className="profile-hero">
                <div className="cover">
                  {profile.header.bannerUrl && <img src={profile.header.bannerUrl} alt="" />}
                </div>
                <div className="profile-heading">
                  <Portrait profile={profile} />
                  <div className="profile-title-area">
                    <h1>
                      {profile.header.displayName}
                      {profile.header.verificationStatus !== 'SELF_DECLARED' && (
                        <BadgeCheck size={20} className="text-cyan-400" />
                      )}
                      <span className="verify-badge">
                        {profile.header.verificationStatus.replace(/_/g, ' ')}
                      </span>
                    </h1>
                    <p>
                      @{profile.handle} · {profile.subjectType}
                    </p>
                  </div>
                </div>
                {profile.header.headline && <div className="profile-headline">{profile.header.headline}</div>}
                <div className="profile-meta-row">
                  {profile.header.location && (
                    <span className="profile-meta-chip">
                      <MapPin size={12} />
                      {profile.header.location}
                    </span>
                  )}
                  {profile.header.currentOrganization && (
                    <span className="profile-meta-chip">
                      <Building2 size={12} />
                      {profile.header.currentOrganization}
                    </span>
                  )}
                  {profile.network && (
                    <span className="profile-meta-chip network">
                      <Layers size={12} />
                      {profile.network.label}
                      {profile.network.mutualCount > 0 && ` · ${profile.network.mutualCount} mutual`}
                    </span>
                  )}
                </div>
                <ProfileActions
                  key={handle}
                  handle={handle}
                  session={session}
                  relState={relState}
                  relLoading={relLoading}
                  onRelChange={setRelState}
                />
              </div>

              {['HUMAN', 'PERSONA'].includes(profile.subjectType) && (
                <Activity key={handle} handle={handle} persona={profile.subjectType === 'PERSONA'} />
              )}
              {/* Content Sections */}
              {profile.subjectType === 'PERSONA' ? (
                <PersonaPassportDetail profile={profile} />
              ) : (
                <HumanProfileDetail profile={profile} />
              )}

              {/* Owned Resources Section */}
              {profile.ownedResources.length > 0 && (
                <div className="section-card">
                  <h3>
                    <FolderKanban size={18} /> Owned Resources
                  </h3>
                  <div className="resource-grid">
                    {profile.ownedResources.map((res) => (
                      <div key={res.id} className="resource-card">
                        <div className="resource-name">{res.displayName}</div>
                        <div className="resource-desc">{res.summary || res.type}</div>
                        <a
                          href="#"
                          className="resource-link"
                          onClick={(e) => {
                            e.preventDefault();
                            navigate(`/${res.handle}`);
                          }}
                        >
                          View resource <ChevronRight size={10} />
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Column 3: Trust & Network Sidebar */}
        <aside className="trust-panel">
          {profile && (
            <>
              {/* Network Layer Badge */}
              <div className="panel-card">
                <h4>
                  <Layers size={14} /> Network Context
                </h4>
                <div className="network-badge">
                  <Layers size={18} className="text-cyan-400" />
                  <div>
                    <div className="network-badge-label">{profile.network?.label || '3rd Layer'}</div>
                    <div className="network-badge-reason">{profile.network?.reason || 'Open Exchange'}</div>
                  </div>
                </div>
                {profile.network?.mutualCount != null && profile.network.mutualCount > 0 && (
                  <div className="network-mutual">
                    <Users size={12} />
                    {profile.network.mutualCount} mutual connection
                    {profile.network.mutualCount !== 1 ? 's' : ''}
                  </div>
                )}
                {profile.network?.tenantBridge && (
                  <div className="network-tenant-bridge">
                    <ShieldCheck size={12} />
                    Same LENS tenant
                  </div>
                )}
                {profile.network?.allowedActions && profile.network.allowedActions.length > 0 && (
                  <div className="allowed-actions">
                    {profile.network.allowedActions.map((action) => (
                      <span key={action} className="action-chip">
                        {action.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <details className="panel-card entry">
                <summary>Profile record</summary>
                <a href={'/api/public/profiles/' + profile.handle} target="_blank" rel="noreferrer">
                  Open public record ↗
                </a>
                <small>
                  {profile.version?.issuedAt && new Date(profile.version.issuedAt).toLocaleString()}
                </small>
                {profile.version?.packageId && <p>Package {profile.version.packageId}</p>}
                {profile.version?.sourceTenantDid && <p>Source {profile.version.sourceTenantDid}</p>}
              </details>
              <PublicClaims handle={handle} />
              {/* Trust Badges */}
              <div className="panel-card">
                <h4>
                  <ShieldCheck size={14} /> Trust Attestations
                </h4>
                {profile.trust.badges.map((badge) => (
                  <div key={badge.id} className="trust-badge-item">
                    <BadgeCheck size={14} />
                    <div>
                      <div>{badge.type.replace(/_/g, ' ')}</div>
                      <div className="text-[10px] text-teal-300 font-medium">Issued by {badge.issuer}</div>
                    </div>
                  </div>
                ))}
                {profile.trust.badges.length === 0 && (
                  <div className="text-slate-500 text-xs">No trust attestations recorded.</div>
                )}
              </div>

              {/* Verification Anchors */}
              <div className="panel-card">
                <h4>
                  <Award size={14} /> Verification Anchors
                </h4>
                <div className="anchor-list">
                  {profile.trust.anchors.map((anchor) => (
                    <div key={anchor.id} className="anchor-item">
                      <div className="anchor-hash" title={anchor.dltHash}>
                        <a
                          href={'/api/public/proofs/' + encodeURIComponent(anchor.dltHash)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {anchor.dltHash.slice(0, 16)}… ↗
                        </a>
                      </div>
                      <div className="anchor-meta">
                        <span>{anchor.chainId || 'Fabric'}</span>
                        <span>{new Date(anchor.anchoredAt).toLocaleDateString()}</span>
                      </div>
                    </div>
                  ))}
                  {profile.trust.anchors.length === 0 && (
                    <div className="text-slate-500 text-xs">No cryptographic anchors.</div>
                  )}
                </div>
              </div>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}

// ── Profile action buttons (Follow / Connect) ────────────────────────────
function ProfileActions({
  handle,
  session,
  relState,
  relLoading,
  onRelChange,
}: {
  handle: string;
  session: { profile: { handle: string } } | null;
  relState: RelationshipState | null;
  relLoading: boolean;
  onRelChange: (s: RelationshipState) => void;
}) {
  const navigate = useNavigate();
  const [acting, setActing] = useState<'follow' | 'connect' | null>(null);

  const [error, setError] = useState('');
  if (!session) {
    return (
      <div className="profile-actions-row">
        <a
          href={`/sign-in?next=/${handle}`}
          className={'btn-hero-primary'}
          style={{
            textDecoration: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
          }}
        >
          <UserPlus size={15} />
          Connect
        </a>
        <a
          href={`/sign-in?next=/${handle}`}
          className={'btn-hero-secondary'}
          style={{
            textDecoration: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
          }}
        >
          <LogIn size={15} />
          Sign in
        </a>
      </div>
    );
  }

  if (handle === session.profile.handle) {
    return (
      <div className="profile-actions-row">
        <button className={'btn-hero-primary'} onClick={() => navigate('/me')} style={{ cursor: 'pointer' }}>
          <UserCheck size={15} />
          Edit profile
        </button>
      </div>
    );
  }

  if (relState?.block)
    return (
      <div className="profile-actions-row">
        <Link to="/me/network?sent=1">Manage blocked profiles</Link>
      </div>
    );
  const isFollowing = relState?.follow?.status === 'ACTIVE';
  const connectStatus = relState?.connect?.status ?? null;

  const handleFollow = async () => {
    setError('');
    setActing('follow');
    try {
      if (isFollowing && relState?.follow?.id) {
        await removeRelationship(relState.follow.id);
        onRelChange({ ...relState!, follow: null });
      } else {
        const rel = await followProfile(handle);
        onRelChange({ ...(relState ?? { follow: null, connect: null }), follow: rel });
      }
    } catch {
      setError('Could not update this relationship.');
    } finally {
      setActing(null);
    }
  };

  const handleConnect = async () => {
    if (connectStatus) return;
    setError('');
    setActing('connect');
    try {
      const rel = await connectProfile(handle);
      onRelChange({ ...(relState ?? { follow: null, connect: null }), connect: rel });
    } catch {
      setError('Could not update this relationship.');
    } finally {
      setActing(null);
    }
  };

  const connectLabel =
    connectStatus === 'ACTIVE' ? 'Connected' : connectStatus === 'PENDING' ? 'Pending' : 'Connect';
  const ConnectIcon = connectStatus === 'ACTIVE' ? UserCheck : connectStatus === 'PENDING' ? Clock : UserPlus;

  return (
    <div className="profile-actions-row">
      <button
        className={'btn-hero-primary'}
        onClick={handleFollow}
        disabled={relLoading || acting !== null}
        style={{ cursor: 'pointer' }}
      >
        {acting === 'follow' ? (
          <Loader2 size={15} className="spin" />
        ) : isFollowing ? (
          <UserMinus size={15} />
        ) : (
          <UserPlus size={15} />
        )}
        {isFollowing ? 'Unfollow' : 'Follow'}
      </button>
      <button
        className={'btn-hero-secondary'}
        onClick={handleConnect}
        disabled={relLoading || acting !== null || connectStatus !== null}
        style={{ cursor: connectStatus ? 'default' : 'pointer' }}
      >
        {acting === 'connect' ? <Loader2 size={15} className="spin" /> : <ConnectIcon size={15} />}
        {connectLabel}
      </button>
      {connectStatus === 'ACTIVE' && (
        <Link className="btn-hero-secondary" to={`/me/messages?to=${handle}`}>
          Message
        </Link>
      )}
      {connectStatus === 'PENDING' && <Link to="/me/network">View requests</Link>}
      <button
        className="btn-hero-secondary"
        onClick={async () => {
          try {
            if (relState?.subscription) await removeRelationship(relState.subscription.id);
            else await api.post('/api/me/relationships/subscribe', { targetHandle: handle });
            onRelChange(await checkRelationship(handle));
          } catch {
            setError('Could not subscribe.');
          }
        }}
      >
        {relState?.subscription ? 'Unsubscribe' : 'Subscribe'}
      </button>
      <button
        className="btn-hero-secondary"
        onClick={async () => {
          if (!confirm('Block @' + handle + ' and end your connections and follows?')) return;
          try {
            await api.post('/api/me/relationships/block', { targetHandle: handle });
            navigate('/me/network?sent=1');
          } catch {
            setError('Could not block this profile.');
          }
        }}
      >
        Block
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

// Sub-Component: Human Profile Sections Rendering
