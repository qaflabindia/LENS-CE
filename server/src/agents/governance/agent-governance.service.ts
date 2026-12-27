import { CAPABILITY_NAMES } from '../constants.js';
import type { AgentCapability, AgentCapabilityCall } from '../capabilities/capability.types.js';
import { CapabilityRegistry, taskCapabilityRegistry } from '../capabilities/capability.registry.js';
import type { AgentRole, ToolCallDecision } from '../types.js';
import prisma from '../../lib/prisma.js';
import { describeTaskStatusForUser, evaluateCapabilityForTaskStatus } from './task-status-policy.js';

type TaskSnapshot = {
    id: string;
    orgId: string;
    status: string;
};

type AgentSessionSnapshot = {
    id: string;
    taskId: string;
    agentRole: string;
    status: string;
};

interface GovernancePrisma {
    task: {
        findFirst(args: unknown): Promise<TaskSnapshot | null>;
    };
    agentSession: {
        findFirst(args: unknown): Promise<AgentSessionSnapshot | null>;
    };
}

export interface AgentGovernanceServiceConfig {
    prisma?: GovernancePrisma;
    capabilityRegistry?: CapabilityRegistry;
}

export interface PreRunCheckResult {
    allowed: boolean;
    reason?: string;
}

export interface SessionHealthResult {
    healthy: boolean;
    status?: string;
    reason?: string;
}

const NEW_RUN_HINT = 'Start a new run for this task.';

const deny = (reason: string, userHint: string): ToolCallDecision => ({ kind: 'deny', reason, userHint });

// Governs AUTONOMOUS (auto-pilot) execution only: background spawns are refused
// for other modes (agent-orchestrator SpawnGuard), and agentChat uses it only for
// AUTONOMOUS tasks. Autonomous runs to completion, so it never raises a human
// checkpoint; it enforces the floor (role, session, task state) and nothing more.
export class AgentGovernanceService {
    private readonly prisma: GovernancePrisma;
    private readonly capabilityRegistry: CapabilityRegistry;

    constructor(config: AgentGovernanceServiceConfig = {}) {
        this.prisma = config.prisma ?? (prisma as unknown as GovernancePrisma);
        this.capabilityRegistry = config.capabilityRegistry ?? taskCapabilityRegistry;
    }

    async evaluateTool(call: AgentCapabilityCall): Promise<ToolCallDecision> {
        const capability = this.capabilityRegistry.get(call.name);
        if (!capability) {
            return deny(`Unknown agent capability: ${call.name}`, `${call.name} is not a LENS capability.`);
        }

        if (!capability.allowedRoles.includes(call.agentRole)) {
            return deny(
                `Capability ${call.name} is not allowed for ${call.agentRole}.`,
                `Only ${capability.allowedRoles.join(' or ')} personas can run ${call.name}.`,
            );
        }

        const task = await this.prisma.task.findFirst({
            where: {
                id: call.taskId,
                orgId: call.orgId,
            },
            select: {
                id: true,
                orgId: true,
                status: true,
            },
        });

        if (!task) {
            return deny('Task not found in this organization.', 'The task may have been deleted or moved.');
        }

        if (call.sessionKey) {
            const sessionDecision = await this.evaluateSession(call);
            if (sessionDecision.kind === 'deny') {
                return sessionDecision;
            }
        }

        return this.evaluateTaskState(capability, task.status);
    }

    // ── Pre-run check: Gate 2 + Gate 3 once at session start ─────────────────

    async checkOnce(
        sessionKey: string,
        taskId: string,
        orgId: string,
        agentRole: AgentRole,
    ): Promise<PreRunCheckResult> {
        if (!sessionKey) {
            return { allowed: false, reason: 'Autonomous agent calls require a session key.' };
        }

        const task = await this.prisma.task.findFirst({
            where: { id: taskId, orgId },
            select: { id: true },
        });
        if (!task) {
            return { allowed: false, reason: 'Task not found in this organization.' };
        }

        const session = await this.prisma.agentSession.findFirst({
            where: { sessionKey, task: { orgId } },
            select: { id: true, taskId: true, agentRole: true, status: true },
        });
        if (!session) {
            return { allowed: false, reason: 'Agent session not found.' };
        }
        if (session.taskId !== taskId) {
            return { allowed: false, reason: 'Agent session does not belong to this task.' };
        }
        if (session.agentRole !== agentRole) {
            return { allowed: false, reason: 'Agent session role does not match.' };
        }

        return { allowed: true };
    }

    // ── Per-turn session health check: Gate 3 lightweight ────────────────────

    async checkSessionHealth(sessionKey: string, orgId: string): Promise<SessionHealthResult> {
        const session = await this.prisma.agentSession.findFirst({
            where: { sessionKey, task: { orgId } },
            select: { status: true },
        });
        if (!session) {
            return { healthy: false, reason: 'Session not found.' };
        }
        if (session.status === 'FAILED' || session.status === 'STALE') {
            return { healthy: false, status: session.status, reason: `Agent session is ${session.status}.` };
        }
        return { healthy: true, status: session.status };
    }

    private async evaluateSession(call: AgentCapabilityCall): Promise<ToolCallDecision> {
        const session = await this.prisma.agentSession.findFirst({
            where: {
                sessionKey: call.sessionKey,
                task: { orgId: call.orgId },
            },
            select: {
                id: true,
                taskId: true,
                agentRole: true,
                status: true,
            },
        });

        if (!session) {
            return deny('Agent session not found.', NEW_RUN_HINT);
        }

        if (session.taskId !== call.taskId) {
            return deny('Agent session does not belong to this task.', NEW_RUN_HINT);
        }

        if (session.agentRole !== call.agentRole) {
            return deny('Agent session role does not match capability role.', NEW_RUN_HINT);
        }

        if (session.status === 'FAILED' || session.status === 'STALE') {
            const isRecoveryTool =
                call.name === CAPABILITY_NAMES.HOLD_TASK ||
                call.name === CAPABILITY_NAMES.LOG_EVENT ||
                call.name === CAPABILITY_NAMES.HEARTBEAT;
            if (!isRecoveryTool) {
                return deny(`Agent session is ${session.status}.`, NEW_RUN_HINT);
            }
        }

        return { kind: 'allow' };
    }

    private evaluateTaskState(capability: AgentCapability, taskStatus: string): ToolCallDecision {
        const decision = evaluateCapabilityForTaskStatus(capability, taskStatus);
        return decision.allowed
            ? { kind: 'allow' }
            : deny(decision.reason, describeTaskStatusForUser(taskStatus));
    }
}
