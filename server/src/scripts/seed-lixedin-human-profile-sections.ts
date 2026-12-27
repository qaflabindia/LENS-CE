import {
    EmploymentStatus,
    EmploymentType,
    ITSkillProficiency,
    LanguageProficiency,
    PatentStatus,
    SkillVerificationSource,
    WorkLocationType,
} from '@prisma/client';
import { pathToFileURL } from 'node:url';
import prisma from '../lib/prisma.js';
import { ensureLixedinSeedReadiness } from '../services/lixedin-seed-bootstrap.service.js';
import { lixedinOutboxService } from '../services/lixedin-outbox.service.js';

type PublishedHumanPio = Awaited<ReturnType<typeof loadPublishedHumanPios>>[number];

interface SeedLixedinHumanProfileSectionsOptions {
    drain?: boolean;
}

export async function seedLixedinHumanProfileSections(options: SeedLixedinHumanProfileSectionsOptions = {}) {
    const profiles = await loadPublishedHumanPios();
    for (const profile of profiles) {
        await seedProfileSections(profile);
        await queueProfileSyncIfNeeded(profile.did);
    }

    if (options.drain) {
        await ensureLixedinSeedReadiness({
            publisherName: profiles[0]?.organization.name ?? 'LENS Default Org',
        });
        await drainLixedinOutboxUntilIdle();
    }

    console.log(`[LixedinHumanSectionsSeed] enriched ${profiles.length} published human profiles.`);
    return profiles.length;
}

function loadPublishedHumanPios() {
    return prisma.professionalIdentityObject.findMany({
        where: {
            publishedToExchange: true,
            exchangeHandle: { not: null },
        },
        include: {
            user: { select: { email: true, role: true, firstName: true, lastName: true } },
            organization: { select: { name: true, domain: true } },
        },
        orderBy: { displayName: 'asc' },
    });
}

async function seedProfileSections(profile: PublishedHumanPio) {
    const roleLabel = profile.user.role.toLowerCase().replace(/_/g, ' ');
    const capabilities = capabilitySet(roleLabel);
    const handle = profile.exchangeHandle ?? slugify(profile.displayName);
    const started = new Date('2023-04-01T00:00:00.000Z');

    await prisma.$transaction(async (tx) => {
        await Promise.all([
            tx.educationRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.employmentRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.certificationRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.projectRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.publicationRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.presentationRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.patentRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.languageRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.volunteerRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.honorRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.serviceRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.recommendationRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.iTSkillRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.onlineProfileRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.workSampleRecord.deleteMany({ where: { pioDid: profile.did } }),
            tx.verifiedSkillRecord.deleteMany({
                where: {
                    pioDid: profile.did,
                    verificationSource: SkillVerificationSource.SELF_REPORTED,
                },
            }),
        ]);

        await tx.employmentRecord.create({
            data: {
                pioDid: profile.did,
                orgDid: `did:lens:org:${profile.orgId}`,
                orgId: profile.orgId,
                orgName: profile.organization.name,
                roleTitle: titleCase(roleLabel),
                employmentType: EmploymentType.FULL_TIME,
                department: 'Portable Identity Operations',
                seniorityBand: 'Core Contributor',
                location: profile.location,
                locationType: WorkLocationType.HYBRID,
                startDate: started,
                status: EmploymentStatus.CURRENT,
                description: `${profile.displayName} operates the ${profile.organization.name} PIO profile across private tenant work and public LixedIn discovery.`,
                skillsUsed: capabilities,
                mediaUrls: [],
                credentialId: `seed-employment-${handle}`,
                contributions: [
                    'Maintains tenant-safe public profile evidence',
                    'Keeps profile data portable across link and delink events',
                ],
            },
        });

        await tx.educationRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                schoolName: 'LENS Institute of Applied Work',
                degree: 'Professional Practice Program',
                fieldOfStudy: 'Portable identity, task operations, and governed collaboration',
                startYear: 2018,
                endYear: 2020,
                grade: 'Distinction',
                description: `${profile.displayName} maintains a public PIO profile with portable, tenant-safe career evidence.`,
                skills: capabilities,
            },
        });

        await tx.verifiedSkillRecord.createMany({
            data: capabilities.map((skillName, index) => ({
                pioDid: profile.did,
                orgId: profile.orgId,
                skillName,
                category: index === 0 ? 'Core Practice' : 'Professional Capability',
                verificationSource: SkillVerificationSource.SELF_REPORTED,
                verifierDid: profile.did,
                verifiedAt: new Date(),
                evidenceCount: index + 1,
                proficiencyLevel: index === 0 ? 'expert' : 'demonstrated',
            })),
        });

        await tx.iTSkillRecord.createMany({
            data: [
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    skillName: 'LENS Exchange',
                    version: 'PIO',
                    lastUsedYear: 2026,
                    experienceYears: 2,
                    experienceMonths: 6,
                    proficiency: ITSkillProficiency.ADVANCED,
                    displayOrder: 0,
                },
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    skillName: 'Governed Workflow',
                    version: 'Tenant',
                    lastUsedYear: 2026,
                    experienceYears: 3,
                    experienceMonths: 0,
                    proficiency: ITSkillProficiency.EXPERT,
                    displayOrder: 1,
                },
            ],
        });

        await tx.certificationRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                name: 'Portable Identity Steward',
                issuingOrganisation: 'LENS Trust Academy',
                issueDate: new Date('2025-02-15T00:00:00.000Z'),
                doesNotExpire: true,
                credentialId: `pio-${handle}`,
                credentialUrl: `https://lens.example/credentials/${handle}`,
            },
        });

        await tx.projectRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                title: `${profile.organization.name} PIO Operating Model`,
                clientName: profile.organization.name,
                associatedOrgName: profile.organization.name,
                startDate: started,
                isCurrent: true,
                description: `Maintains portable public profile evidence while keeping tenant-private work inside ${profile.organization.name}.`,
                projectUrl: `https://lens.example/projects/${handle}`,
                skills: capabilities.slice(0, 3),
                mediaUrls: [],
                contributors: [profile.displayName],
                gastiTaskIds: [],
            },
        });

        await tx.publicationRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                title: `${profile.displayName} public profile proof`,
                publisher: 'LixedIn Exchange',
                publicationDate: new Date('2026-07-20T00:00:00.000Z'),
                publicationUrl: `https://lixedin.example/${handle}`,
                description: 'Public-safe identity projection generated from the LENS PIO.',
                coAuthors: [profile.organization.name],
            },
        });

        await tx.presentationRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                title: 'Maintaining a portable professional identity',
                presentedAt: 'LENS Exchange review',
                presentationUrl: `https://lens.example/presentations/${handle}`,
                description: 'Explains private authoring, public publishing, and tenant movement.',
            },
        });

        await tx.patentRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                title: 'Portable profile link-delink control pattern',
                patentNumber: `PIO-${handle.slice(0, 8).toUpperCase()}`,
                status: PatentStatus.PUBLISHED,
                filedDate: new Date('2025-11-12T00:00:00.000Z'),
                description: 'Demo proof entry for the public PIO section surface.',
                inventors: [profile.displayName],
            },
        });

        await tx.languageRecord.createMany({
            data: [
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    language: 'English',
                    proficiency: LanguageProficiency.FULL_PROFESSIONAL,
                },
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    language: 'Tamil',
                    proficiency: LanguageProficiency.PROFESSIONAL_WORKING,
                },
            ],
        });

        await tx.volunteerRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                organisation: 'Open Work Identity Forum',
                role: `${titleCase(roleLabel)} Mentor`,
                cause: 'Career portability',
                startDate: new Date('2024-01-01T00:00:00.000Z'),
                isCurrent: true,
                description: 'Helps professionals keep public identity continuity across tenant movement.',
            },
        });

        await tx.honorRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                title: 'Trusted Profile Contributor',
                issuedBy: profile.organization.name,
                associatedWith: 'LixedIn Exchange',
                issueDate: new Date('2026-06-01T00:00:00.000Z'),
                description: 'Recognized for maintaining public-safe PIO evidence.',
            },
        });

        await tx.serviceRecord.createMany({
            data: [
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    name: `${titleCase(roleLabel)} profile review`,
                    category: 'Public Exchange',
                    description: 'Maintains owner-controlled public profile sections for discovery and trust.',
                    displayOrder: 0,
                },
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    name: 'Tenant transition readiness',
                    category: 'PIO portability',
                    description: 'Keeps identity evidence portable while tenant-private records remain protected.',
                    displayOrder: 1,
                },
            ],
        });

        await tx.recommendationRecord.create({
            data: {
                pioDid: profile.did,
                orgId: profile.orgId,
                recommenderName: 'LENS Trust Steward',
                recommenderTitle: 'Identity Governance',
                relationshipDescription: 'Reviewed the public PIO profile contract.',
                recommendationDate: new Date('2026-07-18T00:00:00.000Z'),
                recommendationText: `${profile.displayName} keeps public profile evidence clear, portable, and tenant-safe.`,
                isVisible: true,
            },
        });

        await tx.workSampleRecord.createMany({
            data: [
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    title: 'Public PIO evidence pack',
                    url: `https://lens.example/work-samples/${handle}`,
                    description: 'Representative public-safe profile evidence used by LixedIn.',
                    displayOrder: 0,
                },
            ],
        });

        await tx.onlineProfileRecord.createMany({
            data: [
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    platform: 'LixedIn',
                    profileName: profile.displayName,
                    url: `http://localhost:4002/${handle}`,
                    displayOrder: 0,
                },
                {
                    pioDid: profile.did,
                    orgId: profile.orgId,
                    platform: 'Portfolio',
                    profileName: `${profile.displayName} portfolio`,
                    url: `https://lens.example/people/${handle}`,
                    displayOrder: 1,
                },
            ],
        });
    });
}

async function queueProfileSyncIfNeeded(pioDid: string) {
    const pending = await prisma.lixedinPublicationOutbox.findFirst({
        where: {
            pioDid,
            status: 'PENDING',
            eventType: { in: ['HUMAN_PROFILE_PUBLISH', 'HUMAN_PROFILE_UPDATE'] },
        },
        select: { id: true },
    });
    if (pending) return;

    await prisma.lixedinPublicationOutbox.create({
        data: {
            pioDid,
            eventType: 'HUMAN_PROFILE_UPDATE',
            status: 'PENDING',
            scheduledAt: new Date(),
        },
    });
}

async function drainLixedinOutboxUntilIdle() {
    for (let pass = 0; pass < 10; pass += 1) {
        const pending = await prisma.lixedinPublicationOutbox.count({ where: { status: 'PENDING' } });
        if (pending === 0) return;
        await lixedinOutboxService.drain();
    }
}

function capabilitySet(roleLabel: string): string[] {
    if (roleLabel.includes('reviewer')) return ['Quality Review', 'Task Audit', 'Handoff Clarity', 'Client Readiness'];
    if (roleLabel.includes('admin')) return ['Tenant Governance', 'Identity Controls', 'Access Review', 'Operational Oversight'];
    if (roleLabel.includes('client')) return ['Requirement Framing', 'Acceptance Review', 'Stakeholder Alignment', 'Outcome Tracking'];
    if (roleLabel.includes('doer')) return ['Task Execution', 'Delivery Planning', 'Implementation Notes', 'Status Reporting'];
    return ['Portable Identity', 'Professional Discovery', 'Governed Collaboration', 'Evidence Curation'];
}

function slugify(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'profile';
}

function titleCase(value: string): string {
    return value.replace(/\b\w/g, char => char.toUpperCase());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    seedLixedinHumanProfileSections({ drain: process.argv.includes('--drain') })
        .catch((err: unknown) => {
            const message = err instanceof Error ? err.message : String(err);
            console.error(`[LixedinHumanSectionsSeed] failed: ${message}`);
            process.exit(1);
        })
        .finally(async () => {
            await prisma.$disconnect();
        });
}
