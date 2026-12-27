/**
 * Single source of truth for how task status constrains agent capabilities.
 * Status is checked when a capability is called; tools are never hidden per turn
 * because of the task's state.
 *
 * Consumed by:
 *   - AgentGovernanceService    (per-call evaluation)
 *   - InteractiveChatGovernance (per-call evaluation)
 *   - ToolCallLoopRunner        (dead-task guard in the task runtime)
 *
 * Any change to the lifecycle rules must happen here and nowhere else.
 */

import { CAPABILITY_NAMES } from '../constants.js';
import type { AgentCapability } from '../capabilities/capability.types.js';

/** Task statuses in which only read-only capabilities may run. */
export const TERMINAL_TASK_STATUSES: ReadonlySet<string> = new Set(['COMPLETED', 'CANCELLED']);

export const PAUSED_TASK_STATUSES: ReadonlySet<string> = new Set(['ON_HOLD']);

/**
 * Task statuses that cannot be re-executed by a new agent session in their
 * current state. ON_HOLD becomes executable again only after a human resumes it.
 */
export const DEAD_TASK_STATUSES: ReadonlySet<string> = new Set(['COMPLETED', 'CANCELLED', 'STALE', 'ON_HOLD']);

export type TaskStatusDecision = { allowed: true } | { allowed: false; reason: string };

export function isReadOnlyCapability(capability: AgentCapability): boolean {
    return capability.riskLevel === 'READ' && !capability.mutatesTask;
}

/** The user hint that goes with a denial caused by the task's status. */
export function describeTaskStatusForUser(taskStatus: string): string {
    if (TERMINAL_TASK_STATUSES.has(taskStatus)) return `The task is ${taskStatus}, so it can be read but not changed.`;
    if (PAUSED_TASK_STATUSES.has(taskStatus)) return 'The task is on hold. Resume it before the agent continues.';
    return `The task is ${taskStatus}.`;
}

export function evaluateCapabilityForTaskStatus(
    capability: AgentCapability,
    taskStatus: string,
): TaskStatusDecision {
    const name = capability.name;
    if (TERMINAL_TASK_STATUSES.has(taskStatus) || PAUSED_TASK_STATUSES.has(taskStatus)) {
        if (isReadOnlyCapability(capability)) return { allowed: true };
        return TERMINAL_TASK_STATUSES.has(taskStatus)
            ? { allowed: false, reason: `Task is ${taskStatus}; capability ${name} is not allowed.` }
            : { allowed: false, reason: `Task is ${taskStatus}; resume it before calling ${name}.` };
    }

    switch (name) {
        case CAPABILITY_NAMES.CLAIM_TASK:
            return taskStatus === 'PENDING' || taskStatus === 'IN_PROGRESS'
                ? { allowed: true }
                : { allowed: false, reason: 'Task is not claimable.' };

        case CAPABILITY_NAMES.SUBMIT_TASK:
            return taskStatus === 'IN_PROGRESS'
                ? { allowed: true }
                : { allowed: false, reason: 'Task must be in progress before it can be submitted.' };

        case CAPABILITY_NAMES.COMPLETE_STEP:
            return taskStatus === 'IN_PROGRESS'
                ? { allowed: true }
                : { allowed: false, reason: 'Task must be in progress before a workflow step can be completed.' };

        case CAPABILITY_NAMES.APPROVE_TASK:
        case CAPABILITY_NAMES.REJECT_TASK:
        case CAPABILITY_NAMES.REQUEST_REWORK:
            return taskStatus === 'PENDING_REVIEW'
                ? { allowed: true }
                : { allowed: false, reason: 'Task is not ready for reviewer action.' };

        default:
            return { allowed: true };
    }
}
