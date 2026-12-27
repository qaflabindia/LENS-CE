import { describe, expect, it } from 'vitest';
import { ProviderUsageService } from './provider-usage.service.js';

describe('ProviderUsageService Claude pricing', () => {
    it('prices Claude Opus 5 including prompt-cache usage', () => {
        const cost = ProviderUsageService.calculateEstimatedCost({
            provider: 'anthropic',
            model: 'claude-opus-5',
            promptTokens: 1_000_000,
            completionTokens: 1_000_000,
            totalTokens: 4_000_000,
            cacheCreationTokens: 1_000_000,
            cacheReadTokens: 1_000_000,
            latencyMs: 1,
        });

        expect(cost).toBe(36.75);
    });

    it.each([
        ['claude-sonnet-5', 12],
        ['claude-fable-5', 60],
        ['claude-opus-4-8', 30],
    ])('uses current pricing for %s', (model, expectedCost) => {
        const cost = ProviderUsageService.calculateEstimatedCost({
            provider: 'anthropic',
            model,
            promptTokens: 1_000_000,
            completionTokens: 1_000_000,
            totalTokens: 2_000_000,
            latencyMs: 1,
        });

        expect(cost).toBe(expectedCost);
    });
});
