import { classifyFormat, classifyOpener, lengthBucket } from './audience.classify.js';
import type { AudienceInput, EngagementEvent } from './audience.types.js';

export type ArchiveActivity = { kind: string; occurredAt: Date | null; text?: string | null };
type Month = {
  month: string;
  connections: number;
  invitations: number;
  responses: number;
  posts: number;
  articles: number;
  reposts: number;
};

export function isResponse(event: EngagementEvent) {
  return ['REACTION', 'COMMENT', 'SHARE'].includes(event.kind);
}

export function summarizeCoverage(input: AudienceInput, archive: ArchiveActivity[]) {
  const months = new Map<string, Month>();
  const monthly = (date: Date) => {
    const month = date.toISOString().slice(0, 7);
    let row = months.get(month);
    if (!row) {
      row = { month, connections: 0, invitations: 0, responses: 0, posts: 0, articles: 0, reposts: 0 };
      months.set(month, row);
    }
    return row;
  };
  const formats = new Map<string, number>();
  const lengths = new Map<string, number>();
  const openers = new Map<string, number>();
  const weekdays = new Map<string, number>();
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const tally = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
  const distribution = (counts: Map<string, number>) => {
    const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, n]) => ({ label, share: Math.round((n * 1000) / total) / 10 }));
  };
  let textPosts = 0;
  const activity = { posts: 0, articles: 0, reposts: 0, comments: 0, reactions: 0, media: 0, votes: 0 };
  const keys: Record<string, keyof typeof activity> = {
    POST: 'posts',
    ARTICLE: 'articles',
    REPOST: 'reposts',
    COMMENT: 'comments',
    REACTION: 'reactions',
    MEDIA: 'media',
    VOTE: 'votes',
  };
  for (const item of archive) {
    const key = keys[item.kind];
    if (!key) continue;
    activity[key]++;
    if (key === 'posts') {
      if (item.occurredAt) tally(weekdays, days[item.occurredAt.getUTCDay()]);
      const text = item.text?.trim();
      if (text) {
        textPosts++;
        tally(formats, classifyFormat(text));
        tally(lengths, lengthBucket(text));
        tally(openers, classifyOpener(text));
      }
    }
    if (item.occurredAt && (key === 'posts' || key === 'articles' || key === 'reposts'))
      monthly(item.occurredAt)[key]++;
  }
  let connections = 0,
    invitations = 0,
    responses = 0,
    reactions = 0,
    comments = 0;
  const responders = new Set<string>();
  for (const event of input.events) {
    if (event.kind === 'CONNECT' && event.source === 'LINKEDIN') {
      if (event.invitation) {
        invitations++;
        monthly(event.at).invitations++;
      } else {
        connections++;
        monthly(event.at).connections++;
      }
    } else if (isResponse(event)) {
      responders.add(event.actorKey);
      responses++;
      if (event.kind === 'REACTION') reactions++;
      if (event.kind === 'COMMENT') comments++;
      monthly(event.at).responses++;
    }
  }
  const known = (field: 'company' | 'industry' | 'country' | 'followers' | 'connections') =>
    input.engagers.filter((person) => person[field] != null && person[field] !== '').length;
  return {
    publishing: {
      textPosts,
      formats: distribution(formats),
      lengths: distribution(lengths),
      openers: distribution(openers),
      weekdays: distribution(weekdays),
    },
    activity,
    connections,
    invitations,
    responses,
    reactions,
    comments,
    responders: responders.size,
    linkedinFollowers: input.linkedinFollowers ?? null,
    lixedinFollowers: input.lixedinFollowers ?? 0,
    employers: known('company'),
    industries: known('industry'),
    countries: known('country'),
    followerCounts: known('followers'),
    connectionCounts: known('connections'),
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}
