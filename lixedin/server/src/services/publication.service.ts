import type { TrustedPublisher } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { resolveAvailableHandle } from './handle.service.js';
import { federationService } from './federation.service.js';
import { AppError } from '../middleware/errorHandler.js';
import type {
  LixedinPublicationPackage,
  HumanPublicPayload,
  PersonaPublicPayload,
} from '../types/index.js';

export interface IngestResult {
  handle: string;
  publicUrl: string;
  trustTier: string;
  packageId: string;
}

export class PublicationService {
  async ingestHumanProfile(
    pkg: LixedinPublicationPackage,
    publisher: TrustedPublisher,
    rawPackageHash: string,
  ): Promise<IngestResult> {
    return this.ingest(pkg, publisher, rawPackageHash, 'HUMAN');
  }

  async ingestAgentProfile(
    pkg: LixedinPublicationPackage,
    publisher: TrustedPublisher,
    rawPackageHash: string,
  ): Promise<IngestResult> {
    return this.ingest(pkg, publisher, rawPackageHash, 'PERSONA');
  }

  private async ingest(
    pkg: LixedinPublicationPackage,
    publisher: TrustedPublisher,
    rawPackageHash: string,
    expectedType: 'HUMAN' | 'PERSONA',
  ): Promise<IngestResult> {
    const prefix = expectedType === 'HUMAN' ? 'HUMAN' : 'AGENT';
    if (pkg.subjectType !== expectedType || ![`${prefix}_PROFILE_PUBLISH`, `${prefix}_PROFILE_UPDATE`].includes(pkg.eventType)) {
      throw new AppError(400, 'Publication type does not match the endpoint');
    }
    if (pkg.sourceTenantDid !== publisher.tenantDid) throw new AppError(403, 'Publisher mismatch');
    // Check for duplicate package
    const existingLog = await prisma.publicationEventLog.findUnique({
      where: { packageId: pkg.packageId },
    });
    if (existingLog && (existingLog.sourceTenantDid !== publisher.tenantDid || existingLog.subjectDid !== pkg.subjectDid ||
      existingLog.processingStatus !== 'FAILED')) {
      throw new AppError(409, 'Package already processed');
    }

    // Create or update the audit log entry
    const logEntry = await prisma.publicationEventLog.upsert({
      where: { packageId: pkg.packageId },
      create: {
        packageId: pkg.packageId,
        eventType: pkg.eventType as never,
        sourceTenantDid: pkg.sourceTenantDid,
        subjectDid: pkg.subjectDid,
        subjectType: expectedType,
        processingStatus: 'PROCESSING',
        rawPackageHash,
      },
      update: { processingStatus: 'PROCESSING' },
    });

    try {
      const result = await prisma.$transaction(async (tx) => {
        // Find or create the public profile
        let profile = await tx.publicProfile.findUnique({
          where: { did: pkg.subjectDid },
        });

        let handle: string;

        if (profile) {
          const issuer = await tx.trustBadge.findUnique({
            where: { profileId_badgeType: { profileId: profile.id, badgeType: 'LENS_VERIFIED' } },
          });
          if (issuer?.issuedBy !== publisher.tenantDid || profile.type !== expectedType) {
            throw new AppError(403, 'This publisher does not own the profile');
          }
          handle = profile.handle;
          // Update existing
          profile = await tx.publicProfile.update({
            where: { id: profile.id },
            data: {
              displayName: this.extractDisplayName(pkg.publicPayload, expectedType),
              isPublished: true,
              searchText: this.buildSearchText(pkg.publicPayload, expectedType),
              updatedAt: new Date(),
            },
          });
        } else {
          handle = await resolveAvailableHandle(pkg.proposedHandle);
          profile = await tx.publicProfile.create({
            data: {
              handle,
              type: expectedType,
              displayName: this.extractDisplayName(pkg.publicPayload, expectedType),
              did: pkg.subjectDid,
              isPublished: true,
              isClaimed: false,
              searchText: this.buildSearchText(pkg.publicPayload, expectedType),
            },
          });
        }

        // Upsert type-specific profile
        if (expectedType === 'HUMAN') {
          const p = pkg.publicPayload as HumanPublicPayload;
          await tx.humanProfile.upsert({
            where: { profileId: profile.id },
            create: {
              profileId: profile.id,
              firstName: p.firstName,
              lastName: p.lastName,
              pronouns: p.pronouns,
              headline: p.headline,
              summary: p.summary,
              location: p.location,
              country: p.country,
              industry: p.industry,
              openToWork: p.openTo.work,
              openToHire: p.openTo.hire,
              openToServices: p.openTo.services,
              openToProjects: p.openTo.projects,
              publicEmail: p.publicEmail,
              websiteUrl: p.websiteUrl,
            },
            update: {
              firstName: p.firstName,
              lastName: p.lastName,
              pronouns: p.pronouns,
              headline: p.headline,
              summary: p.summary,
              location: p.location,
              country: p.country,
              industry: p.industry,
              openToWork: p.openTo.work,
              openToHire: p.openTo.hire,
              openToServices: p.openTo.services,
              openToProjects: p.openTo.projects,
              publicEmail: p.publicEmail,
              websiteUrl: p.websiteUrl,
            },
          });
        } else {
          const p = pkg.publicPayload as PersonaPublicPayload;
          await tx.personaProfile.upsert({
            where: { profileId: profile.id },
            create: {
              profileId: profile.id,
              roleTitle: p.roleTitle,
              rolePurpose: p.rolePurpose,
              capabilitySummary: p.capabilitySummary,
              agentClass: p.agentClass,
              agentVersion: p.agentVersion,
              autonomyLevel: p.autonomyLevel as never,
              riskClassification: p.riskClassification as never,
              trustScore: p.trustScore,
              certificationStatus: p.certificationStatus as never,
              auditStatus: p.auditStatus as never,
              governanceSummary: p.governanceSummary,
              ownerOrgHandle: p.ownerOrgHandle,
              supervisorHandle: p.supervisorHandle,
            },
            update: {
              roleTitle: p.roleTitle,
              rolePurpose: p.rolePurpose,
              capabilitySummary: p.capabilitySummary,
              agentClass: p.agentClass,
              agentVersion: p.agentVersion,
              autonomyLevel: p.autonomyLevel as never,
              riskClassification: p.riskClassification as never,
              trustScore: p.trustScore,
              certificationStatus: p.certificationStatus as never,
              auditStatus: p.auditStatus as never,
              governanceSummary: p.governanceSummary,
              ownerOrgHandle: p.ownerOrgHandle,
              supervisorHandle: p.supervisorHandle,
            },
          });
        }

        const incomingSectionTypes = pkg.publicPayload.sections.map(section => section.sectionType);
        await tx.profileSection.deleteMany({
          where: {
            profileId: profile.id,
            ...(incomingSectionTypes.length > 0
              ? { sectionType: { notIn: incomingSectionTypes as never[] } }
              : {}),
          },
        });

        // Sync sections
        for (const section of pkg.publicPayload.sections) {
          await tx.profileSection.upsert({
            where: {
              profileId_sectionType: {
                profileId: profile.id,
                sectionType: section.sectionType as never,
              },
            },
            create: {
              profileId: profile.id,
              sectionType: section.sectionType as never,
              displayOrder: section.displayOrder,
              visibility: section.visibility as never,
              data: section.data as never,
            },
            update: {
              displayOrder: section.displayOrder,
              visibility: section.visibility as never,
              data: section.data as never,
            },
          });
        }

        // Grant trust badges
        const badges: Array<'LENS_VERIFIED' | 'DLT_ANCHORED'> = ['LENS_VERIFIED'];
        if (pkg.dltProof) badges.push('DLT_ANCHORED');

        for (const badgeType of badges) {
          await tx.trustBadge.upsert({
            where: { profileId_badgeType: { profileId: profile.id, badgeType } },
            create: { profileId: profile.id, badgeType, issuedBy: publisher.tenantDid },
            update: { revokedAt: null, issuedBy: publisher.tenantDid },
          });
        }

        // Write DLT anchor if present
        if (pkg.dltProof) {
          const existing = await tx.verificationAnchor.findUnique({
            where: { dltHash: pkg.dltProof.hash },
          });
          if (!existing) {
            await tx.verificationAnchor.create({
              data: {
                profileId: profile.id,
                dltHash: pkg.dltProof.hash,
                sourceTenantDid: pkg.sourceTenantDid,
                chainId: pkg.dltProof.chainId,
                blockNumber: pkg.dltProof.blockNumber,
                trustTier: 'DLT_ANCHORED',
                eventType: 'INITIAL',
                anchoredAt: new Date(pkg.dltProof.anchoredAt),
              },
            });
          }
        }

        return { profile, handle };
      });

      await federationService.syncProfileSections(result.profile.id);

      // Mark completed + update publisher stats
      await Promise.all([
        prisma.publicationEventLog.update({
          where: { id: logEntry.id },
          data: {
            processingStatus: 'COMPLETED',
            subjectHandle: result.handle,
            processedAt: new Date(),
          },
        }),
        prisma.trustedPublisher.update({
          where: { tenantDid: publisher.tenantDid },
          data: {
            lastPublishedAt: new Date(),
            publicationCount: { increment: 1 },
          },
        }),
      ]);

      const trustTier = pkg.dltProof ? 'DLT_ANCHORED' : 'LENS_VERIFIED';
      return {
        handle: result.handle,
        publicUrl: `/api/public/${expectedType === 'HUMAN' ? 'humans' : 'agents'}/${result.handle}`,
        trustTier,
        packageId: pkg.packageId,
      };
    } catch (err) {
      await prisma.publicationEventLog.update({
        where: { id: logEntry.id },
        data: {
          processingStatus: 'FAILED',
          failureReason: err instanceof Error ? err.message : String(err),
        },
      });
      throw err;
    }
  }

  async unpublish(
    subjectDid: string,
    reason: string,
    requestedBy: string,
    packageId: string,
    rawPackageHash: string,
    sourceTenantDid: string,
  ): Promise<{ tombstoned: boolean; handle: string }> {
    const profile = await prisma.publicProfile.findUnique({
      where: { did: subjectDid },
    });
    if (!profile) throw new AppError(404, 'Profile not found');
    const issuer = await prisma.trustBadge.findUnique({
      where: { profileId_badgeType: { profileId: profile.id, badgeType: 'LENS_VERIFIED' } },
    });
    if (issuer?.issuedBy !== sourceTenantDid) throw new AppError(403, 'This publisher does not own the profile');

    await prisma.$transaction(async (tx) => {
      // Mark unpublished
      await tx.publicProfile.update({
        where: { id: profile.id },
        data: { isPublished: false },
      });

      // Create tombstone (preserves handle reservation)
      await tx.profileTombstone.upsert({
        where: { profileId: profile.id },
        create: {
          profileId: profile.id,
          handle: profile.handle,
          did: profile.did,
          reason: reason as never,
          requestedBy,
        },
        update: {
          reason: reason as never,
          requestedBy,
          tombstonedAt: new Date(),
        },
      });

      // Audit log
      await tx.publicationEventLog.create({
        data: {
          packageId,
          eventType: 'UNPUBLISH',
          sourceTenantDid,
          subjectDid,
          subjectHandle: profile.handle,
          subjectType: profile.type,
          processingStatus: 'COMPLETED',
          rawPackageHash,
          processedAt: new Date(),
        },
      });
    });

    return { tombstoned: true, handle: profile.handle };
  }

  private extractDisplayName(
    payload: HumanPublicPayload | PersonaPublicPayload,
    type: 'HUMAN' | 'PERSONA',
  ): string {
    if (type === 'HUMAN') {
      const p = payload as HumanPublicPayload;
      return `${p.firstName} ${p.lastName}`.trim();
    }
    return (payload as PersonaPublicPayload).roleTitle;
  }

  private buildSearchText(
    payload: HumanPublicPayload | PersonaPublicPayload,
    type: 'HUMAN' | 'PERSONA',
  ): string {
    const parts: string[] = [];
    if (type === 'HUMAN') {
      const p = payload as HumanPublicPayload;
      parts.push(p.firstName, p.lastName, p.headline ?? '', p.summary ?? '', p.industry ?? '');
    } else {
      const p = payload as PersonaPublicPayload;
      parts.push(p.roleTitle, p.rolePurpose, p.capabilitySummary ?? '', p.agentClass);
    }
    // Include section skill/tag names
    for (const s of payload.sections) {
      if (s.visibility !== 'PUBLIC') continue;
      if (s.sectionType === 'SKILLS' || s.sectionType === 'CAPABILITIES') {
        const items = (s.data as Record<string, unknown>).items;
        if (Array.isArray(items)) {
          for (const item of items) {
            if (typeof item === 'object' && item !== null && 'name' in item) {
              parts.push(String((item as { name: unknown }).name));
            }
          }
        }
      }
    }
    return parts.filter(Boolean).join(' ');
  }
}

export const publicationService = new PublicationService();
