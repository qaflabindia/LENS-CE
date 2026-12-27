import prisma from '../lib/prisma.js';

// ── Types mirrored from lixedin publication contract ──────────────────────

export interface PublicSectionPayload {
    sectionType: string;
    displayOrder: number;
    visibility: 'PUBLIC' | 'CONNECTIONS_ONLY';
    data: Record<string, unknown>;
}

export interface HumanPublicPayload {
    firstName: string;
    lastName: string;
    pronouns?: string;
    headline?: string;
    summary?: string;
    location?: string;
    country?: string;
    industry?: string;
    openTo: { work: boolean; hire: boolean; services: boolean; projects: boolean };
    publicEmail?: string;
    websiteUrl?: string;
    sections: PublicSectionPayload[];
}

export interface PersonaPublicPayload {
    roleTitle: string;
    rolePurpose: string;
    capabilitySummary?: string;
    agentClass: string;
    agentVersion?: string;
    autonomyLevel: 'SUPERVISED' | 'SEMI_AUTONOMOUS' | 'AUTONOMOUS';
    riskClassification: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    trustScore?: number;
    certificationStatus: 'UNCERTIFIED' | 'IN_REVIEW' | 'CERTIFIED' | 'REVOKED';
    auditStatus: 'NOT_AUDITED' | 'IN_PROGRESS' | 'PASSED' | 'FAILED';
    governanceSummary?: string;
    ownerOrgHandle?: string;
    supervisorHandle?: string;
    sections: PublicSectionPayload[];
}

// ── Projection ────────────────────────────────────────────────────────────

export class LixedinProjectionService {

    async buildHumanPayload(pioDid: string): Promise<HumanPublicPayload | null> {
        const pio = await prisma.professionalIdentityObject.findUnique({
            where: { did: pioDid },
            include: {
                user:                true,
                employment:          { orderBy: [{ status: 'asc' }, { startDate: 'desc' }] },
                skills:              { orderBy: [{ verificationSource: 'desc' }, { skillName: 'asc' }] },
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
                itSkills:            { orderBy: { displayOrder: 'asc' } },
                onlineProfiles:      { orderBy: { displayOrder: 'asc' } },
                workSamples:         { orderBy: { displayOrder: 'asc' } },
                recommendations:     { where: { isVisible: true }, orderBy: { displayOrder: 'asc' } },
                // OMITTED: careerProfile, personalDetail, diversityInfo, resumes, contactInfo
            },
        });
        if (!pio) return null;

        const firstName  = pio.user.firstName ?? pio.displayName.split(' ')[0] ?? pio.displayName;
        const lastName   = pio.user.lastName  ?? pio.displayName.split(' ').slice(1).join(' ') ?? '';
        const sections: PublicSectionPayload[] = [];

        if (pio.about) {
            sections.push({
                sectionType: 'ABOUT',
                displayOrder: 1,
                visibility: 'PUBLIC',
                data: { body: pio.about },
            });
        }

        if (pio.services.length > 0) {
            sections.push({
                sectionType: 'SERVICES',
                displayOrder: 2,
                visibility: 'PUBLIC',
                data: {
                    items: pio.services.map(service => ({
                        sourceId: service.id,
                        name: service.name,
                        category: service.category,
                        description: service.description,
                    })),
                },
            });
        }

        // EXPERIENCE
        if (pio.employment.length > 0) {
            sections.push({
                sectionType: 'EXPERIENCE',
                displayOrder: 3,
                visibility: 'PUBLIC',
                data: {
                    items: pio.employment.map(e => ({
                        sourceId: e.id,
                        title: e.roleTitle,
                        company: e.orgName,
                        orgDid: e.orgDid,
                        credentialId: e.credentialId,
                        employmentType: e.employmentType,
                        location: e.location,
                        locationType: e.locationType,
                        startDate: e.startDate,
                        endDate: e.endDate,
                        isCurrent: e.status === 'CURRENT',
                        description: e.description,
                        skills: e.skillsUsed,
                    })),
                },
            });
        }

        // EDUCATION
        if (pio.education.length > 0) {
            sections.push({
                sectionType: 'EDUCATION',
                displayOrder: 4,
                visibility: 'PUBLIC',
                data: {
                    items: pio.education.map(ed => ({
                        sourceId: ed.id,
                        school: ed.schoolName,
                        schoolLogoUrl: ed.schoolLogoUrl,
                        degree: ed.degree,
                        fieldOfStudy: ed.fieldOfStudy,
                        educationLevel: ed.educationLevel,
                        courseType: ed.courseType,
                        startYear: ed.startYear,
                        endYear: ed.endYear,
                        grade: ed.grade,
                        description: ed.description,
                        activities: ed.activities,
                        skills: ed.skills,
                    })),
                },
            });
        }

        // SKILLS
        if (pio.skills.length > 0) {
            sections.push({
                sectionType: 'SKILLS',
                displayOrder: 5,
                visibility: 'PUBLIC',
                data: {
                    items: pio.skills.map(s => ({
                        sourceId: s.id,
                        name: s.skillName,
                        category: s.category,
                        verificationSource: s.verificationSource,
                        evidenceCount: s.evidenceCount,
                        proficiencyLevel: s.proficiencyLevel,
                    })),
                },
            });
        }

        if (pio.itSkills.length > 0) {
            sections.push({
                sectionType: 'IT_SKILLS',
                displayOrder: 6,
                visibility: 'PUBLIC',
                data: {
                    items: pio.itSkills.map(skill => ({
                        sourceId: skill.id,
                        name: skill.skillName,
                        version: skill.version,
                        lastUsedYear: skill.lastUsedYear,
                        experienceYears: skill.experienceYears,
                        experienceMonths: skill.experienceMonths,
                        proficiency: skill.proficiency,
                    })),
                },
            });
        }

        // CERTIFICATIONS
        if (pio.certifications.length > 0) {
            sections.push({
                sectionType: 'CERTIFICATIONS',
                displayOrder: 7,
                visibility: 'PUBLIC',
                data: {
                    items: pio.certifications.map(c => ({
                        sourceId: c.id,
                        name: c.name,
                        issuingOrg: c.issuingOrganisation,
                        issueDate: c.issueDate,
                        expiryDate: c.expiryDate,
                        doesNotExpire: c.doesNotExpire,
                        credentialId: c.credentialId,
                        credentialUrl: c.credentialUrl,
                    })),
                },
            });
        }

        // PROJECTS
        if (pio.projects.length > 0) {
            sections.push({
                sectionType: 'PROJECTS',
                displayOrder: 8,
                visibility: 'PUBLIC',
                data: {
                    items: pio.projects.map(p => ({
                        sourceId: p.id,
                        name: p.title,
                        clientName: p.clientName,
                        associatedOrgName: p.associatedOrgName,
                        locationType: p.projectLocationType,
                        engagementType: p.engagementType,
                        description: p.description,
                        startDate: p.startDate,
                        endDate: p.endDate,
                        isCurrent: p.isCurrent,
                        projectUrl: p.projectUrl,
                        skills: p.skills,
                    })),
                },
            });
        }

        // PUBLICATIONS
        if (pio.publications.length > 0) {
            sections.push({
                sectionType: 'PUBLICATIONS',
                displayOrder: 9,
                visibility: 'PUBLIC',
                data: {
                    items: pio.publications.map(p => ({
                        sourceId: p.id,
                        title: p.title,
                        publisher: p.publisher,
                        publishDate: p.publicationDate,
                        url: p.publicationUrl,
                        description: p.description,
                        coAuthors: p.coAuthors,
                    })),
                },
            });
        }

        if (pio.presentations.length > 0) {
            sections.push({
                sectionType: 'PRESENTATIONS',
                displayOrder: 10,
                visibility: 'PUBLIC',
                data: {
                    items: pio.presentations.map(presentation => ({
                        sourceId: presentation.id,
                        title: presentation.title,
                        presentedAt: presentation.presentedAt,
                        url: presentation.presentationUrl,
                        description: presentation.description,
                    })),
                },
            });
        }

        if (pio.patents.length > 0) {
            sections.push({
                sectionType: 'PATENTS',
                displayOrder: 11,
                visibility: 'PUBLIC',
                data: {
                    items: pio.patents.map(patent => ({
                        sourceId: patent.id,
                        title: patent.title,
                        patentNumber: patent.patentNumber,
                        status: patent.status,
                        filedDate: patent.filedDate,
                        grantedDate: patent.grantedDate,
                        description: patent.description,
                        inventors: patent.inventors,
                    })),
                },
            });
        }

        // VOLUNTEERING
        if (pio.volunteerExperience.length > 0) {
            sections.push({
                sectionType: 'VOLUNTEERING',
                displayOrder: 12,
                visibility: 'PUBLIC',
                data: {
                    items: pio.volunteerExperience.map(v => ({
                        sourceId: v.id,
                        organization: v.organisation,
                        role: v.role,
                        cause: v.cause,
                        startDate: v.startDate,
                        endDate: v.endDate,
                        isCurrent: v.isCurrent,
                        description: v.description,
                    })),
                },
            });
        }

        // HONORS
        if (pio.honorsAndAwards.length > 0) {
            sections.push({
                sectionType: 'HONORS',
                displayOrder: 13,
                visibility: 'PUBLIC',
                data: {
                    items: pio.honorsAndAwards.map(h => ({
                        sourceId: h.id,
                        title: h.title,
                        issuedBy: h.issuedBy,
                        associatedWith: h.associatedWith,
                        issueDate: h.issueDate,
                        description: h.description,
                    })),
                },
            });
        }

        // LANGUAGES
        if (pio.languages.length > 0) {
            sections.push({
                sectionType: 'LANGUAGES',
                displayOrder: 14,
                visibility: 'PUBLIC',
                data: {
                    items: pio.languages.map(l => ({
                        sourceId: l.id,
                        language: l.language,
                        proficiency: l.proficiency,
                        canRead: l.canRead,
                        canWrite: l.canWrite,
                        canSpeak: l.canSpeak,
                    })),
                },
            });
        }

        // RECOMMENDATIONS (given to this person, already filtered isVisible)
        if (pio.recommendations.length > 0) {
            sections.push({
                sectionType: 'RECOMMENDATIONS',
                displayOrder: 15,
                visibility: 'PUBLIC',
                data: {
                    items: pio.recommendations.map(r => ({
                        sourceId: r.id,
                        giverName: r.recommenderName,
                        giverTitle: r.recommenderTitle,
                        giverPhotoUrl: r.recommenderPhotoUrl,
                        relationshipContext: r.relationshipDescription,
                        body: r.recommendationText,
                        date: r.recommendationDate,
                    })),
                },
            });
        }

        if (pio.workSamples.length > 0) {
            sections.push({
                sectionType: 'WORK_SAMPLES',
                displayOrder: 16,
                visibility: 'PUBLIC',
                data: {
                    items: pio.workSamples.map(sample => ({
                        sourceId: sample.id,
                        title: sample.title,
                        url: sample.url,
                        description: sample.description,
                    })),
                },
            });
        }

        if (pio.onlineProfiles.length > 0) {
            sections.push({
                sectionType: 'ONLINE_PROFILES',
                displayOrder: 17,
                visibility: 'PUBLIC',
                data: {
                    items: pio.onlineProfiles.map(profile => ({
                        sourceId: profile.id,
                        platform: profile.platform,
                        profileName: profile.profileName,
                        url: profile.url,
                    })),
                },
            });
        }

        return {
            firstName,
            lastName,
            pronouns: pio.pronouns ?? undefined,
            headline: pio.headline || undefined,
            summary: pio.about ?? undefined,
            location: pio.location ?? undefined,
            country: pio.locationCountry ?? undefined,
            openTo: {
                work:     pio.openToWork,
                hire:     pio.openToHiring,
                services: pio.openToServices,
                projects: false,
            },
            websiteUrl: pio.websiteUrl ?? undefined,
            sections,
        };
    }

    async buildPersonaPayload(subjectDid: string): Promise<PersonaPublicPayload | null> {
        const profile = await prisma.agenticPersonaProfile.findUnique({
            where: { did: subjectDid },
            include: {
                organization: { select: { name: true } },
                supervisor: { select: { firstName: true, lastName: true, email: true } },
                capabilities: { orderBy: [{ riskRating: 'desc' }, { capabilityName: 'asc' }] },
                trustSnapshots: { orderBy: { measuredAt: 'desc' }, take: 1 },
                performanceSnapshots: { orderBy: { measuredAt: 'desc' }, take: 1 },
                incidents: { orderBy: { occurredAt: 'desc' }, take: 5 },
            },
        });
        if (!profile) return null;

        const sections: PublicSectionPayload[] = [];
        const capabilityItems = profile.capabilities.map(capability => ({
            name: capability.capabilityName,
            category: capability.category,
            maturityLevel: capability.maturityLevel,
            riskRating: capability.riskRating,
            decisionScope: capability.decisionScope,
            certifiedAt: capability.certifiedAt,
        }));

        if (capabilityItems.length > 0) {
            sections.push({
                sectionType: 'CAPABILITIES',
                displayOrder: 1,
                visibility: 'PUBLIC',
                data: { items: capabilityItems },
            });
        }

        sections.push({
            sectionType: 'GOVERNANCE_SUMMARY',
            displayOrder: 2,
            visibility: 'PUBLIC',
            data: {
                riskClassification: this.riskClass(profile.riskClassification),
                autonomyLevel: this.autonomyLevel(profile.autonomyLevel),
                operatingModel: profile.operatingModel,
                auditCoverage: this.stringValue(this.jsonRecord(profile.governancePolicy).auditCoverage),
                reviewCadence: this.stringValue(this.jsonRecord(profile.governancePolicy).reviewCadence),
            },
        });

        sections.push({
            sectionType: 'AUTONOMY_BOUNDARY',
            displayOrder: 3,
            visibility: 'PUBLIC',
            data: {
                autonomyLevel: this.autonomyLevel(profile.autonomyLevel),
                controlBoundary: this.publicControlBoundary(profile.controlBoundary),
            },
        });

        const latestTrust = profile.trustSnapshots[0];
        const latestPerformance = profile.performanceSnapshots[0];
        sections.push({
            sectionType: 'TRUST_METRICS',
            displayOrder: 4,
            visibility: 'PUBLIC',
            data: {
                trustScore: profile.trustScore,
                latestTrust: latestTrust ? {
                    trustScore: latestTrust.trustScore,
                    reliabilityScore: latestTrust.reliabilityScore,
                    safetyScore: latestTrust.safetyScore,
                    complianceScore: latestTrust.complianceScore,
                    measuredAt: latestTrust.measuredAt,
                } : null,
                latestPerformance: latestPerformance ? {
                    taskSuccessRate: latestPerformance.taskSuccessRate,
                    escalationRate: latestPerformance.escalationRate,
                    failureRate: latestPerformance.failureRate,
                    policyViolationRate: latestPerformance.policyViolationRate,
                    measuredAt: latestPerformance.measuredAt,
                } : null,
            },
        });

        if (profile.incidents.length > 0) {
            sections.push({
                sectionType: 'AUDIT_HISTORY',
                displayOrder: 5,
                visibility: 'PUBLIC',
                data: {
                    incidents: profile.incidents.map(incident => ({
                        severity: incident.severity,
                        status: incident.status,
                        title: incident.title,
                        occurredAt: incident.occurredAt,
                        resolvedAt: incident.resolvedAt,
                    })),
                },
            });
        }

        return {
            roleTitle: profile.roleTitle,
            rolePurpose: profile.rolePurpose ?? 'Governed workforce Persona for LENS task execution.',
            capabilitySummary: capabilityItems.map(item => item.name).join(', ') || undefined,
            agentClass: profile.personaClass,
            agentVersion: profile.version,
            autonomyLevel: this.autonomyLevel(profile.autonomyLevel),
            riskClassification: this.riskClass(profile.riskClassification),
            trustScore: profile.trustScore,
            certificationStatus: capabilityItems.some(item => item.certifiedAt) ? 'CERTIFIED' : 'UNCERTIFIED',
            auditStatus: profile.profileDltHash ? 'PASSED' : 'NOT_AUDITED',
            governanceSummary: `${profile.operatingModel}; ${this.riskClass(profile.riskClassification)} risk; ${this.autonomyLevel(profile.autonomyLevel)} autonomy.`,
            ownerOrgHandle: profile.organization.name,
            supervisorHandle: this.supervisorLabel(profile.supervisor),
            sections,
        };
    }

    private autonomyLevel(level: number): PersonaPublicPayload['autonomyLevel'] {
        if (level >= 4) return 'AUTONOMOUS';
        if (level >= 3) return 'SEMI_AUTONOMOUS';
        return 'SUPERVISED';
    }

    private riskClass(value: string): PersonaPublicPayload['riskClassification'] {
        if (value === 'CRITICAL') return 'CRITICAL';
        if (value === 'HIGH') return 'HIGH';
        if (value === 'LOW') return 'LOW';
        return 'MEDIUM';
    }

    private jsonRecord(value: unknown): Record<string, unknown> {
        return value && typeof value === 'object' && !Array.isArray(value)
            ? value as Record<string, unknown>
            : {};
    }

    private stringValue(value: unknown): string | undefined {
        return typeof value === 'string' ? value : undefined;
    }

    private publicControlBoundary(value: unknown): Record<string, unknown> {
        const control = this.jsonRecord(value);
        return {
            authorityMode: control.authorityMode,
            dataAccessLevel: control.dataAccessLevel,
            systemAccessLevel: control.systemAccessLevel,
            toolExecutionRights: control.toolExecutionRights,
            externalCommunicationRights: control.externalCommunicationRights,
            autonomousActionBoundary: control.autonomousActionBoundary,
            humanApprovalRequirements: control.humanApprovalRequirements,
        };
    }

    private supervisorLabel(supervisor: { firstName: string | null; lastName: string | null; email: string } | null): string | undefined {
        if (!supervisor) return undefined;
        const name = [supervisor.firstName, supervisor.lastName].filter(Boolean).join(' ').trim();
        return name || supervisor.email;
    }
}

export const lixedinProjectionService = new LixedinProjectionService();
