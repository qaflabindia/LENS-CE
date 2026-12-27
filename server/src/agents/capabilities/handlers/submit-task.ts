import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { fail, ok } from '../helpers.js';
import { anchorToolInvocation } from '../helpers.js';
import { TaskService } from '../../../services/task.service.js';
import { AgentSignatureService } from '../../../services/agent-signature.service.js';
import { RuntimeFilePolicyService } from '../../governance/runtime-file-policy.service.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.SUBMIT_TASK,
        description:
            'Submit the fully completed task for reviewer sign-off (or mark it COMPLETED directly if no reviewer). ' +
            'Call this ONLY after every workflow step is done. ' +
            'For multi-step tasks, call complete_step after each individual step finishes; ' +
            'call submit_task once at the very end when all steps are complete.',
        inputSchema: {
            type: 'object',
            properties: {
                actualHours: { type: 'number', description: 'Actual hours spent by the agent lane.' },
                actualQty: { type: 'number', description: 'Completed quantity for the task.' },
                narration: { type: 'string', description: 'Concise execution narration and evidence summary.' },
                output: { type: 'string', description: 'Optional structured or textual output produced by the agent.' },
                errorType: {
                    type: 'string',
                    enum: ['SELF_CORRECTION', 'CLIENT_REPORTED'],
                    description: 'Optional error classification when completed quantity differs from the standard quantity.',
                },
            },
            required: ['actualHours', 'actualQty'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER'],
        idempotent: false,
        mutatesTask: true,
        riskLevel: 'WRITE',
        toolset: 'lifecycle',
    },
    async (call, ctx) => {
        const input = call.input as {
            actualHours: number;
            actualQty: number;
            narration?: string;
            output?: string;
            errorType?: 'SELF_CORRECTION' | 'CLIENT_REPORTED';
        };
        const agent = {
            userId: ctx.agentUserId,
            orgId: call.orgId,
            taskId: call.taskId,
            role: 'DOER' as const,
            email: ctx.agentEmail,
            sessionKey: ctx.sessionKey,
        };
        const evidenceText = [input.narration, input.output]
            .filter((value): value is string => typeof value === 'string')
            .join('\n')
            .trim();
        if (evidenceText.length < 30) {
            return fail(
                'Submission requires at least one artifact reference in narration or output.',
                'INSUFFICIENT_SUBMISSION_EVIDENCE',
                false,
            );
        }
        const policyBlock = await RuntimeFilePolicyService.assertSubmissionAllowed(call);
        if (policyBlock) {
            return fail(policyBlock, 'PROTECTED_INPUT_INTEGRITY_FAILED', false);
        }
        const toolInvocationHash = await anchorToolInvocation(call, ctx);
        const credential = await AgentSignatureService.signAction(ctx.agentDid, call.name, input);
        const task = await TaskService.agentSubmit(agent, call.taskId, {
            actualHours: input.actualHours,
            actualQty: input.actualQty,
            narration: input.narration,
            output: input.output,
            errorType: input.errorType,
        });
        await TaskService.logAgentEvent(agent, call.taskId, 'AGENT_SIGNED_SUBMISSION', {
            action: call.name,
            credential,
            toolInvocationHash,
        });
        return ok({ taskId: task.id, status: task.status }, true, credential);
    },
);
