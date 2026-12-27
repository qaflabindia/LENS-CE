import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { fail, ok } from '../helpers.js';
import { GrcControlTestService, GrcTesterConflictError } from '../../../risk/grc-control-test.service.js';
import { isRiskModuleEnabled } from '../../../risk/risk-flag.js';

// The internal-audit persona's tool (P4): an agent equipped with the
// grc-internal-audit skill records TOD/TOE results here. Always
// human-checkpointed — an INEFFECTIVE result flips the control to FAILING,
// cascading into coverage and every linked risk's residual score, the same
// blast radius as grc_close_finding / grc_accept_risk.
registerCapability(
    {
        name: CAPABILITY_NAMES.GRC_RECORD_CONTROL_TEST,
        description: 'Record an independent test of design (TOD) or test of operating effectiveness (TOE) for a GRC control. An ineffective result fails the control immediately. The tester must not be the control owner.',
        inputSchema: {
            type: 'object',
            properties: {
                controlId:    { type: 'string', description: 'ID of the control being tested.' },
                testType:     { type: 'string', enum: ['DESIGN', 'OPERATING'], description: 'DESIGN = test of design; OPERATING = test of operating effectiveness.' },
                result:       { type: 'string', enum: ['EFFECTIVE', 'INEFFECTIVE'] },
                periodStart:  { type: 'string', description: 'ISO date the tested period begins.' },
                periodEnd:    { type: 'string', description: 'ISO date the tested period ends.' },
                rationale:    { type: 'string', description: 'Sample basis and what was observed.' },
                samplingNote: { type: 'string', description: 'Optional — sample size/method detail.' },
            },
            required: ['controlId', 'testType', 'result', 'periodStart', 'periodEnd', 'rationale'],
            additionalProperties: false,
        },
        allowedRoles: ['REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'ADMIN',
        requiresHumanCheckpoint: true,
        toolset: 'evidence',
        maxOutputChars: 512,
    },
    async (call, ctx) => {
        if (!(await isRiskModuleEnabled(call.orgId))) {
            return fail('The risk module is not enabled for this organization.', 'RISK_MODULE_DISABLED');
        }
        const input = call.input as {
            controlId: string;
            testType: 'DESIGN' | 'OPERATING';
            result: 'EFFECTIVE' | 'INEFFECTIVE';
            periodStart: string;
            periodEnd: string;
            rationale: string;
            samplingNote?: string;
        };
        try {
            const test = await new GrcControlTestService().record({
                orgId:        call.orgId,
                controlId:    input.controlId,
                testType:     input.testType,
                result:       input.result,
                periodStart:  new Date(input.periodStart),
                periodEnd:    new Date(input.periodEnd),
                testerId:     ctx.agentUserId,
                rationale:    input.rationale,
                samplingNote: input.samplingNote,
            });
            if (!test) {
                return fail(`No control ${input.controlId} exists in this organization.`, 'CONTROL_NOT_FOUND');
            }
            return ok({ testId: test.id, result: test.result, dltTxId: test.dltTxId }, true);
        } catch (err) {
            if (err instanceof GrcTesterConflictError) {
                return fail(err.message, 'TESTER_CONFLICT');
            }
            if (err instanceof RangeError) {
                return fail(err.message, 'INVALID_PERIOD');
            }
            throw err;
        }
    },
);
