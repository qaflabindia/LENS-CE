import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type AudienceReport } from '../api';
import { BarList, Gauge, Stat } from './widgets';

const count = (n: number | null) => (n === null ? '—' : n.toLocaleString());

export function Overview({ r, showPeople }: { r: AudienceReport; showPeople: (company: string) => void }) {
  const c = r.coverage;
  const s = r.stats;
  const [ranked, setRanked] = useState(r.employers);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  const more = async () => {
    if (ranked.length === r.employerCount) {
      setRanked(r.employers);
      return;
    }
    setBusy(true);
    setError(false);
    const controller = new AbortController();
    request.current = controller;
    try {
      const { data } = await api.get<{ data: AudienceReport['employers'] }>('/api/me/audience/employers', {
        params: { revision: r.revision, offset: ranked.length },
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setRanked((old) => [...old, ...data.data]);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return (
    <>
      <div className="aud-key">
        <button className="aud-stat" onClick={() => showPeople('')}>
          <span className="aud-stat-label">People ↗</span>
          <strong>{count(r.peopleCount)}</strong>
          <small>Across all sources</small>
        </button>
        <Stat
          label="Employers"
          value={count(r.employerCount)}
          note={count(c.employers) + ' profiles with a company'}
        />
      </div>
      <p className="aud-note">
        A person can be both an inviter and a connection. Each person is listed once when the records share a
        LinkedIn profile ID.{' '}
        {r.network?.unidentified
          ? r.network.unidentified + ' connection rows without a profile address are excluded.'
          : ''}
      </p>

      <div className="aud-pair">
        <section className="aud-card">
          <h3>Seniority</h3>
          {s.engagersAnalyzed > 0 ? (
            <>
              <div className="aud-lead">
                <Gauge label="Leadership" value={r.scores.dmScore} tone="primary" />
                <p className="aud-note">
                  Estimated executive, founder, VP or director roles among {count(s.engagersAnalyzed)}{' '}
                  profiles with details. Titles are classified from headlines.
                </p>
              </div>
              <BarList rows={r.seniority} />
            </>
          ) : (
            <p className="aud-note">No profile details to classify yet.</p>
          )}
        </section>
        <section className="aud-card">
          <h3>Employers</h3>
          <p className="aud-note">Select a company to see its people.</p>
          <div className="aud-employers">
            {ranked.map(([company, n]) => (
              <button key={company} onClick={() => showPeople(company)}>
                <span>{company}</span>
                <strong>{n}</strong>
                <i style={{ width: (100 * n) / ranked[0][1] + '%' }} />
              </button>
            ))}
          </div>
          {error && <p role="alert">Unable to load employers. Refresh the report or try again.</p>}
          {r.employerCount > 8 && (
            <button className="aud-tab" disabled={busy} onClick={more}>
              {busy
                ? 'Loading…'
                : ranked.length === r.employerCount
                  ? 'Show less'
                  : 'Show more · ' + count(ranked.length) + ' of ' + count(r.employerCount)}
            </button>
          )}
        </section>
      </div>
      <section className="aud-card">
        <h3>Your LinkedIn activity</h3>
        <p className="aud-note">
          Active items in your <Link to="/privacy">private archive</Link>. Comments and reactions here are
          actions you took.
        </p>
        <div className="aud-activity">
          {Object.entries(c.activity).map(([label, n]) => (
            <div key={label}>
              <strong>{count(n)}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="aud-card">
        <h3>Individual responses to your posts</h3>
        {c.responses ? (
          <>
            <p className="aud-note">
              {count(c.responses)} responses from {count(c.responders)} people across {s.postCount} posts with
              complete metadata.
            </p>
            <div className="aud-stat-grid">
              <Stat label="Reactions" value={count(c.reactions)} />
              <Stat label="Comments" value={count(c.comments)} />
              <Stat label="Shares" value={count(c.responses - c.reactions - c.comments)} />
              <Stat
                label="Response trend"
                value={s.trend.label}
                note={
                  s.trend.label === 'Not enough data'
                    ? undefined
                    : s.trend.pct + '% compared with first half of response history'
                }
              />
            </div>
            <p className="aud-note">
              Estimated audience quality score {r.scores.aqs}/100. This heuristic uses profile completeness,
              composition and weekly consistency across all event types.
            </p>
          </>
        ) : (
          <p className="aud-note">
            No incoming reactions, comments or shares have been imported. Use Import to add individual
            responses. LinkedIn analytics provides aggregate counts.
          </p>
        )}
      </section>
      <section className="aud-card">
        <h3>Data coverage</h3>
        {!!r.peopleCount && (
          <p className="aud-note">
            {s.repeatEngagers}% of people appear in multiple events. The most active 10% account for{' '}
            {s.concentrationRisk}% of events, including invitations and connections.
          </p>
        )}
        <p className="aud-note">
          Manually supplied LinkedIn followers ·{' '}
          {c.linkedinFollowers == null ? 'Count not supplied' : count(c.linkedinFollowers)}. LixedIn followers
          · {count(c.lixedinFollowers)}.
        </p>
        <p className="aud-note">
          Of {count(r.peopleCount)} people, {count(c.industries)} have industry data, {count(c.countries)}{' '}
          have country data, {count(c.followerCounts)} have follower counts and {count(c.connectionCounts)}{' '}
          have connection counts. Missing fields are excluded.
        </p>
        {c.followerCounts > 0 && (
          <p>
            Sum of reported follower counts {count(s.combinedReach)} · Median {count(s.medianEngagerReach)}.
            Follower audiences can overlap.
          </p>
        )}
        {c.connectionCounts > 0 && <p>Median connections {count(s.medianConnections)}</p>}
        {c.industries > 0 && (
          <>
            <h4>Top industries</h4>
            <BarList rows={r.industries} />
          </>
        )}
        {c.countries > 0 && (
          <>
            <h4>Top countries</h4>
            <BarList rows={r.countries} />
          </>
        )}
      </section>
    </>
  );
}
