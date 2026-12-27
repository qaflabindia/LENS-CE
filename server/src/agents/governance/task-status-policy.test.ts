import { describe, expect, it } from 'vitest';
import type { AgentCapability } from '../capabilities/capability.types.js';
import { CAPABILITY_NAMES } from '../constants.js';
import {
    describeTaskStatusForUser,
    evaluateCapabilityForTaskStatus,
    isReadOnlyCapability,
} from './task-status-policy.js';

const capability = (overrides: Partial<AgentCapability> & Pick<AgentCapability, 'name'>): AgentCapability => ({
    description: `${overrides.name} capability.`,
    inputSchema: { type: 'object', properties: {}, required: [] },
    allowedRoles: ['DOER'],
    idempotent: true,
    mutatesTask: false,
    riskLevel: 'READ',
    toolset: 'data',
    ...overrides,
});

const readCapability = capability({ name: 'inspect_task_context' });
const logCapability = capability({ name: CAPABILITY_NAMES.LOG_EVENT, toolset: 'observability', idempotent: false });
const writeCapability = capability({ name: 'code_write_file', toolset: 'coding', riskLevel: 'WRITE', idempotent: false });
const submitTask = capability({ name: CAPABILITY_NAMES.SUBMIT_TASK, toolset: 'lifecycle', riskLevel: 'WRITE', mutatesTask: true, idempotent: false });
const claimTask = capability({ name: CAPABILITY_NAMES.CLAIM_TASK, toolset: 'lifecycle', riskLevel: 'WRITE', mutatesTask: true, idempotent: false });
const completeStep = capability({ name: CAPABILITY_NAMES.COMPLETE_STEP, toolset: 'lifecycle', riskLevel: 'WRITE', mutatesTask: true, idempotent: false });
const approveTask = capability({
    name: CAPABILITY_NAMES.APPROVE_TASK,
    toolset: 'review',
    riskLevel: 'ADMIN',
    mutatesTask: true,
    allowedRoles: ['REVIEWER'],
});

const allowed = (c: AgentCapability, status: string) => evaluateCapabilityForTaskStatus(c, status).allowed;

describe('isReadOnlyCapability', () => {
    it('is true only for READ-risk tools that do not change the task', () => {
        expect(isReadOnlyCapability(readCapability)).toBe(true);
        expect(isReadOnlyCapability(logCapability)).toBe(true);
        expect(isReadOnlyCapability(writeCapability)).toBe(false);
        expect(isReadOnlyCapability(capability({ name: 'odd_read', mutatesTask: true }))).toBe(false);
    });
});

describe('evaluateCapabilityForTaskStatus — checked when the tool is called', () => {
    it('allows read-only tools on finished and paused tasks', () => {
        for (const status of ['COMPLETED', 'CANCELLED', 'ON_HOLD']) {
            expect(allowed(readCapability, status)).toBe(true);
            expect(allowed(logCapability, status)).toBe(true);
        }
    });

    it('denies writes on a finished task and says why', () => {
        const decision = evaluateCapabilityForTaskStatus(writeCapability, 'COMPLETED');

        expect(decision).toEqual({ allowed: false, reason: 'Task is COMPLETED; capability code_write_file is not allowed.' });
        expect(allowed(submitTask, 'CANCELLED')).toBe(false);
    });

    it('asks for a resume before writes on a paused task', () => {
        expect(evaluateCapabilityForTaskStatus(writeCapability, 'ON_HOLD'))
            .toEqual({ allowed: false, reason: 'Task is ON_HOLD; resume it before calling code_write_file.' });
    });

    it('keeps the lifecycle transitions', () => {
        expect(allowed(claimTask, 'PENDING')).toBe(true);
        expect(allowed(claimTask, 'IN_PROGRESS')).toBe(true);
        expect(allowed(claimTask, 'PENDING_REVIEW')).toBe(false);

        expect(allowed(submitTask, 'IN_PROGRESS')).toBe(true);
        expect(allowed(submitTask, 'PENDING')).toBe(false);
        expect(allowed(completeStep, 'IN_PROGRESS')).toBe(true);
        expect(allowed(completeStep, 'PENDING_REVIEW')).toBe(false);

        expect(allowed(approveTask, 'PENDING_REVIEW')).toBe(true);
        expect(allowed(approveTask, 'IN_PROGRESS')).toBe(false);
    });

    it('allows non-lifecycle writes on an open task', () => {
        for (const status of ['PENDING', 'IN_PROGRESS', 'PENDING_REVIEW']) {
            expect(allowed(writeCapability, status)).toBe(true);
        }
    });
});

describe('describeTaskStatusForUser', () => {
    it('explains finished, paused and other statuses', () => {
        expect(describeTaskStatusForUser('COMPLETED')).toBe('The task is COMPLETED, so it can be read but not changed.');
        expect(describeTaskStatusForUser('ON_HOLD')).toBe('The task is on hold. Resume it before the agent continues.');
        expect(describeTaskStatusForUser('PENDING_REVIEW')).toBe('The task is PENDING_REVIEW.');
    });
});
