import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    findUnique: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        professionalIdentityObject: {
            findUnique: mocks.findUnique,
        },
    },
}));

const { lixedinProjectionService } = await import('./lixedin-projection.service.js');

describe('LixedIn human profile projection', () => {
    it('publishes all public-safe LENS profile sections with stable source ids', async () => {
        const baseDate = new Date('2026-07-20T00:00:00.000Z');
        mocks.findUnique.mockResolvedValue({
            displayName: 'Portable Architect',
            headline: 'PIO Architect at Tenant B',
            about: 'Designs portable identity systems.',
            pronouns: 'they/them',
            location: 'Chennai, India',
            locationCountry: 'IN',
            openToWork: true,
            openToHiring: false,
            openToServices: true,
            websiteUrl: 'https://example.test',
            user: { firstName: 'Portable', lastName: 'Architect' },
            services: [{ id: 'svc-1', name: 'Architecture review', category: 'Consulting', description: 'PIO review.' }],
            employment: [{ id: 'emp-1', roleTitle: 'Principal Architect', orgName: 'Tenant B', orgDid: 'did:lens:tenant:b', credentialId: 'vc-1', employmentType: 'FULL_TIME', location: 'Chennai', locationType: 'HYBRID', startDate: baseDate, endDate: null, status: 'CURRENT', description: 'Owns PIO exchange.', skillsUsed: ['Architecture'] }],
            education: [{ id: 'edu-1', schoolName: 'Great Lakes', schoolLogoUrl: null, degree: 'MBA', fieldOfStudy: 'Management', educationLevel: 'MASTERS', courseType: 'FULL_TIME', startYear: 2020, endYear: 2022, grade: null, description: null, activities: null, skills: ['Strategy'] }],
            skills: [{ id: 'skill-1', skillName: 'System Design', category: 'Architecture', verificationSource: 'ORG_ATTESTED', evidenceCount: 2, proficiencyLevel: 'expert' }],
            itSkills: [{ id: 'it-1', skillName: 'PostgreSQL', version: '16', lastUsedYear: 2026, experienceYears: 5, experienceMonths: 0, proficiency: 'EXPERT' }],
            certifications: [{ id: 'cert-1', name: 'Cloud Architect', issuingOrganisation: 'Cloud Org', issueDate: baseDate, expiryDate: null, doesNotExpire: true, credentialId: 'cred-1', credentialUrl: 'https://example.test/cred' }],
            projects: [{ id: 'project-1', title: 'PIO Exchange', clientName: 'Tenant B', associatedOrgName: 'LENS', projectLocationType: 'REMOTE', engagementType: 'CONTRACT', description: 'Public identity exchange.', startDate: baseDate, endDate: null, isCurrent: true, projectUrl: 'https://example.test/project', skills: ['Prisma'] }],
            publications: [{ id: 'pub-1', title: 'Portable Identity', publisher: 'LENS', publicationDate: baseDate, publicationUrl: 'https://example.test/pub', description: 'Public profile model.', coAuthors: ['A. Reviewer'] }],
            presentations: [{ id: 'talk-1', title: 'PIO Portability', presentedAt: 'LENS Forum', presentationUrl: 'https://example.test/talk', description: 'Tenant movement.' }],
            patents: [{ id: 'patent-1', title: 'Portable Profile Linking', patentNumber: 'PIO-1', status: 'FILED', filedDate: baseDate, grantedDate: null, description: 'Identity movement.', inventors: ['Portable Architect'] }],
            volunteerExperience: [{ id: 'vol-1', organisation: 'Open Identity', role: 'Mentor', cause: 'Education', startDate: baseDate, endDate: null, isCurrent: true, description: 'Mentors builders.' }],
            honorsAndAwards: [{ id: 'honor-1', title: 'Architect Award', issuedBy: 'LENS', associatedWith: 'PIO', issueDate: baseDate, description: 'Recognized.' }],
            languages: [{ id: 'lang-1', language: 'Tamil', proficiency: 'NATIVE_OR_BILINGUAL', canRead: true, canWrite: true, canSpeak: true }],
            recommendations: [{ id: 'rec-1', recommenderName: 'Reviewer User', recommenderTitle: 'Reviewer', recommenderPhotoUrl: null, relationshipDescription: 'Worked together', recommendationText: 'Strong architect.', recommendationDate: baseDate }],
            workSamples: [{ id: 'sample-1', title: 'PIO Contract', url: 'https://example.test/sample', description: 'Contract fixture.' }],
            onlineProfiles: [{ id: 'online-1', platform: 'GitHub', profileName: 'portable-architect', url: 'https://github.com/example' }],
        });

        const payload = await lixedinProjectionService.buildHumanPayload('did:lens:user:portable');

        expect(payload?.sections.map(section => section.sectionType)).toEqual([
            'ABOUT',
            'SERVICES',
            'EXPERIENCE',
            'EDUCATION',
            'SKILLS',
            'IT_SKILLS',
            'CERTIFICATIONS',
            'PROJECTS',
            'PUBLICATIONS',
            'PRESENTATIONS',
            'PATENTS',
            'VOLUNTEERING',
            'HONORS',
            'LANGUAGES',
            'RECOMMENDATIONS',
            'WORK_SAMPLES',
            'ONLINE_PROFILES',
        ]);
        expect(payload?.sections.find(section => section.sectionType === 'EXPERIENCE')?.data.items).toContainEqual(expect.objectContaining({
            sourceId: 'emp-1',
            orgDid: 'did:lens:tenant:b',
            credentialId: 'vc-1',
        }));
        expect(payload?.sections.find(section => section.sectionType === 'ONLINE_PROFILES')?.data.items).toContainEqual(expect.objectContaining({
            sourceId: 'online-1',
            platform: 'GitHub',
        }));
    });
});
