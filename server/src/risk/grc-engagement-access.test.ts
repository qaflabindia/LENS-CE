import { describe, expect, it } from 'vitest';
import { evaluateAuditorAccess, projectRequestState } from './grc-engagement-access.js';

describe('projectRequestState', () => {
    it('is OPEN before dispatch and while the assignee works', () => {
        expect(projectRequestState(null)).toBe('OPEN');
        expect(projectRequestState({ status: 'PENDING', queueState: 'ASSIGNEE_QUEUE' })).toBe('OPEN');
        expect(projectRequestState({ status: 'IN_PROGRESS', queueState: 'PICKED_UP' })).toBe('OPEN');
    });

    it('is SUBMITTED once the task enters review', () => {
        expect(projectRequestState({ status: 'PENDING_REVIEW', queueState: 'IN_REVIEW' })).toBe('SUBMITTED');
    });

    it('is CHANGES_REQUESTED in rework', () => {
        expect(projectRequestState({ status: 'IN_PROGRESS', queueState: 'REWORK' })).toBe('CHANGES_REQUESTED');
    });

    it('is ACCEPTED when the task completes', () => {
        expect(projectRequestState({ status: 'COMPLETED', queueState: 'COMPLETED' })).toBe('ACCEPTED');
    });
});

describe('evaluateAuditorAccess', () => {
    const now = new Date('2026-07-17T12:00:00Z');
    const base = {
        callerId:        'auditor-1',
        auditorUserId:   'auditor-1',
        phase:           'FIELDWORK',
        accessExpiresAt: new Date('2026-09-30T00:00:00Z'),
        now,
    };

    it('admits the bound auditor during an open engagement', () => {
        expect(evaluateAuditorAccess(base)).toEqual({ ok: true });
    });

    it('rejects when no auditor is bound', () => {
        expect(evaluateAuditorAccess({ ...base, auditorUserId: null }).ok).toBe(false);
    });

    it('rejects any caller other than the bound auditor', () => {
        expect(evaluateAuditorAccess({ ...base, callerId: 'someone-else' }).ok).toBe(false);
    });

    it('rejects a closed engagement', () => {
        expect(evaluateAuditorAccess({ ...base, phase: 'CLOSED' }).ok).toBe(false);
    });

    it('rejects after access expiry (auto-expiring guest seat)', () => {
        expect(evaluateAuditorAccess({ ...base, accessExpiresAt: new Date('2026-07-01T00:00:00Z') }).ok).toBe(false);
    });

    it('never expires when accessExpiresAt is null', () => {
        expect(evaluateAuditorAccess({ ...base, accessExpiresAt: null })).toEqual({ ok: true });
    });
});
