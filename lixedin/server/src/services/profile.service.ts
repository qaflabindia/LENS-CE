import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { federationService } from './federation.service.js';

const OWNED_RESOURCE_TYPES = [
  'COMPANY',
  'BRAND',
  'PROJECT',
  'PRODUCT',
  'SERVICE',
  'PROGRAM',
  'SHOWCASE',
  'NEWSLETTER',
  'EVENT',
  'JOB',
] as const;

type OwnedResourceType = typeof OWNED_RESOURCE_TYPES[number];

interface OwnedResourceInput {
  type: OwnedResourceType;
  displayName: string;
  proposedHandle: string;
  tagline?: string;
  description?: string;
  isPublished?: boolean;
}

const PUBLIC_PROFILE_INCLUDE = {
  humanProfile: true,
  personaProfile: true,
  tombstone: true,
  sections: {
    where: { isVisible: true, visibility: 'PUBLIC' as const },
    orderBy: { displayOrder: 'asc' as const },
  },
  trustBadges: { where: { revokedAt: null } },
  verificationAnchors: { orderBy: { anchoredAt: 'desc' as const }, take: 5 },
  outgoingRelations: {
    where: { type: 'OWN' as const, status: 'ACTIVE' as const, to: { isPublished: true, isSuspended: false } },
    include: {
      to: {
        select: {
          id: true,
          handle: true,
          type: true,
          displayName: true,
          tagline: true,
          searchText: true,
        },
      },
    },
    orderBy: { initiatedAt: 'desc' as const },
  },
} as const;

export class ProfileService {
  async getByHandle(handle: string) {
    const profile = await prisma.publicProfile.findUnique({
      where: { handle },
      include: PUBLIC_PROFILE_INCLUDE,
    });
    if (!profile || profile.isSuspended) throw new AppError(404, 'Profile not found');
    if (!profile.isPublished) throw new AppError(404, 'Profile not found');
    return profile;
  }

  async getByDid(did: string) {
    const profile = await prisma.publicProfile.findUnique({
      where: { did },
      include: PUBLIC_PROFILE_INCLUDE,
    });
    if (!profile || profile.isSuspended || !profile.isPublished) {
      throw new AppError(404, 'Profile not found');
    }
    return profile;
  }

  async getOwnerProfile(profileId: string) {
    return prisma.publicProfile.findUnique({
      where: { id: profileId },
      include: {
        humanProfile: true,
        personaProfile: true,
        sections: { orderBy: { displayOrder: 'asc' } },
        trustBadges: true,
        verificationAnchors: { orderBy: { anchoredAt: 'desc' } },
        outgoingRelations: {
          where: { type: 'OWN', status: 'ACTIVE' },
          include: {
            to: {
              include: {
                sections: { orderBy: { displayOrder: 'asc' } },
                trustBadges: { where: { revokedAt: null } },
              },
            },
          },
          orderBy: { initiatedAt: 'desc' },
        },
      },
    });
  }

  async updateProfile(
    profileId: string,
    data: { displayName?: string; tagline?: string; avatarUrl?: string; bannerUrl?: string },
  ) {
    return prisma.publicProfile.update({
      where: { id: profileId },
      data,
      include: { humanProfile: true, personaProfile: true },
    });
  }

  async updateHumanProfile(
    profileId: string,
    data: Partial<{
      firstName: string;
      lastName: string;
      pronouns: string;
      headline: string;
      summary: string;
      location: string;
      country: string;
      industry: string;
      openToWork: boolean;
      openToHire: boolean;
      openToServices: boolean;
      openToProjects: boolean;
      publicEmail: string;
      websiteUrl: string;
    }>,
  ) {
    return prisma.humanProfile.update({ where: { profileId }, data });
  }

  async upsertSection(
    profileId: string,
    sectionType: string,
    data: { data: Record<string, unknown>; displayOrder?: number; visibility?: string },
  ) {
    const section = await prisma.profileSection.upsert({
      where: { profileId_sectionType: { profileId, sectionType: sectionType as never } },
      create: {
        profileId,
        sectionType: sectionType as never,
        displayOrder: data.displayOrder ?? 0,
        visibility: (data.visibility ?? 'PUBLIC') as never,
        data: data.data as never,
      },
      update: {
        data: data.data as never,
        displayOrder: data.displayOrder,
        visibility: data.visibility as never,
      },
    });
    await federationService.syncProfileSections(profileId);
    return section;
  }

  async deleteSection(profileId: string, sectionId: string) {
    const section = await prisma.profileSection.findFirst({
      where: { id: sectionId, profileId },
    });
    if (!section) throw new AppError(404, 'Section not found');
    await prisma.profileSection.delete({ where: { id: sectionId } });
    await federationService.syncProfileSections(profileId);
    return { deleted: true, sectionType: section.sectionType };
  }

  async createAgentProfile(
    accountId: string,
    input: {
      displayName: string;
      proposedHandle: string;
      roleTitle: string;
      rolePurpose: string;
      agentClass: string;
      autonomyLevel: string;
      riskClassification: string;
    },
  ) {
    const { resolveAvailableHandle } = await import('./handle.service.js');
    const handle = await resolveAvailableHandle(input.proposedHandle);

    return prisma.$transaction(async (tx) => {
      const profile = await tx.publicProfile.create({
        data: {
          handle,
          type: 'PERSONA',
          displayName: input.displayName,
          isPublished: false,
          isClaimed: true,
        },
      });

      await tx.personaProfile.create({
        data: {
          profileId: profile.id,
          roleTitle: input.roleTitle,
          rolePurpose: input.rolePurpose,
          agentClass: input.agentClass,
          autonomyLevel: input.autonomyLevel as never,
          riskClassification: input.riskClassification as never,
        },
      });

      await tx.trustBadge.create({
        data: { profileId: profile.id, badgeType: 'SELF_DECLARED', issuedBy: 'lixedin' },
      });

      // Link agent to owner's account
      // The owner (human) profile needs an OWN edge
      const ownerProfile = await tx.publicProfile.findUnique({ where: { accountId } });
      if (ownerProfile) {
        await tx.relationship.create({
          data: {
            fromId: ownerProfile.id,
            toId: profile.id,
            type: 'OWN',
            status: 'ACTIVE',
            role: 'OWNER',
          },
        });
      }

      return profile;
    });
  }

  async createOwnedResource(ownerProfileId: string, input: OwnedResourceInput) {
    if (!OWNED_RESOURCE_TYPES.includes(input.type)) {
      throw new AppError(400, 'Unsupported owned resource type');
    }

    const { resolveAvailableHandle } = await import('./handle.service.js');
    const handle = await resolveAvailableHandle(input.proposedHandle);
    const searchText = this.buildSearchText(input.displayName, input.tagline, input.description);

    const resource = await prisma.$transaction(async (tx) => {
      const resource = await tx.publicProfile.create({
        data: {
          handle,
          type: input.type,
          displayName: input.displayName,
          tagline: input.tagline,
          isPublished: input.isPublished ?? true,
          isClaimed: true,
          searchText,
        },
      });

      await tx.relationship.create({
        data: {
          fromId: ownerProfileId,
          toId: resource.id,
          type: 'OWN',
          status: 'ACTIVE',
          role: 'OWNER',
        },
      });

      await tx.trustBadge.create({
        data: { profileId: resource.id, badgeType: 'SELF_DECLARED', issuedBy: 'lixedin' },
      });

      if (input.description?.trim()) {
        await tx.profileSection.create({
          data: {
            profileId: resource.id,
            sectionType: 'ABOUT',
            displayOrder: 0,
            visibility: 'PUBLIC',
            data: { body: input.description.trim() },
          },
        });
      }

      return resource;
    });
    await federationService.syncProfileSections(resource.id);
    return resource;
  }

  async listOwnedResources(ownerProfileId: string) {
    const relationships = await prisma.relationship.findMany({
      where: { fromId: ownerProfileId, type: 'OWN', status: 'ACTIVE' },
      include: {
        to: {
          include: {
            sections: { orderBy: { displayOrder: 'asc' } },
            trustBadges: { where: { revokedAt: null } },
          },
        },
      },
      orderBy: { initiatedAt: 'desc' },
    });
    return relationships.map(rel => rel.to);
  }

  async updateOwnedResource(
    ownerProfileId: string,
    resourceId: string,
    data: { displayName?: string; tagline?: string; avatarUrl?: string; bannerUrl?: string; isPublished?: boolean },
  ) {
    await this.assertOwnsResource(ownerProfileId, resourceId);
    const current = await prisma.publicProfile.findUnique({
      where: { id: resourceId },
      select: { displayName: true, tagline: true, searchText: true },
    });
    if (!current) throw new AppError(404, 'Resource not found');

    return prisma.publicProfile.update({
      where: { id: resourceId },
      data: {
        ...data,
        searchText: this.buildSearchText(
          data.displayName ?? current.displayName,
          data.tagline ?? current.tagline ?? undefined,
          current.searchText ?? undefined,
        ),
      },
      include: { sections: { orderBy: { displayOrder: 'asc' } } },
    });
  }

  async upsertOwnedResourceSection(
    ownerProfileId: string,
    resourceId: string,
    sectionType: string,
    data: { data: Record<string, unknown>; displayOrder?: number; visibility?: string },
  ) {
    await this.assertOwnsResource(ownerProfileId, resourceId);
    const section = await this.upsertSection(resourceId, sectionType, data);
    await this.refreshResourceSearchText(resourceId);
    return section;
  }

  async deleteOwnedResourceSection(ownerProfileId: string, resourceId: string, sectionId: string) {
    await this.assertOwnsResource(ownerProfileId, resourceId);
    const result = await this.deleteSection(resourceId, sectionId);
    await this.refreshResourceSearchText(resourceId);
    return result;
  }

  async addRecommendation(
    ownerProfileId: string,
    resourceId: string,
    input: { recommenderHandle: string; body: string; relationshipContext?: string; displayOrder?: number },
  ) {
    await this.assertOwnsResource(ownerProfileId, resourceId);
    const recommender = await prisma.publicProfile.findUnique({ where: { handle: input.recommenderHandle } });
    if (!recommender || !recommender.isPublished) throw new AppError(404, 'Recommender profile not found');
    if (recommender.id === resourceId) throw new AppError(400, 'Resource cannot recommend itself');

    await prisma.relationship.upsert({
      where: { fromId_toId_type: { fromId: recommender.id, toId: resourceId, type: 'RECOMMEND' } },
      create: {
        fromId: recommender.id,
        toId: resourceId,
        type: 'RECOMMEND',
        status: 'ACTIVE',
        note: input.body,
        role: input.relationshipContext,
      },
      update: { status: 'ACTIVE', note: input.body, role: input.relationshipContext, endedAt: null },
    });

    const existing = await prisma.profileSection.findUnique({
      where: { profileId_sectionType: { profileId: resourceId, sectionType: 'RECOMMENDATIONS' } },
    });
    const items = Array.isArray((existing?.data as { items?: unknown[] } | null)?.items)
      ? [...((existing?.data as { items: unknown[] }).items)]
      : [];
    items.push({
      recommenderHandle: recommender.handle,
      recommenderName: recommender.displayName,
      relationshipContext: input.relationshipContext,
      body: input.body,
      recommendedAt: new Date().toISOString(),
    });

    const section = await prisma.profileSection.upsert({
      where: { profileId_sectionType: { profileId: resourceId, sectionType: 'RECOMMENDATIONS' } },
      create: {
        profileId: resourceId,
        sectionType: 'RECOMMENDATIONS',
        displayOrder: input.displayOrder ?? 50,
        visibility: 'PUBLIC',
        data: { items } as never,
      },
      update: {
        data: { items } as never,
        visibility: 'PUBLIC',
      },
    });
    await this.refreshResourceSearchText(resourceId);
    return section;
  }

  async getProofByHash(dltHash: string) {
    const anchor = await prisma.verificationAnchor.findUnique({
      where: { dltHash },
      include: { profile: { select: { handle: true, did: true, type: true } } },
    });
    if (!anchor) throw new AppError(404, 'Verification anchor not found');
    return anchor;
  }

  async getAnalytics(profileId: string, window: '7d' | '30d' | '90d' = '30d') {
    const days = window === '7d' ? 7 : window === '90d' ? 90 : 30;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    return prisma.analyticsSnapshot.findMany({
      where: { profileId, windowStart: { gte: since } },
      orderBy: { windowStart: 'desc' },
    });
  }

  private async assertOwnsResource(ownerProfileId: string, resourceId: string) {
    const rel = await prisma.relationship.findUnique({
      where: { fromId_toId_type: { fromId: ownerProfileId, toId: resourceId, type: 'OWN' } },
      include: { to: true },
    });
    if (!rel || rel.status !== 'ACTIVE') throw new AppError(403, 'You do not own this resource');
    if (!OWNED_RESOURCE_TYPES.includes(rel.to.type as OwnedResourceType)) {
      throw new AppError(400, 'Profile is not an owned rich-profile resource');
    }
  }

  private async refreshResourceSearchText(resourceId: string) {
    const profile = await prisma.publicProfile.findUnique({
      where: { id: resourceId },
      include: { sections: { where: { isVisible: true, visibility: 'PUBLIC' } } },
    });
    if (!profile) return;
    await prisma.publicProfile.update({
      where: { id: resourceId },
      data: {
        searchText: this.buildSearchText(
          profile.displayName,
          profile.tagline ?? undefined,
          profile.sections.map(section => JSON.stringify(section.data)).join(' '),
        ),
      },
    });
  }

  private buildSearchText(...parts: Array<string | undefined>) {
    return parts.filter(Boolean).join(' ');
  }
}

export const profileService = new ProfileService();
