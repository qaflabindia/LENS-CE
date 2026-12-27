import prisma from '../../../lib/prisma.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { DEAD_TASK_STATUSES } from '../../governance/task-status-policy.js';
import type { AgentCapability, AgentCapabilityResult } from '../../capabilities/capability.types.js';
import type {
    AgentLoopProgressState,
    ConversationMessage,
    PendingToolApproval,
    ToolResultBlock,
} from '../../types.js';

export const SENTINEL_TOOL_NAME = '__request_tools__';
export const SENTINEL_CAPABILITY: AgentCapability = {
    name: SENTINEL_TOOL_NAME,
    description:
        'Call this tool if — and only if — answering the user requires ' +
        'file access, code execution, data analysis, database queries, or ' +
        'any external capability. Do NOT call for greetings, simple questions, ' +
        'or anything answerable from your own knowledge.',
    inputSchema: { type: 'object' as const, properties: {}, required: [], additionalProperties: false },
    allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
    idempotent: true,
    mutatesTask: false,
    riskLevel: 'READ' as const,
    toolset: 'governance',
};

export const ROUTING_CAPABILITY_NAMES = new Set<string>([
    CAPABILITY_NAMES.CLAIM_TASK,
    CAPABILITY_NAMES.LIST_SHARED_FILES,
    CAPABILITY_NAMES.DISCOVER_CAPABILITIES,
    CAPABILITY_NAMES.SKILL_VIEW,
]);

export const ROUTING_UNLOCK_CAPABILITY_NAMES = new Set<string>([
    CAPABILITY_NAMES.DISCOVER_CAPABILITIES,
]);

export const POST_DISCOVERY_CAPABILITY_NAMES = new Set<string>([
    ...ROUTING_CAPABILITY_NAMES,
    CAPABILITY_NAMES.COMPLETE_STEP,
    CAPABILITY_NAMES.SUBMIT_TASK,
    CAPABILITY_NAMES.APPROVE_TASK,
    CAPABILITY_NAMES.REJECT_TASK,
    CAPABILITY_NAMES.REQUEST_REWORK,
    CAPABILITY_NAMES.HOLD_TASK,
    CAPABILITY_NAMES.LOG_EVENT,
    CAPABILITY_NAMES.HEARTBEAT,
    CAPABILITY_NAMES.REQUEST_CAPABILITY_SETUP,
]);

export function getRoutingCapabilities(capabilities: AgentCapability[]): AgentCapability[] {
    const routingCapabilities = capabilities.filter((capability) => ROUTING_CAPABILITY_NAMES.has(capability.name));
    return routingCapabilities.length > 0 ? routingCapabilities : [SENTINEL_CAPABILITY];
}

export function getDiscoveredCapabilities(
    capabilities: AgentCapability[],
    discoveredCapabilityNames: Set<string> | null,
): AgentCapability[] {
    if (discoveredCapabilityNames === null) return capabilities;
    return capabilities.filter((capability) =>
        POST_DISCOVERY_CAPABILITY_NAMES.has(capability.name)
        || discoveredCapabilityNames.has(capability.name),
    );
}

export function getAvailableCapabilityNames(result: AgentCapabilityResult): string[] | null {
    const available = result.output?.available;
    if (!Array.isArray(available)) return null;
    return available.flatMap((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
        const name = (entry as Record<string, unknown>).name;
        return typeof name === 'string' ? [name] : [];
    });
}

export function handleDiscoveryUnlock(
    result: AgentCapabilityResult,
    toolName: string,
    realToolsUnlockedRef: { value: boolean },
    discoveredCapabilityNamesRef: { value: Set<string> | null },
    offeredCapabilityNames: Set<string>,
    allCapabilities: AgentCapability[],
): void {
    if (!result.ok) return;
    if (!realToolsUnlockedRef.value && ROUTING_UNLOCK_CAPABILITY_NAMES.has(toolName)) {
        const available = getAvailableCapabilityNames(result);
        if (available !== null) {
            discoveredCapabilityNamesRef.value = new Set(available);
            realToolsUnlockedRef.value = true;
            for (const cap of getDiscoveredCapabilities(allCapabilities, discoveredCapabilityNamesRef.value)) {
                offeredCapabilityNames.add(cap.name);
            }
        }
    } else if (realToolsUnlockedRef.value && toolName === CAPABILITY_NAMES.DISCOVER_CAPABILITIES) {
        const available = getAvailableCapabilityNames(result);
        if (available !== null && discoveredCapabilityNamesRef.value !== null) {
            for (const name of available) discoveredCapabilityNamesRef.value.add(name);
            for (const cap of getDiscoveredCapabilities(allCapabilities, discoveredCapabilityNamesRef.value)) {
                offeredCapabilityNames.add(cap.name);
            }
        }
    }
}

export async function isDeadProcess(taskId: string): Promise<{ dead: boolean; reason: string }> {
    try {
        const task = await prisma.task.findFirst({
            where: { id: taskId },
            select: { status: true, staleAt: true },
        });
        if (!task) return { dead: false, reason: '' };
        if (DEAD_TASK_STATUSES.has(task.status as string)) {
            return { dead: true, reason: `task is ${task.status}` };
        }
        if (task.staleAt && new Date(task.staleAt) < new Date()) {
            return { dead: true, reason: 'task has passed its stale deadline' };
        }
    } catch {
        // DB unavailable — fail open so a transient error doesn't kill runs.
    }
    return { dead: false, reason: '' };
}

export const RECOVERY_TOOL_NAMES = new Set([
    CAPABILITY_NAMES.HOLD_TASK,
    CAPABILITY_NAMES.LOG_EVENT,
    CAPABILITY_NAMES.HEARTBEAT,
]);

export function formatToolDenial(reason: string, userHint: string): string {
    return `BLOCKED: ${reason}\nRetryable: false\nUser hint: ${userHint}`;
}

export function declinedApprovalResult(approval: PendingToolApproval, viaNewMessage: boolean): ToolResultBlock {
    return {
        type: 'tool_result',
        toolCallId: approval.toolCallId,
        content: viaNewMessage
            ? formatToolDenial(
                `The user did not approve ${approval.capabilityName} and sent a new message instead.`,
                'You sent a new message instead of approving.',
            )
            : formatToolDenial(`The user declined ${approval.capabilityName}.`, 'You declined this action.'),
        isError: true,
    };
}

export function isApprovedForRun(progressState: AgentLoopProgressState, sessionKey: string, capabilityName: string): boolean {
    return progressState.runApprovals?.sessionKey === sessionKey
        && progressState.runApprovals.capabilities.includes(capabilityName);
}

export function grantRunApproval(progressState: AgentLoopProgressState, sessionKey: string, capabilityName: string): void {
    const granted = progressState.runApprovals?.sessionKey === sessionKey ? progressState.runApprovals.capabilities : [];
    progressState.runApprovals = { sessionKey, capabilities: [...new Set([...granted, capabilityName])] };
}

export const numericUsage = (
    usage: Record<string, unknown> | null | undefined,
    ...keys: string[]
) => {
    for (const key of keys) {
        const value = usage?.[key];
        if (typeof value === 'number' && Number.isFinite(value)) {
            return value;
        }
    }
    return 0;
};

export const operatorEventMarker = (id: string): string => `[OPERATOR EVENT ${id}]`;

export const operatorEventIdsInHistory = (history: ConversationMessage[]): Set<string> => {
    const ids = new Set<string>();
    const serialized = JSON.stringify(history);
    for (const match of serialized.matchAll(/\[OPERATOR EVENT ([^\]]+)\]/g)) {
        if (match[1]) ids.add(match[1]);
    }
    return ids;
};

export class CapabilityExecutionInterrupted extends Error {
    constructor(
        readonly code: 'CAPABILITY_TIMEOUT' | 'CAPABILITY_CANCELLED',
        message: string,
    ) {
        super(message);
        this.name = 'CapabilityExecutionInterrupted';
    }
}
