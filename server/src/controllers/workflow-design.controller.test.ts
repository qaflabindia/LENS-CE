import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import type { AgentRunInput } from '../agents/types.js';
import { CAPABILITY_NAMES } from '../agents/constants.js';
import { SkillService } from '../services/skill.service.js';
import { agentChat, scoreAgentResponse, workflowDesignChat } from './workflow-design.controller.js';

const state = vi.hoisted(() => {
    return {
        taskFindResult: null as unknown,
        providerRunInput: null as AgentRunInput | null,
    };
});

vi.mock('../lib/prisma.js', () => {
    const prisma = {
        task: {
            findFirst: vi.fn(async () => {
                return state.taskFindResult;
            }),
            findUnique: vi.fn(async () => {
                return state.taskFindResult;
            }),
        },
        agentProviderConfig: {
            findMany: vi.fn(async () => [{
                providerKey: 'anthropic',
                model: 'claude-sonnet-4-6',
                enabled: true,
                settings: {},
                secretReference: 'TEST_KEY',
            }]),
        },
        agentSession: {
            findFirst: vi.fn(async () => null),
            updateMany: vi.fn(async () => ({ count: 0 })),
        },
        agentEvent: {
            create: vi.fn(async () => ({})),
        },
        organization: {
            findUnique: vi.fn(async () => ({ settings: {} })),
        },
        user: {
            findMany: vi.fn(async () => []),
            findUnique: vi.fn(async () => null),
        },
        teamMember: {
            findMany: vi.fn(async () => []),
        },
    };
    return { default: prisma };
});

vi.mock('../agents/workflow-assistant/workflow-assistant-prompt.js', () => ({
    WORKFLOW_ASSISTANT_SYSTEM_PROMPT: 'System prompt content',
}));

vi.mock('../agents/providers/provider.factory.js', () => ({
    createAgentProvider: vi.fn(() => ({
        run: vi.fn(async function* (input: AgentRunInput) {
            state.providerRunInput = input;
            yield { type: 'text_delta', text: 'Assistant reply', at: new Date().toISOString() };
            yield {
                type: 'done',
                response: { text: 'Assistant reply', finishReason: 'end_turn' },
                at: new Date().toISOString(),
            };
        }),
    })),
}));

vi.mock('../utils/provider-auth.js', () => ({
    defaultProviderModel: vi.fn(() => 'claude-sonnet-4-6'),
    defaultProviderAuthReference: vi.fn(() => 'TEST_KEY'),
}));

vi.mock('../services/tenant-secret-vault.service.js', () => ({
    TenantSecretVaultService: class {
        async resolveSecret() {
            return { value: 'fake-api-key' };
        }
    },
}));

const createRes = () => {
    const res: Partial<Response> = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    res.setHeader = vi.fn().mockReturnValue(res);
    res.write = vi.fn();
    res.end = vi.fn();
    res.flushHeaders = vi.fn();
    return res as Response;
};

describe('Workflow Design Controller - Dynamic Task Context Resolution', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        state.taskFindResult = null;
        state.providerRunInput = null;
    });

    it('resolves task context when taskId is explicitly provided in the request body', async () => {
        const mockTask = {
            id: '391b22e9-ad51-4e98-aefe-44cf6754f621',
            title: 'Test Target Task',
            description: 'This is a test task.',
            runs: [
                {
                    stepExecutions: [
                        {
                            status: 'PENDING',
                            sequenceStep: {
                                title: 'Step One',
                                stepMode: 'EXECUTE',
                                actorType: 'AGENT',
                                actorRole: 'DOER',
                            },
                        },
                    ],
                },
            ],
        };
        state.taskFindResult = mockTask;

        const req = {
            user: { id: 'user-1', orgId: 'org-1', email: 'test@lens.com', role: 'ADMIN' },
            body: {
                messages: [
                    {
                        role: 'user',
                        content: 'Check the task context',
                    },
                ],
                taskContext: {
                    taskId: '391b22e9-ad51-4e98-aefe-44cf6754f621',
                },
            },
        } as unknown as Request;

        const res = createRes();

        await workflowDesignChat(req, res);

        const prisma = (await import('../lib/prisma.js')).default;
        expect(prisma.task.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    id: '391b22e9-ad51-4e98-aefe-44cf6754f621',
                    orgId: 'org-1',
                },
            }),
        );
        expect(res.write).toHaveBeenCalledWith(expect.stringContaining('Assistant reply'));
        expect(res.end).toHaveBeenCalledOnce();
        expect(state.providerRunInput?.capabilities.map((capability) => capability.name)).toEqual(
            expect.arrayContaining([
                CAPABILITY_NAMES.SKILLS_LIST,
                CAPABILITY_NAMES.SKILL_VIEW,
            ]),
        );
        expect(state.providerRunInput?.capabilities.map((capability) => capability.name)).not.toContain(
            CAPABILITY_NAMES.SKILL_MANAGE,
        );
    });

    it('evaluates a response only through the explicit scoring endpoint', async () => {
        const req = {
            user: { id: 'user-1', orgId: 'org-1', email: 'test@lens.com', role: 'ADMIN' },
            body: {
                question: 'What happened?',
                answer: 'The task completed.',
                contexts: ['The task completed successfully.'],
            },
        } as unknown as Request;
        const res = createRes();

        await scoreAgentResponse(req, res);

        expect(res.json).toHaveBeenCalledWith({
            status: 'success',
            data: expect.objectContaining({
                status: 'unavailable',
                reason: 'invalid_output',
            }),
        });
        expect(res.write).not.toHaveBeenCalled();
    });

    it('rejects conflicting MECE and Caveman response modes at the Agent Chat boundary', async () => {
        const req = {
            user: { id: 'user-1', orgId: 'org-1', email: 'test@lens.com', role: 'ADMIN' },
            body: {
                messages: [{ role: 'user', content: 'Analyse this decision.' }],
                cavemanMode: true,
                meceMode: true,
            },
        } as unknown as Request;
        const res = createRes();

        await agentChat(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            error: 'MECE and Caveman modes cannot be active together.',
        });
        expect(state.providerRunInput).toBeNull();
    });

    it('fails clearly when MECE mode is requested but its system skill is unavailable', async () => {
        vi.spyOn(SkillService, 'viewSkill').mockResolvedValueOnce(null);
        const req = {
            user: { id: 'user-1', orgId: 'org-1', email: 'test@lens.com', role: 'ADMIN' },
            body: {
                messages: [{ role: 'user', content: 'Analyse this decision.' }],
                meceMode: true,
            },
        } as unknown as Request;
        const res = createRes();

        await agentChat(req, res);

        expect(SkillService.viewSkill).toHaveBeenCalledWith('mece');
        expect(res.status).toHaveBeenCalledWith(503);
        expect(res.json).toHaveBeenCalledWith({
            error: 'MECE mode is unavailable because its system skill could not be loaded.',
        });
        expect(state.providerRunInput).toBeNull();
    });
});
