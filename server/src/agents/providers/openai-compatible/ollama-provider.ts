/**
 * OllamaAgentProvider
 *
 * Wraps OpenAICompatibleAgentProvider with a model-level fallback:
 * if the primary model (qwen3:4b) is unavailable on this Ollama instance,
 * the provider transparently retries the full run with the fallback model
 * (phi4:mini) and emits a status event to explain the switch.
 */

import type { AgentRunEvent, AgentRunInput } from '../../types.js';
import type { AgentProvider } from '../../cognition/agent-provider.js';
import { OpenAICompatibleAgentProvider, type OpenAICompatibleProviderConfig } from './openai-compatible-provider.js';
import { FALLBACK_OLLAMA_MODEL } from '../../constants.js';

const now = () => new Date().toISOString();

function isModelUnavailableError(err: unknown): boolean {
    const e = err as { status?: number; message?: string; code?: string };
    if (e.status === 404) return true;
    const msg = (e.message ?? '').toLowerCase();
    return msg.includes('not found') || msg.includes('pull') || msg.includes('no such model');
}

export class OllamaAgentProvider implements AgentProvider {
    readonly providerKey = 'ollama';
    private readonly base: OpenAICompatibleAgentProvider;

    constructor(config: OpenAICompatibleProviderConfig) {
        this.base = new OpenAICompatibleAgentProvider(config);
    }

    async *run(input: AgentRunInput): AsyncIterable<AgentRunEvent> {
        const primaryModel = input.providerConfig.model;

        try {
            yield* this.base.run(input);
        } catch (err: unknown) {
            if (!isModelUnavailableError(err) || primaryModel === FALLBACK_OLLAMA_MODEL) {
                throw err;
            }

            yield {
                type: 'status',
                status: 'RUNNING',
                message: `[Ollama] Primary model "${primaryModel}" unavailable — falling back to "${FALLBACK_OLLAMA_MODEL}".`,
                at: now(),
            };

            yield* this.base.run({
                ...input,
                providerConfig: { ...input.providerConfig, model: FALLBACK_OLLAMA_MODEL },
            });
        }
    }
}
