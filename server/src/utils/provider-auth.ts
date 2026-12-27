import {
    ANTHROPIC_PROVIDER_KEY,
    DEFAULT_ANTHROPIC_MODEL,
    agentProviderMetadata,
} from '../agents/constants.js';

export type RuntimeProviderKind =
    | 'OPENAI'
    | 'ANTHROPIC'
    | 'GEMINI'
    | 'COMPATIBLE_OPENAI'
    | 'COMPATIBLE_ANTHROPIC';

export function normalizeProviderKey(providerKind?: string | null) {
    const raw = String(providerKind || '').trim();
    const lower = raw.toLowerCase();
    const upper = raw.toUpperCase();

    if (!raw) return ANTHROPIC_PROVIDER_KEY;
    if (upper === 'ANTHROPIC' || upper === 'COMPATIBLE_ANTHROPIC') return ANTHROPIC_PROVIDER_KEY;
    if (upper === 'OPENAI' || upper === 'COMPATIBLE_OPENAI') return 'openai';
    if (upper === 'GEMINI') return 'google-ai';
    return lower;
}

export function defaultProviderAuthReference(providerKind?: string | null) {
    return agentProviderMetadata(normalizeProviderKey(providerKind))?.defaultSecretReference ?? null;
}

export function defaultProviderModel(providerKind?: string | null) {
    return agentProviderMetadata(normalizeProviderKey(providerKind))?.defaultModel ?? DEFAULT_ANTHROPIC_MODEL;
}

export function providerRuntimeEnvKey(providerKind?: string | null) {
    return defaultProviderAuthReference(providerKind);
}
