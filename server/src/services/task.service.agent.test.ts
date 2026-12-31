import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emitToUser } from '../lib/socket.js';

const state = vi.hoisted(() => {
    const task = {
        id: 'task-1',
        orgId: 'org-1',
        title: 'Agent workflow task',
        createdById: 'client-1',
        assignedTo: 'human-doer-1',
        reviewerId: 'human-reviewer-1',
        teamId: null as string | null,
        sequenceId: 'seq-1',
        standardQty: 1,
        narration: 'Original narration',
        status: 'PENDING',
    };

    const sessions = new Map<string, any>();
    const events: any[] = [];
    const audits: any[] = [];
    const violations: any[] = [];
    const notifications: any[] = [];
    const taskRun = {
        id: 'run-1',
        orgId: 'org-1',
        taskId: 'task-1',
        status: 'RUNNING',
        stepExecutions: [
            {
                id: 'step-review-1',
                status: 'READY',
                selectedUserId: 'human-reviewer-1',
                selectedCandidateKind: null,
                sequenceStep: {
                    id: 'sequence-step-review-1',
                    actorRole: 'REVIEWER',
                    actorType: 'HUMAN',
                    orderIndex: 1,
                },
            },
        ],
    };
    const users = [
        { id: 'client-1', orgId: 'org-1', role: 'CLIENT' },
        { id: 'human-reviewer-1', orgId: 'org-1', role: 'REVIEWER' },
    ];

    return { task, taskRun, sessions, events, audits, violations, notifications, users };
});

vi.mock('../lib/prisma.js', () => {
    const taskRecord = state.task;

    return {
        default: {
            task: {
                findFirst: vi.fn(async ({ where }: any) => {
                    if (where.id === taskRecord.id && (where.orgId === undefined || where.orgId === taskRecord.orgId)) {
                        return { ...taskRecord };
                    }
                    return null;
                }),
                findUnique: vi.fn(async ({ where }: any) => {
                    if (where.id === taskRecord.id) {
                        return { ...taskRecord };
                    }
                    return null;
                }),
                update: vi.fn(async ({ data }: any) => {
                    Object.assign(taskRecord, data);
                    return {
                        ...taskRecord,
                        organization: { id: taskRecord.orgId },
                        assignee: null,
                        reviewer: null,
                    };
                }),
            },
            agentSession: {
                findUnique: vi.fn(async ({ where }: any) => state.sessions.get(where.sessionKey) ?? null),
                create: vi.fn(async ({ data }: any) => {
                    const record = { id: `session-${state.sessions.size + 1}`, ...data };
                    state.sessions.set(data.sessionKey, record);
                    return record;
                }),
                update: vi.fn(async ({ where, data }: any) => {
                    const existing = [...state.sessions.values()].find((session) => session.id === where.id);
                    if (!existing) throw new Error('session not found');
                    Object.assign(existing, data);
                    return existing;
                }),
            },
            agentEvent: {
                create: vi.fn(async ({ data }: any) => {
                    const event = {
                        id: `event-${state.events.length + 1}`,
                        ...data,
                        timestamp: new Date('2026-04-03T00:00:00.000Z'),
                    };
                    state.events.push(event);
                    return event;
                }),
            },
            taskRun: {
                findFirst: vi.fn(async ({ where }: any) => {
                    if (where?.taskId === state.taskRun.taskId && where?.orgId === state.taskRun.orgId) {
                        return { ...state.taskRun, stepExecutions: state.taskRun.stepExecutions.map((step) => ({ ...step })) };
                    }
                    return null;
                }),
            },
            auditLog: {
                create: vi.fn(async ({ data }: any) => {
                    state.audits.push(data);
                    return data;
                }),
            },
            notification: {
                findFirst: vi.fn(async ({ where }: any) => {
                    return state.notifications.find((record) => {
                        if (where?.userId && record.userId !== where.userId) return false;
                        if (where?.taskId && record.taskId !== where.taskId) return false;
                        if (where?.type && record.type !== where.type) return false;
                        if (where?.message?.contains && !String(record.message || '').includes(where.message.contains)) return false;
                        return true;
                    }) ?? null;
                }),
                create: vi.fn(async ({ data }: any) => {
                    const notification = {
                        id: `notification-${state.notifications.length + 1}`,
                        isRead: false,
                        createdAt: new Date('2026-04-03T00:00:00.000Z'),
                        ...data,
                    };
                    state.notifications.push(notification);
                    return notification;
                }),
            },
            user: {
                findUnique: vi.fn(async ({ where }: any) => {
                    return state.users.find((user) => user.id === where?.id) ?? null;
                }),
                findMany: vi.fn(async ({ where }: any) => {
                    return state.users.filter((user) => {
                        if (where?.orgId && user.orgId !== where.orgId) return false;
                        if (where?.role && user.role !== where.role) return false;
                        return true;
                    });
                }),
            },
            teamMember: {
                findMany: vi.fn(async () => []),
            },
            taskSequenceStep: {
                count: vi.fn(async () => 1),
            },
        }
    };
});

vi.mock('../lib/socket.js', () => ({
    emitToOrganization: vi.fn(),
    emitToUser: vi.fn(),
}));

vi.mock('./orchestrator-registry.js', () => ({
    getOrchestrator: vi.fn(() => null),
}));

describe('TaskService agent flows', async () => {
    const { TaskService } = await import('./task.service.js');
    let progressRunStepSpy: ReturnType<typeof vi.spyOn>;

    const doerAgent = {
        userId: 'agent-doer-1',
        orgId: 'org-1',
        taskId: 'task-1',
        role: 'DOER' as const,
        email: 'agent-doer@lens.com',
        sessionKey: 'agent:lens:doer:test-1',
    };

    const reviewerAgent = {
        userId: 'agent-reviewer-1',
        orgId: 'org-1',
        taskId: 'task-1',
        role: 'REVIEWER' as const,
        email: 'agent-reviewer@lens.com',
        sessionKey: 'agent:lens:reviewer:test-1',
    };

    beforeEach(() => {
        progressRunStepSpy = vi.spyOn(TaskService as any, 'progressRunStepForTask').mockResolvedValue(undefined);
        state.task.id = 'task-1';
        state.task.orgId = 'org-1';
        state.task.title = 'Agent workflow task';
        state.task.createdById = 'client-1';
        state.task.assignedTo = 'human-doer-1';
        state.task.reviewerId = 'human-reviewer-1';
        state.task.teamId = null;
        state.task.standardQty = 1;
        state.task.narration = 'Original narration';
        state.task.status = 'PENDING';
        state.taskRun.taskId = 'task-1';
        state.taskRun.status = 'RUNNING';
        state.taskRun.stepExecutions = [
            {
                id: 'step-review-1',
                status: 'READY',
                selectedUserId: 'human-reviewer-1',
                selectedCandidateKind: null,
                sequenceStep: {
                    id: 'sequence-step-review-1',
                    actorRole: 'REVIEWER',
                    actorType: 'HUMAN',
                    orderIndex: 1,
                },
            },
        ];
        delete (state.task as any).actualHours;
        delete (state.task as any).actualQty;
        delete (state.task as any).completedAt;
        delete (state.task as any).errorType;
        state.sessions.clear();
        state.events.length = 0;
        state.audits.length = 0;
        state.violations.length = 0;
        state.notifications.length = 0;
        vi.mocked(emitToUser).mockClear();
    });

    afterEach(() => {
        progressRunStepSpy.mockRestore();
    });

    it('completes the maker-checker agent path and persists completed sessions', async () => {
        const claimed = await TaskService.agentClaim(doerAgent, 'task-1');
        expect(claimed.status).toBe('IN_PROGRESS');
        expect(claimed.assignedTo).toBe('human-doer-1');
        expect((claimed as any).pickedUpById).toBe('human-doer-1');

        const submitted = await TaskService.agentSubmit(doerAgent, 'task-1', {
            actualHours: 0.5,
            actualQty: 1,
            output: 'done',
            narration: 'agent output',
        });
        expect(submitted.status).toBe('PENDING_REVIEW');
        expect(submitted.assignedTo).toBe('human-doer-1');

        const approved = await TaskService.agentApprove(reviewerAgent, 'task-1', { feedback: 'looks good' });
        expect(approved.status).toBe('COMPLETED');

        expect(state.events.map((event) => event.eventType)).toEqual([
            'TASK_CLAIMED',
            'TASK_SUBMITTED',
            'TASK_APPROVED',
        ]);
        expect(state.notifications.map((notification) => notification.type)).toEqual([
            'TASK_FEEDBACK',
            'TASK_FEEDBACK',
            'REVIEW_REQUESTED',
            'TASK_COMPLETED',
            'TASK_COMPLETED',
        ]);
        expect(state.notifications[0]?.message).toContain('[PICKED_UP]');
        expect(state.notifications[1]).toMatchObject({
            userId: 'human-reviewer-1',
            type: 'TASK_FEEDBACK',
        });
        expect(state.notifications[1]?.message).toContain('[PICKED_UP]');
        expect(state.notifications[2]).toMatchObject({
            userId: 'human-reviewer-1',
            type: 'REVIEW_REQUESTED',
        });
        expect(state.notifications[3]).toMatchObject({
            userId: 'client-1',
            type: 'TASK_COMPLETED',
        });
        expect(state.notifications[4]).toMatchObject({
            userId: 'human-doer-1',
            type: 'TASK_COMPLETED',
        });
        expect(vi.mocked(emitToUser)).toHaveBeenCalledWith(
            'human-reviewer-1',
            'TASK_UPDATED',
            expect.objectContaining({ status: 'PENDING_REVIEW' }),
        );
    });

    it('notifies the assigned doer when an agent reviewer rejects for rework', async () => {
        await TaskService.agentClaim(doerAgent, 'task-1');
        await TaskService.agentSubmit(doerAgent, 'task-1', {
            actualHours: 0.5,
            actualQty: 1,
            output: 'needs another pass',
            narration: 'agent output',
        });

        const rejected = await TaskService.agentReject(reviewerAgent, 'task-1', { feedback: 'Fix the evidence hash' });

        expect(rejected.status).toBe('IN_PROGRESS');
        expect(state.notifications.at(-1)).toMatchObject({
            userId: 'human-doer-1',
            type: 'TASK_FEEDBACK',
            taskId: 'task-1',
        });
        expect(state.notifications.at(-1)?.message).toContain('requires rework');
        expect(state.notifications.at(-1)?.message).toContain('Fix the evidence hash');
        expect(vi.mocked(emitToUser)).toHaveBeenCalledWith(
            'human-doer-1',
            'TASK_UPDATED',
            expect.objectContaining({ status: 'IN_PROGRESS' }),
        );
    });

    it('rejects reuse of the same session key across different tasks', async () => {
        await TaskService.agentClaim(doerAgent, 'task-1');

        state.task.id = 'task-2';
        state.task.status = 'PENDING';

        await expect(TaskService.agentClaim(doerAgent, 'task-2')).rejects.toThrow('Agent session key already bound to another task');
    });

    it('blocks and surfaces runtime violations with auditability', async () => {
        await TaskService.agentClaim(doerAgent, 'task-1');

        const violation = await TaskService.logRuntimeViolation(doerAgent, 'task-1', {
            agentProviderConfigId: 'runtime-1',
            category: 'NETWORK',
            severity: 'CRITICAL',
            action: 'BLOCKED',
            message: 'Unknown outbound request blocked',
            details: {
                host: 'malicious.example',
                port: 443,
                command: 'curl',
            },
        });

        expect(violation.category).toBe('NETWORK');
        expect(violation.action).toBe('BLOCKED');
        const networkViolationEvent = state.events.find((e: any) => e.payload?.category === 'NETWORK');
        expect(networkViolationEvent).toBeDefined();
        expect(networkViolationEvent.payload.details.host).toBe('malicious.example');
        expect(state.audits.at(-1)?.action).toBe('RUNTIME_VIOLATION_REPORTED');
        expect(vi.mocked(emitToUser)).toHaveBeenCalledWith(
            'human-doer-1',
            'AGENT_SESSION',
            expect.objectContaining({
                type: 'runtime-violation',
                taskId: 'task-1',
                sessionKey: 'agent:lens:doer:test-1',
                violation: expect.objectContaining({
                    category: 'NETWORK',
                    action: 'BLOCKED',
                }),
            })
        );
    });

    it('persists and broadcasts blocked process violations', async () => {
        await TaskService.agentClaim(doerAgent, 'task-1');

        const violation = await TaskService.logRuntimeViolation(doerAgent, 'task-1', {
            agentProviderConfigId: 'runtime-1',
            category: 'PROCESS',
            severity: 'ERROR',
            action: 'BLOCKED',
            message: 'Command execution denied by sandbox policy',
            details: {
                command: 'sudo rm -rf /workspace',
                policy: 'allowlist-only',
            },
        });

        expect(violation.category).toBe('PROCESS');
        const processViolationEvent = state.events.find((e: any) => e.payload?.category === 'PROCESS');
        expect(processViolationEvent?.payload?.details?.command).toBe('sudo rm -rf /workspace');
        expect(state.audits.at(-1)?.entityType).toBe('TASK');
        expect(vi.mocked(emitToUser)).toHaveBeenCalledWith(
            'human-doer-1',
            'AGENT_SESSION',
            expect.objectContaining({
                type: 'runtime-violation',
                violation: expect.objectContaining({
                    category: 'PROCESS',
                    action: 'BLOCKED',
                    message: 'Command execution denied by sandbox policy',
                }),
            })
        );
    });

    it('persists and broadcasts blocked filesystem violations', async () => {
        await TaskService.agentClaim(doerAgent, 'task-1');

        const violation = await TaskService.logRuntimeViolation(doerAgent, 'task-1', {
            agentProviderConfigId: 'runtime-1',
            category: 'FILESYSTEM',
            severity: 'ERROR',
            action: 'BLOCKED',
            message: 'Write attempt outside allowed workspace paths',
            details: {
                path: '/etc/shadow',
                operation: 'write',
            },
        });

        expect(violation.category).toBe('FILESYSTEM');
        const fsViolationEvent = state.events.find((e: any) => e.payload?.category === 'FILESYSTEM');
        expect(fsViolationEvent?.payload?.details?.path).toBe('/etc/shadow');
        expect(state.audits.at(-1)?.action).toBe('RUNTIME_VIOLATION_REPORTED');
        expect(vi.mocked(emitToUser)).toHaveBeenCalledWith(
            'human-doer-1',
            'AGENT_SESSION',
            expect.objectContaining({
                type: 'runtime-violation',
                violation: expect.objectContaining({
                    category: 'FILESYSTEM',
                    action: 'BLOCKED',
                }),
            })
        );
    });

    it('persists and broadcasts blocked inference/provider violations', async () => {
        await TaskService.agentClaim(doerAgent, 'task-1');

        const violation = await TaskService.logRuntimeViolation(doerAgent, 'task-1', {
            agentProviderConfigId: 'runtime-1',
            category: 'PROVIDER',
            severity: 'CRITICAL',
            action: 'BLOCKED',
            message: 'Inference route denied by provider policy',
            details: {
                providerKind: 'ANTHROPIC',
                model: 'claude-opus-4-6',
                reason: 'model-not-allowed-for-risk-profile',
            },
        });

        expect(violation.category).toBe('PROVIDER');
        const providerViolationEvent = state.events.find((e: any) => e.payload?.category === 'PROVIDER');
        expect(providerViolationEvent?.payload?.details?.model).toBe('claude-opus-4-6');
        expect(state.audits.at(-1)?.action).toBe('RUNTIME_VIOLATION_REPORTED');
        expect(vi.mocked(emitToUser)).toHaveBeenCalledWith(
            'human-doer-1',
            'AGENT_SESSION',
            expect.objectContaining({
                type: 'runtime-violation',
                violation: expect.objectContaining({
                    category: 'PROVIDER',
                    action: 'BLOCKED',
                    message: 'Inference route denied by provider policy',
                }),
            })
        );
    });

    describe('ledger anchor audit values', () => {
        let anchor: ReturnType<typeof vi.spyOn>;
        const spies: Array<{ mockRestore: () => void }> = [];
        const baseUsers = state.users.length;
        let originalFindUnique: (args: any) => Promise<unknown>;

        const anchored = (eventType: string) => {
            const inputs = anchor.mock.calls.map((call: unknown[]) => call[0] as Record<string, unknown>);
            const input = inputs.find((candidate: Record<string, unknown>) => candidate.eventType === eventType);
            expect(input, `no ${eventType} anchor`).toBeDefined();
            return input!;
        };

        const submit = async (modelId?: string) => {
            await TaskService.agentClaim(doerAgent, 'task-1');
            if (modelId) state.sessions.get(doerAgent.sessionKey).modelId = modelId;
            await TaskService.agentSubmit(doerAgent, 'task-1', { actualHours: 0.5, actualQty: 1, output: 'done' });
        };

        const review = async (
            decision: 'agentApprove' | 'agentReject',
            payload: { feedback?: string; confidence?: number },
            modelId?: string,
        ) => {
            state.task.status = 'PENDING_REVIEW';
            state.sessions.set(reviewerAgent.sessionKey, {
                id: 'session-review', taskId: 'task-1', status: 'RUNNING', modelId: modelId ?? null,
            });
            await TaskService[decision](reviewerAgent, 'task-1', payload);
        };

        beforeEach(async () => {
            const prisma = (await import('../lib/prisma.js')).default as any;
            const { VeramoService } = await import('./veramo.service.js');
            const { TrustAnchorProviderRegistry } = await import('../ledger/trust-anchor-provider.js');
            const { TaskCursorService } = await import('./tasks/task-cursor.service.js');

            originalFindUnique = prisma.task.findUnique.getMockImplementation();
            prisma.auditLog.findFirst = vi.fn(async () => null);
            prisma.taskExecutionDelegation = { findFirst: vi.fn(async () => null) };
            // Claim reads the task back with its organization, which the shared mock leaves out.
            prisma.task.findUnique.mockImplementation(async () => ({ ...state.task, organization: { id: state.task.orgId } }));
            state.users.push(
                { id: 'agent-doer-1', orgId: 'org-1', role: 'DOER', did: 'did:test:doer' } as any,
                { id: 'agent-reviewer-1', orgId: 'org-1', role: 'AGENT', did: 'did:test:reviewer' } as any,
            );
            state.taskRun.stepExecutions.push({
                id: 'step-doer-1',
                status: 'ACTIVE',
                selectedUserId: 'human-doer-1',
                selectedCandidateKind: null,
                sequenceStep: { id: 'sequence-step-doer-1', actorRole: 'DOER', actorType: 'HUMAN', orderIndex: 0 },
            });

            anchor = vi.spyOn(TrustAnchorProviderRegistry, 'anchorStateTransition')
                .mockResolvedValue({ provider: 'mock', transactionId: 'tx-1', anchoredAt: '' });
            spies.push(
                anchor,
                vi.spyOn(VeramoService, 'issueStepReceiptVC').mockResolvedValue({} as any),
                vi.spyOn(VeramoService, 'issueReviewerAttestationVC').mockResolvedValue({} as any),
                vi.spyOn(TaskCursorService, 'advanceWorkflowCursor').mockResolvedValue(null as any),
            );
        });

        afterEach(async () => {
            const prisma = (await import('../lib/prisma.js')).default as any;
            prisma.task.findUnique.mockImplementation(originalFindUnique);
            delete prisma.auditLog.findFirst;
            delete prisma.taskExecutionDelegation;
            state.users.length = baseUsers;
            spies.splice(0).forEach((spy) => spy.mockRestore());
        });

        it.each([
            ['agentApprove', 'CHECKER_APPROVAL'],
            ['agentReject', 'CHECKER_REJECTION'],
        ] as const)('%s leaves an unsupplied confidence and model absent', async (decision, eventType) => {
            await review(decision, { feedback: 'reviewed' });

            expect(anchored(eventType).confidenceScore).toBeUndefined();
            expect(anchored(eventType).modelVersion).toBeUndefined();
        });

        it.each([
            ['agentApprove', 'CHECKER_APPROVAL', 0],
            ['agentApprove', 'CHECKER_APPROVAL', 0.4],
            ['agentReject', 'CHECKER_REJECTION', 0],
            ['agentReject', 'CHECKER_REJECTION', 0.4],
        ] as const)('%s keeps a supplied confidence (%s, %d) and the session model', async (decision, eventType, confidence) => {
            await review(decision, { confidence }, 'model-under-test');

            expect(anchored(eventType).confidenceScore).toBe(confidence);
            expect(anchored(eventType).modelVersion).toBe('model-under-test');
        });

        it('claim and submit leave an unknown model and confidence absent', async () => {
            await submit();

            expect(anchored('MAKER_CLAIM').modelVersion).toBeUndefined();
            expect(anchored('MAKER_CLAIM').confidenceScore).toBeUndefined();
            expect(anchored('MAKER_SUBMISSION').modelVersion).toBeUndefined();
            expect(anchored('MAKER_SUBMISSION').confidenceScore).toBeUndefined();
        });

        it('submit records the session model', async () => {
            await submit('model-under-test');

            expect(anchored('MAKER_SUBMISSION').modelVersion).toBe('model-under-test');
        });
    });
});
