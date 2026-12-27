/**
 * prepareAgentReclaim — session lifecycle and status policy for a workflow restart.
 *
 * Regression cover for the reclaim path used by claim_task in interactive chat.
 *
 * 1. The RESTART branch cancels stale agent sessions so the fresh run is not held
 *    by an old lock, but the session issuing the reclaim is itself mid tool-call.
 *    If it is cancelled along with the rest, the tool loop's cross-pod poll reads
 *    its own row as CANCELLED and aborts the run it just restarted.
 * 2. AGENT_RECLAIMABLE_STATUSES gates which task statuses may be force-restarted.
 *    IN_PROGRESS is included (the assignee restarting their own active work);
 *    REVIEW and ON_HOLD are deliberately excluded (both are states a human put
 *    the task into on purpose — restarting through them would cross the
 *    Maker-Checker boundary or override an explicit hold without that human).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
// Static import: vitest hoists the vi.mock calls below above it, and loading
// task.service's import graph inside the test would exceed the 5s test timeout
// under full-suite parallelism.
import { TaskService } from './task.service.js';
import { AppError } from '../lib/app-error.js';

const TASK_ID = 'task-reclaim-1';
const ORG_ID = 'org-1';
const ASSIGNEE_ID = 'user-doer-1';
const OTHER_USER_ID = 'user-doer-2';
const ACTING_SESSION_KEY = `chat:${ASSIGNEE_ID}:${TASK_ID}:run:run-old`;

type UpdateManyArgs = { where: Record<string, unknown>; data?: Record<string, unknown> };

let agentSessionUpdateManyArgs: UpdateManyArgs | null = null;
const agentSessionUpdateMany = vi.fn(async (args: UpdateManyArgs) => {
    agentSessionUpdateManyArgs = args;
    return { count: 0 };
});

const tx = {
    task: {
        updateMany: vi.fn(async () => ({ count: 1 })),
    },
    taskRun: {
        // Serves both the pre-branch previousRun lookup (only .id is read) and the
        // RESUME branch's activeRun lookup (needs .stepExecutions[0] for startingStep).
        findFirst: vi.fn(async () => ({
            id: 'run-old',
            stepExecutions: [{ sequenceStep: { title: 'Slice and Dice' } }],
        })),
        updateMany: vi.fn(async (_args: UpdateManyArgs) => ({ count: 0 })),
    },
    taskExecutionDelegation: { updateMany: vi.fn(async (_args: UpdateManyArgs) => ({ count: 0 })) },
    agentSession: { updateMany: agentSessionUpdateMany },
    taskRunStepExecution: {
        findFirst: vi.fn(async () => ({ sequenceStep: { title: 'Step 1' } })),
    },
    auditLog: { create: vi.fn(async () => ({})) },
    // RESTART also clears the stored chat transcript for the task.
    workflowConversation: { updateMany: vi.fn(async () => ({ count: 0 })) },
};

// Mutable per test so status/assignedTo can vary without re-mocking the module.
let mockTask: {
    id: string;
    status: string;
    assignedTo: string;
    sequenceId: string;
    originTaskId: string | null;
    scheduledDate: string | null;
    reviewerId: string;
} = {
    id: TASK_ID,
    status: 'PENDING_REVIEW',
    assignedTo: ASSIGNEE_ID,
    sequenceId: 'seq-1',
    originTaskId: null,
    scheduledDate: null,
    reviewerId: 'user-reviewer-1',
};

vi.mock('../lib/prisma.js', () => ({
    default: {
        task: {
            findFirst: vi.fn(async () => mockTask),
        },
        // resolveActiveRunStep (used by the non-reclaimable fallback) queries this
        // directly, outside the transaction.
        taskRun: {
            findFirst: vi.fn(async () => null),
        },
        $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
}));

vi.mock('./task-sequence.service.js', () => ({
    TaskSequenceService: class {
        createFreshRunForTask = vi.fn(async () => ({ id: 'run-fresh' }));
    },
}));

vi.mock('../lib/socket.js', () => ({ emitToUser: vi.fn() }));

const agentAs = (userId: string) => ({
    userId,
    orgId: ORG_ID,
    taskId: TASK_ID,
    role: 'DOER' as const,
    email: `${userId}@lens.test`,
    sessionKey: ACTING_SESSION_KEY,
});

describe('prepareAgentReclaim — RESTART session handling', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        agentSessionUpdateManyArgs = null;
        mockTask = {
            id: TASK_ID,
            status: 'PENDING_REVIEW',
            assignedTo: ASSIGNEE_ID,
            sequenceId: 'seq-1',
            originTaskId: null,
            scheduledDate: null,
            reviewerId: 'user-reviewer-1',
        };
    });

    it('cancels stale sessions but never the session performing the reclaim', async () => {
        const result = await TaskService.prepareAgentReclaim(agentAs(ASSIGNEE_ID), TASK_ID, 'RESTART');

        expect(result).toMatchObject({
            reopened: true,
            executionMode: 'RESTART',
            runId: 'run-fresh',
            startingStep: 'Step 1',
        });

        expect(agentSessionUpdateMany).toHaveBeenCalledTimes(1);
        const where = agentSessionUpdateManyArgs?.where;

        // Stale locks are still cleared...
        expect(where).toMatchObject({
            taskId: TASK_ID,
            status: { in: ['QUEUED', 'RUNNING', 'WAITING_FOR_TOOL', 'BLOCKED'] },
        });
        // ...but the caller's own session is excluded, so the run that issued the
        // reclaim survives to report the fresh run back to the user.
        expect(where?.NOT).toEqual({ sessionKey: ACTING_SESSION_KEY });
    });

    it('lets the assignee force-restart a task that is IN_PROGRESS', async () => {
        mockTask.status = 'IN_PROGRESS';

        const result = await TaskService.prepareAgentReclaim(agentAs(ASSIGNEE_ID), TASK_ID, 'RESTART');

        expect(result).toMatchObject({
            reopened: true,
            executionMode: 'RESTART',
            runId: 'run-fresh',
            startingStep: 'Step 1',
        });
    });

    it('rejects an IN_PROGRESS restart from anyone but the assigned doer', async () => {
        mockTask.status = 'IN_PROGRESS';

        await expect(
            TaskService.prepareAgentReclaim(agentAs(OTHER_USER_ID), TASK_ID, 'RESTART'),
        ).rejects.toMatchObject({ statusCode: 403 } satisfies Partial<AppError>);
    });

    it('defaults a missing mode to RESUME on an IN_PROGRESS task — an unrelated claim_task call must not wipe completed work', async () => {
        // Real incident: the model called claim_task with no mode in response to a
        // read-only request ("show me the validation log"). Before this fix, a
        // missing mode always meant RESTART, so that one stray call discarded a
        // completed workflow step. It must now resume in place instead.
        mockTask.status = 'IN_PROGRESS';

        const result = await TaskService.prepareAgentReclaim(agentAs(ASSIGNEE_ID), TASK_ID, undefined);

        expect(result).toMatchObject({
            reopened: true,
            executionMode: 'RESUME',
            runId: 'run-old',
            startingStep: 'Slice and Dice',
        });
        // RESUME never cancels runs, revokes delegations, or clears the run/session
        // history the way RESTART does.
        expect(tx.taskRun.updateMany).not.toHaveBeenCalled();
        expect(tx.workflowConversation.updateMany).not.toHaveBeenCalled();
    });

    it('still restarts an IN_PROGRESS task when mode RESTART is explicit', async () => {
        mockTask.status = 'IN_PROGRESS';

        const result = await TaskService.prepareAgentReclaim(agentAs(ASSIGNEE_ID), TASK_ID, 'RESTART');

        expect(result).toMatchObject({ reopened: true, executionMode: 'RESTART', runId: 'run-fresh' });
    });

    it('still defaults a missing mode to RESTART on a terminal (PENDING_REVIEW) task', async () => {
        // Existing, documented behavior for the original reclaim use case (reopening
        // a finished task) must not change — there is nothing live to lose there.
        mockTask.status = 'PENDING_REVIEW';

        const result = await TaskService.prepareAgentReclaim(agentAs(ASSIGNEE_ID), TASK_ID, undefined);

        expect(result).toMatchObject({ reopened: true, executionMode: 'RESTART', runId: 'run-fresh' });
    });

    it.each(['REVIEW', 'ON_HOLD'])(
        'does not reclaim a task that is %s, even for the assignee',
        async (status) => {
            mockTask.status = status;

            const result = await TaskService.prepareAgentReclaim(agentAs(ASSIGNEE_ID), TASK_ID, 'RESTART');

            expect(result.reopened).toBe(false);
            expect(result.executionMode).toBe('RESUME');
            // No transaction ran, so nothing was mutated.
            expect(tx.task.updateMany).not.toHaveBeenCalled();
        },
    );
});
