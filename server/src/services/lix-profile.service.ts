import crypto from 'node:crypto';
import {
    AlumniStatus,
    ConnectionSource,
    ConnectionStatus,
    EmploymentStatus,
    InternalPostType,
    PostStatus,
    Prisma,
    SkillVerificationSource,
    UserRole,
    VCStatus,
    VCType,
} from '@prisma/client';
import prisma from '../lib/prisma.js';
import { isJsonRecord, type JsonRecord } from './intelligence-exchange.types.js';
import { lixedinOutboxService } from './lixedin-outbox.service.js';
import {
    canReadLixProfile,
    projectLixDirectoryProfile,
    projectLixProfile,
} from './lix-profile-permissions.js';

interface LensUserContext {
    id: string;
    orgId: string;
    role: string;
}

interface ProfileUpdateInput {
    displayName?: string;
    headline?: string;
    location?: string | null;
    about?: string | null;
    visibilitySettings?: JsonRecord;
}

interface PublishProfileInput {
    exchangeHandle?: string | null;
}

interface AttachEmploymentInput {
    userId: string;
    roleTitle: string;
    department: string;
    seniorityBand: string;
    startDate?: string;
    permissions?: string[];
    managerDid?: string | null;
}

interface DetachEmploymentInput {
    userId?: string;
    did?: string;
    endDate?: string;
    departureType?: string;
    performanceAttestation?: string | null;
}

interface SkillAttestationInput {
    subjectDid: string;
    skillName: string;
    category: string;
    verificationSource?: SkillVerificationSource;
    proficiencyLevel?: string;
    evidenceCount?: number;
}

export function resolveSkillAttestationSource(
    role: string,
    requested?: SkillVerificationSource,
): SkillVerificationSource {
    const source = requested ?? SkillVerificationSource.PEER_ATTESTED;
    if (source === SkillVerificationSource.PEER_ATTESTED) return source;
    if (
        source === SkillVerificationSource.ORG_ATTESTED
        && (role === UserRole.ADMIN || role === UserRole.SOVEREIGN_ADMIN)
    ) {
        return source;
    }
    throw new Error('This actor is not authorized to issue the requested skill attestation.');
}

interface CorporateProfileInput {
    displayName?: string;
    description?: string | null;
    industry?: string | null;
    size?: string | null;
    headquarters?: string | null;
    website?: string | null;
    logoUrl?: string | null;
}

interface InternalPostInput {
    type: InternalPostType;
    title: string;
    description: string;
    requiredSkills?: string[];
    preferredCertGrade?: string | null;
    duration?: string | null;
    compensation?: string | null;
    audienceScope?: string;
    closesAt?: string | null;
}

export class LixProfileService {
    async getMyLensProfile(user: LensUserContext) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        return this.getLensProfile(user, pio.did);
    }

    async updateMyLensProfile(user: LensUserContext, input: ProfileUpdateInput) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const current = await prisma.professionalIdentityObject.findUnique({ where: { did: pio.did } });
        if (!current) throw new Error('LENS Profile not found.');
        const draft = {
            did: current.did,
            profileNonce: current.profileNonce,
            displayName: input.displayName ?? current.displayName,
            headline: input.headline ?? current.headline,
            location: input.location ?? current.location,
            about: input.about ?? current.about,
            visibilitySettings: input.visibilitySettings ?? current.visibilitySettings,
        };
        const anchor = this.createDltAnchor(draft);
        const updated = await prisma.professionalIdentityObject.update({
            where: { did: pio.did },
            data: {
                displayName: input.displayName,
                headline: input.headline,
                location: input.location,
                about: input.about,
                visibilitySettings: input.visibilitySettings ? input.visibilitySettings as Prisma.InputJsonObject : undefined,
                profileDltHash: anchor.hash,
                profileDltAnchorTxId: anchor.anchorTxId,
            },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return this.getLensProfile(user, updated.did);
    }

    async publishMyLensProfile(user: LensUserContext, input: PublishProfileInput = {}) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const current = await prisma.professionalIdentityObject.findUnique({ where: { did: pio.did } });
        if (!current) throw new Error('LENS Profile not found.');
        const handle = await this.uniqueExchangeHandle(input.exchangeHandle || current.displayName, current.id);
        const visibilitySettings = {
            ...(isJsonRecord(current.visibilitySettings) ? current.visibilitySettings : {}),
            profile: 'exchange',
        };
        const anchor = this.createDltAnchor({
            did: current.did,
            profileNonce: current.profileNonce,
            displayName: current.displayName,
            headline: current.headline,
            location: current.location,
            about: current.about,
            visibilitySettings,
            exchangeHandle: handle,
        });
        await prisma.professionalIdentityObject.update({
            where: { did: current.did },
            data: {
                publishedToExchange: true,
                exchangeHandle: handle,
                exchangePublishedAt: new Date(),
                visibilitySettings: visibilitySettings as Prisma.InputJsonObject,
                profileDltHash: anchor.hash,
                profileDltAnchorTxId: anchor.anchorTxId,
                lastVerifiedAt: new Date(),
            },
        });
        lixedinOutboxService.enqueue(current.did, 'HUMAN_PROFILE_PUBLISH');
        return this.getLensProfile(user, current.did);
    }

    async unpublishMyLensProfile(user: LensUserContext) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const current = await prisma.professionalIdentityObject.findUnique({ where: { did: pio.did } });
        if (!current) throw new Error('LENS Profile not found.');
        const visibilitySettings = {
            ...(isJsonRecord(current.visibilitySettings) ? current.visibilitySettings : {}),
            profile: 'owner',
        };
        const anchor = this.createDltAnchor({
            did: current.did,
            profileNonce: current.profileNonce,
            displayName: current.displayName,
            headline: current.headline,
            visibilitySettings,
            publishedToExchange: false,
        });
        await prisma.professionalIdentityObject.update({
            where: { did: current.did },
            data: {
                publishedToExchange: false,
                exchangePublishedAt: null,
                visibilitySettings: visibilitySettings as Prisma.InputJsonObject,
                profileDltHash: anchor.hash,
                profileDltAnchorTxId: anchor.anchorTxId,
                lastVerifiedAt: new Date(),
            },
        });
        lixedinOutboxService.enqueue(current.did, 'UNPUBLISH');
        return this.getLensProfile(user, current.did);
    }

    async getLensProfile(user: LensUserContext, did: string) {
        const viewer = user.role === UserRole.SOVEREIGN_ADMIN
            ? await prisma.professionalIdentityObject.findUnique({ where: { userId: user.id } })
            : await this.ensureLensProfile(user.orgId, user.id);
        const profile = await prisma.professionalIdentityObject.findUnique({
            where: { did },
            include: {
                employment:          { orderBy: [{ status: 'asc' }, { startDate: 'desc' }] },
                skills:              { orderBy: [{ verificationSource: 'desc' }, { skillName: 'asc' }] },
                alumniMemberships:   { orderBy: { joinedAlumniAt: 'desc' } },
                connections:         { orderBy: { connectedAt: 'desc' } },
                user:                { select: { id: true, email: true, firstName: true, lastName: true, role: true } },
                education:           { orderBy: { displayOrder: 'asc' } },
                certifications:      { orderBy: { displayOrder: 'asc' } },
                projects:            { orderBy: { displayOrder: 'asc' } },
                publications:        { orderBy: { displayOrder: 'asc' } },
                presentations:       { orderBy: { displayOrder: 'asc' } },
                patents:             { orderBy: { displayOrder: 'asc' } },
                languages:           { orderBy: { language: 'asc' } },
                volunteerExperience: { orderBy: { displayOrder: 'asc' } },
                honorsAndAwards:     { orderBy: { displayOrder: 'asc' } },
                services:            { orderBy: { displayOrder: 'asc' } },
                recommendations:     { where: { isVisible: true }, orderBy: { displayOrder: 'asc' } },
                itSkills:            { orderBy: { displayOrder: 'asc' } },
                onlineProfiles:      { orderBy: { displayOrder: 'asc' } },
                workSamples:         { orderBy: { displayOrder: 'asc' } },
                resumes:             { where: { isActive: true }, orderBy: { uploadedAt: 'desc' }, take: 1 },
                careerProfile:       true,
                personalDetail:      true,
                diversityInfo:       true,
            },
        });
        if (!profile) throw new Error('LENS Profile not found.');
        if (!canReadLixProfile(profile, {
            viewerDid: viewer?.did ?? '',
            activeOrgId: user.orgId,
            isSovereign: user.role === UserRole.SOVEREIGN_ADMIN,
        })) {
            throw new Error('This LENS Profile is not published on Lixedin.');
        }
        const connectionStatus = viewer
            ? await this.connectionStatus(viewer.did, profile.did)
            : 'NONE';
        const isMine = viewer?.did === profile.did;
        const projected = projectLixProfile(
            profile as unknown as Record<string, unknown>,
            {
                isOwner: isMine,
                isElevated: user.role === UserRole.SOVEREIGN_ADMIN && profile.orgId === user.orgId,
                isConnected: connectionStatus === ConnectionStatus.ACTIVE,
            },
        ) as unknown as typeof profile;
        return {
            ...projected,
            isMine,
            connectionStatus,
            connectionCount: await prisma.pIOConnection.count({ where: { pioDid: profile.did, status: ConnectionStatus.ACTIVE } }),
            identityCompleteness: this.identityCompleteness(profile),
            hasAvatar: Boolean(profile.avatarUpdatedAt),
        };
    }

    // ── Avatar ───────────────────────────────────────────────────────────────

    async uploadMyAvatar(user: LensUserContext, file: { buffer: Buffer; mimetype: string; size: number }) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        await prisma.profileAvatar.upsert({
            where: { pioDid: pio.did },
            create: { pioDid: pio.did, data: file.buffer, mimeType: file.mimetype, byteSize: file.size },
            update: { data: file.buffer, mimeType: file.mimetype, byteSize: file.size },
        });
        await prisma.professionalIdentityObject.update({
            where: { did: pio.did },
            data: { avatarUpdatedAt: new Date() },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return this.getLensProfile(user, pio.did);
    }

    async deleteMyAvatar(user: LensUserContext) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        await prisma.profileAvatar.deleteMany({ where: { pioDid: pio.did } });
        await prisma.professionalIdentityObject.update({
            where: { did: pio.did },
            data: { avatarUpdatedAt: null },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return this.getLensProfile(user, pio.did);
    }

    async getAvatar(user: LensUserContext, did: string) {
        const viewer = user.role === UserRole.SOVEREIGN_ADMIN
            ? await prisma.professionalIdentityObject.findUnique({ where: { userId: user.id } })
            : await this.ensureLensProfile(user.orgId, user.id);
        const profile = await prisma.professionalIdentityObject.findUnique({
            where: { did },
            select: { did: true, publishedToExchange: true, userId: true, orgId: true },
        });
        if (!profile || profile.orgId !== user.orgId) throw new Error('LENS Profile not found.');
        if (!canReadLixProfile(profile, {
            viewerDid: viewer?.did ?? '',
            activeOrgId: user.orgId,
            isSovereign: user.role === UserRole.SOVEREIGN_ADMIN,
        })) {
            throw new Error('This LENS Profile is not published on Lixedin.');
        }
        const avatar = await prisma.profileAvatar.findUnique({ where: { pioDid: did } });
        if (!avatar) throw new Error('Profile photo not found.');
        return avatar;
    }

    // ── Education ────────────────────────────────────────────────────────────

    async addEducation(user: LensUserContext, input: {
        schoolName: string; degree?: string | null; fieldOfStudy?: string | null;
        startYear?: number | null; endYear?: number | null; grade?: string | null;
        description?: string | null; skills?: string[];
    }) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const result = await prisma.educationRecord.create({
            data: {
                pioDid: pio.did,
                orgId: user.orgId,
                schoolName: input.schoolName,
                degree: input.degree ?? null,
                fieldOfStudy: input.fieldOfStudy ?? null,
                startYear: input.startYear ?? null,
                endYear: input.endYear ?? null,
                grade: input.grade ?? null,
                description: input.description ?? null,
                skills: input.skills ?? [],
            },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return result;
    }

    async deleteEducation(user: LensUserContext, id: string) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const record = await prisma.educationRecord.findFirst({ where: { id, pioDid: pio.did } });
        if (!record) throw new Error('Education record not found.');
        await prisma.educationRecord.delete({ where: { id } });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return { deleted: true };
    }

    // ── Certifications ───────────────────────────────────────────────────────

    async addCertification(user: LensUserContext, input: {
        name: string; issuingOrganisation: string; issueDate?: string | null;
        expiryDate?: string | null; doesNotExpire?: boolean;
        credentialId?: string | null; credentialUrl?: string | null;
    }) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const result = await prisma.certificationRecord.create({
            data: {
                pioDid: pio.did,
                orgId: user.orgId,
                name: input.name,
                issuingOrganisation: input.issuingOrganisation,
                issueDate: input.issueDate ? new Date(input.issueDate) : null,
                expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
                doesNotExpire: input.doesNotExpire ?? false,
                credentialId: input.credentialId ?? null,
                credentialUrl: input.credentialUrl ?? null,
            },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return result;
    }

    async deleteCertification(user: LensUserContext, id: string) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const record = await prisma.certificationRecord.findFirst({ where: { id, pioDid: pio.did } });
        if (!record) throw new Error('Certification record not found.');
        await prisma.certificationRecord.delete({ where: { id } });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return { deleted: true };
    }

    // ── Projects ─────────────────────────────────────────────────────────────

    async addProject(user: LensUserContext, input: {
        title: string; description?: string | null; projectUrl?: string | null;
        startDate?: string | null; endDate?: string | null; isCurrent?: boolean;
        skills?: string[];
    }) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const result = await prisma.projectRecord.create({
            data: {
                pioDid: pio.did,
                orgId: user.orgId,
                title: input.title,
                description: input.description ?? null,
                projectUrl: input.projectUrl ?? null,
                startDate: input.startDate ? new Date(input.startDate) : null,
                endDate: input.endDate ? new Date(input.endDate) : null,
                isCurrent: input.isCurrent ?? false,
                skills: input.skills ?? [],
            },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return result;
    }

    async deleteProject(user: LensUserContext, id: string) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const record = await prisma.projectRecord.findFirst({ where: { id, pioDid: pio.did } });
        if (!record) throw new Error('Project record not found.');
        await prisma.projectRecord.delete({ where: { id } });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return { deleted: true };
    }

    // ── Languages ────────────────────────────────────────────────────────────

    async addLanguage(user: LensUserContext, input: { language: string; proficiency: string }) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const proficiency = input.proficiency as import('@prisma/client').LanguageProficiency;
        const result = await prisma.languageRecord.upsert({
            where: { pioDid_language: { pioDid: pio.did, language: input.language } },
            create: { pioDid: pio.did, orgId: user.orgId, language: input.language, proficiency },
            update: { proficiency },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return result;
    }

    async deleteLanguage(user: LensUserContext, id: string) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const record = await prisma.languageRecord.findFirst({ where: { id, pioDid: pio.did } });
        if (!record) throw new Error('Language record not found.');
        await prisma.languageRecord.delete({ where: { id } });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return { deleted: true };
    }

    async addOnlineProfile(user: LensUserContext, input: { platform: string; profileName?: string; url: string; displayOrder?: number }) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const result = await prisma.onlineProfileRecord.upsert({
            where: { pioDid_platform: { pioDid: pio.did, platform: input.platform } },
            update: { url: input.url, profileName: input.profileName ?? input.platform, displayOrder: input.displayOrder ?? 0 },
            create: {
                pioDid: pio.did,
                orgId: user.orgId,
                platform: input.platform,
                profileName: input.profileName ?? input.platform,
                url: input.url,
                displayOrder: input.displayOrder ?? 0,
            },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return result;
    }

    async deleteOnlineProfile(user: LensUserContext, id: string) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const record = await prisma.onlineProfileRecord.findFirst({ where: { id, pioDid: pio.did } });
        if (!record) throw new Error('Online profile record not found.');
        await prisma.onlineProfileRecord.delete({ where: { id } });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return { deleted: true };
    }

    async listDirectory(user: LensUserContext, query?: string) {
        if (user.role === UserRole.SOVEREIGN_ADMIN) {
            await this.hydrateOrgPeople(user.orgId);
        }
        const viewer = user.role === UserRole.SOVEREIGN_ADMIN
            ? null
            : await this.ensureLensProfile(user.orgId, user.id);
        const searchTerm = query?.trim();
        const visibilityFilter = viewer
            ? {
                OR: [
                    { did: viewer.did },
                    { publishedToExchange: true },
                    ...(user.role === UserRole.ADMIN ? [{ orgId: user.orgId }] : []),
                ],
            }
            : {};
        const searchFilter = searchTerm
            ? {
                OR: [
                    { displayName: { contains: searchTerm, mode: 'insensitive' as const } },
                    { headline: { contains: searchTerm, mode: 'insensitive' as const } },
                    { skills: { some: { skillName: { contains: searchTerm, mode: 'insensitive' as const } } } },
                ],
            }
            : {};
        const profiles = await prisma.professionalIdentityObject.findMany({
            where: {
                AND: [
                    user.role === UserRole.SOVEREIGN_ADMIN ? { orgId: user.orgId } : {},
                    visibilityFilter,
                    searchFilter,
                ],
            },
            orderBy: { displayName: 'asc' },
        });

        return Promise.all(profiles.map(async (profile) => ({
            ...projectLixDirectoryProfile(profile as unknown as Record<string, unknown>),
            connectionCount: await prisma.pIOConnection.count({ where: { pioDid: profile.did, status: ConnectionStatus.ACTIVE } }),
        })));
    }

    async listVault(user: LensUserContext) {
        const vault = await this.ensureVault(user.orgId, user.id);
        return prisma.verifiableCredentialRecord.findMany({
            where: { vaultId: vault.id },
            orderBy: { issuedAt: 'desc' },
        });
    }

    async getVaultCredential(user: LensUserContext, credentialId: string) {
        const vault = await this.ensureVault(user.orgId, user.id);
        const credential = await prisma.verifiableCredentialRecord.findFirst({
            where: { id: credentialId, vaultId: vault.id },
        });
        if (!credential) throw new Error('Credential not found in your Identity Vault.');
        return credential;
    }

    async verifyVaultCredential(user: LensUserContext, credentialId: string) {
        const credential = await this.getVaultCredential(user, credentialId);
        return {
            credentialId: credential.id,
            status: credential.status,
            issuerDid: credential.issuerDid,
            subjectDid: credential.subjectDid,
            anchorTxId: credential.anchorTxId,
            signatureVerified: credential.status === VCStatus.ACTIVE,
            anchorVerified: Boolean(credential.anchorTxId),
            verifiedAt: new Date().toISOString(),
        };
    }

    async createPresentation(user: LensUserContext, credentialIds: string[], challenge?: string) {
        const vault = await this.ensureVault(user.orgId, user.id);
        const credentials = await prisma.verifiableCredentialRecord.findMany({
            where: { vaultId: vault.id, id: { in: credentialIds } },
            orderBy: { issuedAt: 'desc' },
        });
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
        const presentation = {
            holder: vault.did,
            verifiableCredential: credentials,
            challenge: challenge || this.hash(`${vault.did}:${Date.now()}`).slice(0, 24),
            expiresAt: expiresAt.toISOString(),
        };
        return {
            ...presentation,
            proof: {
                type: 'LensDIDPresentationProof',
                createdAt: new Date().toISOString(),
                proofValue: this.hash(JSON.stringify(presentation)),
            },
        };
    }

    async importCredential(user: LensUserContext, payload: JsonRecord) {
        const vault = await this.ensureVault(user.orgId, user.id);
        const issuerDid = typeof payload.issuerDid === 'string' ? payload.issuerDid : 'did:lens:external';
        return this.createCredential(vault.id, VCType.IMPORTED, issuerDid, vault.did, payload);
    }

    async attachEmployment(user: LensUserContext, input: AttachEmploymentInput) {
        this.assertExchangeAdmin(user);
        const employee = await prisma.user.findFirst({ where: { id: input.userId, orgId: user.orgId } });
        if (!employee) throw new Error('Employee not found in this tenant.');
        const pio = await this.ensureLensProfile(user.orgId, employee.id);
        const vault = await this.ensureVault(user.orgId, employee.id);
        const corporate = await this.ensureCorporateProfile(user.orgId);
        const issuedAt = new Date();
        const payload = {
            type: 'EmploymentCredential',
            issuerDid: corporate.orgGovernanceDid,
            subjectDid: pio.did,
            orgDid: corporate.orgDid,
            orgName: corporate.displayName,
            roleTitle: input.roleTitle,
            department: input.department,
            seniorityBand: input.seniorityBand,
            startDate: input.startDate || issuedAt.toISOString(),
            permissions: input.permissions || [],
        };
        const credential = await this.createCredential(vault.id, VCType.EMPLOYMENT, corporate.orgGovernanceDid, pio.did, payload);
        const existing = await prisma.employmentRecord.findFirst({
            where: { pioDid: pio.did, orgDid: corporate.orgDid, status: EmploymentStatus.CURRENT },
        });
        const data = {
            orgId: user.orgId,
            orgDid: corporate.orgDid,
            orgName: corporate.displayName,
            roleTitle: input.roleTitle,
            department: input.department,
            seniorityBand: input.seniorityBand,
            startDate: new Date(input.startDate || issuedAt),
            endDate: null,
            status: EmploymentStatus.CURRENT,
            credentialId: credential.id,
            managerDid: input.managerDid ?? null,
            contributions: [],
        };
        if (existing) {
            await prisma.employmentRecord.update({ where: { id: existing.id }, data });
        } else {
            await prisma.employmentRecord.create({ data: { ...data, pioDid: pio.did } });
        }
        await this.connectWithCurrentColleagues(pio.did, user.orgId, corporate.orgDid);
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return this.getLensProfile(user, pio.did);
    }

    async detachEmployment(user: LensUserContext, input: DetachEmploymentInput) {
        this.assertExchangeAdmin(user);
        const target = await this.resolvePio(user.orgId, input);
        const corporate = await this.ensureCorporateProfile(user.orgId);
        const employment = await prisma.employmentRecord.findFirst({
            where: { pioDid: target.did, orgDid: corporate.orgDid, status: EmploymentStatus.CURRENT },
            orderBy: { startDate: 'desc' },
        });
        if (!employment) throw new Error('Current employment record not found.');
        const vault = await this.ensureVault(user.orgId, target.userId);
        const endDate = new Date(input.endDate || Date.now());
        const payload = {
            type: 'DepartureAttestation',
            issuerDid: corporate.orgGovernanceDid,
            subjectDid: target.did,
            orgDid: corporate.orgDid,
            orgName: corporate.displayName,
            departureType: input.departureType || 'other',
            finalRole: employment.roleTitle,
            endDate: endDate.toISOString(),
            performanceAttestation: input.performanceAttestation || null,
        };
        await this.createCredential(vault.id, VCType.DEPARTURE_ATTESTATION, corporate.orgGovernanceDid, target.did, payload);
        await prisma.employmentRecord.update({
            where: { id: employment.id },
            data: {
                endDate,
                status: EmploymentStatus.ALUMNI,
                performanceAttestation: input.performanceAttestation ?? null,
            },
        });
        await prisma.alumniMembership.upsert({
            where: { pioDid_orgDid: { pioDid: target.did, orgDid: corporate.orgDid } },
            create: {
                pioDid: target.did,
                orgDid: corporate.orgDid,
                orgId: user.orgId,
                orgName: corporate.displayName,
                memberDid: target.did,
                tenureStart: employment.startDate,
                tenureEnd: endDate,
                finalRole: employment.roleTitle,
                alumniChannelId: `alumni:${corporate.orgDid}`,
            },
            update: {
                tenureEnd: endDate,
                finalRole: employment.roleTitle,
                membershipStatus: AlumniStatus.ACTIVE,
            },
        });
        await this.connectWithAlumni(target.did, corporate.orgDid);
        lixedinOutboxService.enqueueUpdateIfPublished(target.did);
        return this.getLensProfile(user, target.did);
    }

    async getEmploymentHistory(user: LensUserContext, did?: string) {
        const profile = did ? await this.getLensProfile(user, did) : await this.getMyLensProfile(user);
        return profile.employment;
    }

    async addSelfEmployment(user: LensUserContext, input: {
        orgName: string;
        roleTitle: string;
        department?: string;
        seniorityBand?: string;
        startDate: string;
        endDate?: string | null;
        status?: 'CURRENT' | 'ALUMNI';
    }) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const vault = await this.ensureVault(user.orgId, user.id);
        const slug = input.orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
        const orgDid = `did:self:${slug}`;
        const issuedAt = new Date();
        const credential = await this.createCredential(vault.id, VCType.EMPLOYMENT, pio.did, pio.did, {
            type: 'SelfAttestedEmployment',
            issuerDid: pio.did,
            subjectDid: pio.did,
            orgDid,
            orgName: input.orgName,
            roleTitle: input.roleTitle,
            issuedAt: issuedAt.toISOString(),
        });
        const record = await prisma.employmentRecord.create({
            data: {
                pioDid: pio.did,
                orgId: user.orgId,
                orgDid,
                orgName: input.orgName,
                roleTitle: input.roleTitle,
                department: input.department || 'General',
                seniorityBand: input.seniorityBand || 'Unspecified',
                startDate: new Date(input.startDate),
                endDate: input.endDate ? new Date(input.endDate) : null,
                status: (input.status as EmploymentStatus) || EmploymentStatus.CURRENT,
                credentialId: credential.id,
                contributions: [],
                skillsUsed: [],
                mediaUrls: [],
            },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return record;
    }

    async deleteSelfEmployment(user: LensUserContext, id: string) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const record = await prisma.employmentRecord.findFirst({
            where: { id, pioDid: pio.did },
        });
        if (!record) throw new Error('Employment record not found or not owned by you.');
        // Only allow deleting self-attested records (orgDid starts with did:self:)
        if (!record.orgDid.startsWith('did:self:')) {
            throw new Error('Org-issued employment records cannot be deleted; they can only be ended via the employer.');
        }
        await prisma.employmentRecord.delete({ where: { id } });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
    }

    async attestSkill(user: LensUserContext, input: SkillAttestationInput) {
        const verificationSource = resolveSkillAttestationSource(user.role, input.verificationSource);
        const subject = await prisma.professionalIdentityObject.findFirst({
            where: verificationSource === SkillVerificationSource.ORG_ATTESTED
                ? { did: input.subjectDid, orgId: user.orgId }
                : { did: input.subjectDid, publishedToExchange: true },
        });
        if (!subject) {
            throw new Error(
                verificationSource === SkillVerificationSource.ORG_ATTESTED
                    ? 'Subject LENS Profile not found in this tenant.'
                    : 'Peer attestations require a profile published to Lixedin.',
            );
        }
        let issuerDid: string;
        if (verificationSource === SkillVerificationSource.ORG_ATTESTED) {
            issuerDid = (await this.ensureCorporateProfile(user.orgId)).orgGovernanceDid;
        } else {
            if (subject.userId === user.id) {
                throw new Error('Peer attestations must be issued to another person.');
            }
            issuerDid = (await this.ensureLensProfile(user.orgId, user.id)).did;
        }
        const vault = await this.ensureVault(subject.orgId, subject.userId);
        const payload = {
            type: 'SkillAttestation',
            issuerDid,
            subjectDid: subject.did,
            skillName: input.skillName,
            category: input.category,
            verificationSource,
            proficiencyLevel: input.proficiencyLevel || 'demonstrated',
        };
        const credential = await this.createCredential(vault.id, VCType.SKILL_ATTESTATION, issuerDid, subject.did, payload);
        const record = await prisma.verifiedSkillRecord.upsert({
            where: {
                pioDid_skillName_verificationSource: {
                    pioDid: subject.did,
                    skillName: input.skillName,
                    verificationSource,
                },
            },
            create: {
                pioDid: subject.did,
                orgId: subject.orgId,
                skillName: input.skillName,
                category: input.category,
                verificationSource,
                verifierDid: issuerDid,
                verifiedAt: new Date(),
                credentialId: credential.id,
                evidenceCount: input.evidenceCount ?? 1,
                proficiencyLevel: input.proficiencyLevel || 'demonstrated',
            },
            update: {
                category: input.category,
                verifierDid: issuerDid,
                verifiedAt: new Date(),
                credentialId: credential.id,
                evidenceCount: input.evidenceCount ?? 1,
                proficiencyLevel: input.proficiencyLevel || 'demonstrated',
            },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(subject.did);
        return record;
    }

    async getSkills(user: LensUserContext, did?: string) {
        const pio = did ? await this.getLensProfile(user, did) : await this.getMyLensProfile(user);
        return pio.skills;
    }

    async addSelfSkill(user: LensUserContext, input: {
        skillName: string;
        category?: string;
        proficiencyLevel?: string;
    }) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const record = await prisma.verifiedSkillRecord.upsert({
            where: {
                pioDid_skillName_verificationSource: {
                    pioDid: pio.did,
                    skillName: input.skillName,
                    verificationSource: SkillVerificationSource.SELF_REPORTED,
                },
            },
            create: {
                pioDid: pio.did,
                orgId: user.orgId,
                skillName: input.skillName,
                category: input.category || 'General',
                verificationSource: SkillVerificationSource.SELF_REPORTED,
                verifierDid: pio.did,
                verifiedAt: new Date(),
                evidenceCount: 1,
                proficiencyLevel: input.proficiencyLevel || 'demonstrated',
            },
            update: {
                category: input.category || 'General',
                proficiencyLevel: input.proficiencyLevel || 'demonstrated',
                verifiedAt: new Date(),
            },
        });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return record;
    }

    async deleteSelfSkill(user: LensUserContext, id: string) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const record = await prisma.verifiedSkillRecord.findFirst({
            where: { id, pioDid: pio.did, verificationSource: SkillVerificationSource.SELF_REPORTED },
        });
        if (!record) throw new Error('Skill record not found or cannot be deleted (only self-reported skills may be removed).');
        await prisma.verifiedSkillRecord.delete({ where: { id } });
        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
    }

    async getTaskDerivedSkills(user: LensUserContext) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const completedTasks = await prisma.task.findMany({
            where: { orgId: user.orgId, assignedTo: user.id, status: 'COMPLETED' },
            select: { type: true, title: true, completedAt: true },
            take: 50,
            orderBy: { completedAt: 'desc' },
        });
        const grouped = new Map<string, number>();
        for (const task of completedTasks) grouped.set(task.type, (grouped.get(task.type) || 0) + 1);
        return Array.from(grouped.entries()).map(([skillName, evidenceCount]) => ({
            pioDid: pio.did,
            skillName,
            category: 'task-history',
            verificationSource: SkillVerificationSource.TASK_PROVEN,
            evidenceCount,
            evidence: completedTasks.filter((task) => task.type === skillName).slice(0, 5),
        }));
    }

    async getCorporateProfile(user: LensUserContext, orgId: string) {
        this.assertTenantAccess(user, orgId);
        const profile = await this.ensureCorporateProfile(orgId);
        return {
            ...profile,
            teamCount: await prisma.employmentRecord.count({ where: { orgId, status: EmploymentStatus.CURRENT } }),
            alumniCount: await prisma.alumniMembership.count({ where: { orgId, membershipStatus: AlumniStatus.ACTIVE } }),
            openPostCount: await prisma.internalPost.count({ where: { orgId, status: PostStatus.OPEN } }),
        };
    }

    async updateCorporateProfile(user: LensUserContext, orgId: string, input: CorporateProfileInput) {
        this.assertExchangeAdmin(user);
        this.assertTenantAccess(user, orgId);
        await this.ensureCorporateProfile(orgId);
        return prisma.corporateProfile.update({
            where: { orgId },
            data: {
                displayName: input.displayName,
                description: input.description,
                industry: input.industry,
                size: input.size,
                headquarters: input.headquarters,
                website: input.website,
                logoUrl: input.logoUrl,
            },
        });
    }

    async getOrgTeam(user: LensUserContext, orgId: string) {
        this.assertExchangeAdmin(user);
        this.assertTenantAccess(user, orgId);
        await this.hydrateOrgPeople(orgId);
        const profiles = await prisma.professionalIdentityObject.findMany({
            where: { orgId, employment: { some: { status: EmploymentStatus.CURRENT } } },
            include: { employment: { where: { status: EmploymentStatus.CURRENT } }, skills: true },
            orderBy: { displayName: 'asc' },
        });
        return profiles.map((profile) => this.governanceProfile(profile));
    }

    async getOrgAlumni(user: LensUserContext, orgId: string) {
        this.assertExchangeAdmin(user);
        this.assertTenantAccess(user, orgId);
        const memberships = await prisma.alumniMembership.findMany({
            where: { orgId, membershipStatus: AlumniStatus.ACTIVE },
            include: { pio: true },
            orderBy: { joinedAlumniAt: 'desc' },
        });
        return memberships.map(({ pio, ...membership }) => ({
            ...membership,
            pio: projectLixDirectoryProfile(pio as unknown as Record<string, unknown>),
        }));
    }

    async createInternalPost(user: LensUserContext, orgId: string, input: InternalPostInput) {
        this.assertExchangeAdmin(user);
        this.assertTenantAccess(user, orgId);
        await this.ensureCorporateProfile(orgId);
        return prisma.internalPost.create({
            data: {
                orgId,
                type: input.type,
                title: input.title,
                description: input.description,
                requiredSkills: input.requiredSkills || [],
                preferredCertGrade: input.preferredCertGrade ?? null,
                duration: input.duration ?? null,
                compensation: input.compensation ?? null,
                audienceScope: input.audienceScope || 'current_employees',
                closesAt: input.closesAt ? new Date(input.closesAt) : null,
            },
        });
    }

    async listInternalPosts(user: LensUserContext, orgId: string) {
        this.assertExchangeAdmin(user);
        this.assertTenantAccess(user, orgId);
        return prisma.internalPost.findMany({
            where: { orgId, status: { not: PostStatus.CANCELLED } },
            orderBy: { publishedAt: 'desc' },
        });
    }

    async updateInternalPost(user: LensUserContext, orgId: string, postId: string, input: Partial<InternalPostInput> & { status?: PostStatus }) {
        this.assertExchangeAdmin(user);
        this.assertTenantAccess(user, orgId);
        const post = await prisma.internalPost.findFirst({ where: { id: postId, orgId } });
        if (!post) throw new Error('Internal post not found.');
        return prisma.internalPost.update({
            where: { id: post.id },
            data: {
                type: input.type,
                title: input.title,
                description: input.description,
                requiredSkills: input.requiredSkills,
                preferredCertGrade: input.preferredCertGrade,
                duration: input.duration,
                compensation: input.compensation,
                audienceScope: input.audienceScope,
                closesAt: input.closesAt ? new Date(input.closesAt) : undefined,
                status: input.status,
            },
        });
    }

    async cancelInternalPost(user: LensUserContext, orgId: string, postId: string) {
        this.assertExchangeAdmin(user);
        this.assertTenantAccess(user, orgId);
        const post = await prisma.internalPost.findFirst({ where: { id: postId, orgId } });
        if (!post) throw new Error('Internal post not found.');
        return prisma.internalPost.update({ where: { id: post.id }, data: { status: PostStatus.CANCELLED } });
    }

    async matchInternalPost(user: LensUserContext, orgId: string, postId: string) {
        this.assertExchangeAdmin(user);
        this.assertTenantAccess(user, orgId);
        const post = await prisma.internalPost.findFirst({ where: { id: postId, orgId } });
        if (!post) throw new Error('Internal post not found.');
        const required = post.requiredSkills.map((skill) => skill.toLowerCase());
        const profiles = await prisma.professionalIdentityObject.findMany({
            where: { orgId },
            include: { skills: true, employment: { where: { status: EmploymentStatus.CURRENT } } },
            orderBy: { displayName: 'asc' },
        });
        return profiles.map((profile) => {
            const matchedSkills = profile.skills
                .map((skill) => skill.skillName)
                .filter((skill) => required.includes(skill.toLowerCase()));
            return {
                profile: this.governanceProfile(profile),
                matchedSkills,
                matchScore: required.length === 0 ? 0 : matchedSkills.length / required.length,
            };
        }).sort((a, b) => b.matchScore - a.matchScore);
    }

    async listAlumni(user: LensUserContext) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        return prisma.alumniMembership.findMany({
            where: { pioDid: pio.did },
            orderBy: { joinedAlumniAt: 'desc' },
        });
    }

    async setAlumniStatus(user: LensUserContext, orgDid: string, status: AlumniStatus) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        return prisma.alumniMembership.update({
            where: { pioDid_orgDid: { pioDid: pio.did, orgDid } },
            data: { membershipStatus: status },
        });
    }

    async listAlumniMembers(user: LensUserContext, orgDid: string) {
        if (user.role === UserRole.SOVEREIGN_ADMIN) {
            const corporate = await prisma.corporateProfile.findFirst({
                where: { orgDid, orgId: user.orgId },
                select: { id: true },
            });
            if (!corporate) throw new Error('Alumni network not found in this tenant.');
        } else {
            const pio = await this.ensureLensProfile(user.orgId, user.id);
            const membership = await prisma.alumniMembership.findUnique({
                where: { pioDid_orgDid: { pioDid: pio.did, orgDid } },
                select: { membershipStatus: true },
            });
            if (membership?.membershipStatus !== AlumniStatus.ACTIVE) {
                throw new Error('Only active alumni members can view this alumni network.');
            }
        }
        const memberships = await prisma.alumniMembership.findMany({
            where: { orgDid, membershipStatus: AlumniStatus.ACTIVE },
            include: { pio: true },
            orderBy: { joinedAlumniAt: 'desc' },
        });
        return memberships.map(({ pio, ...membership }) => ({
            ...membership,
            pio: projectLixDirectoryProfile(pio as unknown as Record<string, unknown>),
        }));
    }

    async listConnections(user: LensUserContext) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        const connections = await prisma.pIOConnection.findMany({
            where: {
                OR: [
                    { pioDid: pio.did },
                    { connectedDid: pio.did },
                ],
            },
            orderBy: { connectedAt: 'desc' },
        });
        const rankedConnections = new Map<string, typeof connections[number]>();
        for (const connection of connections) {
            const counterpartDid = connection.pioDid === pio.did ? connection.connectedDid : connection.pioDid;
            const current = rankedConnections.get(counterpartDid);
            if (!current || this.connectionListRank(connection, pio.did) > this.connectionListRank(current, pio.did)) {
                rankedConnections.set(counterpartDid, connection);
            }
        }
        const visibleConnections = Array.from(rankedConnections.values());
        const counterpartDids = Array.from(rankedConnections.keys());
        const connectedProfiles = await prisma.professionalIdentityObject.findMany({
            where: { did: { in: counterpartDids } },
        });
        return visibleConnections.map((connection) => ({
            ...connection,
            direction: connection.connectedDid === pio.did ? 'INBOUND' : 'OUTBOUND',
            profile: (() => {
                const profile = connectedProfiles.find((candidate) => (
                    candidate.did === (connection.pioDid === pio.did ? connection.connectedDid : connection.pioDid)
                ));
                return profile
                    ? projectLixDirectoryProfile(profile as unknown as Record<string, unknown>)
                    : null;
            })(),
        }));
    }

    private connectionListRank(connection: { pioDid: string; status: ConnectionStatus }, viewerDid: string) {
        const statusRank = connection.status === ConnectionStatus.ACTIVE
            ? 3
            : connection.status === ConnectionStatus.PENDING ? 2 : 1;
        return (statusRank * 10) + (connection.pioDid === viewerDid ? 1 : 0);
    }

    async requestConnection(user: LensUserContext, did: string) {
        const requester = await this.ensureLensProfile(user.orgId, user.id);
        const target = await prisma.professionalIdentityObject.findFirst({
            where: { did, publishedToExchange: true },
        });
        if (!target) throw new Error('Target LENS Profile not found.');
        if (requester.did === target.did) throw new Error('A LENS Profile cannot connect to itself.');
        return prisma.pIOConnection.upsert({
            where: { pioDid_connectedDid: { pioDid: requester.did, connectedDid: target.did } },
            create: {
                pioDid: requester.did,
                connectedDid: target.did,
                connectionSource: ConnectionSource.DIRECT,
                status: ConnectionStatus.PENDING,
            },
            update: { status: ConnectionStatus.PENDING, connectionSource: ConnectionSource.DIRECT },
        });
    }

    async acceptConnection(user: LensUserContext, did: string) {
        const target = await this.ensureLensProfile(user.orgId, user.id);
        const request = await prisma.pIOConnection.findUnique({
            where: { pioDid_connectedDid: { pioDid: did, connectedDid: target.did } },
        });
        if (!request) throw new Error('Connection request not found.');
        await prisma.pIOConnection.update({
            where: { id: request.id },
            data: { status: ConnectionStatus.ACTIVE },
        });
        return prisma.pIOConnection.upsert({
            where: { pioDid_connectedDid: { pioDid: target.did, connectedDid: did } },
            create: {
                pioDid: target.did,
                connectedDid: did,
                connectionSource: ConnectionSource.DIRECT,
                status: ConnectionStatus.ACTIVE,
            },
            update: { status: ConnectionStatus.ACTIVE },
        });
    }

    async disconnect(user: LensUserContext, did: string) {
        const pio = await this.ensureLensProfile(user.orgId, user.id);
        await prisma.pIOConnection.updateMany({
            where: {
                OR: [
                    { pioDid: pio.did, connectedDid: did },
                    { pioDid: did, connectedDid: pio.did },
                ],
            },
            data: { status: ConnectionStatus.DISCONNECTED },
        });
        return { disconnected: true };
    }

    async getTalentGraph(user: LensUserContext) {
        this.assertExchangeAdmin(user);
        const [profiles, skills, openPosts] = await Promise.all([
            prisma.professionalIdentityObject.count({ where: { orgId: user.orgId } }),
            prisma.verifiedSkillRecord.groupBy({
                by: ['skillName'],
                where: { orgId: user.orgId },
                _count: { skillName: true },
                orderBy: { _count: { skillName: 'desc' } },
                take: 20,
            }),
            prisma.internalPost.findMany({ where: { orgId: user.orgId, status: PostStatus.OPEN } }),
        ]);
        return {
            profiles,
            skillDistribution: skills.map((skill) => ({ skillName: skill.skillName, count: skill._count.skillName })),
            openPosts,
        };
    }

    async searchTalentGraph(user: LensUserContext, skill?: string) {
        this.assertExchangeAdmin(user);
        const profiles = await prisma.professionalIdentityObject.findMany({
            where: {
                orgId: user.orgId,
                ...(skill ? { skills: { some: { skillName: { contains: skill, mode: 'insensitive' } } } } : {}),
            },
            include: { skills: true, employment: { where: { status: EmploymentStatus.CURRENT } } },
            orderBy: { displayName: 'asc' },
        });
        return profiles.map((profile) => this.governanceProfile(profile));
    }

    async getTalentGaps(user: LensUserContext) {
        this.assertExchangeAdmin(user);
        const [openPosts, skills] = await Promise.all([
            prisma.internalPost.findMany({ where: { orgId: user.orgId, status: PostStatus.OPEN } }),
            prisma.verifiedSkillRecord.findMany({ where: { orgId: user.orgId }, select: { skillName: true } }),
        ]);
        const available = new Set(skills.map((skill) => skill.skillName.toLowerCase()));
        return openPosts.flatMap((post) => post.requiredSkills
            .filter((skill) => !available.has(skill.toLowerCase()))
            .map((skill) => ({ postId: post.id, postTitle: post.title, missingSkill: skill })));
    }

    private async ensureLensProfile(orgId: string, userId: string) {
        const user = await prisma.user.findFirst({
            where: { id: userId, orgId },
            include: { organization: true },
        });
        if (!user) throw new Error('User not found in this tenant.');
        const did = user.did || `did:lens:user:${user.id}`;
        if (!user.did) await prisma.user.update({ where: { id: user.id }, data: { did } });
        const displayName = this.displayName(user.firstName, user.lastName, user.email);
        const headline = `${this.roleLabel(user.role)} at ${user.organization.name}`;
        const visibilitySettings = this.defaultVisibilitySettings();
        const profileNonce = this.hash(`${did}:${user.id}:${user.email}`);
        const anchor = this.createDltAnchor({ did, profileNonce, displayName, headline, visibilitySettings });

        const corporate = await this.ensureCorporateProfile(orgId);
        const vault = await this.ensureVault(orgId, userId, did);
        const pio = await prisma.professionalIdentityObject.upsert({
            where: { userId: user.id },
            create: {
                did,
                orgId,
                userId: user.id,
                displayName,
                headline,
                visibilitySettings,
                authoredAssets: {},
                taskHistory: {},
                reputation: {},
                profileNonce,
                profileDltHash: anchor.hash,
                profileDltAnchorTxId: anchor.anchorTxId,
            },
            update: {
                did,
                orgId,
                profileNonce,
            },
        });
        const anchoredPio = await this.ensureProfileAnchor(pio);
        await this.ensureBaselineEmployment(orgId, pio.did, vault.id, corporate.orgDid, corporate.orgGovernanceDid, corporate.displayName, this.roleLabel(user.role));
        return anchoredPio;
    }

    private async hydrateOrgPeople(orgId: string) {
        const users = await prisma.user.findMany({ where: { orgId, isActive: true }, select: { id: true } });
        for (const user of users) await this.ensureLensProfile(orgId, user.id);
    }

    private async ensureVault(orgId: string, userId: string, did?: string) {
        const user = await prisma.user.findFirst({ where: { id: userId, orgId } });
        if (!user) throw new Error('User not found in this tenant.');
        const subjectDid = did || user.did || `did:lens:user:${user.id}`;
        if (!user.did) await prisma.user.update({ where: { id: user.id }, data: { did: subjectDid } });
        return prisma.personalIdentityVault.upsert({
            where: { userId },
            create: { did: subjectDid, orgId, userId },
            update: { did: subjectDid, orgId },
        });
    }

    private async ensureCorporateProfile(orgId: string) {
        const org = await prisma.organization.findUnique({ where: { id: orgId } });
        if (!org) throw new Error('Tenant not found.');
        const orgDid = `did:lens:org:${org.id}`;
        return prisma.corporateProfile.upsert({
            where: { orgId },
            create: {
                orgId,
                orgDid,
                displayName: org.name,
                description: typeof org.settings === 'object' && org.settings && 'description' in org.settings
                    ? String((org.settings as JsonRecord).description)
                    : null,
                verificationStatus: 'verified',
                verifiedAt: new Date(),
                orgGovernanceDid: `${orgDid}:governance`,
            },
            update: {
                orgDid,
                displayName: org.name,
                verificationStatus: 'verified',
                orgGovernanceDid: `${orgDid}:governance`,
            },
        });
    }

    private async createCredential(vaultId: string, credentialType: VCType, issuerDid: string, subjectDid: string, payload: JsonRecord, id?: string) {
        const issuedAt = new Date();
        const anchorTxId = `gasti:${this.hash(JSON.stringify({ issuerDid, subjectDid, credentialType, payload, issuedAt }))}`;
        if (id) {
            return prisma.verifiableCredentialRecord.upsert({
                where: { id },
                create: {
                    id,
                    vaultId,
                    credentialType,
                    issuerDid,
                    subjectDid,
                    payload: payload as Prisma.InputJsonObject,
                    issuedAt,
                    status: VCStatus.ACTIVE,
                    anchorTxId,
                },
                update: {
                    vaultId,
                    issuerDid,
                    subjectDid,
                    payload: payload as Prisma.InputJsonObject,
                    status: VCStatus.ACTIVE,
                    anchorTxId,
                },
            });
        }
        return prisma.verifiableCredentialRecord.create({
            data: {
                vaultId,
                credentialType,
                issuerDid,
                subjectDid,
                payload: payload as Prisma.InputJsonObject,
                issuedAt,
                status: VCStatus.ACTIVE,
                anchorTxId,
            },
        });
    }

    private async ensureBaselineEmployment(
        orgId: string,
        pioDid: string,
        vaultId: string,
        orgDid: string,
        orgGovernanceDid: string,
        orgName: string,
        roleTitle: string,
    ) {
        const existingRecords = await prisma.employmentRecord.findMany({
            where: { pioDid, orgDid, status: EmploymentStatus.CURRENT },
            orderBy: { createdAt: 'asc' },
        });
        if (existingRecords.length > 0) {
            const duplicateIds = existingRecords.slice(1).map((record) => record.id);
            const duplicateCredentialIds = existingRecords.slice(1).map((record) => record.credentialId);
            if (duplicateIds.length > 0) {
                await prisma.employmentRecord.deleteMany({ where: { id: { in: duplicateIds } } });
                await prisma.verifiableCredentialRecord.deleteMany({ where: { id: { in: duplicateCredentialIds } } });
            }
            return;
        }
        const payload = {
            type: 'EmploymentCredential',
            issuerDid: orgGovernanceDid,
            subjectDid: pioDid,
            orgDid,
            orgName,
            roleTitle,
            department: 'General Operations',
            seniorityBand: 'member',
            startDate: new Date().toISOString(),
            permissions: [],
        };
        const stableKey = this.hash(`${pioDid}:${orgDid}:baseline-employment`);
        const credential = await this.createCredential(vaultId, VCType.EMPLOYMENT, orgGovernanceDid, pioDid, payload, `baseline-vc-${stableKey}`);
        await prisma.employmentRecord.upsert({
            where: { id: `baseline-employment-${stableKey}` },
            create: {
                id: `baseline-employment-${stableKey}`,
                pioDid,
                orgId,
                orgDid,
                orgName,
                roleTitle,
                department: 'General Operations',
                seniorityBand: 'member',
                startDate: new Date(),
                status: EmploymentStatus.CURRENT,
                credentialId: credential.id,
                contributions: [],
            },
            update: {
                orgId,
                orgName,
                roleTitle,
                credentialId: credential.id,
                status: EmploymentStatus.CURRENT,
            },
        });
    }

    private async ensureProfileAnchor(profile: {
        did: string;
        userId: string;
        profileNonce: string;
        displayName: string;
        headline: string;
        location: string | null;
        about: string | null;
        visibilitySettings: Prisma.JsonValue;
        publishedToExchange: boolean;
        exchangeHandle: string | null;
        profileDltAnchorTxId: string | null;
    }) {
        if (profile.profileDltAnchorTxId) return profile;
        const anchor = this.createDltAnchor({
            did: profile.did,
            profileNonce: profile.profileNonce,
            displayName: profile.displayName,
            headline: profile.headline,
            location: profile.location,
            about: profile.about,
            visibilitySettings: profile.visibilitySettings,
            publishedToExchange: profile.publishedToExchange,
            exchangeHandle: profile.exchangeHandle,
        });
        return prisma.professionalIdentityObject.update({
            where: { did: profile.did },
            data: {
                profileDltHash: anchor.hash,
                profileDltAnchorTxId: anchor.anchorTxId,
                lastVerifiedAt: new Date(),
            },
        });
    }

    private async resolvePio(orgId: string, input: DetachEmploymentInput) {
        if (input.did) {
            const pio = await prisma.professionalIdentityObject.findUnique({ where: { did: input.did } });
            if (!pio) throw new Error('LENS Profile not found.');
            return pio;
        }
        if (!input.userId) throw new Error('userId or did is required.');
        return this.ensureLensProfile(orgId, input.userId);
    }

    private async connectWithCurrentColleagues(pioDid: string, orgId: string, orgDid: string) {
        const colleagues = await prisma.professionalIdentityObject.findMany({
            where: {
                orgId,
                did: { not: pioDid },
                employment: { some: { orgDid, status: EmploymentStatus.CURRENT } },
            },
            select: { did: true },
        });
        for (const colleague of colleagues) {
            await this.upsertBidirectionalConnection(pioDid, colleague.did, ConnectionSource.COLLEAGUE, orgDid);
        }
    }

    private async connectWithAlumni(pioDid: string, orgDid: string) {
        const alumni = await prisma.alumniMembership.findMany({
            where: { orgDid, pioDid: { not: pioDid }, membershipStatus: AlumniStatus.ACTIVE },
            select: { pioDid: true },
        });
        for (const member of alumni) {
            await this.upsertBidirectionalConnection(pioDid, member.pioDid, ConnectionSource.ALUMNI, orgDid);
        }
    }

    private async upsertBidirectionalConnection(sourceDid: string, targetDid: string, source: ConnectionSource, sharedOrgDid: string) {
        const rows = [
            { pioDid: sourceDid, connectedDid: targetDid },
            { pioDid: targetDid, connectedDid: sourceDid },
        ];
        for (const row of rows) {
            await prisma.pIOConnection.upsert({
                where: { pioDid_connectedDid: row },
                create: {
                    ...row,
                    connectionSource: source,
                    sharedOrgDid,
                    status: ConnectionStatus.ACTIVE,
                },
                update: {
                    connectionSource: source,
                    sharedOrgDid,
                    status: ConnectionStatus.ACTIVE,
                },
            });
        }
    }

    private async connectionStatus(viewerDid: string, targetDid: string) {
        if (viewerDid === targetDid) return 'SELF';
        const connection = await prisma.pIOConnection.findUnique({
            where: { pioDid_connectedDid: { pioDid: viewerDid, connectedDid: targetDid } },
        });
        return connection?.status || 'NONE';
    }

    private governanceProfile(profile: unknown) {
        return projectLixProfile(
            profile as Record<string, unknown>,
            {
                isOwner: false,
                isElevated: true,
                isConnected: false,
            },
        );
    }

    private identityCompleteness(profile: { about: string | null; location: string | null; lastVerifiedAt: Date | null; employment: unknown[]; skills: unknown[] }) {
        const checks = [
            Boolean(profile.about),
            Boolean(profile.location),
            profile.employment.length > 0,
            profile.skills.length > 0,
            Boolean(profile.lastVerifiedAt),
        ];
        return checks.filter(Boolean).length / checks.length;
    }

    private defaultVisibilitySettings() {
        return {
            profile: 'owner',
            employment: 'network',
            skills: 'exchange',
            authoredAssets: 'exchange',
            reputation: 'exchange',
            vault: 'private',
            alumni: 'network',
        } as Prisma.InputJsonObject;
    }

    private displayName(firstName: string | null, lastName: string | null, email: string) {
        const name = [firstName, lastName].filter(Boolean).join(' ').trim();
        return name || email.split('@')[0];
    }

    private roleLabel(role: UserRole) {
        return role.toLowerCase().replace(/_/g, ' ');
    }

    private hash(value: string) {
        return crypto.createHash('sha256').update(value).digest('hex');
    }

    private createDltAnchor(payload: unknown) {
        const hash = this.hash(JSON.stringify(payload));
        return {
            hash,
            anchorTxId: `gasti:profile:${hash}`,
        };
    }

    private async uniqueExchangeHandle(seed: string, profileId: string) {
        const base = seed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lens-profile';
        const suffix = profileId.slice(0, 8).toLowerCase();
        const candidate = `${base}-${suffix}`;
        const existing = await prisma.professionalIdentityObject.findFirst({
            where: { exchangeHandle: candidate, id: { not: profileId } },
            select: { id: true },
        });
        return existing ? `${candidate}-${this.hash(profileId).slice(0, 6)}` : candidate;
    }

    private assertExchangeAdmin(user: LensUserContext) {
        if (user.role !== UserRole.SOVEREIGN_ADMIN) {
            throw new Error('Only the Lixedin Sovereign Admin can control LIX.');
        }
    }

    private assertTenantAccess(user: LensUserContext, orgId: string) {
        if (user.orgId !== orgId && user.role !== UserRole.SOVEREIGN_ADMIN) {
            throw new Error('You cannot access this tenant profile.');
        }
    }
}

export const lixProfileService = new LixProfileService();
