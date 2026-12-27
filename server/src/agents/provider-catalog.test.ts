import { describe, expect, it } from 'vitest';
import {
    AGENT_PROVIDER_CATALOG,
    AGENT_PROVIDER_KEYS,
    agentProviderMetadata,
    isAgentProviderKey,
} from './constants.js';
import {
    defaultProviderAuthReference,
    defaultProviderModel,
} from '../utils/provider-auth.js';
import { createAgentProvider } from './providers/provider.factory.js';

describe('agent provider catalogue', () => {
    it('defines the supported providers exactly once', () => {
        expect(AGENT_PROVIDER_KEYS).toEqual([
            'anthropic',
            'openai',
            'openrouter',
            'huggingface',
            'groq',
            'together',
            'ollama',
            'google-ai',
        ]);
        expect(AGENT_PROVIDER_CATALOG.map((provider) => provider.key)).toEqual(AGENT_PROVIDER_KEYS);
        expect(new Set(AGENT_PROVIDER_KEYS).size).toBe(AGENT_PROVIDER_KEYS.length);
    });

    it('drives defaults and secret references from catalogue metadata', () => {
        for (const provider of AGENT_PROVIDER_CATALOG) {
            expect(agentProviderMetadata(provider.key)).toEqual(provider);
            expect(isAgentProviderKey(provider.key)).toBe(true);
            expect(defaultProviderModel(provider.key)).toBe(provider.defaultModel);
            expect(defaultProviderAuthReference(provider.key)).toBe(provider.defaultSecretReference);
        }
    });

    it('rejects providers outside the supported catalogue', () => {
        expect(isAgentProviderKey('nvidia')).toBe(false);
        expect(() => createAgentProvider('nvidia', 'test-key')).toThrow(
            'Unknown provider "nvidia"',
        );
    });
});
