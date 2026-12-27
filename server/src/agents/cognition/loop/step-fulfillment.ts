import type {
    AgentRunInput,
    AgentLoopProgressState,
    ConversationMessage,
    StepFulfillmentCapsule,
    ConversationContentPart,
} from '../../types.js';
import type { AgentCapabilityResult } from '../../capabilities/capability.types.js';
import type { AgentProvider } from '../agent-provider.js';
import { redactAgentValue } from '../error-grounding.js';
import { parseStepFulfillmentCapsule } from './ccr-compression.js';

export async function strategizeStepFulfillment(
    provider: AgentProvider,
    input: AgentRunInput,
    progressState: AgentLoopProgressState,
    result: AgentCapabilityResult,
    history: ConversationMessage[],
    turnIndex: number,
    cursorLabel?: string,
): Promise<StepFulfillmentCapsule> {
    const createdAt = new Date().toISOString();
    const completedStep = cursorLabel
        ?? (typeof result.output?.completedStep === 'string'
            ? result.output.completedStep
            : progressState.completedSteps.at(-1) ?? 'Workflow step');
    const recentEvidence = history.slice(-16).flatMap((message) =>
        message.content.flatMap((part: ConversationContentPart) => (
            part.type === 'tool_result'
                ? [{
                    toolCallId: part.toolCallId,
                    isError: Boolean(part.isError),
                    content: part.content.slice(0, 1_500),
                }]
                : []
        )),
    ).slice(-10);
    const prompt = [
        'Create the durable fulfilment capsule and user update for a successfully fulfilled LENS execution cursor.',
        'Summarise facts only. Do not claim evidence that is absent.',
        '',
        `Workflow objective: ${progressState.workflowObjective ?? input.prompt}`,
        `Completed step: ${completedStep}`,
        `complete_step result: ${JSON.stringify(redactAgentValue(result.output ?? {}))}`,
        `Recent capabilities: ${JSON.stringify(progressState.completedCapabilities)}`,
        `Recent artifacts: ${JSON.stringify(progressState.recentOutputPaths ?? [])}`,
        `Recent failures and struggles: ${JSON.stringify(progressState.recentFailures)}`,
        `Active unresolved errors: ${JSON.stringify(progressState.activeErrors ?? [])}`,
        `Prior fulfilment capsules: ${JSON.stringify((progressState.fulfillmentCapsules ?? []).slice(-3))}`,
        `Recent tool evidence: ${JSON.stringify(recentEvidence)}`,
        `Remaining workflow steps: ${JSON.stringify(progressState.remainingWorkflowSteps ?? [])}`,
        `Next workflow step: ${progressState.activeWorkflowStep ?? '(none)'}`,
        '',
        'Assess contextReach as exactly one of:',
        '- NOT_REACHED: required context or evidence never reached the reasoning window.',
        '- PARTIAL: relevant context reached the window but required facts or evidence are missing.',
        '- REACHED_WITH_IRRELEVANCE: required context is present but mixed with substantial irrelevant material.',
        '- REACHED_RELEVANT: required context is complete, relevant, and sufficient.',
        '',
        'The other fields (actionsSummary, toolResultsSummary, struggle, resolution, evidenceSummary, ' +
        'contextNotes) are durable internal records — keep those precise and complete.',
        '',
        'userMessage is different: it is the only field a person actually reads. Write it the way a sharp, ' +
        'plain-spoken colleague would report back after finishing a piece of work — plain sentences, not a ' +
        'report. No headers, no bold field labels, no numbered list of sections, no raw JSON or tool output ' +
        'pasted in, and never the words "context reach", "capsule", "fulfilment cursor", or similar internal terms.',
        'Cover, in your own words: what you just finished, anything that went sideways and how it got handled ' +
        '(skip this entirely if nothing did), and what happens next. One short paragraph is usually enough; ' +
        'two at most.',
        '',
        'Return JSON only:',
        JSON.stringify({
            step: 'string',
            objective: 'string',
            status: 'COMPLETED',
            actionsSummary: 'string',
            toolResultsSummary: 'string',
            struggle: 'string',
            resolution: 'string',
            evidenceSummary: 'string',
            remainingWork: 'string',
            nextStep: 'string or null',
            contextReach: 'REACHED_RELEVANT',
            contextNotes: 'string',
            userMessage: 'Markdown string',
        }),
    ].join('\n').slice(0, 18_000);

    let streamedText = '';
    let doneText = '';
    try {
        for await (const event of provider.run({
            ...input,
            runId: `${input.runId}:fulfillment:${turnIndex}`,
            prompt,
            systemPrompt: [
                'You are the LENS fulfilment strategist.',
                'You create accurate step-boundary summaries for users and durable context compaction.',
                'You do not call tools and return only JSON.',
            ].join('\n'),
            capabilities: [],
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
            maxToolTurns: 0,
            metadata: undefined,
        })) {
            if (event.type === 'text_delta') streamedText += event.text;
            if (event.type === 'done') doneText = event.response?.text ?? '';
        }
    } catch {
        streamedText = '';
        doneText = '';
    }

    return parseStepFulfillmentCapsule(streamedText.trim() || doneText.trim(), createdAt) ?? {
        step: completedStep,
        objective: progressState.workflowObjective ?? input.prompt,
        status: 'COMPLETED',
        actionsSummary: `Completed ${completedStep}.`,
        toolResultsSummary: JSON.stringify(redactAgentValue(result.output ?? {})).slice(0, 2_000),
        struggle: progressState.recentFailures.at(-1)?.rootCause
            ?? progressState.recentFailures.at(-1)?.message
            ?? 'No material struggle was recorded.',
        resolution: 'The step completion capability confirmed the accepted deliverable.',
        evidenceSummary: JSON.stringify(progressState.recentOutputPaths ?? []).slice(0, 2_000),
        remainingWork: (progressState.remainingWorkflowSteps ?? []).join(', ') || 'No remaining DOER step recorded.',
        nextStep: progressState.activeWorkflowStep ?? null,
        contextReach: recentEvidence.length > 0 ? 'REACHED_RELEVANT' : 'PARTIAL',
        contextNotes: recentEvidence.length > 0
            ? 'Recent tool evidence reached the fulfilment cursor.'
            : 'Only the completion result reached the fulfilment cursor; earlier tool evidence was unavailable.',
        userMessage: (progressState.remainingWorkflowSteps ?? []).length > 0
            ? `Finished ${completedStep}. Next up: ${(progressState.remainingWorkflowSteps ?? []).join(', ')}.`
            : `Finished ${completedStep}. That was the last step.`,
        createdAt,
    };
}
