import crypto from 'node:crypto';
import {
    ITSkillProficiency,
    LanguageProficiency,
    Prisma,
} from '@prisma/client';
import prisma from '../lib/prisma.js';
import { lixedinOutboxService } from './lixedin-outbox.service.js';

type PublicExchangeSyncEventType = 'PROFILE_UPDATE' | 'SECTION_UPSERT' | 'SECTION_DELETE';

export interface PublicExchangeProfilePatch {
    displayName?: string;
    tagline?: string | null;
    headline?: string | null;
    summary?: string | null;
    location?: string | null;
    websiteUrl?: string | null;
    openToWork?: boolean;
    openToHire?: boolean;
    openToServices?: boolean;
    openToProjects?: boolean;
}

export interface PublicExchangeSectionPatch {
    sectionType: string;
    displayOrder?: number;
    data?: Record<string, unknown>;
}

export interface PublicExchangeProfileSyncInput {
    eventId: string;
    eventType: PublicExchangeSyncEventType;
    source: 'LIXEDIN_PUBLIC_EXCHANGE';
    subjectDid: string;
    exchangeHandle: string;
    actorProfileId: string;
    issuedAt: string;
    profile?: PublicExchangeProfilePatch;
    section?: PublicExchangeSectionPatch;
}

type PioIdentity = {
    did: string;
    orgId: string;
    profileNonce: string;
    displayName: string;
    headline: string;
    location: string | null;
    about: string | null;
    visibilitySettings: Prisma.JsonValue;
};

const SUPPORTED_SECTION_TYPES = new Set([
    'ABOUT',
    'EDUCATION',
    'CERTIFICATIONS',
    'PROJECTS',
    'LANGUAGES',
    'ONLINE_PROFILES',
    'SERVICES',
    'WORK_SAMPLES',
    'IT_SKILLS',
]);

export class LixedinPublicSyncService {
    async apply(input: PublicExchangeProfileSyncInput) {
        const pio = await prisma.professionalIdentityObject.findFirst({
            where: {
                did: input.subjectDid,
                exchangeHandle: input.exchangeHandle,
                publishedToExchange: true,
            },
            select: {
                did: true,
                orgId: true,
                profileNonce: true,
                displayName: true,
                headline: true,
                location: true,
                about: true,
                visibilitySettings: true,
            },
        });
        if (!pio) throw new Error('Published LENS Profile not found for public exchange sync.');

        await prisma.$transaction(async (tx) => {
            if (input.eventType === 'PROFILE_UPDATE') {
                await this.applyProfilePatch(tx, pio, input.profile ?? {});
                return;
            }
            if (!input.section) throw new Error('section is required for section sync events.');
            if (!SUPPORTED_SECTION_TYPES.has(input.section.sectionType)) return;
            if (input.eventType === 'SECTION_DELETE') {
                await this.deleteSection(tx, pio, input.section.sectionType);
                return;
            }
            await this.upsertSection(tx, pio, input.section);
        });

        lixedinOutboxService.enqueueUpdateIfPublished(pio.did);
        return { applied: true, subjectDid: pio.did, eventId: input.eventId };
    }

    private async applyProfilePatch(
        tx: Prisma.TransactionClient,
        pio: PioIdentity,
        profile: PublicExchangeProfilePatch,
    ) {
        const displayName = profile.displayName ?? pio.displayName;
        const headline = profile.headline ?? profile.tagline ?? pio.headline;
        const location = profile.location ?? pio.location;
        const about = profile.summary ?? pio.about;
        const anchor = createDltAnchor({
            did: pio.did,
            profileNonce: pio.profileNonce,
            displayName,
            headline,
            location,
            about,
            visibilitySettings: pio.visibilitySettings,
        });
        await tx.professionalIdentityObject.update({
            where: { did: pio.did },
            data: {
                displayName: profile.displayName,
                headline: profile.headline ?? profile.tagline ?? undefined,
                location: profile.location,
                about: profile.summary,
                websiteUrl: profile.websiteUrl,
                openToWork: profile.openToWork,
                openToHiring: profile.openToHire,
                openToServices: profile.openToServices,
                profileDltHash: anchor.hash,
                profileDltAnchorTxId: anchor.anchorTxId,
                lastVerifiedAt: new Date(),
            },
        });
    }

    private async upsertSection(
        tx: Prisma.TransactionClient,
        pio: PioIdentity,
        section: PublicExchangeSectionPatch,
    ) {
        const data = section.data ?? {};
        if (section.sectionType === 'ABOUT') {
            await tx.professionalIdentityObject.update({
                where: { did: pio.did },
                data: { about: nullableString(data.body) },
            });
            return;
        }
        const items = itemList(data);
        switch (section.sectionType) {
            case 'EDUCATION':
                await tx.educationRecord.deleteMany({ where: { pioDid: pio.did } });
                if (items.length > 0) {
                    await tx.educationRecord.createMany({
                        data: items.flatMap((item, index) => {
                            const schoolName = stringValue(item.schoolName) ?? stringValue(item.school);
                            if (!schoolName) return [];
                            return [{
                                pioDid: pio.did,
                                orgId: pio.orgId,
                                schoolName,
                                schoolLogoUrl: nullableString(item.schoolLogoUrl),
                                degree: nullableString(item.degree),
                                fieldOfStudy: nullableString(item.fieldOfStudy),
                                startYear: numberValue(item.startYear),
                                endYear: numberValue(item.endYear),
                                grade: nullableString(item.grade),
                                description: nullableString(item.description),
                                skills: stringList(item.skills),
                                displayOrder: numberValue(item.displayOrder) ?? index,
                            }];
                        }),
                    });
                }
                return;
            case 'CERTIFICATIONS':
                await tx.certificationRecord.deleteMany({ where: { pioDid: pio.did } });
                if (items.length > 0) {
                    await tx.certificationRecord.createMany({
                        data: items.flatMap((item, index) => {
                            const name = stringValue(item.name) ?? stringValue(item.title);
                            const issuingOrganisation = stringValue(item.issuingOrganisation) ?? stringValue(item.issuer);
                            if (!name || !issuingOrganisation) return [];
                            return [{
                                pioDid: pio.did,
                                orgId: pio.orgId,
                                name,
                                issuingOrganisation,
                                issueDate: dateValue(item.issueDate),
                                expiryDate: dateValue(item.expiryDate),
                                doesNotExpire: booleanValue(item.doesNotExpire) ?? false,
                                credentialId: nullableString(item.credentialId),
                                credentialUrl: nullableString(item.credentialUrl),
                                displayOrder: numberValue(item.displayOrder) ?? index,
                            }];
                        }),
                    });
                }
                return;
            case 'PROJECTS':
                await tx.projectRecord.deleteMany({ where: { pioDid: pio.did } });
                if (items.length > 0) {
                    await tx.projectRecord.createMany({
                        data: items.flatMap((item, index) => {
                            const title = stringValue(item.title) ?? stringValue(item.name);
                            if (!title) return [];
                            return [{
                                pioDid: pio.did,
                                orgId: pio.orgId,
                                title,
                                clientName: nullableString(item.clientName),
                                startDate: dateValue(item.startDate),
                                endDate: dateValue(item.endDate),
                                isCurrent: booleanValue(item.isCurrent) ?? false,
                                associatedOrgName: nullableString(item.associatedOrgName),
                                description: nullableString(item.description),
                                projectUrl: nullableString(item.projectUrl) ?? nullableString(item.url),
                                skills: stringList(item.skills),
                                mediaUrls: stringList(item.mediaUrls),
                                contributors: stringList(item.contributors),
                                displayOrder: numberValue(item.displayOrder) ?? index,
                            }];
                        }),
                    });
                }
                return;
            case 'LANGUAGES':
                await tx.languageRecord.deleteMany({ where: { pioDid: pio.did } });
                if (items.length > 0) {
                    await tx.languageRecord.createMany({
                        data: items.flatMap((item) => {
                            const language = stringValue(item.language);
                            if (!language) return [];
                            return [{
                                pioDid: pio.did,
                                orgId: pio.orgId,
                                language,
                                proficiency: enumValue(item.proficiency, Object.values(LanguageProficiency), LanguageProficiency.PROFESSIONAL_WORKING),
                                canRead: booleanValue(item.canRead) ?? true,
                                canWrite: booleanValue(item.canWrite) ?? true,
                                canSpeak: booleanValue(item.canSpeak) ?? true,
                            }];
                        }),
                    });
                }
                return;
            case 'ONLINE_PROFILES':
                await tx.onlineProfileRecord.deleteMany({ where: { pioDid: pio.did } });
                if (items.length > 0) {
                    await tx.onlineProfileRecord.createMany({
                        data: items.flatMap((item, index) => {
                            const platform = stringValue(item.platform);
                            const url = stringValue(item.url);
                            if (!platform || !url) return [];
                            return [{
                                pioDid: pio.did,
                                orgId: pio.orgId,
                                platform,
                                profileName: stringValue(item.profileName) ?? platform,
                                url,
                                displayOrder: numberValue(item.displayOrder) ?? index,
                            }];
                        }),
                    });
                }
                return;
            case 'SERVICES':
                await tx.serviceRecord.deleteMany({ where: { pioDid: pio.did } });
                if (items.length > 0) {
                    await tx.serviceRecord.createMany({
                        data: items.flatMap((item, index) => {
                            const name = stringValue(item.name) ?? stringValue(item.title);
                            if (!name) return [];
                            return [{
                                pioDid: pio.did,
                                orgId: pio.orgId,
                                name,
                                category: nullableString(item.category),
                                description: nullableString(item.description),
                                displayOrder: numberValue(item.displayOrder) ?? index,
                            }];
                        }),
                    });
                }
                return;
            case 'WORK_SAMPLES':
                await tx.workSampleRecord.deleteMany({ where: { pioDid: pio.did } });
                if (items.length > 0) {
                    await tx.workSampleRecord.createMany({
                        data: items.flatMap((item, index) => {
                            const title = stringValue(item.title) ?? stringValue(item.name);
                            const url = stringValue(item.url);
                            if (!title || !url) return [];
                            return [{
                                pioDid: pio.did,
                                orgId: pio.orgId,
                                title,
                                url,
                                description: nullableString(item.description),
                                displayOrder: numberValue(item.displayOrder) ?? index,
                            }];
                        }),
                    });
                }
                return;
            case 'IT_SKILLS':
                await tx.iTSkillRecord.deleteMany({ where: { pioDid: pio.did } });
                if (items.length > 0) {
                    await tx.iTSkillRecord.createMany({
                        data: items.flatMap((item, index) => {
                            const skillName = stringValue(item.skillName) ?? stringValue(item.name);
                            if (!skillName) return [];
                            return [{
                                pioDid: pio.did,
                                orgId: pio.orgId,
                                skillName,
                                version: nullableString(item.version),
                                lastUsedYear: numberValue(item.lastUsedYear),
                                experienceYears: numberValue(item.experienceYears) ?? 0,
                                experienceMonths: numberValue(item.experienceMonths) ?? 0,
                                proficiency: enumValue(item.proficiency, Object.values(ITSkillProficiency), ITSkillProficiency.INTERMEDIATE),
                                displayOrder: numberValue(item.displayOrder) ?? index,
                            }];
                        }),
                    });
                }
                return;
        }
    }

    private async deleteSection(tx: Prisma.TransactionClient, pio: PioIdentity, sectionType: string) {
        switch (sectionType) {
            case 'ABOUT':
                await tx.professionalIdentityObject.update({ where: { did: pio.did }, data: { about: null } });
                return;
            case 'EDUCATION':
                await tx.educationRecord.deleteMany({ where: { pioDid: pio.did } });
                return;
            case 'CERTIFICATIONS':
                await tx.certificationRecord.deleteMany({ where: { pioDid: pio.did } });
                return;
            case 'PROJECTS':
                await tx.projectRecord.deleteMany({ where: { pioDid: pio.did } });
                return;
            case 'LANGUAGES':
                await tx.languageRecord.deleteMany({ where: { pioDid: pio.did } });
                return;
            case 'ONLINE_PROFILES':
                await tx.onlineProfileRecord.deleteMany({ where: { pioDid: pio.did } });
                return;
            case 'SERVICES':
                await tx.serviceRecord.deleteMany({ where: { pioDid: pio.did } });
                return;
            case 'WORK_SAMPLES':
                await tx.workSampleRecord.deleteMany({ where: { pioDid: pio.did } });
                return;
            case 'IT_SKILLS':
                await tx.iTSkillRecord.deleteMany({ where: { pioDid: pio.did } });
                return;
        }
    }
}

function itemList(data: Record<string, unknown>): Record<string, unknown>[] {
    return Array.isArray(data.items)
        ? data.items.filter((item): item is Record<string, unknown> => isRecord(item))
        : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function nullableString(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function numberValue(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
    return null;
}

function booleanValue(value: unknown): boolean | null {
    return typeof value === 'boolean' ? value : null;
}

function stringList(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function dateValue(value: unknown): Date | null {
    const raw = stringValue(value);
    if (!raw) return null;
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function enumValue<T extends string>(value: unknown, allowed: T[], fallback: T): T {
    return typeof value === 'string' && allowed.includes(value as T) ? value as T : fallback;
}

function createDltAnchor(payload: unknown) {
    const hash = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return {
        hash,
        anchorTxId: `gasti:profile:${hash}`,
    };
}

export const lixedinPublicSyncService = new LixedinPublicSyncService();
