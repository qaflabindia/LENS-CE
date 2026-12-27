import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyFormat,
  classifyOpener,
  classifySeniority,
  companyFromHeadline,
} from './audience.classify.js';
import { computeAudienceReport, median, percentileAmong } from './audience.metrics.js';
import type { AudienceInput, Engager, EngagementEvent } from './audience.types.js';

const NOW = new Date('2026-12-18T00:00:00Z');
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const engager = (key: string, headline: string | null, extra: Partial<Engager> = {}): Engager => ({
  key,
  name: key,
  headline,
  company: null,
  industry: null,
  country: null,
  followers: null,
  connections: null,
  verified: false,
  premium: false,
  ...extra,
});
const event = (actorKey: string, at: Date, extra: Partial<EngagementEvent> = {}): EngagementEvent => ({
  actorKey,
  kind: 'REACTION',
  source: 'LINKEDIN',
  at,
  ...extra,
});

test('classifySeniority maps headlines to levels', () => {
  assert.equal(classifySeniority('Founder & CEO at Acme'), 'C-suite/Founder');
  assert.equal(classifySeniority('Director of Engineering'), 'VP/Director');
  assert.equal(classifySeniority('Vice President, Sales'), 'VP/Director');
  assert.equal(classifySeniority('Senior Vice President at Acme'), 'VP/Director');
  assert.equal(classifySeniority('President at Acme'), 'C-suite/Founder');
  assert.equal(classifySeniority('Engineering Manager'), 'Manager');
  assert.equal(classifySeniority('Senior Data Scientist'), 'Senior/Staff');
  assert.equal(classifySeniority('Marketing Intern'), 'Entry');
  assert.equal(classifySeniority('Dreamer'), 'Unclassified');
  assert.equal(classifySeniority(null), 'Unclassified');
});

test('companyFromHeadline extracts the employer', () => {
  assert.equal(companyFromHeadline('VP Sales at Globex | Speaker'), 'Globex');
  assert.equal(companyFromHeadline('Just a title'), null);
});

test('post classifiers', () => {
  assert.equal(classifyOpener('Why do teams fail?\nBecause'), 'Question');
  assert.equal(classifyOpener('73% of leaders agree'), 'Stat');
  assert.equal(classifyOpener('I quit my job last year'), 'Story');
  assert.equal(classifyFormat('1. a\n2. b\n3. c'), 'Listicle');
  assert.equal(classifyFormat('one big paragraph'), 'Single block');
});

test('median and percentileAmong', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(percentileAmong(5, [1, 2, 9, 10]), 50);
  assert.equal(percentileAmong(5, []), 50);
});

test('computeAudienceReport scores a senior, repeat audience', () => {
  const engagers = [
    engager('a', 'CEO at Acme', {
      followers: 12000,
      connections: 800,
      verified: true,
      industry: 'Finance',
      country: 'India',
      company: 'Acme',
    }),
    engager('b', 'VP Marketing', {
      followers: 6000,
      connections: 900,
      industry: 'Marketing',
      country: 'United States',
    }),
    engager('c', 'Senior Engineer', {
      followers: 300,
      connections: 200,
      industry: 'Technology',
      country: 'India',
    }),
    engager('d', null),
  ];
  const events = [
    event('a', day(20)),
    event('a', day(15), { kind: 'COMMENT' }),
    event('b', day(12), { reactionType: 'LOVE' }),
    event('c', day(8)),
    event('a', day(4)),
    event('b', day(2)),
    event('d', day(1)),
  ];
  const posts = [1, 2, 3, 4, 5, 6].map((i) => ({
    ref: `p${i}`,
    text: `Post ${i}\n\nbody\n\nmore\n\nmore`,
    postedAt: day(i * 3),
    engagement: i,
  }));
  const input: AudienceInput = { engagers, events, posts, followers: 1800, now: NOW };
  const r = computeAudienceReport(input);

  assert.equal(r.stats.engagersSeen, 4);
  assert.equal(r.stats.engagersAnalyzed, 3);
  assert.equal(r.scores.dmScore, 67);
  assert.equal(r.stats.repeatEngagers, 50);
  assert.equal(r.stats.combinedReach, 18300);
  assert.equal(r.scores.authenticity, 75);
  assert.ok(r.scores.aqs > 0 && r.scores.aqs <= 100);
  assert.equal(r.brandFit.verdict, 'Strong fit for B2B.');
  assert.ok(r.sponsored.low < r.sponsored.high);
  assert.equal(r.sources.linkedinResponses, 7);
  assert.equal(r.seniority[0].label, 'C-suite/Founder');
  assert.equal(r.people[0].name, 'a');
});

test('computeAudienceReport handles an empty audience', () => {
  const r = computeAudienceReport({ engagers: [], events: [], posts: [], followers: 0, now: NOW });
  assert.equal(r.scores.aqs, 0);
  assert.equal(r.stats.trend.label, 'Not enough data');
  assert.equal(r.sponsored, null);
  assert.equal(r.stats.followers, null);
  assert.equal(r.stats.postsPerWeek, null);
});

const connection = (actorKey: string, at: Date): EngagementEvent => ({ actorKey, kind: 'CONNECT', source: 'LINKEDIN', at });

test('a connections-only import reports unavailable figures as null, not zero', () => {
  const engagers = [
    engager('a', 'CEO at Acme'),
    engager('b', 'VP Marketing at Globex'),
    engager('c', 'Senior Engineer at Initech'),
  ];
  const events = [connection('a', day(900)), connection('b', day(500)), connection('c', day(10)), connection('a', day(5))];
  const r = computeAudienceReport({ engagers, events, posts: [], followers: 0, now: NOW });

  assert.equal(r.stats.followers, null);
  assert.equal(r.stats.combinedReach, null);
  assert.equal(r.stats.medianEngagerReach, null);
  assert.equal(r.stats.medianConnections, null);
  assert.equal(r.stats.postsPerWeek, null);
  assert.equal(r.stats.concentrationRisk, null);
  assert.equal(r.stats.repeatEngagers, null);
  assert.equal(r.stats.trend.label, 'Not enough data');
  assert.equal(r.scores.consistency, null);
  assert.equal(r.sponsored, null);
  assert.equal(r.playbook.dynamics.beyondLike, null);
  assert.equal(r.playbook.dynamics.commentShare, null);
  const unavailable = ['Verified', 'Premium', 'Praise ratio', 'Amplifiers (5K+ followers)', '10K+ follower engagers', '500+ connections', 'Repeat engagers'];
  for (const label of unavailable) assert.equal(r.signals.find(s => s.label === label)?.share, null, label);
  assert.ok(!r.summary.includes('0 followers'));
  assert.equal(r.scores.dmScore, 67);
  assert.ok(r.scores.aqs > 0);
  assert.equal(r.people.find(p => p.name === 'a')?.interactions, 2);
  assert.equal(r.sources.linkedinResponses, 4);
});

test('sponsored pricing falls back to whichever input exists', () => {
  const engagers = [engager('a', 'CEO at Acme', { followers: 5000, connections: 600 })];
  const onlyFollowers = computeAudienceReport({ engagers, events: [event('a', day(1))], posts: [], followers: 1000, now: NOW });
  assert.equal(onlyFollowers.sponsored?.estImpressions, 80);
  const onlyPosts = computeAudienceReport({
    engagers, events: [event('a', day(1))], followers: 0, now: NOW,
    posts: [{ ref: 'p', text: 't', postedAt: day(3), engagement: 10 }],
  });
  assert.equal(onlyPosts.sponsored?.estImpressions, 400);
  assert.equal(onlyPosts.stats.postsPerWeek, 2.3);
});

test('the engagement trend ignores connection dates', () => {
  const engagers = [engager('a', 'CEO at Acme')];
  const events = [
    ...[800, 700, 600, 20, 15, 10, 5, 3].map(n => connection('a', day(n))),
  ];
  assert.equal(computeAudienceReport({ engagers, events, posts: [], followers: 0, now: NOW }).stats.trend.label, 'Not enough data');
  const engaged = [30, 28, 20, 5, 3, 2, 1].map(n => event('a', day(n)));
  assert.equal(computeAudienceReport({ engagers, events: engaged, posts: [], followers: 0, now: NOW }).stats.trend.label, 'Rising');
});

test('the report lists the whole network and separates network additions from responses', () => {
  const engagers = Array.from({ length: 76 }, (_, i) => engager(String(i), 'Analyst at Founder Labs'));
  const input: AudienceInput = {
    engagers,
    events: engagers.map((e, i) => event(e.key, day(i), { kind: 'CONNECT' })),
    posts: [],
    followers: 0,
    now: NOW,
  };
  const r = computeAudienceReport(input);
  assert.equal(r.people.length, 76);
  assert.equal(r.stats.trend.label, 'Not enough data');
  assert.equal(r.scores.dmScore, 0);
  assert.equal(r.signals.find((s) => s.label === 'Premium')?.share, null);
  assert.deepEqual(r.people[60].categories, ['Connection']);
});

test('archive activity stays separate from incoming responses and private text stays off the report', async () => {
  const { summarizeCoverage } = await import('./audience.coverage.js');
  const input: AudienceInput = {
    engagers: [engager('a', 'Engineer')],
    events: [
      event('a', day(1), { kind: 'CONNECT' }),
      event('a', day(3), { kind: 'CONNECT', invitation: true }),
      event('a', day(2), { kind: 'COMMENT' }),
      event('a', day(1)),
    ],
    posts: [],
    followers: 0,
    now: NOW,
  };
  const c = summarizeCoverage(input, [
    { kind: 'POST', occurredAt: day(3), text: 'Private test sentence?' },
    { kind: 'COMMENT', occurredAt: day(1) },
    { kind: 'REACTION', occurredAt: day(1) },
  ]);
  assert.equal(c.connections, 1);
  assert.equal(c.invitations, 1);
  assert.equal(c.responders, 1);
  assert.equal(c.responses, 2);
  assert.equal(c.months[0].posts, 1);
  assert.equal(c.activity.comments, 1);
  assert.equal(c.publishing.openers[0].label, 'Question');
  assert.equal(JSON.stringify(c).includes('Private test sentence'), false);
  assert.equal(computeAudienceReport(input).playbook.dynamics.commentShare, 50);
});
