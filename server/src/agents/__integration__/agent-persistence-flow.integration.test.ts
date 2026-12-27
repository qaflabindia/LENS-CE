import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';

import type { AgentProvider } from '../cognition/agent-provider.js';
import { ToolCallLoopRunner } from '../cognition/tool-call-loop.js';
import type { LensCapabilityExecutorService } from '../collaboration/lens-capability-executor.service.js';
import type { AgentEventPublisherService } from '../collaboration/agent-event-publisher.service.js';
import type { AgentLoopProgressState, AgentRunInput, ConversationMessage } from '../types.js';
import { AgentSessionService } from '../../services/agent-session.service.js';
import { createAgentProvider } from '../providers/provider.factory.js';
import type { AgentCapabilityResult } from '../capabilities/capability.types.js';

const db = new PrismaClient();
const orgId = randomUUID();
const projectId = randomUUID();
const taskId = randomUUID();
const userId = randomUUID();
const sessionKey = randomUUID();
let sessionId: string;
const sessionIds: string[] = [];

beforeAll(async () => {
    await db.organization.create({ data: { id: orgId, name: `Persistence Flow ${orgId.slice(0, 8)}` } });
    await db.user.create({
        data: {
            id: userId,
            orgId,
            email: `${userId}@example.test`,
            passwordHash: 'x',
            role: 'ADMIN',
        },
    });
    await db.project.create({ data: { id: projectId, orgId, name: 'Persistence Flow Project' } });
    await db.task.create({
        data: {
            id: taskId,
            orgId,
            projectId,
            title: 'Preserve an operator objective change',
            type: 'ADHOC',
            status: 'IN_PROGRESS',
            createdById: userId,
        },
    });
    const session = await db.agentSession.create({
        data: {
            taskId,
            sessionKey,
            agentRole: 'DOER',
            agentUserId: userId,
            status: 'QUEUED',
        },
    });
    sessionId = session.id;
    sessionIds.push(session.id);
});

afterAll(async () => {
    await db.auditLog.deleteMany({ where: { userId } });
    await db.agentRunMetrics.deleteMany({ where: { orgId } });
    await db.agentEvent.deleteMany({ where: { agentSessionId: { in: sessionIds } } });
    await db.agentSession.deleteMany({ where: { id: { in: sessionIds } } });
    await db.task.deleteMany({ where: { id: taskId } });
    await db.project.deleteMany({ where: { id: projectId } });
    await db.user.deleteMany({ where: { id: userId } });
    await db.organization.deleteMany({ where: { id: orgId } });
    await db.$disconnect();
});

const publisher = {
    publishStatus: vi.fn().mockResolvedValue(undefined),
    publishTextDelta: vi.fn().mockResolvedValue(undefined),
    publishThinkingDelta: vi.fn().mockResolvedValue(undefined),
    publishToolRequested: vi.fn().mockResolvedValue(undefined),
    publishToolCompleted: vi.fn().mockResolvedValue(undefined),
    publishToolBlocked: vi.fn().mockResolvedValue(undefined),
    publishGovernanceAllowed: vi.fn().mockResolvedValue(undefined),
    publishProgress: vi.fn().mockResolvedValue(undefined),
    persistCheckpointState: vi.fn().mockResolvedValue(undefined),
    publishHumanCheckpointRequired: vi.fn().mockResolvedValue(undefined),
    publishDone: vi.fn().mockResolvedValue(undefined),
    publishError: vi.fn().mockResolvedValue(undefined),
    forwardProviderEvent: vi.fn().mockResolvedValue(undefined),
    publishCompaction: vi.fn().mockResolvedValue(undefined),
    publishContextTruncated: vi.fn().mockResolvedValue(undefined),
} as unknown as AgentEventPublisherService;

const executor = {
    execute: vi.fn(),
} as unknown as LensCapabilityExecutorService;

describe('agent persistence flows against live infrastructure', () => {
    it('assigns strictly increasing database sequences to session events', async () => {
        await db.agentEvent.createMany({
            data: [
                { agentSessionId: sessionId, eventType: 'NOTE', payload: { marker: 'first' } },
                { agentSessionId: sessionId, eventType: 'NOTE', payload: { marker: 'second' } },
                { agentSessionId: sessionId, eventType: 'NOTE', payload: { marker: 'third' } },
            ],
        });
        const events = await db.agentEvent.findMany({
            where: { agentSessionId: sessionId },
            orderBy: { sequence: 'asc' },
            select: { sequence: true },
        });
        expect(events).toHaveLength(3);
        expect(events[0].sequence).toBeLessThan(events[1].sequence);
        expect(events[1].sequence).toBeLessThan(events[2].sequence);
    });

    it('delivers an objective change accepted while the session is queued to the first provider turn', async () => {
        const objectiveChange = 'Stop the export and produce only a redacted risk summary.';
        await AgentSessionService.sendOperatorMessage(orgId, sessionId, userId, objectiveChange);

        const providerInputs: AgentRunInput[] = [];
        const provider = {
            providerKey: 'flow-test',
            run: vi.fn(async function* (input: AgentRunInput) {
                providerInputs.push(input);
                yield {
                    type: 'done' as const,
                    response: { text: 'Objective updated.', finishReason: 'end_turn' },
                    at: new Date().toISOString(),
                };
            }),
        } satisfies AgentProvider;

        const runner = new ToolCallLoopRunner({ provider, executor, publisher, runtimeMode: 'task' });
        await runner.run({
            runId: randomUUID(),
            orgId,
            taskId,
            agentRole: 'DOER',
            sessionKey,
            prompt: 'Export the complete risk register.',
            capabilities: [],
            providerConfig: { providerKey: 'flow-test', model: 'flow-test' },
        }, {
            agentUserId: userId,
            agentEmail: `${userId}@example.test`,
            agentDid: 'did:key:persistence-flow',
            orgId,
            taskId,
            agentRole: 'DOER',
            sessionKey,
            anchoringFailureMode: 'queue_for_retry',
        });

        expect(providerInputs).toHaveLength(1);
        const providerContext = JSON.stringify(providerInputs[0].messages);
        expect(providerContext).toContain('[OPERATOR UPDATE]');
        expect(providerContext).toContain(objectiveChange);
        expect(await db.auditLog.count({
            where: { userId, action: 'AGENT_OPERATOR_MESSAGE_SENT', entityId: sessionId },
        })).toBe(1);
    });

    it.runIf(process.env.LENS_LIVE_LLM === '1')(
        'delivers the queued objective change through the live Anthropic API',
        async () => {
            const liveSessionKey = randomUUID();
            const liveSession = await db.agentSession.create({
                data: {
                    taskId,
                    sessionKey: liveSessionKey,
                    agentRole: 'DOER',
                    agentUserId: userId,
                    status: 'QUEUED',
                },
            });
            sessionIds.push(liveSession.id);
            const objectiveChange = 'The objective changed. Reply with exactly OBJECTIVE_UPDATED and nothing else.';
            await AgentSessionService.sendOperatorMessage(orgId, liveSession.id, userId, objectiveChange);

            const livePublisher = {
                ...publisher,
                publishTextDelta: vi.fn().mockResolvedValue(undefined),
            } as unknown as AgentEventPublisherService;
            const provider = createAgentProvider('anthropic', process.env.ANTHROPIC_API_KEY ?? '');
            const runner = new ToolCallLoopRunner({
                provider,
                executor,
                publisher: livePublisher,
                runtimeMode: 'task',
            });

            await runner.run({
                runId: randomUUID(),
                orgId,
                taskId,
                agentRole: 'DOER',
                sessionKey: liveSessionKey,
                prompt: 'Reply with exactly ORIGINAL_OBJECTIVE and nothing else.',
                systemPrompt: 'Follow the latest operator objective. Return only the requested literal response.',
                capabilities: [],
                providerConfig: {
                    providerKey: 'anthropic',
                    model: 'claude-sonnet-4-6',
                    settings: { maxTokens: 64 },
                },
            }, {
                agentUserId: userId,
                agentEmail: `${userId}@example.test`,
                agentDid: 'did:key:persistence-live-flow',
                orgId,
                taskId,
                agentRole: 'DOER',
                sessionKey: liveSessionKey,
                anchoringFailureMode: 'queue_for_retry',
            });

            const response = vi.mocked(livePublisher.publishTextDelta).mock.calls
                .map((call) => call[1])
                .join('');
            expect(response.trim()).toBe('OBJECTIVE_UPDATED');
        },
        60_000,
    );

    it.runIf(process.env.LENS_LIVE_LLM === '1')(
        'preserves a grounded tool error and exact file path through checkpoint and runner restart',
        async () => {
            const restartSessionKey = randomUUID();
            const restartSession = await db.agentSession.create({
                data: {
                    taskId,
                    sessionKey: restartSessionKey,
                    agentRole: 'DOER',
                    agentUserId: userId,
                    status: 'QUEUED',
                    workspaceRootId: 'task/persistence-live',
                },
            });
            sessionIds.push(restartSession.id);
            const checkpointPublisher = {
                ...publisher,
                publishProgress: vi.fn().mockResolvedValue(undefined),
                persistCheckpointState: vi.fn().mockResolvedValue(undefined),
            } as unknown as AgentEventPublisherService;
            const failingProvider = {
                providerKey: 'failure-seed',
                run: vi.fn(async function* () {
                    yield {
                        type: 'tool_call' as const,
                        toolCall: {
                            id: 'tool-failure-1',
                            name: 'code_run_script',
                            input: { filePath: 'Sales MIS/inspect_files.py' },
                        },
                        at: new Date().toISOString(),
                    };
                    yield {
                        type: 'done' as const,
                        response: { text: null, finishReason: 'tool_calls' },
                        at: new Date().toISOString(),
                    };
                }),
            } satisfies AgentProvider;
            const failingExecutor = {
                execute: vi.fn().mockResolvedValue({
                    ok: false,
                    safeMessage: "Script failed — exit 1\nstderr:\nModuleNotFoundError: No module named 'pandas'",
                    error: { code: 'SCRIPT_FAILED', message: 'Script failed', retryable: true },
                    metadata: {
                        diagnosticEvidence: "Traceback\nModuleNotFoundError: No module named 'pandas'",
                    },
                    stateChanged: false,
                } satisfies AgentCapabilityResult),
            } as unknown as LensCapabilityExecutorService;
            const capability = {
                name: 'code_run_script',
                description: 'Run the selected workspace script.',
                inputSchema: { type: 'object' as const, properties: {} },
                allowedRoles: ['DOER' as const],
                idempotent: true,
                mutatesTask: false,
                riskLevel: 'READ' as const,
                toolset: 'coding',
            };
            const initialProgressState = {
                schemaVersion: 1 as const,
                phase: 'EXECUTION' as const,
                claimedTask: true,
                capabilityDiscovery: 'done' as const,
                skillDiscovery: 'done' as const,
                loadedSkills: [],
                completedCapabilities: ['list_shared_files', 'discover_capabilities'],
                completedSteps: [],
                blockers: [],
                recentFailures: [],
                activeErrors: [],
                fileManifest: {
                    workspaceRootId: 'task/persistence-live',
                    folder: 'Sales MIS',
                    paths: [
                        'Sales MIS/daily_bank_sales_data_2025.xlsx',
                        'Sales MIS/daily_bank_sales_dashboard_2025.xlsx',
                    ],
                    capturedAt: new Date().toISOString(),
                },
                activeInputPaths: ['Sales MIS/daily_bank_sales_data_2025.xlsx'],
                workingMemory: null,
                continuationCount: 0,
                updatedAt: new Date().toISOString(),
            };
            const firstRunner = new ToolCallLoopRunner({
                provider: failingProvider,
                executor: failingExecutor,
                publisher: checkpointPublisher,
                runtimeMode: 'task',
                lazyToolLoading: false,
                maxToolTurns: 1,
            });
            await firstRunner.run({
                runId: randomUUID(),
                orgId,
                taskId,
                agentRole: 'DOER',
                sessionKey: restartSessionKey,
                prompt: 'Inspect the bank sales source workbook.',
                capabilities: [capability],
                providerConfig: { providerKey: 'failure-seed', model: 'failure-seed' },
                metadata: { progressState: initialProgressState },
            }, {
                agentUserId: userId,
                agentEmail: `${userId}@example.test`,
                agentDid: 'did:key:persistence-error-seed',
                orgId,
                taskId,
                agentRole: 'DOER',
                sessionKey: restartSessionKey,
                anchoringFailureMode: 'queue_for_retry',
                workspaceRootId: 'task/persistence-live',
            });

            const checkpointCall = vi.mocked(checkpointPublisher.persistCheckpointState).mock.calls.at(-1);
            expect(checkpointCall).toBeDefined();
            const checkpoint = checkpointCall![1] as unknown as {
                conversationHistory: ConversationMessage[];
                progressState: AgentLoopProgressState;
            };
            expect(checkpoint.progressState.activeErrors?.[0]?.rootCause)
                .toContain("ModuleNotFoundError: No module named 'pandas'");

            const livePublisher = {
                ...publisher,
                publishTextDelta: vi.fn().mockResolvedValue(undefined),
            } as unknown as AgentEventPublisherService;
            const liveProvider = createAgentProvider('anthropic', process.env.ANTHROPIC_API_KEY ?? '');
            const resumedRunner = new ToolCallLoopRunner({
                provider: liveProvider,
                executor,
                publisher: livePublisher,
                runtimeMode: 'task',
                lazyToolLoading: false,
                maxHistoryTokens: 700,
            });
            await resumedRunner.run({
                runId: randomUUID(),
                orgId,
                taskId,
                agentRole: 'DOER',
                sessionKey: restartSessionKey,
                prompt: 'Resume from the durable checkpoint.',
                systemPrompt: [
                    'Read the grounded runtime state and prior tool result.',
                    'If the exact source path Sales MIS/daily_bank_sales_data_2025.xlsx is present and the root cause says pandas is missing,',
                    'reply with exactly CONTEXT_GROUNDED and nothing else.',
                ].join(' '),
                capabilities: [],
                providerConfig: {
                    providerKey: 'anthropic',
                    model: 'claude-sonnet-4-6',
                    settings: { maxTokens: 64 },
                },
                messages: checkpoint.conversationHistory,
                metadata: { progressState: checkpoint.progressState },
            }, {
                agentUserId: userId,
                agentEmail: `${userId}@example.test`,
                agentDid: 'did:key:persistence-error-resume',
                orgId,
                taskId,
                agentRole: 'DOER',
                sessionKey: restartSessionKey,
                anchoringFailureMode: 'queue_for_retry',
                workspaceRootId: 'task/persistence-live',
            });

            const response = vi.mocked(livePublisher.publishTextDelta).mock.calls
                .map((call) => call[1])
                .join('');
            expect(response.trim()).toBe('CONTEXT_GROUNDED');
        },
        90_000,
    );
});
