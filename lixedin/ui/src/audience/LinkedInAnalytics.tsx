import { useEffect, useState } from 'react';
import { api } from '../api';

const path = '/api/me/linkedin/analytics';
const labels: Record<string, string> = {
  followers: 'Current followers',
  IMPRESSION: 'Impressions',
  MEMBERS_REACHED: 'Members reached',
  REACTION: 'Reactions',
  COMMENT: 'Comments',
  RESHARE: 'Reposts',
  POST_SAVE: 'Saves',
  POST_SEND: 'Sends',
  LINK_CLICKS: 'Link clicks',
  PREMIUM_CTA_CLICKS: 'Premium button clicks',
  FOLLOWER_GAINED_FROM_CONTENT: 'Follows from posts',
  PROFILE_VIEW_FROM_CONTENT: 'Profile views from posts',
};
const messages: Record<string, string> = {
  expired: 'Your LinkedIn authorization expired. Connect again to refresh these numbers.',
  permissions:
    'LinkedIn declined analytics access. Check the app’s permissions or try a single category below.',
  followers: 'Follower access is missing.',
  posts: 'Post analytics access is missing.',
  denied: 'Authorization cancelled. Your saved data is unchanged.',
  mismatch: 'Choose the LinkedIn account linked to this profile.',
  limit: 'LinkedIn’s request limit was reached. Try refreshing later.',
  failed: 'Some analytics could not be retrieved. Try again later.',
  missing: 'LinkedIn returned no value for some metrics.',
};
type Report = {
  connected: boolean;
  issues: string[];
  metrics?: Record<string, number>;
  checkedAt?: string;
  from?: string;
  through?: string;
};
export default function LinkedInAnalytics() {
  const [report, setReport] = useState<Report>();
  const [notice, setNotice] = useState(new URLSearchParams(location.search).get('linkedin') || '');
  const [busy, setBusy] = useState(true);
  async function load(signal?: AbortSignal, statusOnly = false) {
    setBusy(true);
    try {
      const result = await api.get<{ data: Report }>(path, {
        signal,
        params: statusOnly ? { status: true } : undefined,
      });
      if (!signal?.aborted) setReport(result.data.data);
    } catch {
      if (!signal?.aborted) setNotice('failed');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void load(controller.signal, true);
    });
    return () => controller.abort();
  }, []);
  async function change(mode: string) {
    setBusy(true);
    setNotice('');
    try {
      if (mode === 'disconnect') {
        await api.delete(path);
        setReport({ connected: false, issues: [] });
      } else {
        const result = await api.post<{ data: { url: string } }>(
          path + '/connect',
          { mode },
          { withCredentials: true },
        );
        window.location.assign(result.data.data.url);
      }
    } catch {
      setNotice('failed');
    } finally {
      setBusy(false);
    }
  }
  const issues = new Set(
    [notice, ...(report?.issues ?? [])].filter((key) => Object.prototype.hasOwnProperty.call(messages, key)),
  );
  const metrics = report?.metrics;
  const partial = issues.has('permissions') || issues.has('followers') || issues.has('posts');
  return (
    <section className="aud-card" aria-label="LinkedIn analytics" aria-busy={busy}>
      <div className="aud-controls">
        <h3>LinkedIn analytics</h3>
        {(!report?.connected || partial || issues.has('expired')) && (
          <button className="aud-tab active rounded-xl" disabled={busy} onClick={() => change('all')}>
            {report?.connected ? 'Reconnect' : 'Connect LinkedIn analytics'}
          </button>
        )}
        {(report?.connected || !report) && (
          <button
            disabled={busy}
            className="aud-tab rounded-xl"
            onClick={() => {
              setNotice('');
              void load();
            }}
          >
            {busy ? 'Checking…' : report?.metrics ? 'Refresh LinkedIn' : 'Load LinkedIn metrics'}
          </button>
        )}
        {report?.connected && (
          <button className="aud-tab rounded-xl" disabled={busy} onClick={() => change('disconnect')}>
            Disconnect analytics
          </button>
        )}
      </div>
      {!report?.connected && !busy && (
        <p className="aud-note">
          Read your current follower count and 30 days of post performance directly from LinkedIn. This
          connection cannot publish or edit posts.
        </p>
      )}
      {metrics && Object.keys(metrics).length > 0 && (
        <>
          <p className="aud-note">
            Checked {new Date(report.checkedAt!).toLocaleString()}.{' '}
            {Object.keys(metrics).some((k) => k !== 'followers') && (
              <>
                Post totals cover {report.from} through {report.through} (UTC).
              </>
            )}
          </p>
          <div className="aud-activity" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(132px,1fr))' }}>
            {Object.entries(labels).map(
              ([key, label]) =>
                metrics[key] != null && (
                  <div key={key}>
                    <strong>{metrics[key].toLocaleString()}</strong>
                    <span>{label}</span>
                  </div>
                ),
            )}
          </div>
          <p className="aud-note">
            LinkedIn reports totals. Only identifiable people from your records appear in People.
          </p>
        </>
      )}
      <div role="status">
        {Array.from(issues, (key) => (
          <p className="aud-note" key={key}>
            {messages[key]}
          </p>
        ))}
      </div>
      {partial && (
        <div className="aud-controls">
          <button className="aud-tab rounded-xl" disabled={busy} onClick={() => change('followers')}>
            Followers only
          </button>
          <button className="aud-tab rounded-xl" disabled={busy} onClick={() => change('posts')}>
            Posts only
          </button>
          <a href="https://www.linkedin.com/developers/apps" target="_blank" rel="noreferrer">
            LinkedIn app permissions ↗
          </a>
        </div>
      )}
    </section>
  );
}
