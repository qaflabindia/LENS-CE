/**
 * Provider factory.
 *
 * Maps a providerKey + credentials to the correct AgentProvider implementation:
 *
 *   "anthropic"   → AnthropicAgentProvider      (native SDK + prompt caching)
 *   "openai"      → OpenAICompatibleProvider     (api.openai.com)
 *   "openrouter"  → OpenAICompatibleProvider     (openrouter.ai — 200+ models)
 *   "huggingface" → OpenAICompatibleProvider     (api-inference.huggingface.co)
 *   "groq"        → OpenAICompatibleProvider     (api.groq.com — ultra-fast inference)
 *   "together"    → OpenAICompatibleProvider     (api.together.xyz — 100+ open models)
 *   "ollama"      → OpenAICompatibleProvider     (localhost:11434 or settings.baseUrl)
 *   "google-ai"   → OpenAICompatibleProvider     (generativelanguage.googleapis.com — Gemini)
 */

import type { AgentProvider } from '../cognition/agent-provider.js';
import { AnthropicAgentProvider } from './anthropic/anthropic-provider.js';
import { OpenAICompatibleAgentProvider } from './openai-compatible/openai-compatible-provider.js';
import { OllamaAgentProvider } from './openai-compatible/ollama-provider.js';
import {
    ANTHROPIC_PROVIDER_KEY,
    OPENAI_PROVIDER_KEY,
    OPENROUTER_PROVIDER_KEY,
    HUGGINGFACE_PROVIDER_KEY,
    GROQ_PROVIDER_KEY,
    TOGETHER_PROVIDER_KEY,
    OLLAMA_PROVIDER_KEY,
    GOOGLE_AI_PROVIDER_KEY,
    AGENT_PROVIDER_KEYS,
    OPENAI_BASE_URL,
    OPENROUTER_BASE_URL,
    HUGGINGFACE_BASE_URL,
    GROQ_BASE_URL,
    TOGETHER_BASE_URL,
    OLLAMA_BASE_URL,
    GOOGLE_AI_BASE_URL,
    DEFAULT_PROVIDER_MAX_RETRIES,
} from '../constants.js';

const SUPPORTED_PROVIDERS = AGENT_PROVIDER_KEYS.join(', ');

export function createAgentProvider(
    providerKey: string,
    apiKey: string,
    settings?: Record<string, unknown>,
): AgentProvider {
    // A non-empty settings.baseUrl overrides the provider's default endpoint for
    // every provider. When absent, each provider falls back to its default endpoint.
    const overrideBaseUrl = typeof settings?.baseUrl === 'string' && settings.baseUrl
        ? settings.baseUrl
        : null;

    // Org-configurable ceiling on the SDK's own 408/409/429/5xx retry logic
    // (each SDK's default is 2, which is thin during a real provider capacity
    // spike like Anthropic's overloaded_error/529).
    const maxRetries = typeof settings?.maxRetries === 'number' && Number.isFinite(settings.maxRetries)
        ? settings.maxRetries
        : DEFAULT_PROVIDER_MAX_RETRIES;

    switch (providerKey.toLowerCase()) {
        case ANTHROPIC_PROVIDER_KEY:
            return new AnthropicAgentProvider({ apiKey, baseUrl: overrideBaseUrl ?? undefined, maxRetries });

        case OPENAI_PROVIDER_KEY:
            return new OpenAICompatibleAgentProvider({ apiKey, baseUrl: overrideBaseUrl ?? OPENAI_BASE_URL, maxRetries });

        case OPENROUTER_PROVIDER_KEY:
            return new OpenAICompatibleAgentProvider({
                apiKey,
                baseUrl: overrideBaseUrl ?? OPENROUTER_BASE_URL,
                maxRetries,
                // OpenRouter recommends identifying the app in headers for rate-limit tiers
                extraHeaders: {
                    'HTTP-Referer': String(process.env.LENS_PUBLIC_API_URL ?? 'https://lens.app'),
                    'X-Title': 'LENS Agent',
                },
            });

        case HUGGINGFACE_PROVIDER_KEY:
            return new OpenAICompatibleAgentProvider({ apiKey, baseUrl: overrideBaseUrl ?? HUGGINGFACE_BASE_URL, maxRetries });

        case GROQ_PROVIDER_KEY:
            return new OpenAICompatibleAgentProvider({ apiKey, baseUrl: overrideBaseUrl ?? GROQ_BASE_URL, maxRetries });

        case TOGETHER_PROVIDER_KEY:
            return new OpenAICompatibleAgentProvider({ apiKey, baseUrl: overrideBaseUrl ?? TOGETHER_BASE_URL, maxRetries });

        case OLLAMA_PROVIDER_KEY: {
            // Allow operators to override the Ollama host (e.g. remote or Docker)
            // OllamaAgentProvider adds transparent fallback to phi4:mini when
            // the primary model (qwen3:4b) is not available on the instance.
            return new OllamaAgentProvider({ apiKey, baseUrl: overrideBaseUrl ?? OLLAMA_BASE_URL, maxRetries });
        }

        case GOOGLE_AI_PROVIDER_KEY:
            return new OpenAICompatibleAgentProvider({ apiKey, baseUrl: overrideBaseUrl ?? GOOGLE_AI_BASE_URL, maxRetries });

        default:
            throw new Error(`Unknown provider "${providerKey}". Supported providers: ${SUPPORTED_PROVIDERS}.`);
    }
}
