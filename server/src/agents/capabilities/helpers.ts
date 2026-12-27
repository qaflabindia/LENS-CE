/**
 * Shared helpers for capability handler modules.
 *
 * ok() / fail() — result factories.
 * anchorToolInvocation() — computes a SHA-256 commitment and writes it to Fabric.
 *   Failure mode is governed by ctx.anchoringFailureMode.
 */

import { createHash, randomUUID } from 'node:crypto';
import type { AgentCapabilityCall, AgentCapabilityResult, CapabilityExecutionContext } from './capability.types.js';
import { TrustAnchorProviderRegistry } from '../../ledger/trust-anchor-provider.js';
import { AuditAnchoringService } from '../../services/audit-anchoring.service.js';

export const ok = (
    output?: Record<string, unknown>,
    stateChanged = false,
    credential?: unknown,
): AgentCapabilityResult => ({
    ok: true,
    output,
    stateChanged,
    metadata: credential ? { credential } : undefined,
});

export const fail = (
    message: string,
    code?: string,
    retryable = false,
): AgentCapabilityResult => ({
    ok: false,
    safeMessage: message,
    error: { message, code, retryable },
    stateChanged: false,
});

export async function anchorToolInvocation(
    call: AgentCapabilityCall,
    ctx: CapabilityExecutionContext,
): Promise<string> {
    const toolInvocationHash = createHash('sha256')
        .update(call.name + JSON.stringify(call.input ?? {}) + ctx.sessionKey)
        .digest('hex');

    const anchorInput = {
        id: randomUUID(),
        orgId: call.orgId,
        taskId: call.taskId,
        sessionHex: ctx.sessionKey,
        delegationId: 'TOOL_INVOCATION',
        previousState: 'TOOL_PENDING',
        newState: 'TOOL_DISPATCHED',
        eventType: 'TOOL_INVOCATION',
        parentHash: '',
        makerAgent: ctx.agentDid,
        checkerAgent: '',
        authorityScope: [call.name],
        riskLevel: 'MEDIUM' as const,
        policyVersion: 'V1.0',
        policyHash: toolInvocationHash,
        datasetHash: createHash('sha256').update(JSON.stringify(call.input ?? {})).digest('hex'),
        modelVersion: 'AGENT_RUNTIME',
        confidenceScore: 1,
        actor: 'AI_AGENT' as const,
        signatures: [ctx.agentDid],
    };

    if (ctx.anchoringFailureMode === 'block') {
        await TrustAnchorProviderRegistry.anchorStateTransition(anchorInput);
    } else if (ctx.anchoringFailureMode === 'merkle_fallback') {
        TrustAnchorProviderRegistry.anchorStateTransition(anchorInput).catch(async (err) => {
            console.warn('[ToolInvocationAnchor] Fabric anchor failed — falling back to Merkle:', err);
            await AuditAnchoringService.anchorDailyLogs(call.orgId).catch((e) =>
                console.error('[ToolInvocationAnchor] Merkle fallback also failed:', e),
            );
        });
    } else {
        TrustAnchorProviderRegistry.anchorStateTransition(anchorInput).catch((err) =>
            console.warn('[ToolInvocationAnchor] Non-fatal anchor failure:', err),
        );
    }

    return toolInvocationHash;
}
