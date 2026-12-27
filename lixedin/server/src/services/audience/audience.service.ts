import { AppError } from '../../middleware/errorHandler.js';
import {
  directoryQuery,
  findDirectory,
  rememberDirectory,
  pageOf,
  summary,
  invalidateDirectory,
} from './directory.js';
import { summarizeCoverage } from './audience.coverage.js';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';
import { companyFromHeadline } from './audience.classify.js';
import { computeAudienceReport, percentileAmong } from './audience.metrics.js';
import type {
  AudienceInput,
  AudiencePost,
  AudienceReport,
  BenchmarkRow,
  Engager,
  EngagementEvent,
  EngagementKind,
} from './audience.types.js';

const actorFields = {
  id: true,
  displayName: true,
  tagline: true,
  isClaimed: true,
  humanProfile: { select: { headline: true, industry: true, country: true } },
  trustBadges: { select: { id: true }, take: 1 },
} as const;

const RELATION_KIND: Record<string, EngagementKind> = {
  FOLLOW: 'FOLLOW',
  SUBSCRIBE: 'FOLLOW',
  CONNECT: 'CONNECT',
  COLLABORATE: 'CONNECT',
  ENDORSE: 'ENDORSE',
  RECOMMEND: 'ENDORSE',
};
const PEER_LIMIT = 25;
const MIN_PEER_INTERACTIONS = 3;

export const linkedInResponseSchema = z.object({
  externalId: z.string().min(1).max(200),
  kind: z.enum(['REACTION', 'COMMENT', 'SHARE', 'CONNECT', 'MESSAGE']),
  reactionType: z.string().max(40).optional(),
  postRef: z.string().max(200).optional(),
  postText: z.string().max(10_000).optional(),
  postedAt: z.string().datetime().optional(),
  occurredAt: z.string().datetime(),
  actorName: z.string().min(1).max(200),
  actorHeadline: z.string().max(400).optional(),
  actorCompany: z.string().max(200).optional(),
  actorIndustry: z.string().max(120).optional(),
  actorCountry: z.string().max(120).optional(),
  actorFollowers: z.number().int().min(0).optional(),
  actorConnections: z.number().int().min(0).optional(),
  actorVerified: z.boolean().optional(),
  actorPremium: z.boolean().optional(),
});
export const linkedInImportSchema = z.object({ responses: z.array(linkedInResponseSchema).min(1).max(2000) });
export const audienceSettingsSchema = z.object({
  linkedinHandle: z.string().max(120).nullable().optional(),
  linkedinFollowers: z.number().int().min(0).nullable().optional(),
});

const linkedInKey = (name: string, headline?: string | null) =>
  `li:${name.trim().toLowerCase()}|${(headline ?? '').trim().toLowerCase()}`;

export class AudienceService {
  async loadInput(profileId: string, now = new Date()): Promise<AudienceInput> {
    const [relations, messages, views, responses, setting] = await Promise.all([
      prisma.relationship.findMany({
        where: { toId: profileId, status: 'ACTIVE', type: { in: Object.keys(RELATION_KIND) as never[] } },
        select: {
          type: true,
          acceptedAt: true,
          initiatedAt: true,
          fromId: true,
          from: { select: actorFields },
        },
      }),
      prisma.message.findMany({
        where: {
          senderId: { not: profileId },
          status: 'SENT',
          thread: { participants: { some: { profileId } } },
        },
        select: {
          createdAt: true,
          sender: { select: actorFields },
        },
      }),
      prisma.notification.findMany({
        where: { recipientId: profileId, type: 'PROFILE_VIEW', sourceActorId: { not: null } },
        select: { createdAt: true, sourceActor: { select: actorFields } },
      }),
      prisma.linkedInResponse.findMany({
        where: { profileId },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      }),
      prisma.audienceSetting.findUnique({
        where: { profileId },
        select: { linkedinHandle: true, linkedinFollowers: true },
      }),
    ]);

    const engagers = new Map<string, Engager>();
    const events: EngagementEvent[] = [];
    type Actor = NonNullable<(typeof relations)[number]['from']>;
    const addActor = (actor: Actor): string => {
      const key = `lx:${actor.id}`;
      if (!engagers.has(key)) {
        const human = actor.humanProfile;
        engagers.set(key, {
          key,
          name: actor.displayName,
          headline: human?.headline ?? actor.tagline ?? null,
          company: companyFromHeadline(human?.headline ?? actor.tagline),
          industry: human?.industry ?? null,
          country: human?.country ?? null,
          followers: null,
          connections: null,
          verified: actor.isClaimed || actor.trustBadges.length > 0,
          premium: false,
        });
      }
      return key;
    };

    for (const r of relations) {
      events.push({
        actorKey: addActor(r.from),
        kind: RELATION_KIND[r.type],
        source: 'LIXEDIN',
        at: r.acceptedAt ?? r.initiatedAt,
      });
    }
    for (const m of messages)
      events.push({ actorKey: addActor(m.sender), kind: 'MESSAGE', source: 'LIXEDIN', at: m.createdAt });
    for (const v of views)
      if (v.sourceActor)
        events.push({ actorKey: addActor(v.sourceActor), kind: 'VIEW', source: 'LIXEDIN', at: v.createdAt });

    const posts = new Map<string, AudiencePost>();
    for (const r of responses) {
      const invitation = r.externalId.startsWith('export:invite:');
      const slug = invitation
        ? r.externalId.slice('export:invite:'.length).replace(/:\d+$/, '')
        : r.externalId.startsWith('export:connection:')
          ? r.externalId.slice('export:connection:'.length)
          : '';
      const key = slug ? 'export:' + slug : linkedInKey(r.actorName, r.actorHeadline);
      const existing = engagers.get(key);
      if (!existing || (!existing.headline && r.actorHeadline)) {
        engagers.set(key, {
          key,
          name: r.actorName,
          headline: r.actorHeadline,
          company: r.actorCompany ?? companyFromHeadline(r.actorHeadline),
          industry: r.actorIndustry,
          country: r.actorCountry,
          followers: r.actorFollowers,
          connections: r.actorConnections,
          verified: r.actorVerified,
          premium: r.actorPremium,
        });
      }
      events.push({
        actorKey: key,
        invitation,
        kind: r.kind,
        source: 'LINKEDIN',
        reactionType: r.reactionType,
        postRef: r.postRef,
        at: r.occurredAt,
      });
      if (['REACTION', 'COMMENT', 'SHARE'].includes(r.kind) && r.postRef && r.postText && r.postedAt) {
        const post = posts.get(r.postRef) ?? {
          ref: r.postRef,
          text: r.postText,
          postedAt: r.postedAt,
          engagement: 0,
        };
        post.engagement += 1;
        posts.set(r.postRef, post);
      }
    }

    const lixedinFollowers = new Set(relations.filter((r) => r.type === 'FOLLOW').map((r) => r.fromId)).size;
    return {
      engagers: [...engagers.values()],
      events,
      posts: [...posts.values()],
      followers: setting?.linkedinFollowers ?? lixedinFollowers,
      linkedinFollowers: setting?.linkedinFollowers,
      lixedinFollowers,
      now,
    };
  }

  async getReport(profileId: string) {
    const [input, posts, other, settings, classifications] = await Promise.all([
      this.loadInput(profileId),
      prisma.linkedInArchiveItem.findMany({
        where: { profileId, status: 'ACTIVE', kind: 'POST' },
        select: { kind: true, occurredAt: true, text: true },
      }),
      prisma.linkedInArchiveItem.findMany({
        where: {
          profileId,
          status: 'ACTIVE',
          kind: { in: ['ARTICLE', 'REPOST', 'COMMENT', 'REACTION', 'MEDIA', 'VOTE'] },
        },
        select: { kind: true, occurredAt: true },
      }),
      prisma.audienceSetting.findUnique({ where: { profileId }, select: { network: true } }),
      prisma.linkedInArchiveItem.groupBy({
        by: ['assessedBy', 'sphere', 'relevance'],
        where: {
          profileId,
          status: 'ACTIVE',
          text: { not: null },
          kind: { in: ['POST', 'ARTICLE', 'COMMENT', 'MEDIA'] },
        },
        _count: true,
      }),
    ]);
    const archive = [...posts, ...other];
    const report = computeAudienceReport(input);
    return {
      ...report,
      network: settings?.network ?? null,
      classifications: classifications.map(({ _count, ...group }) => ({ ...group, count: _count })),
      coverage: summarizeCoverage(input, archive),
    };
  }

  async overview(profileId: string) {
    const report = await this.getReport(profileId);
    return summary(report, rememberDirectory(profileId, report.people));
  }

  async peoplePage(profileId: string, body: unknown) {
    const params = directoryQuery.parse(body);
    const index =
      findDirectory(profileId) ??
      rememberDirectory(profileId, computeAudienceReport(await this.loadInput(profileId)).people);
    return pageOf(index, params);
  }

  async employers(profileId: string, revision: string, offset: number) {
    const index =
      findDirectory(profileId) ??
      rememberDirectory(profileId, computeAudienceReport(await this.loadInput(profileId)).people);
    if (index.revision !== revision) throw new AppError(409, 'Your audience changed. Refresh the report.');
    return index.ranked.slice(offset, offset + 50);
  }

  async compare(profileId: string) {
    return this.benchmark(profileId, computeAudienceReport(await this.loadInput(profileId)));
  }

  async benchmark(
    profileId: string,
    own: AudienceReport,
  ): Promise<{ comparedWith: number; rows: BenchmarkRow[] }> {
    const grouped = await prisma.relationship.groupBy({
      by: ['toId'],
      where: { toId: { not: profileId }, status: 'ACTIVE' },
      _count: { _all: true },
      having: { toId: { _count: { gte: MIN_PEER_INTERACTIONS } } },
      orderBy: { _count: { toId: 'desc' } },
      take: PEER_LIMIT,
    });
    const peers = await Promise.all(
      grouped.map(async (g) => computeAudienceReport(await this.loadInput(g.toId))),
    );
    const rank = (label: string, mine: number, pick: (r: AudienceReport) => number): BenchmarkRow => ({
      label,
      percentile: percentileAmong(mine, peers.map(pick)),
    });
    return {
      comparedWith: peers.length,
      rows: peers.length === 0 ? [] : [
        rank('Authenticity', own.scores.authenticity, r => r.scores.authenticity),
        rank('Audience quality (AQS)', own.scores.aqs, r => r.scores.aqs),
        rank('Decision-maker concentration', own.scores.dmScore, r => r.scores.dmScore),
        rank('Audience size', own.stats.followers ?? 0, r => r.stats.followers ?? 0),
      ],
    };
  }

  async importLinkedInResponses(
    profileId: string,
    input: z.infer<typeof linkedInImportSchema>,
  ): Promise<{ imported: number }> {
    await prisma.$transaction(
      input.responses.map((r) => {
        const data = {
          kind: r.kind,
          reactionType: r.reactionType ?? null,
          postRef: r.postRef ?? null,
          postText: r.postText ?? null,
          postedAt: r.postedAt ? new Date(r.postedAt) : null,
          actorName: r.actorName,
          actorHeadline: r.actorHeadline ?? null,
          actorCompany: r.actorCompany ?? null,
          actorIndustry: r.actorIndustry ?? null,
          actorCountry: r.actorCountry ?? null,
          actorFollowers: r.actorFollowers ?? null,
          actorConnections: r.actorConnections ?? null,
          actorVerified: r.actorVerified ?? false,
          actorPremium: r.actorPremium ?? false,
          occurredAt: new Date(r.occurredAt),
        };
        return prisma.linkedInResponse.upsert({
          where: { profileId_externalId: { profileId, externalId: r.externalId } },
          create: { profileId, externalId: r.externalId, ...data },
          update: data,
        });
      }),
    );
    invalidateDirectory(profileId);
    return { imported: input.responses.length };
  }

  getSettings(profileId: string) {
    return prisma.audienceSetting.findUnique({
      where: { profileId },
      select: { linkedinHandle: true, linkedinFollowers: true },
    });
  }

  saveSettings(profileId: string, input: z.infer<typeof audienceSettingsSchema>) {
    return prisma.audienceSetting.upsert({
      where: { profileId },
      create: {
        profileId,
        linkedinHandle: input.linkedinHandle ?? null,
        linkedinFollowers: input.linkedinFollowers ?? null,
      },
      update: input,
    });
  }
}

export const audienceService = new AudienceService();
