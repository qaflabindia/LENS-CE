import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    sessionUpdates: [] as Array<any>,
    sessionFindMany: [] as Array<any>,  // rows returned by findMany (orphan scan)
    events: [] as Array<any>,
    emissions: [] as Array<any>,
    leaseExpiredIds: [] as Array<string>,
    recoveryJobs: [] as Array<any>,
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        task: {
            findUnique: vi.fn(async () => ({ orgId: 'org-1' })),
        },
        agentSession: {
            updateMany: vi.fn(async (args) => {
                state.sessionUpdates.push(args);
                return { count: 1 };
            }),
            update: vi.fn(async () => ({ id: 'session-id' })),
            findMany: vi.fn(async () => state.sessionFindMany),
        },
        agentEvent: {
            create: vi.fn(async (args) => {
                state.events.push(args);
                return { id: 'event-1' };
            }),
        },
    },
}));

vi.mock('../lib/socket.js', () => ({
    emitToOrganization: vi.fn((...args: any[]) => state.emissions.push(args)),
}));

vi.mock('./queue.service.js', () => ({
    QueueService: {
        addRecoveryJob: vi.fn(async (payload) => {
            state.recoveryJobs.push(payload);
        }),
    },
}));

vi.mock('./lease-manager.service.js', () => ({
    leaseManagerService: {
        settleBySessionKey: vi.fn(async () => undefined),
        expireBySessionId: vi.fn(async (id: string) => {
            state.leaseExpiredIds.push(id);
        }),
        renewBySessionKey: vi.fn(async () => undefined),
        createForSession: vi.fn(async () => undefined),
    },
}));

// Import after mocks are set up
const { AgentOrchestratorService } = await import('./agent-orchestrator.service.js');

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeSession(overrides: Partial<{
    taskId: string; sessionKey: string; canonicalKey: string;
    startedAt: number; lastHeartbeatAt: number;
}> = {}) {
    return {
        taskId: 'task-1',
        orgId: 'org-1',
        sessionKey: 'grand-session',
        canonicalKey: 'canonical-key',
        agentRole: 'DOER' as const,
        agentUserId: 'agent-user-1',
        personaId: null,
        heartbeatRunId: null,
        runtimeSessionId: 'runtime-1',
        startedAt: Date.now(),
        lastHeartbeatAt: Date.now(),
        ...overrides,
    };
}

// ── markStaleByKey lifecycle ──────────────────────────────────────────────────

describe('AgentOrchestratorService session-key lifecycle', () => {
    beforeEach(() => {
        state.sessionUpdates.length = 0;
        state.events.length = 0;
        state.emissions.length = 0;
        state.leaseExpiredIds.length = 0;
        state.sessionFindMany.length = 0;
        state.recoveryJobs.length = 0;
    });

    it('marks a stale step session by sessionKey without evicting the grand session lookup', async () => {
        const orchestrator = new AgentOrchestratorService({} as any);
        const grandSession = makeSession({ sessionKey: 'grand-session' });
        const stepSession = makeSession({ sessionKey: 'step-session', canonicalKey: 'canonical-step' });

        (orchestrator as any).sessions.set(grandSession.sessionKey, grandSession);
        (orchestrator as any).sessions.set(stepSession.sessionKey, stepSession);
        (orchestrator as any).taskToSessionKey.set('task-1', grandSession.sessionKey);

        await orchestrator.markStaleByKey(stepSession.sessionKey, 'stale step');

        expect((orchestrator as any).sessions.has(stepSession.sessionKey)).toBe(false);
        expect((orchestrator as any).sessions.has(grandSession.sessionKey)).toBe(true);
        expect((orchestrator as any).taskToSessionKey.get('task-1')).toBe(grandSession.sessionKey);
        expect(state.sessionUpdates[0]).toMatchObject({
            where: { sessionKey: stepSession.sessionKey },
            data: { status: 'STALE', errorMessage: 'stale step' },
        });
        expect(state.events[0]).toMatchObject({
            data: {
                agentSession: { connect: { sessionKey: stepSession.sessionKey } },
                eventType: 'ERROR',
            },
        });
    });
});

// ── Watchdog — in-memory session expiry ───────────────────────────────────────

describe('AgentOrchestratorService.startWatchdog — in-memory expiry', () => {
    beforeEach(() => {
        state.sessionUpdates.length = 0;
        state.events.length = 0;
        state.emissions.length = 0;
        state.leaseExpiredIds.length = 0;
        state.sessionFindMany.length = 0;
        state.recoveryJobs.length = 0;
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('marks session STALE when hard ceiling is exceeded', async () => {
        // hardCeilingMs = 1s, watchdogIntervalMs = 500ms
        const orchestrator = new AgentOrchestratorService(
            {} as any, undefined as any, 15 * 60_000, 1_000, 500,
        );
        const old = makeSession({
            sessionKey: 'session-over-ceiling',
            canonicalKey: 'canonical-over',
            startedAt: Date.now() - 2_000,    // 2s ago — past 1s ceiling
            lastHeartbeatAt: Date.now() - 100, // recent heartbeat (irrelevant)
        });
        (orchestrator as any).sessions.set(old.sessionKey, old);
        (orchestrator as any).taskToSessionKey.set(old.taskId, old.sessionKey);

        orchestrator.startWatchdog();
        await vi.advanceTimersByTimeAsync(600);
        orchestrator.stopWatchdog();

        const staleWrites = state.sessionUpdates.filter(
            (u: any) => u.where?.sessionKey === 'session-over-ceiling' && u.data?.status === 'STALE',
        );
        expect(staleWrites.length).toBeGreaterThan(0);
    });

    it('does NOT mark session STALE when both ceiling and heartbeat are within limits', async () => {
        const orchestrator = new AgentOrchestratorService(
            {} as any, undefined as any, 15 * 60_000, 60 * 60_000, 500,
        );
        const fresh = makeSession({
            sessionKey: 'session-fresh',
            canonicalKey: 'canonical-fresh',
            startedAt: Date.now() - 500,
            lastHeartbeatAt: Date.now() - 100,
        });
        (orchestrator as any).sessions.set(fresh.sessionKey, fresh);

        orchestrator.startWatchdog();
        await vi.advanceTimersByTimeAsync(600);
        orchestrator.stopWatchdog();

        const staleWrites = state.sessionUpdates.filter(
            (u: any) => u.where?.sessionKey === 'session-fresh' && u.data?.status === 'STALE',
        );
        expect(staleWrites.length).toBe(0);
    });
});

// ── Watchdog — DB orphan scan ─────────────────────────────────────────────────

describe('AgentOrchestratorService.startWatchdog — DB orphan scan', () => {
    beforeEach(() => {
        state.sessionUpdates.length = 0;
        state.events.length = 0;
        state.leaseExpiredIds.length = 0;
        state.sessionFindMany.length = 0;
        state.recoveryJobs.length = 0;
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('marks orphaned RUNNING session STALE and expires its lease when not in memory', async () => {
        // Session exists in DB (findMany returns it) but NOT in orchestrator.sessions
        state.sessionFindMany.push({
            id: 'orphan-db-id',
            sessionKey: 'orphan-session',
            taskId: 'task-orphan',
        });

        const orchestrator = new AgentOrchestratorService(
            {} as any, undefined as any, 15 * 60_000, 60 * 60_000, 500,
        );
        // Empty in-memory map — orphan is not registered
        orchestrator.startWatchdog();
        await vi.advanceTimersByTimeAsync(600);
        orchestrator.stopWatchdog();

        const prismaModule = await import('../lib/prisma.js');
        const prisma = (prismaModule as any).default;
        expect(prisma.agentSession.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 'orphan-db-id' },
                data: expect.objectContaining({ status: 'STALE' }),
            }),
        );
        expect(state.leaseExpiredIds).toContain('orphan-db-id');
    });

    it('queues autonomous recovery with checkpoint history after detecting a restart orphan', async () => {
        const progressState = {
            schemaVersion: 1,
            phase: 'EXECUTION',
            claimedTask: true,
            capabilityDiscovery: 'done',
            skillDiscovery: 'done',
            loadedSkills: [],
            completedCapabilities: ['claim_task'],
            completedSteps: [],
            blockers: [],
            recentFailures: [],
            workingMemory: 'Continue from the durable checkpoint.',
            continuationCount: 0,
            updatedAt: new Date().toISOString(),
        };
        const conversationHistory = [{
            role: 'user',
            content: [{ type: 'text', text: 'Original mission context.' }],
        }];
        state.sessionFindMany.push({
            id: 'restart-session-id',
            sessionKey: 'restart-session-key',
            taskId: 'restart-task-id',
            agentRole: 'DOER',
            summary: { checkpointType: 'RUNTIME_PROGRESS', conversationHistory, progressState },
            taskRunId: 'restart-run-id',
            stepExecutionId: null,
            personaId: 'restart-persona-id',
            heartbeatRunId: null,
            runtimeConfigSnapshot: { maxToolTurns: 20 },
            providerConfigSnapshot: { providerKey: 'anthropic' },
            task: {
                orgId: 'restart-org-id',
                status: 'IN_PROGRESS',
                agentAuthorityMode: 'AUTONOMOUS',
            },
        });

        const orchestrator = new AgentOrchestratorService(
            {} as any, undefined as any, 15 * 60_000, 60 * 60_000, 500,
        );
        orchestrator.startWatchdog();
        await vi.advanceTimersByTimeAsync(600);
        orchestrator.stopWatchdog();

        expect(state.recoveryJobs).toEqual([
            expect.objectContaining({
                orgId: 'restart-org-id',
                workflowId: 'restart-run-id',
                taskId: 'restart-task-id',
                sourceSessionId: 'restart-session-id',
                priorMessages: conversationHistory,
                progressState,
            }),
        ]);
    });

    it('skips sessions that ARE in the in-memory map (not orphaned)', async () => {
        // Same DB session — but this time it IS in orchestrator.sessions
        state.sessionFindMany.push({
            id: 'live-db-id',
            sessionKey: 'live-session',
            taskId: 'task-live',
        });

        const orchestrator = new AgentOrchestratorService(
            {} as any, undefined as any, 15 * 60_000, 60 * 60_000, 500,
        );
        // Register it so it looks alive to the watchdog
        const live = makeSession({ sessionKey: 'live-session', taskId: 'task-live' });
        (orchestrator as any).sessions.set('live-session', live);

        orchestrator.startWatchdog();
        await vi.advanceTimersByTimeAsync(600);
        orchestrator.stopWatchdog();

        const prismaModule = await import('../lib/prisma.js');
        const prisma = (prismaModule as any).default;
        const orphanWrites = (prisma.agentSession.update as ReturnType<typeof vi.fn>).mock.calls.filter(
            (c: any) => c[0]?.where?.id === 'live-db-id',
        );
        expect(orphanWrites.length).toBe(0);
        expect(state.leaseExpiredIds).not.toContain('live-db-id');
    });
});
