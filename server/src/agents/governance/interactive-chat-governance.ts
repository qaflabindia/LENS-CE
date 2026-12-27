/**
 * InteractiveChatGovernance
 *
 * Per-call governance for chat sessions with a person present: Manual (DEFAULT)
 * and SUPERVISED tasks, the general assistant, the workflow-design chat, and
 * admins in every mode. Non-admin chat on AUTONOMOUS tasks uses
 * AgentGovernanceService.
 *
 * Every call gets one decision (allow, ask or deny), checked in this order:
 *
 *  1. Floor       The capability must be registered.
 *  2. Manual      On a Manual task the agent is a read-only assistant for
 *                 everyone, admins included: the Doer completes the task.
 *  3. Role        Everyone except admins, outside SUPERVISED: the capability must
 *                 be in the agent role's lane. Admins hold every lane.
 *  4. Task status On a task: the status is read when the call is made
 *                 (task-status-policy.ts). In SUPERVISED the process owner is
 *                 present and may reopen a finished task, so lifecycle calls
 *                 (`mutatesTask`) are left to the ask and the task services' own
 *                 transition checks. Other writes have no such check, so they
 *                 meet the status rule in every mode.
 *  5. Ask         On a SUPERVISED task, everyone including admins: a call that
 *                 changes the task's lifecycle (`mutatesTask`) or is flagged
 *                 `requiresHumanCheckpoint` waits for the person in the chat.
 *                 The tool-call loop records their answer.
 */

import type { AgentCapabilityCall } from '../capabilities/capability.types.js';
import type { CapabilityRegistry } from '../capabilities/capability.registry.js';
import type { ToolCallDecision } from '../types.js';
import type { AuthorityMode } from './authority-mode.js';
import {
    describeTaskStatusForUser,
    evaluateCapabilityForTaskStatus,
    isReadOnlyCapability,
} from './task-status-policy.js';
import { formatUnknownCapability } from '../capabilities/unknown-capability-hints.js';
import prisma from '../../lib/prisma.js';

type TaskStatusReader = (taskId: string, orgId: string) => Promise<string | null>;

export interface InteractiveChatGovernanceOptions {
    adminOperator?: boolean;
    /** The task this chat is bound to. Enables the Manual rule, the task-status check and the Supervised ask. */
    taskId?: string;
    readTaskStatus?: TaskStatusReader;
}

const readTaskStatusFromDatabase: TaskStatusReader = async (taskId, orgId) => {
    const task = await prisma.task.findFirst({ where: { id: taskId, orgId }, select: { status: true } });
    return task?.status ?? null;
};

export class InteractiveChatGovernance {
    private readonly adminOperator: boolean;
    private readonly taskId: string | null;
    private readonly readTaskStatus: TaskStatusReader;

    constructor(
        private readonly registry: CapabilityRegistry,
        private readonly authorityMode: AuthorityMode,
        options: InteractiveChatGovernanceOptions = {},
    ) {
        this.adminOperator = options.adminOperator ?? false;
        this.taskId = options.taskId ?? null;
        this.readTaskStatus = options.readTaskStatus ?? readTaskStatusFromDatabase;
    }

    async evaluateTool(call: AgentCapabilityCall): Promise<ToolCallDecision> {
        const capability = this.registry.get(call.name);
        if (!capability) {
            return {
                kind: 'deny',
                reason: formatUnknownCapability(call.name),
                userHint: `${call.name} is not a LENS capability.`,
            };
        }

        const readOnly = isReadOnlyCapability(capability);
        if (this.taskId && this.authorityMode === 'DEFAULT' && !readOnly) {
            return {
                kind: 'deny',
                reason: `This task is in Manual mode, so the agent is a read-only assistant and cannot run ${call.name}.`,
                userHint: 'The Doer completes this task. Switch the task to Supervised or Autonomous to let the agent do it.',
            };
        }

        if (!this.adminOperator && this.authorityMode !== 'SUPERVISED' && !capability.allowedRoles.includes(call.agentRole)) {
            return {
                kind: 'deny',
                reason: `Role ${call.agentRole} is not authorised to call ${call.name}.`,
                userHint: `Only ${capability.allowedRoles.join(' or ')} personas can run ${call.name}.`,
            };
        }

        if (this.taskId && !readOnly && (this.authorityMode !== 'SUPERVISED' || !capability.mutatesTask)) {
            const taskStatus = await this.readTaskStatus(this.taskId, call.orgId);
            if (!taskStatus) {
                return {
                    kind: 'deny',
                    reason: 'Task not found in this organization.',
                    userHint: 'The task may have been deleted or moved.',
                };
            }
            const statusDecision = evaluateCapabilityForTaskStatus(capability, taskStatus);
            if (!statusDecision.allowed) {
                return {
                    kind: 'deny',
                    reason: statusDecision.reason,
                    userHint: describeTaskStatusForUser(taskStatus),
                };
            }
        }

        if (
            this.taskId
            && this.authorityMode === 'SUPERVISED'
            && (capability.mutatesTask || capability.requiresHumanCheckpoint)
        ) {
            return { kind: 'ask' };
        }

        return { kind: 'allow' };
    }
}
