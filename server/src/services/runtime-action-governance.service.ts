import { AppError } from '../lib/app-error.js';

export type RuntimeActionName =
    | 'RUNTIME_RESET'
    | 'RUNTIME_REBIND'
    | 'GATEWAY_RESET'
    | 'PROVIDER_RESET';

export interface RuntimeActionUser {
    id: string;
    role: string;
}

export interface RuntimeActionDecision {
    action: RuntimeActionName;
    riskLevel: 'HIGH';
    reviewRequired: true;
    humanOverrideAllowed: true;
    approvedAs: 'REVIEWER' | 'ADMIN_OVERRIDE';
    overrideApplied: boolean;
    overrideJustification: string | null;
}

export interface RuntimeActionPolicyDescriptor {
    action: RuntimeActionName;
    riskLevel: 'HIGH';
    reviewRequired: true;
    humanOverrideAllowed: true;
    preferredRole: 'REVIEWER';
    adminOverrideRequiresJustification: true;
}

export class RuntimeActionGovernanceService {
    describeHighRiskAction(action: RuntimeActionName): RuntimeActionPolicyDescriptor {
        return {
            action,
            riskLevel: 'HIGH',
            reviewRequired: true,
            humanOverrideAllowed: true,
            preferredRole: 'REVIEWER',
            adminOverrideRequiresJustification: true,
        };
    }

    authorizeHighRiskAction(user: RuntimeActionUser, action: RuntimeActionName, overrideJustification?: string | null): RuntimeActionDecision {
        if (user.role === 'REVIEWER') {
            return {
                action,
                riskLevel: 'HIGH',
                reviewRequired: true,
                humanOverrideAllowed: true,
                approvedAs: 'REVIEWER',
                overrideApplied: false,
                overrideJustification: null,
            };
        }

        if (user.role === 'ADMIN') {
            const justification = overrideJustification?.trim() || null;
            if (!justification) {
                throw new AppError('High-risk runtime action requires reviewer approval or an explicit admin override justification', 403);
            }

            return {
                action,
                riskLevel: 'HIGH',
                reviewRequired: true,
                humanOverrideAllowed: true,
                approvedAs: 'ADMIN_OVERRIDE',
                overrideApplied: true,
                overrideJustification: justification,
            };
        }

        throw new AppError('You do not have permission to perform this high-risk runtime action', 403);
    }
}
