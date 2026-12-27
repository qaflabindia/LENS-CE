import { CAPABILITY_NAMES } from '../../constants.js';
import { RuntimeFilePolicyService, type PolicyEvidenceKind } from '../../governance/runtime-file-policy.service.js';
import { registerCapability } from '../capability.registry.js';
import { fail, ok } from '../helpers.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.RECORD_POLICY_EVIDENCE,
        description: 'Record verified runtime-policy evidence from a completed tool call or a separate output artifact. Use before final task submission when the effective policy requires it.',
        inputSchema: {
            type: 'object',
            properties: {
                kind: {
                    type: 'string',
                    enum: ['TEMPLATE_ROUND_TRIP', 'VALIDATOR_EXIT_ZERO', 'SEPARATE_VALIDATED_OUTPUT', 'VISUAL_EVIDENCE'],
                    description: 'The policy acceptance condition being evidenced.',
                },
                toolCallId: {
                    type: 'string',
                    description: 'The literal id of an already-completed tool call in this conversation — the ' +
                        'exact id field from that call\'s tool_use block (for example "toolu_01Ab2C3dE4...") — ' +
                        'not the tool\'s name. Required for round-trip, validator, and visual evidence.',
                },
                outputPath: {
                    type: 'string',
                    description: 'Workspace-relative validated output path. Required for separate-output evidence.',
                },
            },
            required: ['kind'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'evidence',
        maxOutputChars: 1200,
    },
    async (call) => {
        const input = call.input as {
            kind: PolicyEvidenceKind;
            toolCallId?: string;
            outputPath?: string;
        };
        const result = await RuntimeFilePolicyService.recordEvidence(call, input.kind, input);
        return result.ok
            ? ok({ kind: input.kind, evidence: result.evidence })
            : fail(result.message ?? 'Runtime policy evidence could not be verified.', 'POLICY_EVIDENCE_REJECTED', false);
    },
);
