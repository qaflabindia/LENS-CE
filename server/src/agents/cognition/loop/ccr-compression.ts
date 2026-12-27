import { createHash } from 'node:crypto';
import type {
    ConversationContentPart,
    NormalizedToolCall,
    StepFulfillmentCapsule,
} from '../../types.js';
import type { AgentCapability, AgentCapabilityResult } from '../../capabilities/capability.types.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { ccrPut } from '../../context/ccr-store.js';
import { formatAgentErrorForLlm, redactAgentValue } from '../error-grounding.js';
import { asUntrustedContent } from './tool-loop-budget.js';
import { withGuardrailWarning } from './evolution-manager.js';
import type { AgentEventPublisherService, PublishContext } from '../../collaboration/agent-event-publisher.service.js';

export function ccrHash(content: string): string {
    return createHash('sha256').update(content).digest('hex').slice(0, 24);
}

export function ccrPreview(content: string, maxChars: number, hash: string): string {
    const marker = `<<ccr:${hash}>>`;
    const footer = [
        '',
        `[output compressed: original ${content.length} chars. Retrieve full output with retrieve_output(ref="${hash}") or search it with retrieve_output(ref="${hash}", query="..."). Marker: ${marker}]`,
    ].join('\n');
    const omittedLine = '\n[... output stored in CCR ...]\n';
    const bodyBudget = Math.max(0, maxChars - footer.length - omittedLine.length);
    const head = Math.floor(bodyBudget * 0.65);
    const tail = Math.max(0, bodyBudget - head);
    const tailText = tail > 0 ? content.slice(-tail) : '';
    const preview = `${content.slice(0, head)}${omittedLine}${tailText}${footer}`;
    return preview.length <= maxChars ? preview : preview.slice(0, maxChars);
}

export function extractJsonObject(text: string): Record<string, unknown> | null {
    const trimmed = text.trim();
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
        const parsed: unknown = JSON.parse(trimmed.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
    } catch {
        return null;
    }
}

export function parseStepFulfillmentCapsule(
    text: string,
    createdAt: string,
): StepFulfillmentCapsule | null {
    const parsed = extractJsonObject(text);
    if (!parsed || typeof parsed.step !== 'string' || typeof parsed.userMessage !== 'string') return null;
    const stringField = (name: string): string => (
        typeof parsed[name] === 'string' ? String(parsed[name]).slice(0, 2_000) : ''
    );
    const status = ['COMPLETED', 'PARTIAL', 'FAILED', 'BLOCKED'].includes(String(parsed.status))
        ? (String(parsed.status) as StepFulfillmentCapsule['status'])
        : 'PARTIAL';
    const contextReach = [
        'NOT_REACHED',
        'PARTIAL',
        'REACHED_WITH_IRRELEVANCE',
        'REACHED_RELEVANT',
    ].includes(String(parsed.contextReach))
        ? (String(parsed.contextReach) as StepFulfillmentCapsule['contextReach'])
        : 'PARTIAL';
    return {
        step: stringField('step'),
        objective: stringField('objective'),
        status,
        actionsSummary: stringField('actionsSummary'),
        toolResultsSummary: stringField('toolResultsSummary'),
        struggle: stringField('struggle'),
        resolution: stringField('resolution'),
        evidenceSummary: stringField('evidenceSummary'),
        remainingWork: stringField('remainingWork'),
        nextStep: typeof parsed.nextStep === 'string' ? stringField('nextStep') : null,
        contextReach,
        contextNotes: stringField('contextNotes'),
        userMessage: String(parsed.userMessage).slice(0, 8_000),
        createdAt,
    };
}

export async function formatToolResultPart(
    toolCall: NormalizedToolCall,
    result: AgentCapabilityResult,
    capability: AgentCapability | undefined,
    maxToolResultChars: number,
    orgId: string,
    publisher: AgentEventPublisherService,
    pubCtx: PublishContext,
    guardrailWarning?: string,
): Promise<ConversationContentPart> {
    let resultContent = result.ok
        ? JSON.stringify(result.output ?? { ok: true })
        : result.diagnostic
            ? `${formatAgentErrorForLlm(result.diagnostic)}${
                result.capabilityUnavailable
                    ? `\nSetup: ${JSON.stringify(redactAgentValue(result.capabilityUnavailable))}`
                    : ''
            }`
            : `ERROR\nCode: ${result.error?.code ?? 'EXECUTION_ERROR'}\nCause: ${
                result.safeMessage ?? result.error?.message ?? 'Capability execution failed.'
            }`;

    let ccrMetadata: Pick<Extract<ConversationContentPart, { type: 'tool_result' }>, 'ccrRef' | 'originalChars' | 'previewChars'> = {};
    if (toolCall.name !== CAPABILITY_NAMES.RETRIEVE_OUTPUT && resultContent.length > maxToolResultChars) {
        const originalChars = resultContent.length;
        const hash = ccrHash(resultContent);
        const preview = ccrPreview(resultContent, maxToolResultChars, hash);
        const stored = await ccrPut(orgId, hash, {
            content: resultContent,
            tokens: Math.ceil(resultContent.length / 3),
            sourceTool: toolCall.name,
            toolCallId: toolCall.id,
            createdAt: new Date().toISOString(),
            originalChars: resultContent.length,
            previewChars: preview.length,
        });
        const truncatedMarker = '\n[output truncated]';
        if (stored) {
            resultContent = preview;
            ccrMetadata = {
                ccrRef: hash,
                originalChars,
                previewChars: preview.length,
            };
        } else {
            const keptChars = Math.max(0, maxToolResultChars - truncatedMarker.length);
            resultContent = resultContent.slice(0, keptChars) + truncatedMarker;
            await publisher.publishContextTruncated(pubCtx, {
                toolName: toolCall.name,
                originalChars,
                keptChars: resultContent.length,
                reason: 'ccr_unavailable',
            }).catch(() => {});
        }
    }

    if (result.ok && (capability?.observedContent || capability?.mcp)) {
        resultContent = asUntrustedContent(toolCall.name, resultContent);
    }

    return {
        type: 'tool_result',
        toolCallId: toolCall.id,
        content: guardrailWarning ? withGuardrailWarning(resultContent, guardrailWarning) : resultContent,
        isError: !result.ok,
        ...ccrMetadata,
    };
}
