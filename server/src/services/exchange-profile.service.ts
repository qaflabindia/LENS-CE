import {
    ExchangeConnectionKind,
    ExchangeConnectionStatus,
    ExchangeOwnedAssetType,
    ExchangeProfileVisibility,
    ExchangeSubjectType,
    ExchangeTrustScope,
    Prisma,
    UserRole,
} from '@prisma/client';
import prisma from '../lib/prisma.js';

interface LensUserContext {
    id: string;
    orgId: string;
    role: string;
}

interface ProfileUpdateInput {
    headline?: string;
    summary?: string | null;
    location?: string | null;
    avatarUrl?: string | null;
    coverUrl?: string | null;
    profileLanguage?: string;
    publicUrl?: string | null;
    pronouns?: string | null;
    professionalRole?: string | null;
    visibility?: ExchangeProfileVisibility;
}

interface OwnedAssetInput {
    assetType: ExchangeOwnedAssetType;
    assetId?: string | null;
    name: string;
    description?: string | null;
    visibility?: ExchangeProfileVisibility;
    safetyLabel?: string;
    metadata?: Record<string, unknown> | null;
}

interface ConnectionRequestInput {
    requesterProfileId?: string | null;
    targetProfileId: string;
    trustScope?: ExchangeTrustScope;
}

const LIXEDIN_UI_URL = process.env.LIXEDIN_UI_URL ?? 'http://localhost:4002';

export class ExchangeProfileService {
    async hydrateHub(orgId: string, userId: string) {
        const humanProfile = await this.ensureHumanProfile(orgId, userId);
        const tenantOwnerProfile = await this.ensureTenantOwnerProfile(orgId, userId);
        const organization = await prisma.organization.findFirst({ where: { id: orgId }, select: { id: true, name: true, domain: true } });
        if (organization) {
            await this.syncTenantOwnedAssets(orgId, tenantOwnerProfile.id, organization);
        }
        await this.syncUserOwnedAssets(orgId, userId, humanProfile.id);

        const personas = await prisma.agentPersona.findMany({ where: { orgId }, orderBy: { createdAt: 'asc' } });
        for (const persona of personas) {
            await this.ensureAgentProfile(orgId, persona.id);
            await this.upsertOwnedAsset(tenantOwnerProfile.id, orgId, {
                assetType: ExchangeOwnedAssetType.AGENT,
                assetId: persona.id,
                name: persona.name,
                description: persona.title,
                visibility: ExchangeProfileVisibility.HUB,
                safetyLabel: 'governed-persona',
                metadata: {
                    role: persona.role,
                    status: persona.status,
                },
            });
        }
        if (organization) {
            await this.deleteMisplacedTenantAssets(
                orgId,
                tenantOwnerProfile.id,
                organization.id,
                personas.map((persona) => persona.id),
            );
        }

        return humanProfile;
    }

    async listProfiles(user: LensUserContext, subjectType?: ExchangeSubjectType) {
        const viewer = await this.hydrateHub(user.orgId, user.id);
        let profiles;
        if (user.role === UserRole.SOVEREIGN_ADMIN) {
            profiles = await prisma.exchangeProfile.findMany({
                where: {
                    orgId: user.orgId,
                    ...(subjectType ? { subjectType } : {}),
                    visibility: { not: ExchangeProfileVisibility.PRIVATE },
                },
                include: {
                    ownedAssets: { orderBy: { createdAt: 'asc' } },
                    requestedConnections: true,
                    receivedConnections: true,
                    subjectUser: { select: { professionalIdentity: { select: { exchangeHandle: true, publishedToExchange: true } } } },
                    subjectPersona: { include: { agenticPassport: { select: { lixedinHandle: true, publishedToLixedin: true } } } },
                },
                orderBy: [{ subjectType: 'asc' }, { displayName: 'asc' }],
            });
        } else {
            const ownedPersonaIds = await prisma.agenticPersonaProfile.findMany({
                where: {
                    orgId: user.orgId,
                    OR: [
                        { ownerUserId: user.id },
                        { supervisorUserId: user.id },
                    ],
                },
                select: { personaId: true },
            }).then((items) => items.map((item) => item.personaId));

            profiles = await prisma.exchangeProfile.findMany({
                where: {
                    orgId: user.orgId,
                    ...(subjectType ? { subjectType } : {}),
                    OR: [
                        { subjectType: ExchangeSubjectType.HUMAN, subjectUserId: user.id },
                        { subjectType: ExchangeSubjectType.AGENT, subjectPersonaId: { in: ownedPersonaIds } },
                    ],
                    visibility: { not: ExchangeProfileVisibility.PRIVATE },
                },
                include: {
                    ownedAssets: { orderBy: { createdAt: 'asc' } },
                    requestedConnections: true,
                    receivedConnections: true,
                    subjectUser: { select: { professionalIdentity: { select: { exchangeHandle: true, publishedToExchange: true } } } },
                    subjectPersona: { include: { agenticPassport: { select: { lixedinHandle: true, publishedToLixedin: true } } } },
                },
                orderBy: [{ subjectType: 'asc' }, { displayName: 'asc' }],
            });
        }

        return profiles.map((profile) => ({
            ...profile,
            connectionStatus: this.connectionStatusFor(viewer.id, profile),
            networkCount: this.acceptedNetworkCount(profile),
            lixedinProfileUrl: this.computeLixedinProfileUrl(profile),
        }));
    }

    async getProfile(user: LensUserContext, idOrSlug: string) {
        const viewer = await this.hydrateHub(user.orgId, user.id);
        const profile = await prisma.exchangeProfile.findFirst({
            where: {
                orgId: user.orgId,
                OR: [{ id: idOrSlug }, { slug: idOrSlug }],
            },
            include: {
                ownedAssets: { orderBy: [{ assetType: 'asc' }, { name: 'asc' }] },
                requestedConnections: {
                    include: { targetProfile: true },
                    orderBy: { updatedAt: 'desc' },
                },
                receivedConnections: {
                    include: { requesterProfile: true },
                    orderBy: { updatedAt: 'desc' },
                },
                subjectPersona: true,
                subjectUser: { select: { id: true, firstName: true, lastName: true, email: true, role: true, lastSeenAt: true } },
            },
        });

        if (!profile) throw new Error('Lixedin profile not found.');
        if (user.role !== UserRole.SOVEREIGN_ADMIN) {
            if (profile.subjectType === ExchangeSubjectType.HUMAN) {
                if (profile.subjectUserId !== user.id) {
                    throw new Error('Only your own Lixedin profile is visible here.');
                }
            } else if (profile.subjectType === ExchangeSubjectType.AGENT) {
                const passport = await prisma.agenticPersonaProfile.findFirst({
                    where: { personaId: profile.subjectPersonaId || undefined }
                });
                if (!passport || (passport.ownerUserId !== user.id && passport.supervisorUserId !== user.id)) {
                    throw new Error('Only your own Lixedin profile and the profiles of the agents you created are visible here.');
                }
            }
        }

        return {
            ...profile,
            connectionStatus: this.connectionStatusFor(viewer.id, profile),
            networkCount: this.acceptedNetworkCount(profile),
            canEdit: await this.canManageProfile(user, profile.id),
        };
    }

    async getMyProfile(user: LensUserContext) {
        const profile = await this.hydrateHub(user.orgId, user.id);
        return await this.getProfile(user, profile.id);
    }

    async updateProfile(user: LensUserContext, id: string, input: ProfileUpdateInput) {
        if (!(await this.canManageProfile(user, id))) {
            throw new Error('You cannot edit this Lixedin profile.');
        }
        return await prisma.exchangeProfile.update({
            where: { id },
            data: {
                headline: input.headline,
                summary: input.summary,
                location: input.location,
                avatarUrl: input.avatarUrl,
                coverUrl: input.coverUrl,
                profileLanguage: input.profileLanguage,
                publicUrl: input.publicUrl,
                pronouns: input.pronouns,
                professionalRole: input.professionalRole,
                visibility: input.visibility,
            },
        });
    }

    async addOwnedAsset(user: LensUserContext, ownerProfileId: string, input: OwnedAssetInput) {
        if (!(await this.canManageProfile(user, ownerProfileId))) {
            throw new Error('You cannot add assets to this Lixedin profile.');
        }
        return await prisma.exchangeOwnedAsset.create({
            data: {
                orgId: user.orgId,
                ownerProfileId,
                assetType: input.assetType,
                assetId: input.assetId ?? null,
                name: input.name,
                description: input.description ?? null,
                visibility: input.visibility ?? ExchangeProfileVisibility.HUB,
                safetyLabel: input.safetyLabel ?? 'governed',
                metadata: input.metadata ? input.metadata as Prisma.InputJsonObject : undefined,
            },
        });
    }

    async requestConnection(user: LensUserContext, input: ConnectionRequestInput) {
        const defaultRequester = await this.hydrateHub(user.orgId, user.id);
        const requesterProfileId = input.requesterProfileId ?? defaultRequester.id;
        if (!(await this.canManageProfile(user, requesterProfileId))) {
            throw new Error('You cannot initiate Lixedin networking from this profile.');
        }
        if (requesterProfileId === input.targetProfileId) {
            throw new Error('A profile cannot connect to itself.');
        }

        const [requester, target] = await Promise.all([
            prisma.exchangeProfile.findFirst({ where: { id: requesterProfileId, orgId: user.orgId } }),
            prisma.exchangeProfile.findFirst({ where: { id: input.targetProfileId, orgId: user.orgId } }),
        ]);
        if (!requester || !target) throw new Error('Both profiles must belong to this Hub.');

        const reciprocal = await prisma.exchangeConnection.findFirst({
            where: {
                orgId: user.orgId,
                requesterProfileId: target.id,
                targetProfileId: requester.id,
            },
        });
        if (reciprocal) return reciprocal;

        return await prisma.exchangeConnection.upsert({
            where: {
                requesterProfileId_targetProfileId: {
                    requesterProfileId: requester.id,
                    targetProfileId: target.id,
                },
            },
            create: {
                orgId: user.orgId,
                requesterProfileId: requester.id,
                targetProfileId: target.id,
                connectionKind: this.connectionKind(requester.subjectType, target.subjectType),
                trustScope: input.trustScope ?? ExchangeTrustScope.PROFILE_ONLY,
                safetyPolicy: this.defaultSafetyPolicy(input.trustScope ?? ExchangeTrustScope.PROFILE_ONLY),
            },
            update: {
                status: ExchangeConnectionStatus.PENDING,
                trustScope: input.trustScope ?? ExchangeTrustScope.PROFILE_ONLY,
                safetyPolicy: this.defaultSafetyPolicy(input.trustScope ?? ExchangeTrustScope.PROFILE_ONLY),
            },
        });
    }

    async respondToConnection(user: LensUserContext, connectionId: string, status: ExchangeConnectionStatus) {
        const connection = await prisma.exchangeConnection.findFirst({
            where: { id: connectionId, orgId: user.orgId },
            include: { targetProfile: true },
        });
        if (!connection) throw new Error('Connection request not found.');
        if (!(await this.canManageProfile(user, connection.targetProfileId))) {
            throw new Error('Only the target profile owner can respond to this request.');
        }
        if (
            status !== ExchangeConnectionStatus.ACCEPTED &&
            status !== ExchangeConnectionStatus.DECLINED &&
            status !== ExchangeConnectionStatus.BLOCKED
        ) {
            throw new Error('Unsupported connection response.');
        }

        return await prisma.exchangeConnection.update({
            where: { id: connection.id },
            data: { status, respondedAt: new Date() },
        });
    }

    private async ensureHumanProfile(orgId: string, userId: string) {
        const user = await prisma.user.findFirst({
            where: { id: userId, orgId },
            include: {
                organization: { select: { name: true, domain: true } },
            },
        });
        if (!user) throw new Error('User not found.');

        const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
        const slug = await this.uniqueSlug(orgId, displayName, user.id);
        return await prisma.exchangeProfile.upsert({
            where: { orgId_subjectUserId: { orgId, subjectUserId: user.id } },
            create: {
                orgId,
                subjectType: ExchangeSubjectType.HUMAN,
                subjectUserId: user.id,
                slug,
                displayName,
                headline: this.humanHeadline(user.role, user.organization.name),
                summary: 'Human profile in Lixedin. Owns governed assets and can network with people and Personas.',
                professionalRole: this.roleLabel(user.role),
                location: user.organization.domain ?? null,
                verificationStatus: user.emailVerified ? 'VERIFIED' : 'UNVERIFIED',
                networkPolicy: this.defaultNetworkPolicy(ExchangeSubjectType.HUMAN),
            },
            update: {
                displayName,
                headline: this.humanHeadline(user.role, user.organization.name),
                summary: 'Human profile in Lixedin. Owns governed assets and can network with people and Personas.',
                professionalRole: this.roleLabel(user.role),
                location: user.organization.domain ?? null,
                verificationStatus: user.emailVerified ? 'VERIFIED' : 'UNVERIFIED',
            },
        });
    }

    private async ensureAgentProfile(orgId: string, personaId: string) {
        const persona = await prisma.agentPersona.findFirst({
            where: { id: personaId, orgId },
            include: { clusterMemberships: { include: { team: { select: { id: true, name: true } } } } },
        });
        if (!persona) throw new Error('Persona not found.');

        const slug = await this.uniqueSlug(orgId, persona.name, persona.id);
        return await prisma.exchangeProfile.upsert({
            where: { orgId_subjectPersonaId: { orgId, subjectPersonaId: persona.id } },
            create: {
                orgId,
                subjectType: ExchangeSubjectType.AGENT,
                subjectPersonaId: persona.id,
                slug,
                displayName: persona.name,
                headline: persona.title || `${this.roleLabel(persona.role)} Persona for governed LENS work`,
                summary: 'Persona profile in Lixedin. Networking is governed and does not expose hidden prompts, credentials, or private buyer data.',
                agentRole: persona.role,
                authorityMode: this.authorityMode(persona.runtimeConfig),
                capabilitiesSummary: this.capabilitiesSummary(persona.capabilities),
                governanceSummary: this.governanceSummary(persona),
                trustScore: this.personaTrustScore(persona.status),
                verificationStatus: persona.status === 'ACTIVE' ? 'VERIFIED' : 'SUSPENDED',
                networkPolicy: this.defaultNetworkPolicy(ExchangeSubjectType.AGENT),
            },
            update: {
                displayName: persona.name,
                headline: persona.title || `${this.roleLabel(persona.role)} Persona for governed LENS work`,
                summary: 'Persona profile in Lixedin. Networking is governed and does not expose hidden prompts, credentials, or private buyer data.',
                agentRole: persona.role,
                authorityMode: this.authorityMode(persona.runtimeConfig),
                capabilitiesSummary: this.capabilitiesSummary(persona.capabilities),
                governanceSummary: this.governanceSummary(persona),
                trustScore: this.personaTrustScore(persona.status),
                verificationStatus: persona.status === 'ACTIVE' ? 'VERIFIED' : 'SUSPENDED',
            },
        });
    }

    private async ensureTenantOwnerProfile(orgId: string, fallbackUserId: string) {
        const tenantAdmin = await prisma.user.findFirst({
            where: { orgId, role: UserRole.ADMIN, isActive: true },
            select: { id: true },
            orderBy: { createdAt: 'asc' },
        }) ?? await prisma.user.findFirst({
            where: { orgId, role: UserRole.ADMIN },
            select: { id: true },
            orderBy: { createdAt: 'asc' },
        });

        return await this.ensureHumanProfile(orgId, tenantAdmin?.id ?? fallbackUserId);
    }

    private async syncTenantOwnedAssets(
        orgId: string,
        ownerProfileId: string,
        organization: { id: string; name: string; domain: string | null },
    ) {
        await this.upsertOwnedAsset(ownerProfileId, orgId, {
            assetType: ExchangeOwnedAssetType.COMPANY,
            assetId: organization.id,
            name: organization.name,
            description: organization.domain ?? 'Hub company profile',
            safetyLabel: 'verified-hub',
        });
        await this.upsertOwnedAsset(ownerProfileId, orgId, {
            assetType: ExchangeOwnedAssetType.PAGE,
            assetId: `${organization.id}:page`,
            name: `${organization.name} Lixedin Page`,
            description: 'Public-facing Lixedin page owned inside LENS governance.',
            safetyLabel: 'governed-page',
        });
    }

    private async syncUserOwnedAssets(orgId: string, userId: string, profileId: string) {
        const [user, projects] = await Promise.all([
            prisma.user.findFirst({ where: { id: userId, orgId }, select: { id: true } }),
            prisma.project.findMany({
                where: { orgId, users: { some: { id: userId } } },
                select: { id: true, name: true, description: true },
                orderBy: { name: 'asc' },
            }),
        ]);
        if (!user) return;

        for (const project of projects) {
            await this.upsertOwnedAsset(profileId, orgId, {
                assetType: ExchangeOwnedAssetType.PROJECT,
                assetId: project.id,
                name: project.name,
                description: project.description,
                safetyLabel: 'hub-project',
            });
        }
    }

    private async deleteMisplacedTenantAssets(
        orgId: string,
        tenantOwnerProfileId: string,
        organizationId: string,
        personaIds: string[],
    ) {
        await prisma.exchangeOwnedAsset.deleteMany({
            where: {
                orgId,
                ownerProfileId: { not: tenantOwnerProfileId },
                OR: [
                    { assetType: ExchangeOwnedAssetType.COMPANY, assetId: organizationId },
                    { assetType: ExchangeOwnedAssetType.PAGE, assetId: `${organizationId}:page` },
                    ...personaIds.map((personaId) => ({
                        assetType: ExchangeOwnedAssetType.AGENT,
                        assetId: personaId,
                    })),
                ],
            },
        });
    }

    private async upsertOwnedAsset(ownerProfileId: string, orgId: string, input: OwnedAssetInput) {
        const id = await this.stableAssetId(ownerProfileId, input.assetType, input.assetId ?? input.name);
        return await prisma.exchangeOwnedAsset.upsert({
            where: { id },
            create: {
                id,
                orgId,
                ownerProfileId,
                assetType: input.assetType,
                assetId: input.assetId ?? null,
                name: input.name,
                description: input.description ?? null,
                visibility: input.visibility ?? ExchangeProfileVisibility.HUB,
                safetyLabel: input.safetyLabel ?? 'governed',
                metadata: input.metadata ? input.metadata as Prisma.InputJsonObject : undefined,
            },
            update: {
                name: input.name,
                description: input.description ?? null,
                visibility: input.visibility ?? ExchangeProfileVisibility.HUB,
                safetyLabel: input.safetyLabel ?? 'governed',
                metadata: input.metadata ? input.metadata as Prisma.InputJsonObject : undefined,
            },
        });
    }

    private async canManageProfile(user: LensUserContext, profileId: string): Promise<boolean> {
        const profile = await prisma.exchangeProfile.findFirst({
            where: { id: profileId, orgId: user.orgId },
            select: { subjectUserId: true, subjectType: true, subjectPersonaId: true },
        });
        if (!profile) return false;
        if (profile.subjectUserId === user.id) return true;
        if (user.role === UserRole.SOVEREIGN_ADMIN) return true;
        if (profile.subjectType === ExchangeSubjectType.AGENT && profile.subjectPersonaId) {
            const passport = await prisma.agenticPersonaProfile.findFirst({
                where: { personaId: profile.subjectPersonaId }
            });
            if (passport && (passport.ownerUserId === user.id || passport.supervisorUserId === user.id)) {
                return true;
            }
        }
        return false;
    }

    private computeLixedinProfileUrl(profile: {
        subjectType: ExchangeSubjectType;
        subjectUser?: { professionalIdentity?: { exchangeHandle: string | null; publishedToExchange: boolean } | null } | null;
        subjectPersona?: { agenticPassport?: { lixedinHandle: string | null; publishedToLixedin: boolean } | null } | null;
    }): string | null {
        if (profile.subjectType === ExchangeSubjectType.HUMAN) {
            const pio = profile.subjectUser?.professionalIdentity;
            if (pio?.publishedToExchange && pio.exchangeHandle) {
                return `${LIXEDIN_UI_URL}/${pio.exchangeHandle}`;
            }
        } else if (profile.subjectType === ExchangeSubjectType.AGENT) {
            const passport = profile.subjectPersona?.agenticPassport;
            if (passport?.publishedToLixedin && passport.lixedinHandle) {
                return `${LIXEDIN_UI_URL}/${passport.lixedinHandle}`;
            }
        }
        return null;
    }

    private connectionStatusFor(viewerProfileId: string, profile: {
        id: string;
        requestedConnections: Array<{ targetProfileId: string; status: ExchangeConnectionStatus }>;
        receivedConnections: Array<{ requesterProfileId: string; status: ExchangeConnectionStatus }>;
    }) {
        if (viewerProfileId === profile.id) return 'SELF';
        const outgoing = profile.receivedConnections.find((connection) => connection.requesterProfileId === viewerProfileId);
        const incoming = profile.requestedConnections.find((connection) => connection.targetProfileId === viewerProfileId);
        return outgoing?.status ?? incoming?.status ?? 'NONE';
    }

    private acceptedNetworkCount(profile: {
        requestedConnections: Array<{ status: ExchangeConnectionStatus }>;
        receivedConnections: Array<{ status: ExchangeConnectionStatus }>;
    }) {
        return [...profile.requestedConnections, ...profile.receivedConnections]
            .filter((connection) => connection.status === ExchangeConnectionStatus.ACCEPTED)
            .length;
    }

    private connectionKind(from: ExchangeSubjectType, to: ExchangeSubjectType): ExchangeConnectionKind {
        if (from === ExchangeSubjectType.HUMAN && to === ExchangeSubjectType.HUMAN) return ExchangeConnectionKind.HUMAN_HUMAN;
        if (from === ExchangeSubjectType.HUMAN && to === ExchangeSubjectType.AGENT) return ExchangeConnectionKind.HUMAN_AGENT;
        if (from === ExchangeSubjectType.AGENT && to === ExchangeSubjectType.HUMAN) return ExchangeConnectionKind.AGENT_HUMAN;
        return ExchangeConnectionKind.AGENT_AGENT;
    }

    private defaultSafetyPolicy(trustScope: ExchangeTrustScope): Prisma.InputJsonObject {
        return {
            promptExposure: 'never',
            credentialExposure: 'never',
            buyerDataExposure: 'none',
            defaultTrustScope: trustScope,
            requiresHumanCheckpoint: trustScope !== ExchangeTrustScope.PROFILE_ONLY,
            ledgerAudit: true,
        };
    }

    private defaultNetworkPolicy(subjectType: ExchangeSubjectType): Prisma.InputJsonObject {
        return {
            allowedEdges: subjectType === ExchangeSubjectType.HUMAN
                ? ['human-human', 'human-agent']
                : ['agent-human', 'agent-agent'],
            safeExchangeMode: 'governed',
            noHiddenPromptDisclosure: true,
            noCredentialDisclosure: true,
        };
    }

    private capabilitiesSummary(value: Prisma.JsonValue | null): Prisma.InputJsonObject {
        const record = this.jsonRecord(value);
        const allowedSkills = Array.isArray(record.allowedSkills) ? record.allowedSkills.length : 0;
        return {
            allowedSkillCount: allowedSkills,
            capabilityMode: allowedSkills > 0 ? 'curated-skill-pool' : 'default-runtime',
        };
    }

    private governanceSummary(persona: {
        status: string;
        budgetLimit: number | null;
        spendToDate: number;
        clusterMemberships: Array<{ team: { id: string; name: string } }>;
    }): Prisma.InputJsonObject {
        return {
            status: persona.status,
            clusterCount: persona.clusterMemberships.length,
            clusters: persona.clusterMemberships.map((membership) => membership.team.name).slice(0, 5),
            budgetLimit: persona.budgetLimit,
            spendToDate: persona.spendToDate,
            auditTrail: 'GASTI-ledger',
        };
    }

    private authorityMode(value: Prisma.JsonValue | null): string {
        const record = this.jsonRecord(value);
        return typeof record.authorityMode === 'string' ? record.authorityMode : 'DEFAULT';
    }

    private personaTrustScore(status: string): number {
        if (status === 'ACTIVE') return 0.72;
        if (status === 'PAUSED') return 0.45;
        return 0.25;
    }

    private jsonRecord(value: Prisma.JsonValue | null): Record<string, unknown> {
        return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
            ? value as Record<string, unknown>
            : {};
    }

    private humanHeadline(role: string, orgName: string): string {
        return `${this.roleLabel(role)} at ${orgName}`;
    }

    private roleLabel(role: string): string {
        if (role === 'SOVEREIGN_ADMIN') return 'Sovereign Admin';
        return role.toLowerCase().split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
    }

    private async uniqueSlug(orgId: string, label: string, stableId: string): Promise<string> {
        const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'profile';
        const suffix = stableId.slice(0, 6).toLowerCase();
        const slug = `${base}-${suffix}`;
        const existing = await prisma.exchangeProfile.findFirst({
            where: { orgId, slug, OR: [{ subjectUserId: stableId }, { subjectPersonaId: stableId }] },
            select: { slug: true },
        });
        return existing?.slug ?? slug;
    }

    private async stableAssetId(ownerProfileId: string, assetType: ExchangeOwnedAssetType, assetKey: string) {
        const { createHash } = await import('node:crypto');
        const hash = createHash('sha256').update(`${ownerProfileId}:${assetType}:${assetKey}`).digest('hex');
        return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
    }
}

export const exchangeProfileService = new ExchangeProfileService();
