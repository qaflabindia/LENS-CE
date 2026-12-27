import type {
    ConversationMessage,
    ConversationContentPart,
    NormalizedToolCall,
} from '../../types.js';
import type { AgentCapability } from '../../capabilities/capability.types.js';
import type { ContextCompressor } from '../../context/types.js';
import { compactHistoryDeterministically, estimateTokens } from '../../context/compressors/shared.js';
import type { AgentEventPublisherService, PublishContext } from '../../collaboration/agent-event-publisher.service.js';
import type { ToolLoopGovernance } from './loop-types.js';
import {
    SENTINEL_TOOL_NAME,
    RECOVERY_TOOL_NAMES,
    getRoutingCapabilities,
    getDiscoveredCapabilities,
} from './tool-routing.js';

export async function compactTurnHistory(
    history: ConversationMessage[],
    systemPrompt: string | null | undefined,
    orgId: string,
    sessionId: string,
    maxHistoryTokens: number,
    contextCompressor: ContextCompressor | null,
    publisher: AgentEventPublisherService,
    pubCtx: PublishContext,
): Promise<void> {
    let trimmedHistory: ConversationMessage[];
    let compressionStrategy: 'llm' | 'deterministic' | null = null;
    if (contextCompressor && contextCompressor.shouldCompress(history, maxHistoryTokens)) {
        try {
            trimmedHistory = await contextCompressor.compress({
                history,
                systemPrompt: systemPrompt ?? undefined,
                maxTokens: maxHistoryTokens,
                orgId,
                sessionId,
            });
            compressionStrategy = trimmedHistory !== history ? 'llm' : null;
        } catch (error) {
            console.warn('[ToolCallLoopRunner] Context compressor failed; using deterministic compaction:', error);
            trimmedHistory = history;
        }
        if (trimmedHistory === history && estimateTokens(history) > maxHistoryTokens) {
            trimmedHistory = compactHistoryDeterministically(history, maxHistoryTokens);
            if (trimmedHistory !== history) compressionStrategy = 'deterministic';
        }
    } else {
        trimmedHistory = compactHistoryDeterministically(history, maxHistoryTokens);
        if (trimmedHistory !== history) compressionStrategy = 'deterministic';
    }

    if (trimmedHistory !== history) {
        const turnsBefore = history.length;
        const tokensBefore = estimateTokens(history);
        history.length = 0;
        history.push(...trimmedHistory);
        if (compressionStrategy) {
            const tokensAfter = estimateTokens(history);
            await publisher.publishCompaction(pubCtx, {
                strategy: compressionStrategy,
                turnsBefore,
                turnsAfter: history.length,
                tokensBefore,
                tokensAfter,
            }).catch(() => {});
        }
    }
}

export async function resolveTurnCapabilities(
    inputCapabilities: AgentCapability[],
    chatFinalResponseOnly: boolean,
    realToolsUnlocked: boolean,
    discoveredCapabilityNames: Set<string> | null,
    lazyToolLoading: boolean,
    governance: ToolLoopGovernance | undefined,
    sessionKey: string,
    orgId: string,
): Promise<{
    turnCapabilities: AgentCapability[];
    offeredCapabilityNames: Set<string>;
    lazilyHiddenCapabilityNames: Set<string>;
}> {
    let turnCapabilities = chatFinalResponseOnly
        ? []
        : (
            realToolsUnlocked
                ? getDiscoveredCapabilities(inputCapabilities, discoveredCapabilityNames)
                : getRoutingCapabilities(inputCapabilities)
        );
    const usingSentinel = turnCapabilities.some((capability) => capability.name === SENTINEL_TOOL_NAME);
    let sessionDegraded = false;
    if (governance?.checkSessionHealth && sessionKey && !usingSentinel) {
        const health = await governance.checkSessionHealth(sessionKey, orgId);
        if (!health.healthy) {
            sessionDegraded = true;
            turnCapabilities = turnCapabilities.filter((cap) => (RECOVERY_TOOL_NAMES as Set<string>).has(cap.name));
        }
    }

    const offeredCapabilityNames = new Set(turnCapabilities.map((capability) => capability.name));
    const lazilyHiddenCapabilityNames = new Set(
        lazyToolLoading && !chatFinalResponseOnly && !sessionDegraded
            ? inputCapabilities
                .map((capability) => capability.name)
                .filter((name) => !offeredCapabilityNames.has(name))
            : [],
    );

    return {
        turnCapabilities,
        offeredCapabilityNames,
        lazilyHiddenCapabilityNames,
    };
}

export async function handleSentinelTrigger(
    toolCallsThisTurn: NormalizedToolCall[],
    realToolsUnlockedRef: { value: boolean },
    allCapabilities: AgentCapability[],
    publisher: AgentEventPublisherService,
    pubCtx: PublishContext,
    history: ConversationMessage[],
    sessionKey: string,
): Promise<{ triggered: boolean; sentinelParts: ConversationContentPart[] }> {
    if (realToolsUnlockedRef.value || !toolCallsThisTurn.some((tc) => tc.name === SENTINEL_TOOL_NAME)) {
        return { triggered: false, sentinelParts: [] };
    }
    realToolsUnlockedRef.value = true;
    const sentinelParts: ConversationContentPart[] = [];
    for (const tc of toolCallsThisTurn) {
        if (tc.name === SENTINEL_TOOL_NAME) {
            sentinelParts.push({
                type: 'tool_result' as const,
                toolCallId: tc.id,
                content: 'Tools unlocked. Proceed with your plan using the full capability set.',
                isError: false,
            });
        } else {
            const reason = `Capability "${tc.name}" was not offered this turn. Call discover_capabilities before using execution tools.`;
            await publisher.publishToolBlocked(pubCtx, tc.id, tc.name, reason);
            sentinelParts.push({
                type: 'tool_result' as const,
                toolCallId: tc.id,
                content: `BLOCKED: "${tc.name}" isn't accessible yet. Call discover_capabilities first.`,
                isError: true,
            });
        }
    }
    history.push({ role: 'user', content: sentinelParts });
    console.log(`[Loop] session=${sessionKey.slice(-12)} sentinel triggered — unlocking ${allCapabilities.length} tools`);
    return { triggered: true, sentinelParts };
}
