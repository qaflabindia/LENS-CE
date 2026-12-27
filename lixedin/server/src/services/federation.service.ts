import type {
  ClaimSourceType,
  ClaimStatus,
  DisclosureAudience,
  Prisma,
  ProfessionalClaimType,
  ProfileType,
  SectionVisibility,
} from '@prisma/client';
import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';

export interface LegacySectionInput {
  id: string;
  sectionType: string;
  displayOrder: number;
  visibility: SectionVisibility;
  data: unknown;
}

export interface LegacyClaimDraft {
  legacyKey: string;
  type: ProfessionalClaimType;
  title: string;
  value: Record<string, unknown>;
  displayOrder: number;
  audience: DisclosureAudience;
  sourceType: ClaimSourceType;
}

export interface CreateClaimInput {
  type: ProfessionalClaimType;
  title: string;
  summary?: string;
  value: Record<string, unknown>;
  status?: ClaimStatus;
  validFrom?: Date;
  validUntil?: Date;
  displayOrder?: number;
  audience?: DisclosureAudience;
}

export interface UpdateClaimInput {
  title?: string;
  summary?: string | null;
  value?: Record<string, unknown>;
  status?: ClaimStatus;
  validFrom?: Date | null;
  validUntil?: Date | null;
  displayOrder?: number;
  audience?: DisclosureAudience;
}

const SECTION_CLAIM_TYPES: Partial<Record<string, ProfessionalClaimType>> = {
  ABOUT: 'IDENTITY_SUMMARY',
  EXPERIENCE: 'EXPERIENCE',
  EDUCATION: 'QUALIFICATION',
  SKILLS: 'SKILL',
  IT_SKILLS: 'SKILL',
  PROJECTS: 'PROJECT_CONTRIBUTION',
  SERVICES: 'SERVICE_OFFERING',
  PUBLICATIONS: 'PUBLICATION',
  PRESENTATIONS: 'PUBLICATION',
  PATENTS: 'ACHIEVEMENT',
  RECOMMENDATIONS: 'ACHIEVEMENT',
  VOLUNTEERING: 'VOLUNTEERING',
  HONORS: 'ACHIEVEMENT',
  LANGUAGES: 'LANGUAGE',
  WORK_SAMPLES: 'ACHIEVEMENT',
  ONLINE_PROFILES: 'IDENTITY_SUMMARY',
  INTERESTS: 'INTEREST',
  CERTIFICATIONS: 'CERTIFICATION',
};

const TITLE_FIELDS = [
  'title',
  'roleTitle',
  'name',
  'degree',
  'certificationName',
  'school',
  'company',
  'orgName',
  'body',
  'platform',
  'profileName',
  'language',
] as const;

function sourceTypeFor(profileType: ProfileType): ClaimSourceType {
  if (profileType === 'PERSONA') return 'AGENT';
  if (profileType === 'COMPANY' || profileType === 'BRAND') return 'ORGANIZATION';
  return 'SELF';
}

function audienceFor(visibility: SectionVisibility): DisclosureAudience {
  if (visibility === 'PUBLIC') return 'PUBLIC';
  if (visibility === 'CONNECTIONS_ONLY') return 'NETWORK';
  return 'PRIVATE';
}

function recordValue(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return { value };
}

function claimTitle(type: ProfessionalClaimType, value: Record<string, unknown>): string {
  for (const field of TITLE_FIELDS) {
    const candidate = value[field];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim().slice(0, 180);
  }
  return type.replace(/_/g, ' ').toLowerCase().replace(/^./, character => character.toUpperCase());
}

function legacyItemKey(index: number, value: Record<string, unknown>): string {
  const sourceId = value.sourceId;
  if (typeof sourceId === 'string' && sourceId.trim()) return sourceId.trim();
  return String(index);
}

export function mapLegacySections(
  profileId: string,
  profileType: ProfileType,
  sections: LegacySectionInput[],
): LegacyClaimDraft[] {
  return sections.flatMap(section => {
    const claimType = SECTION_CLAIM_TYPES[section.sectionType];
    if (!claimType) return [];

    const sectionRecord = recordValue(section.data);
    const rawItems = Array.isArray(sectionRecord.items) ? sectionRecord.items : [section.data];

    return rawItems.map((item, index) => {
      const value = recordValue(item);
      return {
        legacyKey: `${profileId}:legacy:${section.id}:${legacyItemKey(index, value)}`,
        type: claimType,
        title: claimTitle(claimType, value),
        value,
        displayOrder: section.displayOrder + index,
        audience: audienceFor(section.visibility),
        sourceType: sourceTypeFor(profileType),
      };
    });
  });
}

export class FederationService {
  async listOwnerClaims(profileId: string) {
    return prisma.professionalClaim.findMany({
      where: { subjectId: profileId },
      include: {
        disclosurePolicy: true,
        evidenceLinks: { include: { evidence: true } },
        attestations: { include: { issuer: { select: { id: true, handle: true, displayName: true, type: true } } } },
      },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async listPublicClaims(profileId: string) {
    return prisma.professionalClaim.findMany({
      where: {
        subjectId: profileId,
        status: { in: ['ASSERTED', 'CORROBORATED', 'VERIFIED'] },
        disclosurePolicy: { audience: 'PUBLIC' },
      },
      include: {
        disclosurePolicy: true,
        evidenceLinks: {
          where: { evidence: { disclosurePolicy: { audience: 'PUBLIC' } } },
          include: { evidence: true },
        },
        attestations: {
          where: { status: 'ACTIVE' },
          include: { issuer: { select: { id: true, handle: true, displayName: true, type: true } } },
        },
      },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async createClaim(profileId: string, input: CreateClaimInput) {
    const policy = await this.getOrCreatePolicy(profileId, input.audience ?? 'PRIVATE');
    return prisma.professionalClaim.create({
      data: {
        subjectId: profileId,
        assertedById: profileId,
        type: input.type,
        title: input.title,
        summary: input.summary,
        value: input.value as Prisma.InputJsonValue,
        status: input.status ?? 'DRAFT',
        sourceType: sourceTypeFor(await this.getProfileType(profileId)),
        validFrom: input.validFrom,
        validUntil: input.validUntil,
        displayOrder: input.displayOrder ?? 0,
        disclosurePolicyId: policy.id,
      },
      include: { disclosurePolicy: true },
    });
  }

  async updateClaim(profileId: string, claimId: string, input: UpdateClaimInput) {
    const claim = await prisma.professionalClaim.findFirst({ where: { id: claimId, subjectId: profileId } });
    if (!claim) throw new AppError(404, 'Claim not found');
    const policy = input.audience ? await this.getOrCreatePolicy(profileId, input.audience) : null;

    return prisma.professionalClaim.update({
      where: { id: claimId },
      data: {
        title: input.title,
        summary: input.summary,
        value: input.value as Prisma.InputJsonValue | undefined,
        status: input.status,
        validFrom: input.validFrom,
        validUntil: input.validUntil,
        displayOrder: input.displayOrder,
        disclosurePolicyId: policy?.id,
      },
      include: { disclosurePolicy: true },
    });
  }

  async deleteClaim(profileId: string, claimId: string) {
    const result = await prisma.professionalClaim.deleteMany({ where: { id: claimId, subjectId: profileId } });
    if (result.count === 0) throw new AppError(404, 'Claim not found');
    return { deleted: true };
  }

  async syncProfileSections(profileId: string) {
    const profile = await prisma.publicProfile.findUnique({
      where: { id: profileId },
      include: { sections: true },
    });
    if (!profile) throw new AppError(404, 'Profile not found');

    const drafts = mapLegacySections(profile.id, profile.type, profile.sections);
    const policies = new Map<DisclosureAudience, string>();
    for (const audience of new Set(drafts.map(draft => draft.audience))) {
      policies.set(audience, (await this.getOrCreatePolicy(profileId, audience)).id);
    }

    await prisma.$transaction([
      ...drafts.map(draft => prisma.professionalClaim.upsert({
        where: { legacyKey: draft.legacyKey },
        create: {
          subjectId: profileId,
          assertedById: profileId,
          type: draft.type,
          title: draft.title,
          value: draft.value as Prisma.InputJsonValue,
          status: 'ASSERTED',
          sourceType: draft.sourceType,
          displayOrder: draft.displayOrder,
          disclosurePolicyId: policies.get(draft.audience),
          legacyKey: draft.legacyKey,
        },
        update: {
          type: draft.type,
          title: draft.title,
          value: draft.value as Prisma.InputJsonValue,
          sourceType: draft.sourceType,
          displayOrder: draft.displayOrder,
          disclosurePolicyId: policies.get(draft.audience),
        },
      })),
      prisma.professionalClaim.deleteMany({
        where: {
          subjectId: profileId,
          legacyKey: {
            startsWith: `${profileId}:legacy:`,
            ...(drafts.length > 0 ? { notIn: drafts.map(draft => draft.legacyKey) } : {}),
          },
        },
      }),
    ]);

    return { synchronized: drafts.length };
  }

  private async getOrCreatePolicy(ownerId: string, audience: DisclosureAudience) {
    const name = `Default ${audience.toLowerCase().replace(/_/g, ' ')}`;
    return prisma.disclosurePolicy.upsert({
      where: { ownerId_name: { ownerId, name } },
      create: {
        ownerId,
        name,
        audience,
        purposes: audience === 'PUBLIC' ? ['PROFESSIONAL_NETWORKING'] : [],
        allowedGranteeDids: [],
      },
      update: { audience },
    });
  }

  private async getProfileType(profileId: string): Promise<ProfileType> {
    const profile = await prisma.publicProfile.findUnique({ where: { id: profileId }, select: { type: true } });
    if (!profile) throw new AppError(404, 'Profile not found');
    return profile.type;
  }
}

export const federationService = new FederationService();
