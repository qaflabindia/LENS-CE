import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { TaskService } from '../../../services/task.service.js';
import { AgentSignatureService } from '../../../services/agent-signature.service.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.SUBMIT_VISUAL_EVIDENCE,
        description: 'Attach a visual evidence artifact (screenshot, diagram, image) to the task timeline with a signed hash.',
        inputSchema: {
            type: 'object',
            properties: {
                imageUrl: { type: 'string', description: 'URL or data URI of the visual evidence.' },
                description: { type: 'string', description: 'Human-readable description of what the evidence shows.' },
                hash: { type: 'string', description: 'Optional SHA-256 hash of the image for integrity verification.' },
            },
            required: ['imageUrl', 'description'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'evidence',
        maxOutputChars: 512,
    },
    async (call, ctx) => {
        const input = call.input as { imageUrl: string; description: string; hash?: string };
        const agent = {
            userId: ctx.agentUserId,
            orgId: call.orgId,
            taskId: call.taskId,
            role: call.agentRole as 'DOER' | 'REVIEWER',
            email: ctx.agentEmail,
            sessionKey: ctx.sessionKey,
        };
        const credential = await AgentSignatureService.signAction(ctx.agentDid, call.name, input);
        await TaskService.logAgentEvent(agent, call.taskId, 'VISUAL_EVIDENCE_SUBMITTED', {
            imageUrl: input.imageUrl,
            description: input.description,
            hash: input.hash,
            credential,
        });
        return ok({ imageUrl: input.imageUrl, verified: true }, false, credential);
    },
);
