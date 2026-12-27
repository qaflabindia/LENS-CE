import { describe, expect, it } from 'vitest';
import {
    canReadLixProfile,
    canViewSection,
    projectLixDirectoryProfile,
    projectLixProfile,
} from './lix-profile-permissions.js';

const profile = {
    id: 'profile-1',
    did: 'did:lens:user:subject-1',
    userId: 'subject-1',
    orgId: 'org-1',
    displayName: 'Ada Lovelace',
    headline: 'Systems Architect',
    location: 'London',
    about: 'Builds governed systems.',
    currentSalaryCurrency: 'GBP',
    currentSalaryAmount: 250000,
    expectedSalaryCurrency: 'GBP',
    expectedSalaryAmount: 300000,
    taskHistory: { confidential: true },
    profileNonce: 'private-nonce',
    publishedToExchange: true,
    exchangeHandle: 'ada',
    exchangePublishedAt: new Date('2026-07-05T00:00:00.000Z'),
    profileDltAnchorTxId: 'anchor-1',
    visibilitySettings: {
        profile: 'exchange',
        employment: 'network',
        skills: 'exchange',
        authoredAssets: 'owner',
        reputation: 'network',
    },
    user: {
        id: 'subject-1',
        email: 'ada@example.com',
        role: 'DOER',
    },
    connections: [{ id: 'connection-1', connectedDid: 'did:lens:user:other' }],
    alumniMemberships: [{ id: 'alumni-1', alumniChannelId: 'private-channel' }],
    employment: [{
        id: 'employment-1',
        pioDid: 'did:lens:user:subject-1',
        orgId: 'org-1',
        orgDid: 'did:lens:org:org-1',
        orgName: 'LENS',
        roleTitle: 'Systems Architect',
        department: 'Platform',
        seniorityBand: 'P6',
        startDate: new Date('2025-01-01T00:00:00.000Z'),
        status: 'CURRENT',
        credentialId: 'credential-1',
        managerDid: 'did:lens:user:manager',
        performanceAttestation: 'private assessment',
    }],
    skills: [{
        id: 'skill-1',
        pioDid: 'did:lens:user:subject-1',
        orgId: 'org-1',
        skillName: 'Risk Analysis',
        category: 'Governance',
        verificationSource: 'ORG_ATTESTED',
        verifierDid: 'did:lens:org:org-1:governance',
        credentialId: 'credential-2',
        evidenceCount: 3,
        proficiencyLevel: 'expert',
    }],
    education: [{
        id: 'education-1',
        pioDid: 'did:lens:user:subject-1',
        orgId: 'org-1',
        schoolName: 'University of London',
        degree: 'Mathematics',
        createdAt: new Date('2020-01-01T00:00:00.000Z'),
    }],
    certifications: [],
    projects: [],
    publications: [],
    presentations: [],
    patents: [],
    languages: [],
    volunteerExperience: [],
    honorsAndAwards: [],
    services: [],
    recommendations: [],
    itSkills: [],
    onlineProfiles: [],
    workSamples: [],
    resumes: [{ id: 'resume-1', fileUrl: 'private.pdf' }],
    careerProfile: { expectedSalaryAmount: 300000 },
    personalDetail: { dateOfBirth: new Date('1990-01-01T00:00:00.000Z') },
    diversityInfo: { disabilityStatus: 'private' },
};

describe('LIX profile permission projection', () => {
    it('keeps the complete record only for its owner', () => {
        const projected = projectLixProfile(profile, {
            isOwner: true,
            isElevated: false,
            isConnected: false,
        });

        expect(projected).toBe(profile);
        expect(projected.currentSalaryAmount).toBe(250000);
        expect(projected.personalDetail).toEqual(profile.personalDetail);
    });

    it('shows public sections without private identity or credential internals', () => {
        const projected = projectLixProfile(profile, {
            isOwner: false,
            isElevated: false,
            isConnected: false,
        });

        expect(projected.displayName).toBe('Ada Lovelace');
        expect(projected.userId).toBeUndefined();
        expect(projected.user).toBeUndefined();
        expect(projected.connections).toBeUndefined();
        expect(projected.currentSalaryAmount).toBeUndefined();
        expect(projected.resumes).toBeUndefined();
        expect(projected.personalDetail).toBeUndefined();
        expect(projected.diversityInfo).toBeUndefined();
        expect(projected.employment).toEqual([]);
        expect(projected.skills).toEqual([{
            id: 'skill-1',
            skillName: 'Risk Analysis',
            category: 'Governance',
            verificationSource: 'ORG_ATTESTED',
            verifierDid: 'did:lens:org:org-1:governance',
            evidenceCount: 3,
            proficiencyLevel: 'expert',
        }]);
        expect(projected.education).toEqual([{
            id: 'education-1',
            schoolName: 'University of London',
            degree: 'Mathematics',
        }]);
    });

    it('adds network sections only for connected viewers', () => {
        const projected = projectLixProfile(profile, {
            isOwner: false,
            isElevated: false,
            isConnected: true,
        });

        expect(projected.employment).toEqual([{
            id: 'employment-1',
            orgDid: 'did:lens:org:org-1',
            orgName: 'LENS',
            roleTitle: 'Systems Architect',
            department: 'Platform',
            seniorityBand: 'P6',
            startDate: new Date('2025-01-01T00:00:00.000Z'),
            status: 'CURRENT',
        }]);
        expect(projected.reputation).toBeUndefined();
    });

    it('gives elevated governance professional records without personal fields', () => {
        const projected = projectLixProfile(profile, {
            isOwner: false,
            isElevated: true,
            isConnected: false,
        });

        expect(projected.userId).toBe('subject-1');
        expect((projected.employment as unknown[]).length).toBe(1);
        expect((projected.employment as Array<{ orgId?: string }>)[0].orgId).toBe('org-1');
        expect(projected.currentSalaryAmount).toBeUndefined();
        expect(projected.user).toBeUndefined();
        expect(projected.personalDetail).toBeUndefined();
        expect(projected.diversityInfo).toBeUndefined();
    });

    it('returns directory-safe identity summaries', () => {
        const projected = projectLixDirectoryProfile(profile);

        expect(projected).toMatchObject({
            id: 'profile-1',
            did: 'did:lens:user:subject-1',
            orgId: 'org-1',
            displayName: 'Ada Lovelace',
            subjectType: 'HUMAN',
            publishedAt: profile.exchangePublishedAt,
        });
        expect(projected.userId).toBeUndefined();
        expect(projected.currentSalaryAmount).toBeUndefined();
        expect(projected.visibilitySettings).toBeUndefined();
    });

    it('enforces owner, network, exchange, and elevated visibility levels', () => {
        const settings = {
            privateSection: 'owner',
            networkSection: 'network',
            publicSection: 'exchange',
        };

        expect(canViewSection(settings, 'privateSection', {
            isOwner: false,
            isElevated: false,
            isConnected: true,
        })).toBe(false);
        expect(canViewSection(settings, 'networkSection', {
            isOwner: false,
            isElevated: false,
            isConnected: false,
        })).toBe(false);
        expect(canViewSection(settings, 'networkSection', {
            isOwner: false,
            isElevated: false,
            isConnected: true,
        })).toBe(true);
        expect(canViewSection(settings, 'publicSection', {
            isOwner: false,
            isElevated: false,
            isConnected: false,
        })).toBe(true);
        expect(canViewSection(settings, 'privateSection', {
            isOwner: false,
            isElevated: true,
            isConnected: false,
        })).toBe(true);
    });

    it('limits Sovereign private-profile access to the active Hub', () => {
        expect(canReadLixProfile(
            { did: 'did:lens:user:private', orgId: 'org-1', publishedToExchange: false },
            { viewerDid: '', activeOrgId: 'org-1', isSovereign: true },
        )).toBe(true);
        expect(canReadLixProfile(
            { did: 'did:lens:user:private', orgId: 'org-2', publishedToExchange: false },
            { viewerDid: '', activeOrgId: 'org-1', isSovereign: true },
        )).toBe(false);
        expect(canReadLixProfile(
            { did: 'did:lens:user:public', orgId: 'org-2', publishedToExchange: true },
            { viewerDid: '', activeOrgId: 'org-1', isSovereign: true },
        )).toBe(true);
    });
});
