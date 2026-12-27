import { SkillVerificationSource, UserRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    findFirst: vi.fn(),
    findMany: vi.fn(),
    countConnections: vi.fn(),
    enqueueUpdateIfPublished: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        professionalIdentityObject: {
            findFirst: mocks.findFirst,
            findMany: mocks.findMany,
        },
        pIOConnection: {
            count: mocks.countConnections,
        },
    },
}));

vi.mock('./lixedin-outbox.service.js', () => ({
    lixedinOutboxService: {
        enqueueUpdateIfPublished: mocks.enqueueUpdateIfPublished,
    },
}));

const {
    lixProfileService,
    resolveSkillAttestationSource,
} = await import('./lix-profile.service.js');

describe('LIX skill attestation policy', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('defaults authenticated actors to peer attestation', () => {
        expect(resolveSkillAttestationSource(UserRole.CLIENT)).toBe(SkillVerificationSource.PEER_ATTESTED);
        expect(resolveSkillAttestationSource(UserRole.REVIEWER)).toBe(SkillVerificationSource.PEER_ATTESTED);
    });

    it('allows organization attestations only for Admin and Sovereign Admin', () => {
        expect(
            resolveSkillAttestationSource(UserRole.ADMIN, SkillVerificationSource.ORG_ATTESTED),
        ).toBe(SkillVerificationSource.ORG_ATTESTED);
        expect(
            resolveSkillAttestationSource(UserRole.SOVEREIGN_ADMIN, SkillVerificationSource.ORG_ATTESTED),
        ).toBe(SkillVerificationSource.ORG_ATTESTED);
        expect(() => resolveSkillAttestationSource(UserRole.DOER, SkillVerificationSource.ORG_ATTESTED))
            .toThrow('not authorized');
    });

    it('rejects manual self-reported and task-proven attestations', () => {
        expect(() => resolveSkillAttestationSource(UserRole.ADMIN, SkillVerificationSource.SELF_REPORTED))
            .toThrow('not authorized');
        expect(() => resolveSkillAttestationSource(UserRole.ADMIN, SkillVerificationSource.TASK_PROVEN))
            .toThrow('not authorized');
    });

    it('scopes organization attestation subjects to the active tenant', async () => {
        mocks.findFirst.mockResolvedValue(null);

        await expect(lixProfileService.attestSkill(
            { id: 'admin-1', orgId: 'org-1', role: UserRole.ADMIN },
            {
                subjectDid: 'did:lens:user:subject-1',
                skillName: 'Risk Analysis',
                category: 'Governance',
                verificationSource: SkillVerificationSource.ORG_ATTESTED,
            },
        )).rejects.toThrow('not found in this tenant');

        expect(mocks.findFirst).toHaveBeenCalledWith({
            where: {
                did: 'did:lens:user:subject-1',
                orgId: 'org-1',
            },
        });
    });

    it('rejects peer attestations to self or private profiles', async () => {
        mocks.findFirst.mockResolvedValueOnce({
            did: 'did:lens:user:attester-1',
            orgId: 'org-1',
            userId: 'attester-1',
            publishedToExchange: true,
        });

        await expect(lixProfileService.attestSkill(
            { id: 'attester-1', orgId: 'org-1', role: UserRole.REVIEWER },
            {
                subjectDid: 'did:lens:user:attester-1',
                skillName: 'Risk Analysis',
                category: 'Governance',
            },
        )).rejects.toThrow('another person');

        mocks.findFirst.mockResolvedValueOnce(null);

        await expect(lixProfileService.attestSkill(
            { id: 'attester-1', orgId: 'org-1', role: UserRole.REVIEWER },
            {
                subjectDid: 'did:lens:user:subject-1',
                skillName: 'Risk Analysis',
                category: 'Governance',
            },
        )).rejects.toThrow('published to Lixedin');

        expect(mocks.findFirst).toHaveBeenLastCalledWith({
            where: {
                did: 'did:lens:user:subject-1',
                publishedToExchange: true,
            },
        });
    });

    it('scopes Sovereign directory discovery to the active tenant', async () => {
        const service = lixProfileService as unknown as {
            hydrateOrgPeople: (orgId: string) => Promise<void>;
            listDirectory: typeof lixProfileService.listDirectory;
        };
        const originalHydrate = service.hydrateOrgPeople;
        service.hydrateOrgPeople = vi.fn(async () => {});
        mocks.findMany.mockResolvedValue([]);

        try {
            await service.listDirectory(
                { id: 'sovereign-1', orgId: 'org-2', role: UserRole.SOVEREIGN_ADMIN },
            );
        } finally {
            service.hydrateOrgPeople = originalHydrate;
        }

        expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: {
                AND: [
                    { orgId: 'org-2' },
                    {},
                    {},
                ],
            },
        }));
    });
});
