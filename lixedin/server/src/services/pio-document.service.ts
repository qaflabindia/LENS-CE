import { publicSectionData } from './public-section.js';
import prisma from '../lib/prisma.js';
import { profileService } from './profile.service.js';
import { networkService } from './network.service.js';
import type { PioPublicDocument, PioSubjectType } from '../types/index.js';

type PublicProfileRecord = Awaited<ReturnType<typeof profileService.getByHandle>>;

export class PioDocumentService {
  async getByHandle(handle: string, viewerProfileId?: string | null): Promise<PioPublicDocument> {
    const profile = await profileService.getByHandle(handle);
    const [latestPublication, network] = await Promise.all([
      profile.did ? prisma.publicationEventLog.findFirst({
        where: { subjectDid: profile.did, processingStatus: 'COMPLETED' },
        orderBy: { processedAt: 'desc' },
      }) : null,
      networkService.computeContext(viewerProfileId, profile.id, profile.did),
    ]);

    return this.toDocument(profile, latestPublication, network);
  }

  async getByDid(did: string, viewerProfileId?: string | null): Promise<PioPublicDocument> {
    const profile = await profileService.getByDid(did);
    const [latestPublication, network] = await Promise.all([
      profile.did ? prisma.publicationEventLog.findFirst({
        where: { subjectDid: profile.did, processingStatus: 'COMPLETED' },
        orderBy: { processedAt: 'desc' },
      }) : null,
      networkService.computeContext(viewerProfileId, profile.id, profile.did),
    ]);

    return this.toDocument(profile, latestPublication, network);
  }

  private toDocument(
    profile: PublicProfileRecord,
    latestPublication: {
      packageId: string;
      sourceTenantDid: string;
      processedAt: Date | null;
      eventType: string;
    } | null,
    network?: import('../types/index.js').PioNetworkContext,
  ): PioPublicDocument {
    const headline = this.headline(profile);
    const summary = this.summary(profile);
    const badges = profile.trustBadges.map(badge => ({
      id: badge.id,
      type: badge.badgeType,
      issuer: badge.issuedBy,
      issuedAt: badge.issuedAt.toISOString(),
      expiresAt: badge.expiresAt?.toISOString() ?? null,
      revokedAt: badge.revokedAt?.toISOString() ?? null,
      proofHash: null,
    }));
    const anchors = profile.verificationAnchors.map(anchor => ({
      id: anchor.id,
      dltHash: anchor.dltHash,
      sourceTenantDid: anchor.sourceTenantDid,
      chainId: anchor.chainId,
      blockNumber: anchor.blockNumber,
      eventType: anchor.eventType,
      anchoredAt: anchor.anchoredAt.toISOString(),
    }));
    const verificationStatus = this.verificationStatus(profile);
    const affiliations = this.affiliations(profile);

    return {
      schemaVersion: '1.0',
      pioDid: profile.did ?? profile.id,
      subjectType: profile.type as PioSubjectType,
      handle: profile.handle,
      header: {
        displayName: profile.displayName,
        headline,
        summary,
        location: profile.humanProfile?.location ?? null,
        profileLanguage: 'English',
        publicUrl: `/${profile.handle}`,
        avatarUrl: profile.avatarUrl,
        bannerUrl: profile.bannerUrl,
        currentOrganization: affiliations.find(affiliation => affiliation.status === 'ACTIVE')?.tenantName ?? null,
        trustScore: profile.personaProfile?.trustScore ?? null,
        verificationStatus,
      },
      affiliations,
      sections: profile.sections.map(section => ({
        id: section.id,
        sectionType: section.sectionType,
        displayOrder: section.displayOrder,
        visibility: section.visibility,
        data: publicSectionData(section.data) as Record<string, unknown>,
      })),
      ownedResources: profile.outgoingRelations.map(relation => ({
        id: relation.to.id,
        handle: relation.to.handle,
        type: relation.to.type as PioSubjectType,
        displayName: relation.to.displayName,
        summary: relation.to.tagline,
        safetyLabel: 'Public-safe owned resource',
        publicUrl: `/${relation.to.handle}`,
      })),
      attestations: badges,
      trust: { badges, anchors },
      network: network ?? {
        layer: 'THIRD',
        label: '3rd Layer',
        reason: 'Open Exchange discovery',
        mutualCount: 0,
        tenantBridge: null,
        allowedActions: ['VIEW_PROFILE', 'VIEW_PROOF', 'FOLLOW', 'CONNECT'],
      },
      version: {
        current: !profile.tombstone,
        packageId: latestPublication?.packageId ?? null,
        sourceTenantDid: latestPublication?.sourceTenantDid ?? anchors[0]?.sourceTenantDid ?? null,
        issuedAt: latestPublication?.processedAt?.toISOString() ?? anchors[0]?.anchoredAt ?? profile.updatedAt.toISOString(),
        supersededBy: null,
        revokedAt: profile.tombstone?.tombstonedAt.toISOString() ?? null,
      },
    };
  }

  private headline(profile: PublicProfileRecord): string | null {
    if (profile.humanProfile?.headline) return profile.humanProfile.headline;
    if (profile.personaProfile?.roleTitle) return profile.personaProfile.roleTitle;
    return profile.tagline ?? null;
  }

  private summary(profile: PublicProfileRecord): string | null {
    if (profile.humanProfile?.summary) return profile.humanProfile.summary;
    if (profile.personaProfile?.rolePurpose) return profile.personaProfile.rolePurpose;
    const about = profile.sections.find(section => section.sectionType === 'ABOUT')?.data;
    return about && typeof about === 'object' && !Array.isArray(about) && typeof about.body === 'string'
      ? about.body : null;
  }

  private verificationStatus(profile: PublicProfileRecord): PioPublicDocument['header']['verificationStatus'] {
    if (profile.isSuspended) return 'SUSPENDED';
    if (profile.trustBadges.some(badge => badge.badgeType === 'CERTIFIED')) return 'CERTIFIED';
    if (profile.trustBadges.some(badge => badge.badgeType === 'DLT_ANCHORED')) return 'DLT_ANCHORED';
    if (profile.trustBadges.some(badge => badge.badgeType === 'LENS_VERIFIED')) return 'LENS_VERIFIED';
    return 'SELF_DECLARED';
  }

  private affiliations(profile: PublicProfileRecord): PioPublicDocument['affiliations'] {
    const affiliations: PioPublicDocument['affiliations'] = [];

    for (const section of profile.sections) {
      if (section.sectionType !== 'EXPERIENCE') continue;
      const data = section.data as { items?: unknown };
      if (!Array.isArray(data.items)) continue;

      data.items.forEach((item, index) => {
        if (!item || typeof item !== 'object') return;
        const record = item as Record<string, unknown>;
        const tenantName = typeof record.company === 'string' ? record.company : null;
        if (!tenantName) return;
        const role = typeof record.title === 'string' ? record.title : null;
        const isCurrent = record.isCurrent === true;
        affiliations.push({
          id: `${profile.id}-employment-${index}`,
          tenantDid: null,
          tenantName,
          role,
          status: isCurrent ? 'ACTIVE' : 'HISTORICAL',
          source: 'EMPLOYMENT',
          issuedAt: typeof record.startDate === 'string' ? record.startDate : null,
          revokedAt: typeof record.endDate === 'string' ? record.endDate : null,
        });
      });
    }

    if (profile.personaProfile?.ownerOrgHandle) {
      affiliations.push({
        id: `${profile.id}-owner-org`,
        tenantDid: null,
        tenantName: profile.personaProfile.ownerOrgHandle,
        role: 'Owner organization',
        status: 'ACTIVE',
        source: 'OWNER_ORG',
        issuedAt: profile.createdAt.toISOString(),
        revokedAt: null,
      });
    }

    return affiliations;
  }
}

export const pioDocumentService = new PioDocumentService();
