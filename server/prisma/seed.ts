import dotenv from 'dotenv';
dotenv.config();
import bcrypt from 'bcryptjs';
import { createDecipheriv, createHash } from 'node:crypto';
import {
    ExchangeProfileVisibility,
    ExchangeSafeMode,
    ExchangeSubjectType,
    ExchangeVerificationStatus,
    Prisma,
    PrismaClient,
    UserRole,
    type Organization,
    type User,
} from '@prisma/client';
import { AgentProvisioningService } from '../src/agents/control/agent-provisioning.service.js';
import { ANTHROPIC_PROVIDER_KEY, DEFAULT_ANTHROPIC_MODEL } from '../src/agents/constants.js';
import { seedTenantDefaults } from '../src/services/tenant-seed.service.js';
import { SYSTEM_ORG_DOMAIN } from '../src/lib/roles.js';
import { agenticPersonaProfileService } from '../src/services/agentic-persona-profile.service.js';
import { lixedinOutboxService } from '../src/services/lixedin-outbox.service.js';
import { ensureLixedinSeedReadiness } from '../src/services/lixedin-seed-bootstrap.service.js';
import { seedLixedinHumanProfileSections } from '../src/scripts/seed-lixedin-human-profile-sections.js';

const prisma = new PrismaClient();
const ENCRYPTED_SOVEREIGN_PASSWORD_PREFIX = 'LENS-SOV-PWD-v1.';

type SeedUser = User & { organization: Pick<Organization, 'id' | 'name' | 'domain'> };

interface SeedProfileCopy {
    headline: string;
    resumeHeadline: string;
    summary: string;
    professionalRole: string;
    location: string;
    locationCity: string;
    locationRegion: string;
    locationCountry: string;
    openToWork: boolean;
    openToHiring: boolean;
    openToServices: boolean;
    trustScore: number;
    capabilities: string[];
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');

const decodeBase64Url = (value: string) => {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
    return Buffer.from(padded, 'base64');
};

const decryptSovereignPassword = () => {
    const encrypted = process.env.SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED;
    if (!encrypted) {
        return null;
    }
    if (!encrypted.startsWith(ENCRYPTED_SOVEREIGN_PASSWORD_PREFIX)) {
        throw new Error('SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED format is invalid.');
    }

    const rawKey = process.env.SOVEREIGN_ADMIN_PASSWORD_KEY;
    if (!rawKey) {
        throw new Error('SOVEREIGN_ADMIN_PASSWORD_KEY must be set when SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED is used.');
    }

    const key = decodeBase64Url(rawKey);
    if (key.length !== 32) {
        throw new Error('SOVEREIGN_ADMIN_PASSWORD_KEY must decode to 32 bytes.');
    }

    const envelope = JSON.parse(decodeBase64Url(encrypted.slice(ENCRYPTED_SOVEREIGN_PASSWORD_PREFIX.length)).toString('utf8')) as {
        iv?: string;
        tag?: string;
        ciphertext?: string;
    };
    if (!envelope.iv || !envelope.tag || !envelope.ciphertext) {
        throw new Error('SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED payload is invalid.');
    }

    const decipher = createDecipheriv('aes-256-gcm', key, decodeBase64Url(envelope.iv));
    decipher.setAuthTag(decodeBase64Url(envelope.tag));
    return Buffer.concat([
        decipher.update(decodeBase64Url(envelope.ciphertext)),
        decipher.final(),
    ]).toString('utf8');
};

const displayName = (user: Pick<User, 'firstName' | 'lastName' | 'email'>) => {
    const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
    return name || user.email.split('@')[0];
};

const slugify = (value: string) => value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72) || 'lens-profile';

const roleLabel = (role: UserRole) => {
    if (role === UserRole.SOVEREIGN_ADMIN) return 'Sovereign Admin';
    return role.toLowerCase().split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
};

const defaultVisibilitySettings = (): Prisma.InputJsonObject => ({
    profile: 'owner',
    employment: 'network',
    skills: 'exchange',
    authoredAssets: 'exchange',
    reputation: 'exchange',
    vault: 'private',
    alumni: 'network',
});

const profileCopyFor = (user: SeedUser): SeedProfileCopy => {
    const orgName = user.organization.name;
    const label = roleLabel(user.role);

    if (user.email === 'sovereign@lens.com') {
        return {
            headline: 'Sovereign governance steward for the LENS platform',
            resumeHeadline: 'Platform governance, tenant oversight, and trust operations leader',
            summary: 'Oversees tenant onboarding, governance controls, platform trust posture, and administrative readiness across the LENS operating environment.',
            professionalRole: 'Sovereign Admin',
            location: 'Platform Governance',
            locationCity: 'Chennai',
            locationRegion: 'Tamil Nadu',
            locationCountry: 'India',
            openToWork: false,
            openToHiring: false,
            openToServices: true,
            trustScore: 0.97,
            capabilities: ['Tenant governance', 'Trust operations', 'Policy review', 'Platform administration'],
        };
    }

    if (user.email.startsWith('agent-doer@')) {
        return {
            headline: `Governed AI execution worker for ${orgName}`,
            resumeHeadline: 'AI-assisted task execution with human-governed boundaries',
            summary: 'Executes supervised task steps, prepares operational outputs, and keeps activity inside LENS runtime and approval boundaries.',
            professionalRole: 'AI Doer Worker',
            location: user.organization.domain ?? orgName,
            locationCity: 'Remote',
            locationRegion: 'Digital Workforce',
            locationCountry: 'LENS',
            openToWork: false,
            openToHiring: false,
            openToServices: true,
            trustScore: 0.86,
            capabilities: ['Task execution', 'Workflow assistance', 'Document preparation', 'Operational follow-through'],
        };
    }

    if (user.email.startsWith('agent-reviewer@')) {
        return {
            headline: `Governed AI review worker for ${orgName}`,
            resumeHeadline: 'AI-assisted quality review and exception detection',
            summary: 'Reviews generated work, checks evidence and quality signals, and escalates risk or ambiguity to human reviewers.',
            professionalRole: 'AI Reviewer Worker',
            location: user.organization.domain ?? orgName,
            locationCity: 'Remote',
            locationRegion: 'Digital Workforce',
            locationCountry: 'LENS',
            openToWork: false,
            openToHiring: false,
            openToServices: true,
            trustScore: 0.88,
            capabilities: ['Quality review', 'Evidence checking', 'Risk escalation', 'Reviewer assistance'],
        };
    }

    const byRole: Record<UserRole, SeedProfileCopy> = {
        [UserRole.ADMIN]: {
            headline: `Operations administrator at ${orgName}`,
            resumeHeadline: 'Tenant operations administrator for governed service delivery',
            summary: 'Manages tenant setup, clusters, assignments, escalation paths, and service delivery hygiene for day-to-day LENS operations.',
            professionalRole: 'Operations Admin',
            location: user.organization.domain ?? orgName,
            locationCity: 'Chennai',
            locationRegion: 'Tamil Nadu',
            locationCountry: 'India',
            openToWork: false,
            openToHiring: true,
            openToServices: true,
            trustScore: 0.92,
            capabilities: ['Cluster management', 'Task operations', 'Escalation handling', 'Delivery governance'],
        },
        [UserRole.DOER]: {
            headline: `Execution specialist at ${orgName}`,
            resumeHeadline: 'Operational doer focused on reliable task completion',
            summary: 'Handles assigned tasks, maintains execution notes, collaborates with reviewers, and keeps service work moving within SLA expectations.',
            professionalRole: 'Execution Specialist',
            location: user.organization.domain ?? orgName,
            locationCity: 'Bengaluru',
            locationRegion: 'Karnataka',
            locationCountry: 'India',
            openToWork: true,
            openToHiring: false,
            openToServices: true,
            trustScore: 0.84,
            capabilities: ['Task execution', 'SLA delivery', 'Operational documentation', 'Client follow-through'],
        },
        [UserRole.REVIEWER]: {
            headline: `Quality reviewer at ${orgName}`,
            resumeHeadline: 'Review specialist for delivery quality and client-ready outputs',
            summary: 'Reviews task outputs, checks completion quality, requests rework when needed, and protects handoff clarity for client-facing work.',
            professionalRole: 'Quality Reviewer',
            location: user.organization.domain ?? orgName,
            locationCity: 'Hyderabad',
            locationRegion: 'Telangana',
            locationCountry: 'India',
            openToWork: true,
            openToHiring: false,
            openToServices: true,
            trustScore: 0.87,
            capabilities: ['Quality assurance', 'Review workflows', 'Client readiness', 'Feedback loops'],
        },
        [UserRole.CLIENT]: {
            headline: `Client stakeholder at ${orgName}`,
            resumeHeadline: 'Business requester coordinating outcomes through LENS',
            summary: 'Raises service requests, clarifies context, reviews delivery outcomes, and maintains feedback threads for operational clarity.',
            professionalRole: 'Client Stakeholder',
            location: user.organization.domain ?? orgName,
            locationCity: 'Mumbai',
            locationRegion: 'Maharashtra',
            locationCountry: 'India',
            openToWork: false,
            openToHiring: false,
            openToServices: false,
            trustScore: 0.81,
            capabilities: ['Request intake', 'Business context', 'Acceptance feedback', 'Stakeholder coordination'],
        },
        [UserRole.SOVEREIGN_ADMIN]: {
            headline: `${label} at ${orgName}`,
            resumeHeadline: `${label} for ${orgName}`,
            summary: `${label} profile for LENS governance and exchange readiness.`,
            professionalRole: label,
            location: user.organization.domain ?? orgName,
            locationCity: 'Chennai',
            locationRegion: 'Tamil Nadu',
            locationCountry: 'India',
            openToWork: false,
            openToHiring: false,
            openToServices: true,
            trustScore: 0.9,
            capabilities: ['Governance', 'Operations', 'Trust review'],
        },
    };

    return byRole[user.role];
};

async function seedDefaultUserProfiles(orgIds: string[]) {
    const users = await prisma.user.findMany({
        where: { orgId: { in: orgIds }, isActive: true },
        include: { organization: { select: { id: true, name: true, domain: true } } },
        orderBy: { email: 'asc' },
    });

    for (const user of users) {
        const copy = profileCopyFor(user);
        const name = displayName(user);
        const did = user.did ?? `did:lens:user:${user.id}`;
        const slug = `${slugify(name)}-${user.id.slice(0, 6).toLowerCase()}`;
        const profileNonce = hash(`seed-profile:${did}:${user.id}:${user.email}`);
        const anchorHash = hash(JSON.stringify({ did, profileNonce, displayName: name, headline: copy.headline }));

        const isSovereign = user.email === 'sovereign@lens.com';
        const pExchange = !isSovereign;
        const visibilitySettings = pExchange
            ? { ...defaultVisibilitySettings(), profile: 'exchange' }
            : defaultVisibilitySettings();

        if (!user.did) {
            await prisma.user.update({ where: { id: user.id }, data: { did } });
        }

        await prisma.personalIdentityVault.upsert({
            where: { userId: user.id },
            create: { did, orgId: user.orgId, userId: user.id },
            update: { did, orgId: user.orgId },
        });

        await prisma.professionalIdentityObject.upsert({
            where: { userId: user.id },
            create: {
                did,
                orgId: user.orgId,
                userId: user.id,
                displayName: name,
                headline: copy.headline,
                resumeHeadline: copy.resumeHeadline,
                location: copy.location,
                locationCity: copy.locationCity,
                locationRegion: copy.locationRegion,
                locationCountry: copy.locationCountry,
                about: copy.summary,
                openToWork: copy.openToWork,
                openToHiring: copy.openToHiring,
                openToServices: copy.openToServices,
                visibilitySettings: visibilitySettings as Prisma.InputJsonObject,
                taskHistory: { seeded: true, completedTasks: 0, reviewedTasks: 0 } as Prisma.InputJsonObject,
                reputation: { trustScore: copy.trustScore, source: 'seed' } as Prisma.InputJsonObject,
                authoredAssets: { capabilities: copy.capabilities } as Prisma.InputJsonObject,
                publishedToExchange: pExchange,
                exchangeHandle: pExchange ? slug : null,
                exchangePublishedAt: pExchange ? new Date() : null,
                profileNonce,
                profileDltHash: anchorHash,
                profileDltAnchorTxId: `seed:profile:${anchorHash}`,
                lastVerifiedAt: new Date(),
            },
            update: {
                did,
                orgId: user.orgId,
                displayName: name,
                headline: copy.headline,
                resumeHeadline: copy.resumeHeadline,
                location: copy.location,
                locationCity: copy.locationCity,
                locationRegion: copy.locationRegion,
                locationCountry: copy.locationCountry,
                about: copy.summary,
                openToWork: copy.openToWork,
                openToHiring: copy.openToHiring,
                openToServices: copy.openToServices,
                visibilitySettings: visibilitySettings as Prisma.InputJsonObject,
                taskHistory: { seeded: true, completedTasks: 0, reviewedTasks: 0 } as Prisma.InputJsonObject,
                reputation: { trustScore: copy.trustScore, source: 'seed' } as Prisma.InputJsonObject,
                authoredAssets: { capabilities: copy.capabilities } as Prisma.InputJsonObject,
                publishedToExchange: pExchange,
                exchangeHandle: pExchange ? slug : null,
                exchangePublishedAt: pExchange ? new Date() : null,
                profileNonce,
                profileDltHash: anchorHash,
                profileDltAnchorTxId: `seed:profile:${anchorHash}`,
                lastVerifiedAt: new Date(),
            },
        });

        await prisma.exchangeProfile.upsert({
            where: { orgId_subjectUserId: { orgId: user.orgId, subjectUserId: user.id } },
            create: {
                orgId: user.orgId,
                subjectType: ExchangeSubjectType.HUMAN,
                subjectUserId: user.id,
                slug,
                displayName: name,
                headline: copy.headline,
                summary: copy.summary,
                location: copy.location,
                professionalRole: copy.professionalRole,
                trustScore: copy.trustScore,
                visibility: pExchange ? ExchangeProfileVisibility.EXCHANGE : ExchangeProfileVisibility.HUB,
                verificationStatus: user.emailVerified
                    ? ExchangeVerificationStatus.VERIFIED
                    : ExchangeVerificationStatus.UNVERIFIED,
                safeExchangeMode: ExchangeSafeMode.GOVERNED,
                capabilitiesSummary: {
                    capabilities: copy.capabilities,
                    seeded: true,
                } as Prisma.InputJsonObject,
                governanceSummary: {
                    source: 'seed',
                    policy: user.email.startsWith('agent-')
                        ? 'Digital worker profile; networking remains governed by LENS runtime controls.'
                        : 'Human profile; networking and visibility remain inside tenant governance.',
                } as Prisma.InputJsonObject,
                networkPolicy: {
                    allowInboundRequests: true,
                    allowOutboundRequests: user.role !== UserRole.SOVEREIGN_ADMIN,
                    requiresTenantBoundary: true,
                    defaultScope: 'PROFILE_ONLY',
                } as Prisma.InputJsonObject,
            },
            update: {
                slug,
                displayName: name,
                headline: copy.headline,
                summary: copy.summary,
                location: copy.location,
                professionalRole: copy.professionalRole,
                trustScore: copy.trustScore,
                visibility: pExchange ? ExchangeProfileVisibility.EXCHANGE : ExchangeProfileVisibility.HUB,
                verificationStatus: user.emailVerified
                    ? ExchangeVerificationStatus.VERIFIED
                    : ExchangeVerificationStatus.UNVERIFIED,
                safeExchangeMode: ExchangeSafeMode.GOVERNED,
                capabilitiesSummary: {
                    capabilities: copy.capabilities,
                    seeded: true,
                } as Prisma.InputJsonObject,
                governanceSummary: {
                    source: 'seed',
                    policy: user.email.startsWith('agent-')
                        ? 'Digital worker profile; networking remains governed by LENS runtime controls.'
                        : 'Human profile; networking and visibility remain inside tenant governance.',
                } as Prisma.InputJsonObject,
                networkPolicy: {
                    allowInboundRequests: true,
                    allowOutboundRequests: user.role !== UserRole.SOVEREIGN_ADMIN,
                    requiresTenantBoundary: true,
                    defaultScope: 'PROFILE_ONLY',
                } as Prisma.InputJsonObject,
            },
        });

        if (pExchange) {
            await prisma.lixedinPublicationOutbox.upsert({
                where: { id: `seed-outbox-${user.id}` },
                create: {
                    id: `seed-outbox-${user.id}`,
                    pioDid: did,
                    eventType: 'HUMAN_PROFILE_PUBLISH',
                    status: 'PENDING',
                    scheduledAt: new Date(),
                },
                update: {},
            });
        }
    }

    return users.length;
}

async function drainLixedinOutboxUntilIdle() {
    for (let pass = 0; pass < 10; pass += 1) {
        const pending = await prisma.lixedinPublicationOutbox.count({ where: { status: 'PENDING' } });
        if (pending === 0) return;
        await lixedinOutboxService.drain();
    }

    const remaining = await prisma.lixedinPublicationOutbox.count({ where: { status: 'PENDING' } });
    if (remaining > 0) {
        console.warn(`⚠️ Lixedin outbox still has ${remaining} pending rows after drain attempts.`);
    }
}

async function main() {
    const hashPassword = async (value: string) => bcrypt.hash(value, 10);

    console.log('🌱 Seeding database...');

    // ── FK indexes — created here so they survive prisma migrate reset ────────
    const fkIndexes: [string, string, string][] = [
        ['idx_tasks_assigned_to',                    'tasks',                    '"assignedTo"'],
        ['idx_tasks_created_by_id',                  'tasks',                    '"createdById"'],
        ['idx_tasks_project_id',                     'tasks',                    '"projectId"'],
        ['idx_tasks_reviewer_id',                    'tasks',                    '"reviewerId"'],
        ['idx_tasks_team_id',                        'tasks',                    '"teamId"'],
        ['idx_notifications_task_id',                'notifications',             '"taskId"'],
        ['idx_audit_logs_user_id',                   'audit_logs',               '"userId"'],
        ['idx_workflow_conv_task_id',                'workflow_conversations',    '"taskId"'],
        ['idx_schedule_req_project_id',              'schedule_requests',         '"projectId"'],
        ['idx_schedule_req_created_by',              'schedule_requests',         '"createdById"'],
        ['idx_agent_cron_agent_user',                'agent_cron_jobs',           '"agentUserId"'],
        ['idx_agent_cron_created_by',                'agent_cron_jobs',           '"createdById"'],
        ['idx_agent_cron_project_id',                'agent_cron_jobs',           '"projectId"'],
        ['idx_agent_wakeup_requested_by',            'agent_wakeup_requests',     '"requestedById"'],
        ['idx_audit_anchors_org_id',                 'audit_anchors',             '"orgId"'],
        ['idx_gig_contracts_org_id',                 'gig_contracts',             '"orgId"'],
        ['idx_exchange_profiles_subject_user_id',    'exchange_profiles',         '"subjectUserId"'],
        ['idx_exchange_profiles_subject_persona_id', 'exchange_profiles',         '"subjectPersonaId"'],
        ['idx_language_records_org_id',              'language_records',          '"orgId"'],
        ['idx_volunteer_records_org_id',             'volunteer_records',         '"orgId"'],
        ['idx_honor_records_org_id',                 'honor_records',             '"orgId"'],
        ['idx_course_records_org_id',                'course_records',            '"orgId"'],
        ['idx_test_score_records_org_id',            'test_score_records',        '"orgId"'],
        ['idx_organization_memberships_org_id',      'organization_memberships',  '"orgId"'],
        ['idx_service_records_org_id',               'service_records',           '"orgId"'],
    ];
    for (const [name, table, col] of fkIndexes) {
        await prisma.$executeRawUnsafe(
            `CREATE INDEX IF NOT EXISTS ${name} ON ${table}(${col})`
        );
    }
    console.log(`  ✓ ${fkIndexes.length} FK indexes ensured`);

    // ── SYSTEM root org — holds the Sovereign Admin; never shown to tenants ──
    const systemOrg = await prisma.organization.upsert({
        where: { domain: SYSTEM_ORG_DOMAIN },
        update: {},
        create: { name: 'SYSTEM', domain: SYSTEM_ORG_DOMAIN },
    });

    // ── LENS Default Org — first real tenant ─────────────────────────────────
    const org = await prisma.organization.upsert({
        where: { domain: 'lens.com' },
        update: {},
        create: { name: 'LENS Default Org', domain: 'lens.com' },
    });

    const provisioner = new AgentProvisioningService(prisma);
    const agentUsers = await provisioner.provisionAgentUsers(org.id, org.domain);

    // ── Sovereign Admin — lives in SYSTEM org, not in any tenant org ─────────
    const existingSovereign = await prisma.user.findUnique({ where: { email: 'sovereign@lens.com' } });
    const sovereignPassword = decryptSovereignPassword();
    if (process.env.SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED && !sovereignPassword) {
        throw new Error('SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED must decrypt to a non-empty password.');
    }
    if (!existingSovereign && !sovereignPassword) {
        throw new Error('SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED must be set for first-time seeding.');
    }
    const sovereignPasswordHash = sovereignPassword ? await hashPassword(sovereignPassword) : undefined;
    const sovereign = existingSovereign
        ? await prisma.user.update({
            where: { id: existingSovereign.id },
            data: {
                ...(sovereignPasswordHash ? { passwordHash: sovereignPasswordHash } : {}),
                emailVerified: true,
                role: 'SOVEREIGN_ADMIN',
                orgId: systemOrg.id,
            },
        })
        : await prisma.user.create({
            data: {
                email: 'sovereign@lens.com',
                passwordHash: sovereignPasswordHash!,
                firstName: 'Sovereign',
                lastName: 'Admin',
                role: 'SOVEREIGN_ADMIN',
                orgId: systemOrg.id,
                emailVerified: true,
            },
        });

    // ── Provider config ───────────────────────────────────────────────────────
    await prisma.agentProviderConfig.upsert({
        where: { orgId_providerKey: { orgId: org.id, providerKey: ANTHROPIC_PROVIDER_KEY } },
        update: { model: DEFAULT_ANTHROPIC_MODEL, enabled: true, secretReference: 'ANTHROPIC_API_KEY' },
        create: {
            orgId: org.id,
            providerKey: ANTHROPIC_PROVIDER_KEY,
            model: DEFAULT_ANTHROPIC_MODEL,
            enabled: true,
            secretReference: 'ANTHROPIC_API_KEY',
            settings: { seeded: true, maxToolTurns: 20, maxRuntimeMs: 600000 },
        },
    });

    // ── Full tenant default structure (project, cluster, policies, personas,
    //    human seed users, cluster memberships) ─────────────────────────────
    const defaults = await seedTenantDefaults(prisma, org.id, org.domain, sovereign.id);
    const userProfileCount = await seedDefaultUserProfiles([systemOrg.id, org.id]);
    await ensureLixedinSeedReadiness({ publisherName: org.name });
    const lixedinHumanSectionCount = await seedLixedinHumanProfileSections();

    // ── Publish agent personas to Lixedin outbox ────────────────────────────────
    const publishContext = {
        id: sovereign.id,
        orgId: org.id,
        role: UserRole.SOVEREIGN_ADMIN,
    };
    console.log('📢 Publishing Agent Personas to Lixedin Exchange...');
    try {
        await agenticPersonaProfileService.publishPassport(publishContext, defaults.doerPersonaId, 'lens-doer-persona');
        await agenticPersonaProfileService.publishPassport(publishContext, defaults.reviewerPersonaId, 'lens-reviewer-persona');
    } catch (err) {
        console.error('⚠️ Failed to publish Agent Personas to Lixedin during seed:', err);
    }

    // ── Drain the outbox immediately to sync with Lixedin ───────────────────────
    console.log('🚀 Draining Lixedin outbox to synchronize profiles immediately...');
    try {
        await ensureLixedinSeedReadiness({ publisherName: org.name });
        await drainLixedinOutboxUntilIdle();
    } catch (err) {
        console.error('⚠️ Failed to drain Lixedin outbox during seed:', err);
    }

    console.log('✅ Seeding complete!');
    console.log('---');
    console.log(`SYSTEM Org:        ${systemOrg.name} (${systemOrg.id})`);
    console.log(`Organization:      ${org.name} (${org.id})`);
    console.log(`Project:           ${defaults.projectName} (${defaults.projectId})`);
    console.log(`Cluster:           ${defaults.teamName} (${defaults.teamId})`);
    console.log(`Doer Persona:      ${defaults.doerPersonaId}`);
    console.log(`Reviewer Persona:  ${defaults.reviewerPersonaId}`);
    console.log(`Sovereign Admin:   sovereign@lens.com (${sovereignPasswordHash ? 'password set from SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED' : 'existing password unchanged'})`);
    const newPasswords = new Map(defaults.newCredentials.map(({ email, password }) => [email, password]));
    const describeLogin = (email: string) => `${email} / ${newPasswords.get(email) ?? '(existing password unchanged)'}`;
    console.log(`Tenant Admin:      ${describeLogin(defaults.users.admin)}`);
    console.log(`Doer:              ${describeLogin(defaults.users.doer)}`);
    console.log(`Reviewer:          ${describeLogin(defaults.users.reviewer)}`);
    console.log(`Client:            ${describeLogin(defaults.users.client)}`);
    if (newPasswords.size > 0) {
        console.log('Save these passwords now. They are generated once and are not shown again.');
    }
    console.log(`Agent Doer ID:     ${agentUsers.doerId}`);
    console.log(`Agent Reviewer ID: ${agentUsers.reviewerId}`);
    console.log(`User Profiles:     ${userProfileCount} Exchange + PIO profiles seeded`);
    console.log(`LixedIn Profiles:  ${lixedinHumanSectionCount} human profiles enriched`);
}

main()
    .catch((e) => { console.error(e); process.exit(1); })
    .finally(async () => { await prisma.$disconnect(); });
