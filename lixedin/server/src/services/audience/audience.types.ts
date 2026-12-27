export type EngagementKind =
  'REACTION' | 'COMMENT' | 'SHARE' | 'FOLLOW' | 'CONNECT' | 'ENDORSE' | 'MESSAGE' | 'VIEW';
export type EngagementSource = 'LIXEDIN' | 'LINKEDIN';

export const SENIORITY_LEVELS = [
  'C-suite/Founder',
  'VP/Director',
  'Manager',
  'Senior/Staff',
  'Entry',
  'Unclassified',
] as const;
export type Seniority = (typeof SENIORITY_LEVELS)[number];
export const DECISION_MAKER_LEVELS: readonly Seniority[] = ['C-suite/Founder', 'VP/Director'];

export interface EngagementEvent {
  actorKey: string;
  invitation?: boolean;
  kind: EngagementKind;
  source: EngagementSource;
  reactionType?: string | null;
  postRef?: string | null;
  at: Date;
}

export interface Engager {
  key: string;
  name: string;
  headline: string | null;
  company: string | null;
  industry: string | null;
  country: string | null;
  followers: number | null;
  connections: number | null;
  verified: boolean;
  premium: boolean;
}

export interface AudiencePost {
  ref: string;
  text: string;
  postedAt: Date;
  engagement: number;
}

export interface AudienceInput {
  engagers: Engager[];
  events: EngagementEvent[];
  posts: AudiencePost[];
  followers: number;
  now: Date;
  linkedinFollowers?: number | null;
  lixedinFollowers?: number;
}

export interface Share {
  label: string;
  share: number;
}
export interface Bucket {
  label: string;
  posts: number;
  median: number;
  early: boolean;
}

export interface AudienceReport {
  generatedAt: string;
  summary: string;
  scores: { aqs: number; dmScore: number; authenticity: number; composition: number; consistency: number | null };
  stats: {
    followers: number | null;
    combinedReach: number | null;
    engagersSeen: number;
    engagersAnalyzed: number;
    medianEngagerReach: number | null;
    medianConnections: number | null;
    realEngagement: number;
    vpPlus: number;
    concentrationRisk: number | null;
    repeatEngagers: number | null;
    postsPerWeek: number | null;
    postCount: number;
    windowDays: number;
    trend: { label: 'Rising' | 'Steady' | 'Declining' | 'Not enough data'; pct: number };
  };
  signals: Array<{ label: string; share: number | null }>;
  seniority: Share[];
  industries: Share[];
  companies: Share[];
  countries: Share[];
  brandFit: { verdict: string; categories: string[] };
  sponsored: { low: number; high: number; effectiveCpm: number; estImpressions: number; basedOnPosts: number } | null;
  people: Array<{
    name: string;
    headline: string | null;
    company: string | null;
    country: string | null;
    followers: number | null;
    seniority: Seniority;
    interactions: number;
    categories: string[];
    connectedMonth?: string;
    lastActivity: string;
    industry: string | null;
    sources: EngagementSource[];
  }>;
  playbook: {
    insights: Array<{ title: string; detail: string }>;
    openers: Bucket[];
    formats: Bucket[];
    lengths: Bucket[];
    weekdays: Bucket[];
    topPosts: Array<{ text: string; postedAt: string; engagement: number }>;
    dynamics: { beyondLike: number | null; commentShare: number | null; reactionMix: Share[] };
  };
  sources: { lixedinInteractions: number; linkedinResponses: number };
}

export interface BenchmarkRow {
  label: string;
  percentile: number;
}
