import type {Benchmarks} from './useAudience';
import type { AudienceReport } from '../api';
import { BarList, BucketBars, Stat, compact, percentOrDash } from './widgets';

const NO_LINKEDIN = 'Import LinkedIn responses to see this.';

export function BrandFitTab({ r }: { r: AudienceReport }) {
  const s = r.sponsored;
  return (
    <>
      <div className="aud-card">
        <h3 className="aud-eyebrow">Sponsored pricing</h3>
        {!s || !s.basedOnPosts || r.coverage.linkedinFollowers == null ? (
          <p className="aud-note">Add a LinkedIn follower count and post responses to estimate a range.</p>
        ) : (
          <>
            <div className="aud-price">
              ${compact(s.low)} – ${compact(s.high)}
            </div>
            <p className="aud-note">per sponsored post · from {s.basedOnPosts} posts</p>
            <div className="aud-stat-grid">
              <Stat label="Effective CPM" value={`$${s.effectiveCpm}`} />
              <Stat label="Est. impressions / post" value={compact(s.estImpressions)} />
            </div>
            <p className="aud-note">
              Half the estimate comes from median post engagement and half from a share of followers, priced
              at a B2B CPM lifted by DM Score and quoted ±30%. The constants are assumptions, not calibrated
              against real deals.{' '}
            </p>
          </>
        )}
      </div>
      <div className="aud-verdict">
        <span className="aud-eyebrow">Brand fit verdict</span>
        <h3>{r.brandFit.verdict}</h3>
        {r.brandFit.categories.length > 0 && (
          <p>Top partnership categories: {r.brandFit.categories.join(', ')}</p>
        )}
      </div>
    </>
  );
}

export function PlaybookTab({ r }: { r: AudienceReport }) {
  const { publishing, activity } = r.coverage;
  return (
    <>
      {activity.posts > 0 && (
        <section className="aud-card">
          <h3>Your publishing patterns</h3>
          <p className="aud-note">
            Based on {activity.posts.toLocaleString()} active posts, including{' '}
            {publishing.textPosts.toLocaleString()} with text. These charts show how often you used each
            format. Ranking performance requires incoming responses.
          </p>
          <div className="aud-pair">
            <div>
              <h4>Publishing days · UTC</h4>
              <BarList rows={publishing.weekdays} />
            </div>
            <div>
              <h4>Openers</h4>
              <BarList rows={publishing.openers} />
            </div>
            <div>
              <h4>Formats</h4>
              <BarList rows={publishing.formats} />
            </div>
            <div>
              <h4>Length</h4>
              <BarList rows={publishing.lengths} />
            </div>
          </div>
        </section>
      )}
      <ResponsePatterns r={r} />
    </>
  );
}

function ResponsePatterns({ r }: { r: AudienceReport }) {
  const p = r.playbook;
  const noPosts = r.stats.postCount === 0;
  if (!r.coverage.responses)
    return (
      <div className="aud-card">
        <h3>Post responses needed</h3>
        <p className="aud-note">
          Your archive shows what you published. To compare formats, posting times and openers, import
          reactions, comments and shares other people made on your posts. Include the post reference, text and
          publication date.
        </p>
      </div>
    );
  return (
    <>
      <h3 className="aud-eyebrow">What works for this creator's audience</h3>
      {p.insights.length === 0 ? (
        <p className="aud-empty">
          {noPosts ? NO_LINKEDIN : 'Not enough posts per bucket yet to name a winner.'}
        </p>
      ) : (
        p.insights.map((i) => (
          <div className="aud-card slim" key={i.title}>
            <strong>{i.title}</strong>
            <p>{i.detail}</p>
          </div>
        ))
      )}
      <h3 className="aud-eyebrow">
        Openers that work <small>median engagement / post</small>
      </h3>
      <BucketBars rows={p.openers} empty={NO_LINKEDIN} />
      <h3 className="aud-eyebrow">Responses by format</h3>
      <BucketBars rows={p.formats} empty={NO_LINKEDIN} />
      <h3 className="aud-eyebrow">Responses by length</h3>
      <BucketBars rows={p.lengths} empty={NO_LINKEDIN} />
      <h3 className="aud-eyebrow">Day of week</h3>
      <BucketBars rows={p.weekdays} empty={NO_LINKEDIN} />
      <h3 className="aud-eyebrow">How this audience responds</h3>
      <div className="aud-stat-grid">
        {!!r.coverage.reactions && (
          <Stat
            label="Beyond a like"
            value={`${p.dynamics.beyondLike}%`}
            note="reactions past a plain Like"
          />
        )}
        <Stat
          label="Comment share"
          value={`${p.dynamics.commentShare}%`}
          note="of engagements are comments"
        />
      </div>
      <BarList rows={p.dynamics.reactionMix} empty="No reactions recorded." />
      <h3 className="aud-eyebrow">Top posts</h3>
      {p.topPosts.length === 0 ? (
        <p className="aud-empty">{NO_LINKEDIN}</p>
      ) : (
        p.topPosts.map((t) => (
          <div className="aud-toppost" key={t.postedAt + t.text}>
            <span>{t.text}</span>
            <strong>{t.engagement} eng.</strong>
          </div>
        ))
      )}
    </>
  );
}

export function BenchmarksTab({ b }: { b: Benchmarks }) {
  if (b.rows.length === 0)
    return <p className="aud-empty">No peers with enough interactions to compare against yet.</p>;
  return (
    <>
      <h3 className="aud-eyebrow">Peer benchmarks</h3>
      <p className="aud-note">
        Compared with {b.comparedWith} other Lixedin profiles. Higher means you rank above more peers.
      </p>
      <BarList rows={b.rows.map((x) => ({ label: x.label, share: x.percentile }))} suffix="th pct" />
    </>
  );
}
