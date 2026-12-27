import { describe, expect, it } from 'vitest';
import { RuntimeActionGovernanceService } from './runtime-action-governance.service.js';

describe('RuntimeActionGovernanceService', () => {
    const service = new RuntimeActionGovernanceService();

    it('allows reviewer execution of high-risk runtime actions without override', () => {
        const decision = service.authorizeHighRiskAction(
            { id: 'reviewer-1', role: 'REVIEWER' },
            'RUNTIME_RESET'
        );

        expect(decision).toEqual({
            action: 'RUNTIME_RESET',
            riskLevel: 'HIGH',
            reviewRequired: true,
            humanOverrideAllowed: true,
            approvedAs: 'REVIEWER',
            overrideApplied: false,
            overrideJustification: null,
        });
    });

    it('describes high-risk runtime actions for the command center', () => {
        const policy = service.describeHighRiskAction('RUNTIME_REBIND');

        expect(policy).toEqual({
            action: 'RUNTIME_REBIND',
            riskLevel: 'HIGH',
            reviewRequired: true,
            humanOverrideAllowed: true,
            preferredRole: 'REVIEWER',
            adminOverrideRequiresJustification: true,
        });
    });

    it('requires explicit admin override justification for high-risk runtime actions', () => {
        expect(() => service.authorizeHighRiskAction(
            { id: 'admin-1', role: 'ADMIN' },
            'RUNTIME_REBIND'
        )).toThrow('High-risk runtime action requires reviewer approval or an explicit admin override justification');
    });

    it('records admin override semantics when a justification is provided', () => {
        const decision = service.authorizeHighRiskAction(
            { id: 'admin-1', role: 'ADMIN' },
            'RUNTIME_RESET',
            'Emergency containment after repeated blocked violations'
        );

        expect(decision.approvedAs).toBe('ADMIN_OVERRIDE');
        expect(decision.overrideApplied).toBe(true);
        expect(decision.overrideJustification).toBe('Emergency containment after repeated blocked violations');
    });
});
