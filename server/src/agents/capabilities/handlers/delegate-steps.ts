import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { fail } from '../helpers.js';
import { getOrchestrator } from '../../../services/orchestrator-registry.js';
import prisma from '../../../lib/prisma.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.DELEGATE_STEPS,
        description:
            'Delegate the current task\'s workflow steps to parallel sub-agent sessions. ' +
            'Each entry in `steps` spawns an independent agent bound to that TaskRunStepExecution. ' +
            'The current session will suspend (BLOCKED) until all step agents reach a terminal state, ' +
            'then automatically resume with a summary of their outcomes. ' +
            'Use only when the task has pre-created TaskRunStepExecution records that need agent execution.',
        inputSchema: {
            type: 'object',
            properties: {
                runId: { type: 'string', description: 'The TaskRun ID that owns the step executions.' },
                steps: {
                    type: 'array',
                    description: 'List of step agents to spawn in parallel.',
                    items: {
                        type: 'object',
                        properties: {
                            stepExecutionId: { type: 'string', description: 'The TaskRunStepExecution ID to bind this agent session to.' },
                            role: { type: 'string', enum: ['DOER', 'REVIEWER'], description: 'The agent role for this step.' },
                            prompt: { type: 'string', description: 'Optional override prompt for this step agent.' },
                        },
                        required: ['stepExecutionId', 'role'],
                        additionalProperties: false,
                    },
                },
            },
            required: ['runId', 'steps'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'delegation',
    },
    async (call, ctx) => {
        const input = call.input as {
            runId: string;
            steps: Array<{ stepExecutionId: string; role: 'DOER' | 'REVIEWER'; prompt?: string }>;
        };

        if (!input.steps?.length) {
            return fail('delegate_steps requires at least one step entry.', 'INVALID_INPUT', false);
        }

        const orchestrator = getOrchestrator();
        if (!orchestrator) {
            return fail('Orchestrator not available.', 'SERVICE_UNAVAILABLE', true);
        }

        const [parentSession, agentUser] = await Promise.all([
            prisma.agentSession.findUnique({
                where: { sessionKey: ctx.sessionKey },
                select: { id: true },
            }),
            prisma.user.findUnique({
                where: { id: ctx.agentUserId },
                select: { did: true },
            }),
        ]);

        if (!parentSession) {
            return fail('Cannot resolve parent session for step delegation.', 'PRECONDITION_FAILED', false);
        }

        await orchestrator.spawnStepAgents(
            call.taskId,
            input.steps.map((s) => ({
                role: s.role,
                stepExecutionId: s.stepExecutionId,
                prompt: s.prompt,
            })),
            parentSession.id,
            agentUser?.did ?? 'did:lens:unknown',
        );

        return {
            ok: true,
            output: { delegated: input.steps.length, runId: input.runId, status: 'WAITING' },
            stateChanged: false,
            suspendPendingSteps: { runId: input.runId },
        };
    },
);
