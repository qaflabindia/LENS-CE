import { networkService } from './network.service.js';
import prisma from '../lib/prisma.js';
import { Prisma, type ProfileType, type TrustBadgeType } from '@prisma/client';

export interface SearchParams {
  network?: { viewerId: string; layer: 'FIRST' | 'SECOND' | 'THIRD' };
  query?: string;
  type?: ProfileType;
  trustTier?: TrustBadgeType;
  page?: number;
  limit?: number;
}

export class SearchService {
  async search(params: SearchParams) {
    const { query, type, trustTier, page = 1, limit = 20 } = params;
    const take = Math.min(limit, 50);
    const skip = (page - 1) * take;
    const normalizedQuery = query?.trim();

    const ids = params.network ? await networkService.layerFilter(params.network.viewerId, params.network.layer) : undefined;
    if (ids?.in?.length === 0) return { data: [], total: 0, page, limit: take, hasMore: false };

    if (normalizedQuery) {
      const filters: Prisma.Sql[] = [
        Prisma.sql`p."isPublished" = true`,
        Prisma.sql`p."isSuspended" = false`,
        Prisma.sql`(p."search_vector" @@ websearch_to_tsquery('simple', ${normalizedQuery})
          OR strpos(lower(p."displayName"), lower(${normalizedQuery})) > 0
          OR strpos(lower(p.handle), lower(${normalizedQuery})) > 0
          OR EXISTS (SELECT 1 FROM human_profiles h WHERE h."profileId" = p.id
            AND strpos(lower(h.headline), lower(${normalizedQuery})) > 0)
          OR EXISTS (SELECT 1 FROM profile_sections s WHERE s."profileId" = p.id
            AND s."isVisible" AND s.visibility = 'PUBLIC' AND s."sectionType" IN ('SKILLS','IT_SKILLS')
            AND EXISTS (SELECT 1 FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(s.data->'items') = 'array' THEN s.data->'items' ELSE '[]'::jsonb END
            ) skill WHERE strpos(lower(coalesce(skill->>'skillName', skill->>'name')), lower(${normalizedQuery})) > 0)))`,
      ];

      if (ids?.in) filters.push(Prisma.sql`p.id IN (${Prisma.join(ids.in)})`);
      if (ids?.notIn) filters.push(Prisma.sql`p.id NOT IN (${Prisma.join(ids.notIn)})`);
      if (type) filters.push(Prisma.sql`p."type"::text = ${type}`);
      if (trustTier) {
        filters.push(Prisma.sql`EXISTS (
          SELECT 1
          FROM trust_badges tb
          WHERE tb."profileId" = p.id
            AND tb."badgeType"::text = ${trustTier}
            AND tb."revokedAt" IS NULL
        )`);
      }

      const where = Prisma.join(filters, ' AND ');
      const ranked = await prisma.$queryRaw<Array<{ id: string; rank: number }>>(Prisma.sql`
        SELECT
          p.id,
          ts_rank_cd(
            p."search_vector",
            websearch_to_tsquery('simple', ${normalizedQuery})
          ) AS rank
        FROM public_profiles p
        WHERE ${where}
        ORDER BY rank DESC, p."updatedAt" DESC
        LIMIT ${take}
        OFFSET ${skip}
      `);

      const [{ count }] = await prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS count
        FROM public_profiles p
        WHERE ${where}
      `);

      const byId = new Map(ranked.map((row, index) => [row.id, index]));
      const results = await prisma.publicProfile.findMany({
        where: { id: { in: ranked.map(row => row.id) } },
        include: {
          humanProfile: { select: { firstName: true, lastName: true, headline: true, location: true } },
          personaProfile: { select: { roleTitle: true, agentClass: true, autonomyLevel: true } },
          trustBadges: { where: { revokedAt: null }, select: { badgeType: true } },
        },
      });
      results.sort((a, b) => (byId.get(a.id) ?? 0) - (byId.get(b.id) ?? 0));

      const total = Number(count);
      return {
        data: results,
        total,
        page,
        limit: take,
        hasMore: skip + take < total,
      };
    }

    const where = {
      isPublished: true,
      isSuspended: false,
      ...(type ? { type } : {}),
      id: ids,
      ...(trustTier
        ? { trustBadges: { some: { badgeType: trustTier, revokedAt: null } } }
        : {}),
    };

    const [results, total] = await Promise.all([
      prisma.publicProfile.findMany({
        where,
        include: {
          humanProfile: { select: { firstName: true, lastName: true, headline: true, location: true } },
          personaProfile: { select: { roleTitle: true, agentClass: true, autonomyLevel: true } },
          trustBadges: { where: { revokedAt: null }, select: { badgeType: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take,
        skip,
      }),
      prisma.publicProfile.count({ where }),
    ]);

    return {
      data: results,
      total,
      page,
      limit: take,
      hasMore: skip + take < total,
    };
  }
}

export const searchService = new SearchService();
