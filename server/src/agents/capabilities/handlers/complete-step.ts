import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { TaskService } from '../../../services/task.service.js';
import { RuntimeFilePolicyService } from '../../governance/runtime-file-policy.service.js';
import {
    StepAcceptanceService,
    type StepAcceptanceEvidenceInput,
} from '../../governance/step-acceptance.service.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.COMPLETE_STEP,
        description:
            'Mark the current active workflow step as COMPLETED and advance the cursor to the next step. ' +
            'Call this after finishing the work for each individual step in a multi-step task. ' +
            'Returns the next pending step (if any) so you can assess what to do next.',
        inputSchema: {
            type: 'object',
            properties: {
                outputSummary: {
                    type: 'string',
                    description: 'Brief summary of what was done and what output was produced for this step.',
                },
                acceptanceEvidence: {
                    type: 'array',
                    minItems: 1,
                    description:
                        'Evidence for every acceptance criterion of the active step. ' +
                        'Use workspace-relative output artifact paths and/or successful tool call IDs from this step.',
                    items: {
                        type: 'object',
                        properties: {
                            criterionId: {
                                type: 'string',
                                description: 'Criterion ID shown in the task context or a prior incomplete-evidence response.',
                            },
                            artifactPath: {
                                type: 'string',
                                description: 'Workspace-relative non-empty output artifact produced during the active step.',
                            },
                            toolCallId: {
                                type: 'string',
                                description: 'Successful execution or validation tool call completed during the active step.',
                            },
                        },
                        required: ['criterionId'],
                        additionalProperties: false,
                    },
                },
                confirmedSequenceUpdatedAt: {
                    type: 'string',
                    description:
                        'Set this to the sequenceUpdatedAt value returned by a prior requiresUserConfirmation response, ' +
                        'only after the user explicitly confirms that the agent should continue with the changed workflow.',
                },
            },
            required: ['outputSummary', 'acceptanceEvidence'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER'],
        idempotent: false,
        mutatesTask: true,
        riskLevel: 'WRITE',
        toolset: 'lifecycle',
    },
    async (call, ctx) => {
        const { outputSummary, acceptanceEvidence, confirmedSequenceUpdatedAt } = call.input as {
            outputSummary: string;
            acceptanceEvidence: StepAcceptanceEvidenceInput[];
            confirmedSequenceUpdatedAt?: string;
        };

        if (!outputSummary?.trim()) {
            return fail('outputSummary is required — describe what this step produced.', 'VALIDATION_ERROR', false);
        }

        const policyBlock = await RuntimeFilePolicyService.assertCompletionAllowed(call);
        if (policyBlock) {
            return fail(policyBlock, 'PROTECTED_INPUT_INTEGRITY_FAILED', false);
        }

        const agent = {
            userId: ctx.agentUserId,
            orgId: call.orgId,
            taskId: call.taskId,
            role: 'DOER' as const,
            email: ctx.agentEmail,
            sessionKey: ctx.sessionKey,
        };

        // Resolve current active step before any mutation.
        const before = await TaskService.resolveActiveRunStepPublic(call.orgId, call.taskId, 'DOER');
        if (!before.stepExecution) {
            return fail(
                'No active step found for this task. Either all steps are already complete or the task has not been started.',
                'NO_ACTIVE_STEP',
                false,
            );
        }

        const currentStepTitle = before.stepExecution.sequenceStep?.title ?? `Step ${before.stepExecution.id.slice(-6)}`;

        // Safety gate: if the saved sequence changed after the run started, do not
        // mutate. Return the current state and require user confirmation first.
        const sequenceDrift = await TaskService.getSequenceDriftInfo(call.orgId, call.taskId);
        const hasValidSequenceConfirmation = Boolean(
            sequenceDrift.sequenceUpdatedAt &&
            confirmedSequenceUpdatedAt === sequenceDrift.sequenceUpdatedAt,
        );
        if (sequenceDrift.drifted && !hasValidSequenceConfirmation) {
            return ok({
                completedStep: null,
                currentStep: {
                    title: currentStepTitle,
                    status: before.stepExecution.status,
                    actorType: before.stepExecution.sequenceStep?.actorType ?? 'AGENT',
                },
                nextStep: null,
                allStepsComplete: false,
                resumeInstruction:
                    'The workflow sequence was modified after this run started. ' +
                    'Summarise the changes to the user and ask for confirmation before continuing. ' +
                    'If the user confirms, call complete_step again with confirmedSequenceUpdatedAt set to sequenceUpdatedAt.',
                requiresUserConfirmation: true,
                sequenceUpdatedAt: sequenceDrift.sequenceUpdatedAt,
                runStartedAt: sequenceDrift.runStartedAt,
            }, false);
        }

        const acceptance = await StepAcceptanceService.verify(
            call,
            before.stepExecution,
            Array.isArray(acceptanceEvidence) ? acceptanceEvidence : [],
        );
        if (!acceptance.ok) {
            return fail(acceptance.message, 'STEP_ACCEPTANCE_FAILED', false);
        }

        await TaskService.agentCompleteStep(agent, call.taskId, {
            stepExecutionId: before.stepExecution.id,
            outputSummary: outputSummary.trim(),
            evidence: acceptance.evidence,
        });

        const after = await TaskService.resolveActiveRunStepPublic(call.orgId, call.taskId, 'DOER');
        const nextStep = after.stepExecution;

        return ok({
            completedStep: currentStepTitle,
            currentStep: null,
            nextStep: nextStep
                ? {
                    title: nextStep.sequenceStep?.title ?? 'Next step',
                    status: nextStep.status,
                    actorType: nextStep.sequenceStep?.actorType ?? 'AGENT',
                  }
                : null,
            allStepsComplete: !nextStep,
            resumeInstruction: 'Read the full task context (saved sequence + run state) to decide whether to continue, ask, or pause.',
            requiresUserConfirmation: false,
            acceptanceEvidence: acceptance.evidence,
        }, true);
    },
);
