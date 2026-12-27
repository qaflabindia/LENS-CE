import { describe, expect, it } from 'vitest';
import {
    isDeadProcess,
    isTaskStatusDead,
    isAuthorityModeDead,
    isProviderAuthFailure,
    isGovernanceBlock,
    isToolsMissing,
    isSkillsMissing,
    isMcpBroken,
    isInputMissing,
    type SessionContext,
} from './dead-session-detector.js';

describe('DeadSessionDetector', () => {
    const baseContext: SessionContext = {
        taskStatus: 'IN_PROGRESS',
        agentAuthorityMode: 'AUTONOMOUS',
        sessionStatus: 'RUNNING',
        blockedCategory: null,
        blockedReason: null,
        errorMessage: null,
    };

    describe('Task Status and Authority Mode', () => {
        it('marks CANCELLED and ON_HOLD tasks as dead', () => {
            expect(isTaskStatusDead('CANCELLED')).toEqual(
                expect.objectContaining({ dead: true, reason: 'user_cancelled' }),
            );
            expect(isTaskStatusDead('ON_HOLD')).toEqual(
                expect.objectContaining({ dead: true, reason: 'user_on_hold' }),
            );
            expect(isTaskStatusDead('IN_PROGRESS')).toEqual({ dead: false });
        });

        it('marks non-autonomous authority modes as dead for autonomous revival', () => {
            expect(isAuthorityModeDead('DEFAULT')).toEqual(
                expect.objectContaining({ dead: true, reason: 'authority_mode_not_autonomous' }),
            );
            expect(isAuthorityModeDead('SUPERVISED')).toEqual(
                expect.objectContaining({ dead: true, reason: 'authority_mode_not_autonomous' }),
            );
            expect(isAuthorityModeDead('AUTONOMOUS')).toEqual({ dead: false });
        });
    });

    describe('Provider Authentication and Governance', () => {
        it('detects permanent provider auth failures', () => {
            expect(isProviderAuthFailure('Error 401: Invalid API key')).toEqual(
                expect.objectContaining({ dead: true, reason: 'provider_auth_failure' }),
            );
            expect(isProviderAuthFailure('Failed to resolve provider credentials for anthropic')).toEqual(
                expect.objectContaining({ dead: true, reason: 'provider_auth_failure' }),
            );
            expect(isProviderAuthFailure('Rate limit reached (429)')).toEqual({ dead: false });
        });

        it('marks policy violations and budget ceilings as dead', () => {
            expect(isGovernanceBlock('POLICY_VIOLATION')).toEqual(
                expect.objectContaining({ dead: true, reason: 'governance_block' }),
            );
            expect(isGovernanceBlock('BUDGET_EXCEEDED')).toEqual(
                expect.objectContaining({ dead: true, reason: 'budget_exceeded' }),
            );
        });

        it('does NOT mark SKILL_POOL_RESTRICTION as dead — it is a resumable halt', () => {
            expect(isGovernanceBlock('SKILL_POOL_RESTRICTION')).toEqual({ dead: false });
        });
    });

    describe('Capabilities, Skills, and MCP Availability', () => {
        it('marks missing capabilities and missing toolsets as dead', () => {
            expect(isToolsMissing('CAPABILITY_UNAVAILABLE')).toEqual(
                expect.objectContaining({ dead: true, reason: 'tools_missing' }),
            );
            expect(isToolsMissing(null, 'Toolset not enabled: code_executor')).toEqual(
                expect.objectContaining({ dead: true, reason: 'tools_missing' }),
            );
        });

        it('marks missing skills as dead', () => {
            expect(isSkillsMissing('Required skill not found in registry')).toEqual(
                expect.objectContaining({ dead: true, reason: 'skills_missing' }),
            );
        });

        it('marks broken MCP services as dead', () => {
            expect(isMcpBroken('mcp server connection refused: ECONNREFUSED')).toEqual(
                expect.objectContaining({ dead: true, reason: 'mcp_broken' }),
            );
        });

        it('marks explicit missing input from user as dead', () => {
            expect(isInputMissing('HUMAN_CHECKPOINT', 'Please upload required input CSV file')).toEqual(
                expect.objectContaining({ dead: true, reason: 'input_missing' }),
            );
            expect(isInputMissing('HUMAN_CHECKPOINT', 'Review before database update')).toEqual({ dead: false });
        });
    });

    describe('Full isDeadProcess evaluation pipeline', () => {
        it('returns dead: false for healthy autonomous continuation on turn exhaustion', () => {
            const healthyContext: SessionContext = {
                ...baseContext,
                sessionStatus: 'BLOCKED',
                blockedCategory: 'AUTONOMOUS_CONTINUATION',
                blockedReason: 'Turn budget exhausted; continuing autonomously',
            };
            expect(isDeadProcess(healthyContext)).toEqual({ dead: false });
        });

        it('prioritizes user cancellation over downstream errors', () => {
            const context: SessionContext = {
                ...baseContext,
                taskStatus: 'CANCELLED',
                errorMessage: 'Error 401: Invalid API key',
            };
            expect(isDeadProcess(context)).toEqual(
                expect.objectContaining({ dead: true, reason: 'user_cancelled' }),
            );
        });
    });
});

