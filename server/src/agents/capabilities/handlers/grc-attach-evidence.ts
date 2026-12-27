import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { fail, ok } from '../helpers.js';
import { GrcEvidenceService } from '../../../risk/grc-evidence.service.js';
import { isRiskModuleEnabled } from '../../../risk/risk-flag.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.GRC_ATTACH_EVIDENCE,
        description: 'Attach a compliance evidence artifact to a GRC control. The artifact hash is anchored on the agentic ledger as provenance and the control status recomputes on attachment.',
        inputSchema: {
            type: 'object',
            properties: {
                controlId:           { type: 'string', description: 'ID of the GRC control the evidence supports.' },
                name:                { type: 'string', description: 'Short human-readable name of the evidence artifact.' },
                uri:                 { type: 'string', description: 'Optional link to the artifact (ticket, export, report).' },
                artifactHash:        { type: 'string', description: 'Optional SHA-256 of the artifact for tamper-evidence; anchored on the ledger.' },
                refreshIntervalDays: { type: 'integer', description: 'Days until this evidence must be refreshed.', minimum: 1 },
            },
            required: ['controlId', 'name', 'refreshIntervalDays'],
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
        if (!(await isRiskModuleEnabled(call.orgId))) {
            return fail('The risk module is not enabled for this organization.', 'RISK_MODULE_DISABLED');
        }
        const input = call.input as {
            controlId:           string;
            name:                string;
            uri?:                string;
            artifactHash?:       string;
            refreshIntervalDays: number;
        };
        const evidence = await new GrcEvidenceService().attach({
            orgId:               call.orgId,
            controlId:           input.controlId,
            name:                input.name,
            source:              'AGENT',
            uri:                 input.uri,
            artifactHash:        input.artifactHash,
            refreshIntervalDays: input.refreshIntervalDays,
            ownerId:             ctx.agentUserId,
            actorId:             ctx.agentDid,
            actor:               'AI_AGENT',
            taskId:              call.taskId,
        });
        if (!evidence) {
            return fail(`No control ${input.controlId} exists in this organization.`, 'CONTROL_NOT_FOUND');
        }
        return ok({
            evidenceId: evidence.id,
            state:      evidence.state,
            dltTxId:    evidence.dltTxId,
        }, true);
    },
);
