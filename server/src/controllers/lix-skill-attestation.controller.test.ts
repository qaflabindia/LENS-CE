import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    attestSkill: vi.fn(),
}));

vi.mock('../services/lix-profile.service.js', () => ({
    lixProfileService: {
        attestSkill: mocks.attestSkill,
    },
}));

const { attestSkill } = await import('./lix-profile.controller.js');

function response() {
    const res = {
        status: vi.fn(),
        json: vi.fn(),
    } as unknown as Response;
    vi.mocked(res.status).mockReturnValue(res);
    return res;
}

function request(body: Record<string, unknown>) {
    return {
        body,
        user: {
            id: 'admin-1',
            orgId: 'org-1',
            role: 'ADMIN',
        },
    } as unknown as Request;
}

describe('LIX skill attestation controller', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('requires a subject, skill, and category', async () => {
        const res = response();

        await attestSkill(request({ subjectDid: ' ', skillName: 'Risk Analysis' }), res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(mocks.attestSkill).not.toHaveBeenCalled();
    });

    it('rejects invalid verification sources', async () => {
        const res = response();

        await attestSkill(request({
            subjectDid: 'did:lens:user:subject-1',
            skillName: 'Risk Analysis',
            category: 'Governance',
            verificationSource: 'MANUAL',
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(mocks.attestSkill).not.toHaveBeenCalled();
    });

    it('requires a positive integer evidence count', async () => {
        const res = response();

        await attestSkill(request({
            subjectDid: 'did:lens:user:subject-1',
            skillName: 'Risk Analysis',
            category: 'Governance',
            evidenceCount: 0,
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(mocks.attestSkill).not.toHaveBeenCalled();
    });

    it('normalizes and dispatches the validated contract', async () => {
        const res = response();
        mocks.attestSkill.mockResolvedValue({ id: 'skill-1' });

        await attestSkill(request({
            subjectDid: ' did:lens:user:subject-1 ',
            skillName: ' Risk Analysis ',
            category: ' Governance ',
            verificationSource: 'ORG_ATTESTED',
            proficiencyLevel: ' expert ',
            evidenceCount: 3,
        }), res);

        expect(mocks.attestSkill).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'admin-1', orgId: 'org-1', role: 'ADMIN' }),
            {
                subjectDid: 'did:lens:user:subject-1',
                skillName: 'Risk Analysis',
                category: 'Governance',
                verificationSource: 'ORG_ATTESTED',
                proficiencyLevel: 'expert',
                evidenceCount: 3,
            },
        );
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith({ data: { id: 'skill-1' } });
    });
});
