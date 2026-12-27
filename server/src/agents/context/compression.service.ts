/**
 * ContextCompressionService
 *
 * Factory that reads org.settings.contextCompression and returns the
 * configured ContextCompressor, or null when compression is disabled.
 *
 * Org settings shape (stored in org.settings.contextCompression):
 * {
 *   compressor: 'llm' | 'llamaindex' | 'none',   // default: 'none'
 *   threshold: 0.85,                              // fraction of maxTokens
 *   config: {
 *     // LLM compressor:
 *     auxModel:   'gemini-2.0-flash',
 *     auxApiKey:  '<key>',
 *     auxBaseUrl: '<openai-compatible-url>',
 *     // LlamaIndex compressor:
 *     openaiApiKey: '<key>',
 *     auxModel:     'gpt-4o-mini',
 *   }
 * }
 *
 * Provider cache is keyed by orgId and invalidated via
 * invalidateCompressionCache(orgId) when settings change.
 */

import prisma from '../../lib/prisma.js';
import { TenantSecretVaultService } from '../../services/tenant-secret-vault.service.js';
import type { ContextCompressor } from './types.js';
import { LlmContextCompressor } from './compressors/llm.compressor.js';
import { LlamaIndexContextCompressor } from './compressors/llamaindex.compressor.js';
import { DEFAULT_COMPRESSION_THRESHOLD } from './compressors/primary-provider.compressor.js';

const compressionCache = new Map<string, ContextCompressor | null>();

export function invalidateCompressionCache(orgId: string): void {
    compressionCache.delete(orgId);
}

export const SUPPORTED_COMPRESSORS = ['none', 'llm', 'llamaindex'] as const;
export type CompressorKey = typeof SUPPORTED_COMPRESSORS[number];

export interface CompressionSettings {
    compressor: CompressorKey;
    threshold: number;
    config: Record<string, string>;
}

export const DEFAULT_COMPRESSION_SETTINGS: CompressionSettings = {
    compressor: 'none',
    threshold: DEFAULT_COMPRESSION_THRESHOLD,
    config: {},
};

export async function getCompressionSettings(orgId: string): Promise<CompressionSettings> {
    const org = await prisma.organization.findUnique({
        where: { id: orgId },
        select: { settings: true },
    });
    const s = (org?.settings as any)?.contextCompression ?? {};
    const compressor: CompressorKey = SUPPORTED_COMPRESSORS.includes(s.compressor)
        ? (s.compressor as CompressorKey)
        : 'none';

    const plainConfig = (s.config ?? {}) as Record<string, string>;
    const secretFields = (s.secretFields ?? []) as string[];

    const config = { ...plainConfig };
    if (secretFields.length > 0 && compressor !== 'none') {
        const vault = new TenantSecretVaultService();
        for (const field of secretFields) {
            const resolved = await vault.resolveSecret(orgId, `COMPRESSION_${compressor.toUpperCase()}_${field}`);
            if (resolved) config[field] = resolved.value;
        }
    }

    return {
        compressor,
        threshold: typeof s.threshold === 'number' ? s.threshold : 0.85,
        config,
    };
}

/**
 * Returns the ContextCompressor for the given org, or null if disabled.
 * Results are cached per org until invalidateCompressionCache is called.
 */
export async function getCompressor(orgId: string): Promise<ContextCompressor | null> {
    if (compressionCache.has(orgId)) {
        return compressionCache.get(orgId)!;
    }

    const settings = await getCompressionSettings(orgId);
    const compressor = buildCompressor(settings);

    compressionCache.set(orgId, compressor);
    return compressor;
}

/**
 * Returns the best available compressor for the session.
 *
 * Priority:
 *  1. Org-configured compressor (llm with dedicated auxApiKey, or llamaindex).
 *  2. null → ToolCallLoopRunner falls back to deterministic compaction.
 *
 * Primary-provider compression is intentionally not an implicit default: orgs
 * must opt into LLM compression so context compaction does not create hidden
 * provider spend.
 */
export async function getOrBuildCompressor(
    orgId: string,
    _fallback?: { providerKey: string; apiKey: string; model: string },
): Promise<ContextCompressor | null> {
    // Org-configured override takes priority
    const configured = await getCompressor(orgId);
    if (configured) return configured;

    return null;
}

function buildCompressor(settings: CompressionSettings): ContextCompressor | null {
    const { compressor, threshold, config } = settings;

    switch (compressor) {
        case 'llm': {
            if (!config.auxApiKey) {
                console.warn('[Compression] LLM compressor requires auxApiKey — disabled');
                return null;
            }
            return new LlmContextCompressor({
                auxModel: config.auxModel,
                auxApiKey: config.auxApiKey,
                auxBaseUrl: config.auxBaseUrl,
                threshold,
            });
        }

        case 'llamaindex': {
            if (!config.openaiApiKey) {
                console.warn('[Compression] LlamaIndex compressor requires openaiApiKey — disabled');
                return null;
            }
            return new LlamaIndexContextCompressor({
                openaiApiKey: config.openaiApiKey,
                auxModel: config.auxModel,
                threshold,
            });
        }

        case 'none':
        default:
            return null;
    }
}
