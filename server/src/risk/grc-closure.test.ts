import { describe, expect, it } from 'vitest';
import { evaluateFindingClosure } from './grc-closure.js';

const base = {
    callerId:      'verifier-1',
    verifierId:    'verifier-1',
    findingStatus: 'VERIFICATION',
    tasks: [
        { status: 'COMPLETED', assignedTo: 'owner-1' },
        { status: 'COMPLETED', assignedTo: 'owner-2' },
    ],
};

describe('evaluateFindingClosure', () => {
    it('closes when all tasks are complete and the verifier signs off', () => {
        expect(evaluateFindingClosure(base)).toEqual({ ok: true });
    });

    it('rejects an already-closed finding', () => {
        expect(evaluateFindingClosure({ ...base, findingStatus: 'CLOSED' }))
            .toEqual({ ok: false, reason: 'Finding is already closed' });
    });

    it('rejects when no verifier is assigned', () => {
        expect(evaluateFindingClosure({ ...base, verifierId: null }))
            .toEqual({ ok: false, reason: 'Finding has no verifier assigned' });
    });

    it('rejects a caller who is not the verifier', () => {
        expect(evaluateFindingClosure({ ...base, callerId: 'someone-else' }))
            .toEqual({ ok: false, reason: 'Only the assigned verifier can close a finding' });
    });

    it('rejects when the verifier owns remediation work (verifier ≠ owner)', () => {
        const tasks = [{ status: 'COMPLETED', assignedTo: 'verifier-1' }];
        expect(evaluateFindingClosure({ ...base, tasks }))
            .toEqual({ ok: false, reason: 'Verifier cannot own remediation work on the finding they verify' });
    });

    it('rejects while remediation tasks remain open', () => {
        const tasks = [
            { status: 'COMPLETED', assignedTo: 'owner-1' },
            { status: 'IN_PROGRESS', assignedTo: 'owner-2' },
            { status: 'PENDING', assignedTo: 'owner-2' },
        ];
        expect(evaluateFindingClosure({ ...base, tasks }))
            .toEqual({ ok: false, reason: '2 remediation task(s) are not completed' });
    });

    it('allows closing a finding with no remediation tasks (verifier judgment call)', () => {
        expect(evaluateFindingClosure({ ...base, findingStatus: 'OPEN', tasks: [] }))
            .toEqual({ ok: true });
    });
});
