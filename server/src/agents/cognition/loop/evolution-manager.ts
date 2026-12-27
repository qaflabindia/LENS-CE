import type {
    ConversationMessage,
    ConversationContentPart,
    NormalizedToolCall,
    PendingToolApproval,
    ToolResultBlock,
    AgentLoopProgressState,
} from '../../types.js';
import type { PublishContext, AgentEventPublisherService } from '../../collaboration/agent-event-publisher.service.js';
import { ToolLoopGuardrail, type GuardrailDecision } from '../../governance/tool-loop-guardrail.js';

const MAX_EVOLUTIONS = 5;

export function withGuardrailWarning(content: string, warning: string): string {
    return `${content}\n\n[GUARDRAIL WARNING] ${warning} Change approach now: a few more of the same will stop this tool.`;
}

export function buildEvolutionPrompt(
    toolName: string,
    reason: string,
    code: string,
    evolutionCount: number,
): string {
    let advice: string;
    if (code === 'GUARDRAIL_OSCILLATION') {
        advice =
            'You are cycling between tools without making progress. ' +
            'Stop completely. Re-read the original goal and design a ' +
            'fundamentally different execution plan from scratch.';
    } else if (code === 'GUARDRAIL_NO_PROGRESS') {
        advice =
            `"${toolName}" returns the same result for the same input — ` +
            'the approach is stuck. Use a different tool, different inputs, ' +
            'or decompose the problem differently.';
    } else {
        advice =
            `"${toolName}" has failed repeatedly. It may be unavailable or ` +
            'require different inputs. Achieve the same goal through a ' +
            'completely different tool or approach.';
    }
    return (
        `[STRATEGY EVOLUTION #${evolutionCount}]\n` +
        `${reason}\n\n` +
        `${advice}\n\n` +
        'Do NOT retry the same tool with the same inputs. ' +
        'State your new strategy in one sentence, then execute it.'
    );
}

export async function evolveAfterGuardrailHalt(
    publisher: AgentEventPublisherService,
    pubCtx: PublishContext,
    guardrail: ToolLoopGuardrail,
    progressState: AgentLoopProgressState,
    history: ConversationMessage[],
    toolCallsThisTurn: NormalizedToolCall[],
    toolCall: NormalizedToolCall,
    toolCallIndex: number,
    guardrailDecision: GuardrailDecision,
    callAlreadyAnswered: boolean,
    toolResultParts: ConversationContentPart[],
    evolutionCountRef: { value: number },
): Promise<{ chatFinalResponseOnly: boolean; evolutionHandledHistory: boolean }> {
    const trackingName = toolCall.name === 'call_mcp_tool' && typeof toolCall.input.tool === 'string'
        ? `call_mcp_tool:${toolCall.input.tool}`
        : toolCall.name;
    guardrail.resetCapability(toolCall.name, toolCall.input);
    progressState.repeatedFailureCounts = guardrail.getConsecutiveFailureCounts();
    if (!guardrailDecision.stop) evolutionCountRef.value++;
    await publisher.publishStatus(
        pubCtx,
        'RUNNING',
        guardrailDecision.stop
            ? `Guardrail: stopped a runaway loop on "${trackingName}".`
            : `Guardrail: evolving strategy #${evolutionCountRef.value} for "${trackingName}".`,
    );
    if (!callAlreadyAnswered) {
        toolResultParts.push({
            type: 'tool_result',
            toolCallId: toolCall.id,
            content: `ERROR: "${trackingName}" blocked — ${guardrailDecision.reason ?? 'retry threshold reached'}.`,
            isError: true,
        });
    }
    const skippedCalls = toolCallsThisTurn.slice(toolCallIndex + 1);
    for (const skippedCall of skippedCalls) {
        const reason = `Guardrail halted before this tool ran: ${guardrailDecision.reason ?? 'retry threshold reached'}.`;
        await publisher.publishToolBlocked(
            pubCtx,
            skippedCall.id,
            skippedCall.name,
            reason,
        );
        toolResultParts.push({
            type: 'tool_result',
            toolCallId: skippedCall.id,
            content: `SKIPPED: ${reason}`,
            isError: true,
        });
    }
    const evolutionHandledHistory = true;
    history.push({ role: 'user', content: toolResultParts });
    let chatFinalResponseOnly = false;
    if (guardrailDecision.stop) {
        history.push({ role: 'user', content: [{
            type: 'text',
            text:
                `[LOOP STOPPED] ${guardrailDecision.reason ?? 'The same tool calls kept repeating without progress.'} ` +
                'Nobody is supervising this run, so LENS ended tool use instead of trying more approaches. ' +
                'Stop tool usage. Summarise what you attempted, what was repeating, ' +
                'and what a person should check before the task continues.',
        }] });
        chatFinalResponseOnly = true;
    } else if (evolutionCountRef.value >= MAX_EVOLUTIONS) {
        history.push({ role: 'user', content: [{
            type: 'text',
            text:
                `[STRATEGY EXHAUSTED] You have tried ${MAX_EVOLUTIONS} different approaches without success. ` +
                'Stop tool usage. Summarise what you attempted, why each approach failed, ' +
                'and what the user should try manually.',
        }] });
        chatFinalResponseOnly = true;
    } else {
        history.push({ role: 'user', content: [{
            type: 'text',
            text: buildEvolutionPrompt(
                trackingName,
                guardrailDecision.reason ?? 'Retry threshold reached.',
                guardrailDecision.code ?? '',
                evolutionCountRef.value,
            ),
        }] });
    }
    return { chatFinalResponseOnly, evolutionHandledHistory };
}

export async function waitForApproval(
    publisher: AgentEventPublisherService,
    history: ConversationMessage[],
    call: NormalizedToolCall,
    completedParts: ConversationContentPart[],
    progressState: AgentLoopProgressState,
    pubCtx: PublishContext,
): Promise<PendingToolApproval> {
    const pausedTurn = history.at(-1)?.role === 'assistant' ? history.pop() : undefined;
    const content = pausedTurn?.content ?? [];
    const waitingIndex = content.findIndex((part) => part.type === 'tool_use' && part.toolCallId === call.id);
    const assistantContent: ConversationContentPart[] = waitingIndex >= 0
        ? content.slice(0, waitingIndex + 1)
        : [{ type: 'tool_use', toolCallId: call.id, name: call.name, input: call.input }];
    const approval: PendingToolApproval = {
        toolCallId: call.id,
        capabilityName: call.name,
        input: call.input,
        message: assistantContent
            .flatMap((part) => (part.type === 'text' ? [part.text] : []))
            .join('\n')
            .trim(),
        assistantContent,
        completedResults: completedParts.filter((part): part is ToolResultBlock => part.type === 'tool_result'),
        requestedAt: new Date().toISOString(),
    };
    progressState.pendingApproval = approval;
    await publisher.publishApprovalRequired(pubCtx, approval);
    await publisher.publishStatus(
        pubCtx,
        'BLOCKED',
        `Waiting for approval to run ${call.name}.`,
        'HUMAN_CHECKPOINT',
    );
    return approval;
}

export function isPermanentProviderError(message: string): boolean {
    const lower = message.toLowerCase();
    return (
        lower.includes('401') ||
        lower.includes('403') ||
        lower.includes('authentication_error') ||
        lower.includes('invalid x-api-key') ||
        lower.includes('invalid api key') ||
        lower.includes('invalid_api_key') ||
        lower.includes('permission_denied') ||
        lower.includes('access denied') ||
        lower.includes('unauthorized')
    );
}

export function describeProviderError(rawMessage: string): string {
    try {
        const parsed = JSON.parse(rawMessage) as { error?: { message?: string; type?: string } };
        const nested = parsed?.error?.message;
        if (typeof nested === 'string' && nested.trim().length > 0) {
            return parsed.error?.type ? `${nested} (${parsed.error.type})` : nested;
        }
    } catch {
        // Not JSON — use raw message as-is
    }
    return rawMessage;
}
