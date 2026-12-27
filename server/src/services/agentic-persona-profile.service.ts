import { createHash } from 'node:crypto';
import {
    Prisma,
    UserRole,
    type AgentPersona,
    type AgenticPersonaProfile,
} from '@prisma/client';
import prisma from '../lib/prisma.js';
import { TrustAnchorProviderRegistry } from '../ledger/trust-anchor-provider.js';
import { lixedinOutboxService } from './lixedin-outbox.service.js';

interface LensUserContext {
    id: string;
    orgId: string;
    role: string;
}

interface PassportUpdateInput {
    ownerUserId?: string | null;
    supervisorUserId?: string | null;
    personaClass?: string;
    personaType?: string;
    version?: string;
    roleTitle?: string;
    rolePurpose?: string | null;
    businessFunction?: string | null;
    operatingModel?: string;
    identityLayer?: Prisma.InputJsonObject;
    ownershipLayer?: Prisma.InputJsonObject;
    cognitivityLayer?: Prisma.InputJsonObject;
    controlBoundary?: Prisma.InputJsonObject;
    coordinationLayer?: Prisma.InputJsonObject | null;
    collaborationLayer?: Prisma.InputJsonObject | null;
    memoryPolicy?: Prisma.InputJsonObject;
    contextPolicy?: Prisma.InputJsonObject | null;
    tenureLayer?: Prisma.InputJsonObject | null;
    governancePolicy?: Prisma.InputJsonObject;
    runtimeEnvelope?: Prisma.InputJsonObject;
    trustScore?: number;
    riskClassification?: string;
    autonomyLevel?: number;
}

interface CapabilityGrantInput {
    capabilityName: string;
    category?: string;
    maturityLevel?: number;
    riskRating?: string;
    decisionScope?: string;
    evidence?: Prisma.InputJsonObject | null;
    restrictions?: Prisma.InputJsonObject | null;
    certifiedAt?: string | null;
}

interface TrustSnapshotInput {
    trustScore: number;
    reliabilityScore: number;
    accuracyScore: number;
    groundingScore: number;
    safetyScore: number;
    securityScore: number;
    explainabilityScore: number;
    auditabilityScore: number;
    complianceScore: number;
    recoveryScore: number;
    humanSatisfactionScore?: number | null;
    evidence?: Prisma.InputJsonObject | null;
}

interface PerformanceSnapshotInput {
    taskSuccessRate: number;
    escalationRate: number;
    reworkRate: number;
    humanAcceptanceRate: number;
    averageExecutionMs?: number | null;
    costPerTask?: number | null;
    valueDelivered?: string | null;
    failureRate: number;
    policyViolationRate: number;
    hallucinationRate?: number | null;
    evidence?: Prisma.InputJsonObject | null;
}

interface IncidentInput {
    severity: string;
    status?: string;
    title: string;
    description?: string | null;
    evidence?: Prisma.InputJsonObject | null;
    remediation?: Prisma.InputJsonObject | null;
}

type JsonRecord = Record<string, unknown>;

const PASSPORT_INCLUDE = {
    persona: true,
    owner: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
    supervisor: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
    capabilities: { orderBy: [{ riskRating: 'desc' as const }, { capabilityName: 'asc' as const }] },
    trustSnapshots: { orderBy: { measuredAt: 'desc' as const }, take: 3 },
    performanceSnapshots: { orderBy: { measuredAt: 'desc' as const }, take: 3 },
    incidents: { orderBy: { occurredAt: 'desc' as const }, take: 5 },
};

export class AgenticPersonaProfileService {
    async listVisible(user: LensUserContext, query?: string) {
        await this.ensureOrgPassports(user.orgId);
        const searchTerm = query?.trim();
        const visibilityFilter = user.role === UserRole.SOVEREIGN_ADMIN
            ? {}
            : {
                OR: [
                    { ownerUserId: user.id },
                    { supervisorUserId: user.id },
                ],
            };
        const searchFilter = searchTerm
            ? {
                OR: [
                    { roleTitle: { contains: searchTerm, mode: 'insensitive' as const } },
                    { did: { contains: searchTerm, mode: 'insensitive' as const } },
                    { persona: { name: { contains: searchTerm, mode: 'insensitive' as const } } },
                ],
            }
            : {};

        return prisma.agenticPersonaProfile.findMany({
            where: {
                orgId: user.orgId,
                AND: [visibilityFilter, searchFilter],
            },
            include: PASSPORT_INCLUDE,
            orderBy: [{ publishedToLixedin: 'desc' }, { roleTitle: 'asc' }],
        });
    }

    async getPassport(user: LensUserContext, personaId: string) {
        const passport = await this.ensurePassport(user.orgId, personaId);
        if (!this.canView(user, passport)) {
            throw new Error('This Persona Passport is not visible on Lixedin.');
        }
        return this.getPassportById(passport.id);
    }

    async updatePassport(user: LensUserContext, personaId: string, input: PassportUpdateInput) {
        const passport = await this.ensurePassport(user.orgId, personaId);
        this.assertCanManage(user, passport);
        await this.validateUserInOrg(user.orgId, input.ownerUserId);
        await this.validateUserInOrg(user.orgId, input.supervisorUserId);
        const draft = {
            personaId,
            ownerUserId: input.ownerUserId ?? passport.ownerUserId,
            supervisorUserId: input.supervisorUserId ?? passport.supervisorUserId,
            roleTitle: input.roleTitle ?? passport.roleTitle,
            controlBoundary: input.controlBoundary ?? this.jsonObject(passport.controlBoundary),
            governancePolicy: input.governancePolicy ?? this.jsonObject(passport.governancePolicy),
            runtimeEnvelope: input.runtimeEnvelope ?? this.jsonObject(passport.runtimeEnvelope),
            updatedBy: user.id,
        };
        const anchor = this.createProfileDigest(draft);
        const updated = await prisma.agenticPersonaProfile.update({
            where: { id: passport.id },
            data: {
                ownerUserId: input.ownerUserId,
                supervisorUserId: input.supervisorUserId,
                personaClass: input.personaClass,
                personaType: input.personaType,
                version: input.version,
                roleTitle: input.roleTitle,
                rolePurpose: input.rolePurpose,
                businessFunction: input.businessFunction,
                operatingModel: input.operatingModel,
                identityLayer: input.identityLayer,
                ownershipLayer: input.ownershipLayer,
                cognitivityLayer: input.cognitivityLayer,
                controlBoundary: input.controlBoundary,
                coordinationLayer: this.optionalNullableJson(input.coordinationLayer),
                collaborationLayer: this.optionalNullableJson(input.collaborationLayer),
                memoryPolicy: input.memoryPolicy,
                contextPolicy: this.optionalNullableJson(input.contextPolicy),
                tenureLayer: this.optionalNullableJson(input.tenureLayer),
                governancePolicy: input.governancePolicy,
                runtimeEnvelope: input.runtimeEnvelope,
                trustScore: input.trustScore,
                riskClassification: input.riskClassification,
                autonomyLevel: input.autonomyLevel,
                profileDltHash: anchor.hash,
            },
        });
        this.enqueueLixedinUpdateIfPublished(updated);
        return this.getPassportById(updated.id);
    }

    async publishPassport(user: LensUserContext, personaId: string, handleSeed?: string | null) {
        const passport = await this.ensurePassport(user.orgId, personaId);
        this.assertCanManage(user, passport);
        const full = await this.getPassportById(passport.id);
        const handle = await this.uniqueLixedinHandle(handleSeed || full.persona.name, full.id);
        const digest = this.createProfileDigest(this.publicPassportPayload(full, handle, true));
        const receipt = await this.anchorPassport(user, full, 'PERSONA_PASSPORT_PUBLISHED', 'DRAFT', 'PUBLISHED', digest.hash);
        const updated = await prisma.agenticPersonaProfile.update({
            where: { id: full.id },
            data: {
                publishedToLixedin: true,
                lixedinHandle: handle,
                lixedinPublishedAt: new Date(),
                profileDltHash: digest.hash,
                profileDltAnchorTxId: receipt.transactionId,
                lastAnchoredAt: new Date(receipt.anchoredAt),
            },
        });
        lixedinOutboxService.enqueue(updated.did, 'AGENT_PROFILE_PUBLISH');
        return this.getPassportById(updated.id);
    }

    async unpublishPassport(user: LensUserContext, personaId: string) {
        const passport = await this.ensurePassport(user.orgId, personaId);
        this.assertCanManage(user, passport);
        const full = await this.getPassportById(passport.id);
        const digest = this.createProfileDigest(this.publicPassportPayload(full, full.lixedinHandle, false));
        const receipt = await this.anchorPassport(user, full, 'PERSONA_PASSPORT_UNPUBLISHED', 'PUBLISHED', 'PRIVATE', digest.hash);
        const updated = await prisma.agenticPersonaProfile.update({
            where: { id: full.id },
            data: {
                publishedToLixedin: false,
                lixedinPublishedAt: null,
                profileDltHash: digest.hash,
                profileDltAnchorTxId: receipt.transactionId,
                lastAnchoredAt: new Date(receipt.anchoredAt),
            },
        });
        lixedinOutboxService.enqueue(updated.did, 'UNPUBLISH');
        return this.getPassportById(updated.id);
    }

    async upsertCapability(user: LensUserContext, personaId: string, input: CapabilityGrantInput) {
        if (!input.capabilityName?.trim()) throw new Error('capabilityName is required.');
        const passport = await this.ensurePassport(user.orgId, personaId);
        this.assertCanManage(user, passport);
        await prisma.agenticCapabilityGrant.upsert({
            where: {
                personaProfileId_capabilityName: {
                    personaProfileId: passport.id,
                    capabilityName: input.capabilityName.trim(),
                },
            },
            create: {
                orgId: user.orgId,
                personaProfileId: passport.id,
                capabilityName: input.capabilityName.trim(),
                category: input.category ?? 'task',
                maturityLevel: input.maturityLevel ?? 0,
                riskRating: input.riskRating ?? 'MEDIUM',
                decisionScope: input.decisionScope ?? 'ADVISORY',
                evidence: input.evidence ?? undefined,
                restrictions: input.restrictions ?? undefined,
                certifiedAt: input.certifiedAt ? new Date(input.certifiedAt) : null,
            },
            update: {
                category: input.category,
                maturityLevel: input.maturityLevel,
                riskRating: input.riskRating,
                decisionScope: input.decisionScope,
                evidence: input.evidence ?? undefined,
                restrictions: input.restrictions ?? undefined,
                certifiedAt: input.certifiedAt ? new Date(input.certifiedAt) : null,
            },
        });
        this.enqueueLixedinUpdateIfPublished(passport);
        return this.getPassportById(passport.id);
    }

    async addTrustSnapshot(user: LensUserContext, personaId: string, input: TrustSnapshotInput) {
        const passport = await this.ensurePassport(user.orgId, personaId);
        this.assertCanManage(user, passport);
        await prisma.agenticTrustSnapshot.create({
            data: {
                orgId: user.orgId,
                personaProfileId: passport.id,
                ...input,
                evidence: input.evidence ?? undefined,
            },
        });
        await prisma.agenticPersonaProfile.update({
            where: { id: passport.id },
            data: { trustScore: input.trustScore },
        });
        this.enqueueLixedinUpdateIfPublished(passport);
        return this.getPassportById(passport.id);
    }

    async addPerformanceSnapshot(user: LensUserContext, personaId: string, input: PerformanceSnapshotInput) {
        const passport = await this.ensurePassport(user.orgId, personaId);
        this.assertCanManage(user, passport);
        await prisma.agenticPerformanceSnapshot.create({
            data: {
                orgId: user.orgId,
                personaProfileId: passport.id,
                ...input,
                evidence: input.evidence ?? undefined,
            },
        });
        this.enqueueLixedinUpdateIfPublished(passport);
        return this.getPassportById(passport.id);
    }

    async addIncident(user: LensUserContext, personaId: string, input: IncidentInput) {
        if (!input.title?.trim()) throw new Error('title is required.');
        const passport = await this.ensurePassport(user.orgId, personaId);
        this.assertCanManage(user, passport);
        await prisma.agenticPersonaIncident.create({
            data: {
                orgId: user.orgId,
                personaProfileId: passport.id,
                severity: input.severity ?? 'MEDIUM',
                status: input.status ?? 'OPEN',
                title: input.title.trim(),
                description: input.description ?? null,
                evidence: input.evidence ?? undefined,
                remediation: input.remediation ?? undefined,
            },
        });
        this.enqueueLixedinUpdateIfPublished(passport);
        return this.getPassportById(passport.id);
    }

    private async ensureOrgPassports(orgId: string) {
        const personas = await prisma.agentPersona.findMany({ where: { orgId }, orderBy: { createdAt: 'asc' } });
        for (const persona of personas) {
            await this.ensurePassport(orgId, persona.id);
        }
    }

    public async ensurePassport(orgId: string, personaId: string, ownerUserId?: string) {
        const existing = await prisma.agenticPersonaProfile.findUnique({ where: { personaId } });
        if (existing) return existing;
        const persona = await prisma.agentPersona.findFirst({ where: { id: personaId, orgId } });
        if (!persona) throw new Error('Persona not found.');
        const organization = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
        const ownerId = ownerUserId || await this.defaultOwnerUserId(orgId);
        const profileNonce = this.hash(`agentic-passport:${orgId}:${persona.id}:${persona.createdAt.toISOString()}`);
        const did = `did:lens:persona:${this.hash(`${orgId}:${persona.id}`).slice(0, 32)}`;
        const digitalWorkerId = `DW-${this.hash(`${persona.id}:${profileNonce}`).slice(0, 12).toUpperCase()}`;
        const defaults = this.defaultPassportLayers(persona, organization?.name ?? 'LENS Tenant', ownerId, did, digitalWorkerId);
        const digest = this.createProfileDigest(defaults);
        return prisma.agenticPersonaProfile.create({
            data: {
                orgId,
                personaId: persona.id,
                ownerUserId: ownerId,
                supervisorUserId: ownerId,
                did,
                digitalWorkerId,
                roleTitle: persona.title || `${this.roleLabel(persona.role)} Persona`,
                rolePurpose: persona.title ?? 'Governed workforce Persona for LENS task execution.',
                identityLayer: defaults.identityLayer,
                ownershipLayer: defaults.ownershipLayer,
                cognitivityLayer: defaults.cognitivityLayer,
                controlBoundary: defaults.controlBoundary,
                coordinationLayer: defaults.coordinationLayer,
                collaborationLayer: defaults.collaborationLayer,
                memoryPolicy: defaults.memoryPolicy,
                contextPolicy: defaults.contextPolicy,
                tenureLayer: defaults.tenureLayer,
                governancePolicy: defaults.governancePolicy,
                runtimeEnvelope: defaults.runtimeEnvelope,
                riskClassification: defaults.riskClassification,
                autonomyLevel: defaults.autonomyLevel,
                profileNonce,
                profileDltHash: digest.hash,
            },
        });
    }

    private async getPassportById(id: string) {
        const passport = await prisma.agenticPersonaProfile.findUnique({
            where: { id },
            include: PASSPORT_INCLUDE,
        });
        if (!passport) throw new Error('Persona Passport not found.');
        return passport;
    }

    private defaultPassportLayers(
        persona: AgentPersona,
        legalEntity: string,
        ownerUserId: string | null,
        did: string,
        digitalWorkerId: string,
    ) {
        const runtimeConfig = this.jsonObject(persona.runtimeConfig);
        const providerConfig = this.redactProviderConfig(this.jsonObject(persona.providerConfig));
        const capabilities = this.jsonObject(persona.capabilities);
        const authorityMode = this.stringValue(runtimeConfig.authorityMode, 'SUPERVISED');
        const autonomyLevel = this.autonomyLevel(authorityMode);
        const riskClassification = autonomyLevel >= 4 ? 'HIGH' : autonomyLevel >= 3 ? 'MEDIUM' : 'LOW';
        return {
            identityLayer: {
                agentName: persona.name,
                agentId: persona.id,
                did,
                digitalWorkerId,
                agentClass: 'worker',
                agentType: 'llm_agent',
                version: '1.0.0',
                status: persona.status,
                legalEntity,
                activationDate: persona.createdAt.toISOString(),
                lastModifiedDate: persona.updatedAt.toISOString(),
            },
            ownershipLayer: {
                businessOwnerUserId: ownerUserId,
                technicalOwner: 'LENS AI Platform',
                dataOwner: legalEntity,
                modelOwner: providerConfig.providerKey ?? 'tenant-configured',
                riskOwner: 'Tenant Risk Office',
                humanSupervisorUserId: ownerUserId,
                accountabilityRule: 'The Persona may execute delegated work; the owning organization remains accountable.',
            },
            cognitivityLayer: {
                reasoningMode: 'retrieval_augmented',
                planningDepth: authorityMode === 'AUTONOMOUS' ? 'multi_step' : 'short_horizon',
                selfEvaluationLevel: 'checklist_validation',
                uncertaintyHandling: 'report_and_escalate',
                evidenceDiscipline: 'source_grounded_output',
                knownFailureModes: ['hallucination', 'tool_misuse', 'context_loss', 'hidden_assumption_drift'],
                cognitivityScore: 0.68,
            },
            controlBoundary: {
                authorityMode,
                dataAccessLevel: 'tenant_scoped',
                systemAccessLevel: 'tool_allowlist',
                toolExecutionRights: authorityMode === 'AUTONOMOUS' ? 'execute_within_policy' : 'execute_with_approval',
                financialAuthority: 'none',
                externalCommunicationRights: 'approval_required',
                autonomousActionBoundary: 'Only within assigned LENS task, allowed capabilities, tenant policy, and audit controls.',
                humanApprovalRequirements: ['high_risk_actions', 'external_sharing', 'permission_changes'],
                capabilitySummary: capabilities as Prisma.InputJsonObject,
            },
            coordinationLayer: {
                workflowRole: persona.role.toLowerCase(),
                upstreamDependencies: ['assigned_task', 'tenant_policy', 'authorized_context'],
                downstreamDependencies: ['task_timeline', 'audit_queue', 'human_reviewer'],
                conflictRules: ['defer_to_human', 'defer_to_policy', 'freeze_and_escalate'],
            },
            collaborationLayer: {
                humanCollaborationMode: 'supervised_coworker',
                agentCollaborationMode: persona.role === 'REVIEWER' ? 'verifier_agent' : 'executor_agent',
                preferredCommunicationStyle: 'evidence_first_concise',
                humanOverrideRules: 'Human override allowed with reason and audit entry.',
            },
            memoryPolicy: {
                memoryTypesEnabled: ['procedural', 'governance'],
                memoryScope: 'tenant',
                memoryWritePermission: 'policy_bound',
                retentionRule: 'tenant_policy',
                inspectionRights: ['owner', 'supervisor', 'sovereign_admin'],
                deletionRule: 'policy_or_legal_hold',
                riskRating: 'MEDIUM',
            },
            contextPolicy: {
                contextSources: ['task', 'authorized_documents', 'tenant_policy', 'conversation_history'],
                retrievalMethod: 'tenant_scoped_retrieval',
                freshness: 'runtime',
                conflictDetection: 'enabled',
                knownContextRisks: ['stale_context', 'context_injection', 'cross_user_contamination'],
            },
            tenureLayer: {
                activationDate: persona.createdAt.toISOString(),
                statusHistory: [{ status: persona.status, at: persona.updatedAt.toISOString() }],
                budgetLimit: persona.budgetLimit,
                spendToDate: persona.spendToDate,
            },
            governancePolicy: {
                policySet: ['LENS Agentic Runtime Policy', 'Tenant Isolation Policy', 'Tool Use Policy', 'Human Override Policy'],
                riskClassification,
                autonomyLevel,
                approvalMatrix: ['human_approval_for_high_risk_actions'],
                auditCoverage: 'full',
                complianceScope: ['tenant_policy', 'GASTI'],
                reviewCadence: 'monthly',
                killSwitch: 'enabled',
                retirementRule: 'Retire or suspend on unsupported runtime, repeated governance failure, or unresolved critical incident.',
            },
            runtimeEnvelope: {
                providerConfig: providerConfig as Prisma.InputJsonObject,
                runtimeConfig: runtimeConfig as Prisma.InputJsonObject,
                heartbeatPolicy: this.jsonObject(persona.heartbeatPolicy) as Prisma.InputJsonObject,
                hiddenFields: ['provider_api_keys', 'system_prompts', 'buyer_data'],
                buyerDataIsolation: 'buyer_org_context_only',
            },
            riskClassification,
            autonomyLevel,
        };
    }

    private async anchorPassport(
        user: LensUserContext,
        profile: Awaited<ReturnType<AgenticPersonaProfileService['getPassportById']>>,
        eventType: string,
        previousState: string,
        newState: string,
        digest: string,
    ) {
        return TrustAnchorProviderRegistry.anchorStateTransition({
            id: `persona-passport-${profile.id}-${Date.now()}`,
            orgId: profile.orgId,
            taskId: profile.id,
            sessionHex: profile.profileNonce,
            delegationId: profile.personaId,
            previousState,
            newState,
            eventType,
            parentHash: profile.profileDltHash ?? 'genesis',
            makerAgent: profile.did,
            checkerAgent: 'did:lens:lixedin-sovereign-admin',
            authorityScope: ['LIXEDIN_PERSONA_PASSPORT'],
            riskLevel: this.ledgerRisk(profile.riskClassification),
            policyVersion: this.stringValue(this.jsonObject(profile.governancePolicy).policyVersion, '1.0.0'),
            policyHash: this.hash(JSON.stringify(profile.governancePolicy)),
            datasetHash: digest,
            modelVersion: this.stringValue(this.jsonObject(profile.runtimeEnvelope).modelVersion, 'tenant-configured'),
            confidenceScore: profile.trustScore,
            actor: 'HUMAN_PROXY',
            signatures: [user.id],
        });
    }

    private publicPassportPayload(
        profile: Awaited<ReturnType<AgenticPersonaProfileService['getPassportById']>>,
        handle: string | null,
        published: boolean,
    ) {
        return {
            did: profile.did,
            personaId: profile.personaId,
            digitalWorkerId: profile.digitalWorkerId,
            roleTitle: profile.roleTitle,
            riskClassification: profile.riskClassification,
            autonomyLevel: profile.autonomyLevel,
            trustScore: profile.trustScore,
            controlBoundary: profile.controlBoundary,
            governancePolicy: profile.governancePolicy,
            capabilities: profile.capabilities.map((capability) => ({
                capabilityName: capability.capabilityName,
                category: capability.category,
                maturityLevel: capability.maturityLevel,
                riskRating: capability.riskRating,
                decisionScope: capability.decisionScope,
            })),
            handle,
            published,
        };
    }

    private enqueueLixedinUpdateIfPublished(profile: Pick<AgenticPersonaProfile, 'did' | 'publishedToLixedin'>) {
        if (profile.publishedToLixedin) {
            lixedinOutboxService.enqueue(profile.did, 'AGENT_PROFILE_UPDATE');
        }
    }

    private assertCanManage(user: LensUserContext, profile: AgenticPersonaProfile) {
        if (this.canManage(user, profile)) return;
        throw new Error('Only the Persona owner, supervisor, or Lixedin Sovereign Admin can manage this Persona Passport.');
    }

    private canView(user: LensUserContext, profile: AgenticPersonaProfile) {
        return user.role === UserRole.SOVEREIGN_ADMIN ||
            profile.ownerUserId === user.id ||
            profile.supervisorUserId === user.id;
    }

    private canManage(user: LensUserContext, profile: AgenticPersonaProfile) {
        return user.role === UserRole.SOVEREIGN_ADMIN ||
            profile.ownerUserId === user.id ||
            profile.supervisorUserId === user.id;
    }

    private async defaultOwnerUserId(orgId: string) {
        const user = await prisma.user.findFirst({
            where: {
                orgId,
                isActive: true,
                role: { in: [UserRole.ADMIN, UserRole.SOVEREIGN_ADMIN] },
            },
            orderBy: { createdAt: 'asc' },
            select: { id: true },
        });
        if (user) return user.id;
        const fallback = await prisma.user.findFirst({
            where: { orgId, isActive: true },
            orderBy: { createdAt: 'asc' },
            select: { id: true },
        });
        return fallback?.id ?? null;
    }

    private async validateUserInOrg(orgId: string, userId: string | null | undefined) {
        if (!userId) return;
        const user = await prisma.user.findFirst({ where: { id: userId, orgId }, select: { id: true } });
        if (!user) throw new Error('Owner or supervisor must belong to this tenant.');
    }

    private async uniqueLixedinHandle(seed: string, profileId: string) {
        const base = seed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'persona';
        const candidate = `${base}-${profileId.slice(0, 8).toLowerCase()}`;
        const existing = await prisma.agenticPersonaProfile.findFirst({
            where: { lixedinHandle: candidate, id: { not: profileId } },
            select: { id: true },
        });
        return existing ? `${candidate}-${this.hash(profileId).slice(0, 6)}` : candidate;
    }

    private createProfileDigest(payload: unknown) {
        return { hash: this.hash(JSON.stringify(payload)) };
    }

    private hash(value: string) {
        return createHash('sha256').update(value).digest('hex');
    }

    private jsonObject(value: Prisma.JsonValue | null | undefined): JsonRecord {
        return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
    }

    private optionalNullableJson(value: Prisma.InputJsonObject | null | undefined) {
        if (value === undefined) return undefined;
        if (value === null) return Prisma.JsonNull;
        return value;
    }

    private stringValue(value: unknown, fallback: string) {
        return typeof value === 'string' && value.trim() ? value : fallback;
    }

    private redactProviderConfig(providerConfig: JsonRecord) {
        const redacted = { ...providerConfig };
        delete redacted.apiKey;
        delete redacted.api_key;
        delete redacted.token;
        delete redacted.secret;
        return redacted;
    }

    private roleLabel(role: string) {
        return role.toLowerCase().replace(/_/g, ' ');
    }

    private autonomyLevel(authorityMode: string) {
        const normalized = authorityMode.toUpperCase();
        if (normalized === 'AUTONOMOUS') return 4;
        if (normalized === 'DEFAULT') return 2;
        return 1;
    }

    private ledgerRisk(risk: string): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
        if (risk === 'CRITICAL') return 'CRITICAL';
        if (risk === 'HIGH') return 'HIGH';
        if (risk === 'LOW') return 'LOW';
        return 'MEDIUM';
    }
}

export const agenticPersonaProfileService = new AgenticPersonaProfileService();
