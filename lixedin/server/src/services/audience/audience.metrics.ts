import { isResponse } from './audience.coverage.js';
import { classifyFormat, classifyOpener, classifySeniority, lengthBucket } from './audience.classify.js';
import {
  DECISION_MAKER_LEVELS,
  SENIORITY_LEVELS,
  type AudienceInput,
  type AudienceReport,
  type Bucket,
  type Engager,
  type EngagementEvent,
  type Seniority,
  type Share,
} from './audience.types.js';

export const IMPRESSIONS_PER_ENGAGEMENT = 40;
export const ORGANIC_REACH_RATE = 0.08;
export const BASE_B2B_CPM = 30;
export const PRICE_RANGE = 0.3;
const MIN_BUCKET_POSTS = 5;
const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PRAISE_REACTIONS = new Set(['CELEBRATE', 'LOVE', 'SUPPORT', 'APPRECIATION', 'PRAISE', 'EMPATHY']);

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const pct = (n: number, d: number): number => (d === 0 ? 0 : Math.round((n / d) * 100));
const clamp = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));

function shares(counts: Map<string, number>, total: number, limit: number): Share[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([label, n]) => ({ label, share: total === 0 ? 0 : Math.round((n / total) * 1000) / 10 }));
}

function tally(engagers: Engager[], pick: (e: Engager) => string | null): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of engagers) {
    const value = pick(e);
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

function isProfiled(e: Engager): boolean {
  return (
    Boolean(e.headline || e.industry || e.country || e.company) ||
    e.followers != null ||
    e.connections != null
  );
}

function looksInauthentic(e: Engager): boolean {
  if (!isProfiled(e)) return true;
  return !e.headline && (e.connections ?? 0) < 50 && (e.followers ?? 0) < 50;
}

const isEngagement = (ev: EngagementEvent): boolean => !(ev.source === 'LINKEDIN' && ev.kind === 'CONNECT');

function weeklyConsistency(events: EngagementEvent[]): number | null {
  if (events.length === 0) return null;
  const weeks = new Map<number, number>();
  for (const ev of events) {
    const week = Math.floor(ev.at.getTime() / (7 * DAY_MS));
    weeks.set(week, (weeks.get(week) ?? 0) + 1);
  }
  const first = Math.min(...weeks.keys());
  const last = Math.max(...weeks.keys());
  const series: number[] = [];
  for (let w = first; w <= last; w++) series.push(weeks.get(w) ?? 0);
  if (series.length < 2) return 50;
  const mean = series.reduce((a, b) => a + b, 0) / series.length;
  const variance = series.reduce((a, b) => a + (b - mean) ** 2, 0) / series.length;
  return clamp(100 / (1 + Math.sqrt(variance) / (mean || 1)));
}

function trendOf(events: EngagementEvent[]): AudienceReport['stats']['trend'] {
  if (events.length < 6) return { label: 'Not enough data', pct: 0 };
  const times = events.map((e) => e.at.getTime());
  const mid =
    (times.reduce((min, t) => Math.min(min, t), Infinity) +
      times.reduce((max, t) => Math.max(max, t), -Infinity)) /
    2;
  if (times.every((t) => t === mid)) return { label: 'Not enough data', pct: 0 };
  const recent = times.filter((t) => t > mid).length;
  const earlier = times.length - recent;
  if (earlier === 0) return { label: 'Rising', pct: 100 };
  const change = Math.round(((recent - earlier) / earlier) * 100);
  return { label: change > 10 ? 'Rising' : change < -10 ? 'Declining' : 'Steady', pct: change };
}

function bucketize(
  posts: AudienceInput['posts'],
  by: (p: AudienceInput['posts'][number]) => string,
): Bucket[] {
  const groups = new Map<string, number[]>();
  for (const p of posts) {
    const key = by(p);
    const group = groups.get(key) ?? [];
    group.push(p.engagement);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([label, values]) => ({
      label,
      posts: values.length,
      median: median(values),
      early: values.length < MIN_BUCKET_POSTS,
    }))
    .sort((a, b) => b.median - a.median || b.posts - a.posts);
}

function reliableWinner(buckets: Bucket[]): Bucket | null {
  const solid = buckets.filter((b) => !b.early);
  return solid.length >= 2 && solid[0].median > solid[1].median ? solid[0] : null;
}

function insightsFor(posts: AudienceInput['posts'], lengths: Bucket[], weekdays: Bucket[]) {
  const out: AudienceReport['playbook']['insights'] = [];
  const len = reliableWinner(lengths);
  if (len)
    out.push({
      title: `${len.label} posts win`,
      detail: `${len.median} median engagement across ${len.posts} posts.`,
    });
  const day = reliableWinner(weekdays);
  if (day)
    out.push({
      title: `${day.label} is the strongest day`,
      detail: `${day.median} median engagement across ${day.posts} posts.`,
    });
  const hours = new Map<number, number[]>();
  for (const p of posts)
    hours.set(p.postedAt.getUTCHours(), [...(hours.get(p.postedAt.getUTCHours()) ?? []), p.engagement]);
  let best: { start: number; med: number; n: number } | null = null;
  for (let start = 0; start < 24; start += 4) {
    const values = [...Array(4).keys()].flatMap((o) => hours.get((start + o) % 24) ?? []);
    if (values.length >= MIN_BUCKET_POSTS && (!best || median(values) > best.med))
      best = { start, med: median(values), n: values.length };
  }
  if (best) {
    const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
    out.push({
      title: `Best publishing window: ${hh(best.start)}–${hh(best.start + 4)} UTC`,
      detail: `${best.med} median engagement across ${best.n} posts.`,
    });
  }
  return out;
}

function summaryOf(seen: number, followers: number, reach: number | null, dmScore: number, aqs: number, repeat: number | null): string {
  if (seen === 0) return 'No audience interactions yet. Followers, connections, endorsements, messages and imported LinkedIn responses will appear here.';
  const parts = [`${dmScore}% of analysed people are C-suite or VP/Director`, `audience quality is ${aqs}`];
  if (repeat !== null) parts.push(`${repeat}% of engagers repeat`);
  const reachText = followers > 0 ? `The creator reaches about ${followers} followers${reach !== null ? ` with a combined engager reach of roughly ${reach}` : ''}. ` : '';
  const rest = parts.join(', ');
  return `${reachText}${rest[0].toUpperCase()}${rest.slice(1)}.`;
}

export function computeAudienceReport(input: AudienceInput): AudienceReport {
  const { engagers, events: allEvents, posts, followers, now } = input;
  const events = allEvents.filter(isEngagement);
  const responses = events.filter(isResponse);
  const profiled = engagers.filter(isProfiled);
  const analyzed = profiled.length;
  const seniorityOf = (e: Engager): Seniority => classifySeniority(e.headline?.split(/\s+at\s+/i)[0]);

  const seniorityCounts = tally(profiled, seniorityOf);
  const dmCount = profiled.filter((e) => DECISION_MAKER_LEVELS.includes(seniorityOf(e))).length;
  const dmScore = pct(dmCount, analyzed);

  const actionsByActor = new Map<string, number>();
  for (const ev of events) actionsByActor.set(ev.actorKey, (actionsByActor.get(ev.actorKey) ?? 0) + 1);
  const touchesByActor = new Map<string, number>();
  for (const ev of allEvents) touchesByActor.set(ev.actorKey, (touchesByActor.get(ev.actorKey) ?? 0) + 1);
  const byActor = new Map<string, typeof allEvents>();
  for (const ev of allEvents) byActor.set(ev.actorKey, [...(byActor.get(ev.actorKey) ?? []), ev]);
  const repeat = [...actionsByActor.values()].filter(n => n >= 2).length;
  const sortedActions = [...actionsByActor.values()].sort((a, b) => b - a);
  const topTenth = sortedActions.slice(0, Math.max(1, Math.ceil(sortedActions.length * 0.1)));
  const concentration = events.length === 0 ? null : pct(topTenth.reduce((a, b) => a + b, 0), events.length);
  const repeatShare = actionsByActor.size === 0 ? null : pct(repeat, actionsByActor.size);

  const authenticity =
    engagers.length === 0 ? 0 : clamp(100 * (1 - engagers.filter(looksInauthentic).length / engagers.length));
  const verifiedShare = analyzed === 0 ? 0 : profiled.filter((e) => e.verified).length / analyzed;
  const connected500 =
    analyzed === 0 ? 0 : profiled.filter((e) => (e.connections ?? 0) >= 500).length / analyzed;
  const composition = clamp(100 * (0.5 * (dmScore / 100) + 0.25 * verifiedShare + 0.25 * connected500));
  const consistency = weeklyConsistency(events);
  const aqs = engagers.length === 0
    ? 0
    : consistency === null
      ? clamp((0.4 * authenticity + 0.35 * composition) / 0.75)
      : clamp(0.4 * authenticity + 0.35 * composition + 0.25 * consistency);

  const reactions = events.filter((e) => e.kind === 'REACTION');
  const reactionTypes = new Map<string, number>();
  for (const r of reactions) {
    const type = (r.reactionType ?? 'LIKE').toUpperCase();
    reactionTypes.set(type, (reactionTypes.get(type) ?? 0) + 1);
  }
  const beyondLike = reactions.length === 0 ? null : pct(reactions.filter(r => (r.reactionType ?? 'LIKE').toUpperCase() !== 'LIKE').length, reactions.length);
  const praise = pct(reactions.filter(r => PRAISE_REACTIONS.has((r.reactionType ?? '').toUpperCase())).length, reactions.length);
  const commentShare = events.length === 0 ? null : pct(events.filter(e => e.kind === 'COMMENT').length, events.length);

  const reaches = profiled.map(e => e.followers).filter((n): n is number => n != null);
  const conns = profiled.map(e => e.connections).filter((n): n is number => n != null);
  const postTimes = posts.map(p => p.postedAt.getTime());
  const windowDays = postTimes.length ? Math.max(1, Math.ceil((now.getTime() - Math.min(...postTimes)) / DAY_MS)) : 0;

  const fromPosts = posts.length ? median(posts.map(p => p.engagement)) * IMPRESSIONS_PER_ENGAGEMENT : null;
  const fromFollowers = followers > 0 ? followers * ORGANIC_REACH_RATE : null;
  const estImpressions = fromPosts !== null && fromFollowers !== null
    ? Math.round(0.5 * fromPosts + 0.5 * fromFollowers)
    : fromPosts !== null || fromFollowers !== null ? Math.round(fromPosts ?? fromFollowers ?? 0) : null;
  const effectiveCpm = Math.round(BASE_B2B_CPM * (1 + 0.6 * (dmScore / 100)));
  const estimate = ((estImpressions ?? 0) / 1000) * effectiveCpm;
  const reachTotal = reaches.length ? reaches.reduce((a, b) => a + b, 0) : null;
  const hasFollowerData = reaches.length > 0;
  const hasConnectionData = conns.length > 0;
  const hasFlagData = hasFollowerData || hasConnectionData || profiled.some(e => e.verified || e.premium || e.key.startsWith('lx:'));

  const lengths = bucketize(posts, (p) => lengthBucket(p.text));
  const weekdays = bucketize(posts, (p) => WEEKDAYS[p.postedAt.getUTCDay()]);
  const topIndustries = shares(
    tally(profiled, (e) => e.industry),
    profiled.filter((e) => e.industry).length,
    10,
  );
  const topCountries = shares(
    tally(profiled, (e) => e.country),
    profiled.filter((e) => e.country).length,
    10,
  );

  const signalRows: Array<[string, number | null]> = [
    ['Verified', hasFlagData ? pct(profiled.filter(e => e.verified).length, analyzed) : null],
    ['Premium', hasFlagData ? pct(profiled.filter(e => e.premium).length, analyzed) : null],
    ['Repeat engagers', repeatShare],
    ['Praise ratio', reactions.length === 0 ? null : praise],
    ['Amplifiers (5K+ followers)', hasFollowerData ? pct(profiled.filter(e => (e.followers ?? 0) >= 5000).length, analyzed) : null],
    ['10K+ follower engagers', hasFollowerData ? pct(profiled.filter(e => (e.followers ?? 0) >= 10000).length, analyzed) : null],
    ['500+ connections', hasConnectionData ? pct(profiled.filter(e => (e.connections ?? 0) >= 500).length, analyzed) : null],
  ];

  const topSeniority = shares(seniorityCounts, analyzed, SENIORITY_LEVELS.length);
  const b2b = dmScore >= 40;

  return {
    generatedAt: now.toISOString(),
    summary: summaryOf(engagers.length, followers, reachTotal, dmScore, aqs, repeatShare),
    scores: { aqs, dmScore, authenticity, composition, consistency },
    stats: {
      followers: followers > 0 ? followers : null,
      combinedReach: reachTotal,
      engagersSeen: engagers.length,
      engagersAnalyzed: analyzed,
      medianEngagerReach: hasFollowerData ? median(reaches) : null,
      medianConnections: hasConnectionData ? median(conns) : null,
      realEngagement: authenticity,
      vpPlus: dmScore,
      concentrationRisk: concentration,
      repeatEngagers: repeatShare,
      postsPerWeek: posts.length === 0 ? null : Math.round((posts.length / (windowDays / 7)) * 10) / 10,
      postCount: posts.length,
      windowDays,
      trend: trendOf(responses),
    },
    signals: signalRows
      .map(([label, share]) => ({ label, share })),
    seniority: topSeniority,
    industries: topIndustries,
    companies: shares(
      tally(profiled, (e) => e.company),
      analyzed,
      5,
    ),
    countries: topCountries,
    brandFit: {
      verdict:
        analyzed === 0
          ? 'Not enough data.'
          : b2b
            ? 'Strong fit for B2B.'
            : 'Better fit for consumer and community brands.',
      categories: topIndustries.slice(0, 3).map((i) => i.label),
    },
    sponsored: estImpressions === null
      ? null
      : {
          low: Math.round(estimate * (1 - PRICE_RANGE)),
          high: Math.round(estimate * (1 + PRICE_RANGE)),
          effectiveCpm,
          estImpressions,
          basedOnPosts: posts.length,
        },
    people: engagers
      .map(e => {
        const records = byActor.get(e.key) ?? [];
        return {
          name: e.name,
          industry: e.industry,
          categories: [
            ...new Set(
              records.map(ev =>
                ev.invitation ? 'Invitation' : ev.kind === 'CONNECT' ? 'Connection' : ev.kind[0] + ev.kind.slice(1).toLowerCase(),
              ),
            ),
          ],
          connectedMonth: records
            .find(ev => ev.source === 'LINKEDIN' && ev.kind === 'CONNECT' && !ev.invitation)
            ?.at.toISOString()
            .slice(0, 7),
          lastActivity: records.length
            ? new Date(records.reduce((max, ev) => Math.max(max, ev.at.getTime()), -Infinity)).toISOString()
            : '',
          headline: e.headline,
          company: e.company,
          country: e.country,
          followers: e.followers,
          seniority: seniorityOf(e),
          interactions: touchesByActor.get(e.key) ?? 0,
          sources: [...new Set(records.map(ev => ev.source))],
        };
      })
      .sort((a, b) => b.interactions - a.interactions || (b.followers ?? 0) - (a.followers ?? 0)),
    playbook: {
      insights: insightsFor(posts, lengths, weekdays),
      openers: bucketize(posts, (p) => classifyOpener(p.text)),
      formats: bucketize(posts, (p) => classifyFormat(p.text)),
      lengths,
      weekdays,
      topPosts: [...posts]
        .sort((a, b) => b.engagement - a.engagement)
        .slice(0, 5)
        .map((p) => ({
          text: p.text.length > 200 ? `${p.text.slice(0, 200)}…` : p.text,
          postedAt: p.postedAt.toISOString(),
          engagement: p.engagement,
        })),
      dynamics: { beyondLike, commentShare, reactionMix: shares(reactionTypes, reactions.length, 6) },
    },
    sources: {
      lixedinInteractions: allEvents.filter(e => e.source === 'LIXEDIN').length,
      linkedinResponses: allEvents.filter(e => e.source === 'LINKEDIN').length,
    },
  };
}

export function percentileAmong(value: number, peers: number[]): number {
  if (peers.length === 0) return 50;
  const below = peers.filter((p) => p < value).length;
  return Math.round((below / peers.length) * 100);
}
