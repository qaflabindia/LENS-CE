/**
 * Task-participant resolution helpers.
 *
 * Replaces org-wide emitToOrganization calls with targeted emission to the
 * actual participants of a specific task: creator, assignee, reviewer, and
 * the admins who belong to the task's cluster (Team).  When a task has no
 * cluster every org admin is included as a fallback — matching the intent of
 * "general operations" tasks.
 *
 * resolveParticipantsForSession caches results keyed by sessionKey so that
 * high-frequency streaming events (text_delta, tool_requested …) do not
 * trigger a DB round-trip on every LLM token.  TTL is 5 minutes — the same
 * window as the Anthropic prompt cache — so a long-running session re-fetches
 * at most once per cache window.
 */

import prisma from './prisma.js';
import { emitToUser } from './socket.js';

const _sessionCache = new Map<string, { uids: string[]; expiresAt: number }>();
const SESSION_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Cached: resolve participants for an agent session.
 * Pass sessionKey so the result is shared across all publish* calls within
 * the same running session.
 */
export async function resolveParticipantsForSession(
    sessionKey: string,
    taskId: string,
    orgId: string,
): Promise<string[]> {
    const hit = _sessionCache.get(sessionKey);
    if (hit && hit.expiresAt > Date.now()) return hit.uids;

    const uids = await resolveParticipantsForTask(taskId, orgId);
    _sessionCache.set(sessionKey, { uids, expiresAt: Date.now() + SESSION_CACHE_TTL_MS });
    return uids;
}

/**
 * Non-cached: resolve participants for a task by ID.
 * Used for one-off events (TASK_RUN_UPDATED) that don't have a sessionKey.
 */
export async function resolveParticipantsForTask(
    taskId: string,
    orgId: string,
): Promise<string[]> {
    const task = await prisma.task.findFirst({
        where: { id: taskId, orgId },
        select: { createdById: true, assignedTo: true, reviewerId: true, teamId: true },
    });
    if (!task) return [];

    const direct = [task.createdById, task.assignedTo, task.reviewerId].filter(Boolean) as string[];

    // Team-scoped admins — or all org admins when the task has no cluster.
    const adminIds = await resolveTaskAdminIds(orgId, task.teamId ?? null);

    return [...new Set([...direct, ...adminIds])];
}

/**
 * Resolve the admin user IDs responsible for a task.
 * Scoped to the task's team when teamId is set; falls back to all org admins.
 */
export async function resolveTaskAdminIds(orgId: string, teamId: string | null): Promise<string[]> {
    const admins = await prisma.user.findMany({
        where: {
            isActive: true,
            role: 'ADMIN',
            ...(teamId
                ? { teamMemberships: { some: { teamId } } }
                : { orgId }),
        },
        select: { id: true },
    });
    return admins.map((a) => a.id);
}

/**
 * Resolve reviewer user IDs for a task.
 * Returns the explicitly assigned reviewer, team reviewers (when teamId is
 * set), or an empty array — never the full org reviewer pool.
 */
export async function resolveTaskReviewerIds(task: {
    reviewerId?: string | null;
    teamId?: string | null;
}): Promise<string[]> {
    const ids = new Set<string>();

    if (task.reviewerId) ids.add(task.reviewerId);

    if (task.teamId) {
        const teamReviewers = await prisma.teamMember.findMany({
            where: { teamId: task.teamId, isReviewer: true },
            select: { userId: true },
        });
        for (const m of teamReviewers) ids.add(m.userId);
    }

    return [...ids];
}

/**
 * Emit event to all task participants (creator + assignee + reviewer + team admins).
 */
export async function emitToTaskParticipants(
    taskId: string,
    orgId: string,
    event: string,
    payload: unknown,
): Promise<void> {
    const uids = await resolveParticipantsForTask(taskId, orgId);
    for (const uid of uids) {
        emitToUser(uid, event, payload);
    }
}
