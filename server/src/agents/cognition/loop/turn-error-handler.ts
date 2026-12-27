import type { NormalizedToolCall, AgentRunInput } from '../../types.js';
import type { AgentCapability, AgentCapabilityResult } from '../../capabilities/capability.types.js';
import { requiresActionReconciliation } from '../agent-action-journal.service.js';
import { ccrPut } from '../../context/ccr-store.js';
import {
    groundAgentErrorResult,
    redactAgentValue,
    refineAgentDiagnosticWithReasoner,
} from '../error-grounding.js';
import type { AgentProvider } from '../agent-provider.js';
import { ccrHash } from './ccr-compression.js';

export async function handleToolExecutionFailure(
    result: AgentCapabilityResult,
    toolCall: NormalizedToolCall,
    turnIndex: number,
    capabilityFailureAttempts: Map<string, number>,
    failureKey: string,
    capability: AgentCapability | undefined,
    provider: AgentProvider,
    input: AgentRunInput,
): Promise<AgentCapabilityResult> {
    const attempt = (capabilityFailureAttempts.get(failureKey) ?? 0) + 1;
    capabilityFailureAttempts.set(failureKey, attempt);
    const externalStateUnknown = Boolean(
        capability
        && requiresActionReconciliation(capability)
        && ['EXECUTION_ERROR', 'CAPABILITY_TIMEOUT', 'CAPABILITY_CANCELLED']
            .includes(result.error?.code ?? ''),
    );
    let enrichedResult = groundAgentErrorResult(result, {
        capabilityName: toolCall.name,
        toolCallId: toolCall.id,
        turnIndex,
        attempt,
        externalStateUnknown,
        evidence: typeof result.metadata?.diagnosticEvidence === 'string'
            ? result.metadata.diagnosticEvidence
            : undefined,
    });
    if (enrichedResult.diagnostic && enrichedResult.diagnostic.category === 'UNKNOWN') {
        enrichedResult = {
            ...enrichedResult,
            diagnostic: await refineAgentDiagnosticWithReasoner(provider, {
                runId: input.runId,
                orgId: input.orgId,
                taskId: input.taskId,
                agentRole: input.agentRole,
                sessionKey: input.sessionKey,
                providerConfig: input.providerConfig,
            }, enrichedResult.diagnostic, {
                safeMessage: enrichedResult.safeMessage ?? enrichedResult.error?.message,
                evidence: typeof enrichedResult.metadata?.diagnosticEvidence === 'string'
                    ? enrichedResult.metadata.diagnosticEvidence
                    : undefined,
                capabilityInput: toolCall.input,
            }),
        };
    }
    const diagnosticRecord = JSON.stringify(redactAgentValue({
        diagnostic: enrichedResult.diagnostic,
        safeMessage: enrichedResult.safeMessage,
        error: enrichedResult.error,
        output: enrichedResult.output,
        capabilityUnavailable: enrichedResult.capabilityUnavailable,
        evidence: enrichedResult.metadata?.diagnosticEvidence,
    }));
    if (enrichedResult.diagnostic && !enrichedResult.diagnostic.diagnosticRef) {
        const diagnosticRef = ccrHash(diagnosticRecord);
        const stored = await ccrPut(input.orgId, diagnosticRef, {
            content: diagnosticRecord,
            tokens: Math.ceil(diagnosticRecord.length / 3),
            sourceTool: toolCall.name,
            toolCallId: toolCall.id,
            createdAt: new Date().toISOString(),
            originalChars: diagnosticRecord.length,
            previewChars: enrichedResult.diagnostic.evidencePreview?.length ?? 0,
        });
        if (stored) {
            enrichedResult = {
                ...enrichedResult,
                diagnostic: { ...enrichedResult.diagnostic, diagnosticRef },
            };
        }
    }
    if (enrichedResult.metadata?.diagnosticEvidence !== undefined) {
        const publicMetadata = { ...enrichedResult.metadata };
        delete (publicMetadata as Record<string, unknown>).diagnosticEvidence;
        enrichedResult = {
            ...enrichedResult,
            metadata: Object.keys(publicMetadata).length > 0 ? publicMetadata : undefined,
        };
    }
    return enrichedResult;
}
