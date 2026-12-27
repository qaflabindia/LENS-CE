import type { CapabilityRegistry } from '../capabilities/capability.registry.js';
import type { AgentCapability } from '../capabilities/capability.types.js';
import type { AgentRole } from '../types.js';
import type { AuthorityMode } from './authority-mode.js';
import { isReadOnlyCapability } from './task-status-policy.js';

// Ceiling for request values when the org has not configured agentLoop.maxToolTurns.
const MAX_ALLOWED_TURNS = 50;

/**
 * The org's agentLoop.maxToolTurns is a hard ceiling (Admin → Agent Loop): a
 * chat request may lower it but never raise it. 0 or unset means the org left
 * it to defaults.
 */
export function resolveChatMaxTurns(requested: unknown, orgSettings: unknown, defaultTurns: number): number {
    const agentLoop = (orgSettings as { agentLoop?: { maxToolTurns?: unknown } } | null | undefined)?.agentLoop;
    const configured = agentLoop?.maxToolTurns;
    const orgLimit = typeof configured === 'number' && Number.isFinite(configured) && configured > 0 ? configured : null;
    if (typeof requested === 'number' && Number.isInteger(requested) && requested > 0) {
        return Math.min(requested, orgLimit ?? MAX_ALLOWED_TURNS);
    }
    return orgLimit ?? defaultTurns;
}

/**
 * The capability list offered to the agent in an interactive chat session.
 * A tool is hidden only when this operator can never use it in this chat; the
 * task's state is checked when a tool is called, not by hiding tools.
 *
 * CLIENT  — Read-only data tools.
 *
 * Everyone else gets their lane's tools (admins hold every lane), except:
 *
 * No task — Tools that change a task or need a person's approval are removed:
 *           there is no task to act on and no Supervised task to approve them on.
 * Manual  — (DEFAULT on a task) Read-only tools only: the Doer completes the task.
 */
export function getCapabilitiesForOperator(
    registry: CapabilityRegistry,
    userRole: string,
    agentRole: AgentRole,
    hasTask: boolean,
    authorityMode: AuthorityMode,
): AgentCapability[] {
    if (userRole === 'CLIENT') {
        return registry
            .listAll()
            .filter(c => c.riskLevel === 'READ' && c.toolset === 'data');
    }
    const isAdmin = userRole === 'SOVEREIGN_ADMIN' || userRole === 'ADMIN';
    const laneCapabilities = isAdmin ? registry.listAll() : registry.listForRole(agentRole);
    if (!hasTask) return laneCapabilities.filter(c => !c.mutatesTask && !c.requiresHumanCheckpoint);
    if (authorityMode === 'DEFAULT') return laneCapabilities.filter(isReadOnlyCapability);
    return laneCapabilities;
}
