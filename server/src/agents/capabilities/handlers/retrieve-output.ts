/**
 * retrieve_output capability — native CCR reversible retrieval.
 *
 * When the tool-output compressor shrinks a large result, it leaves a marker like
 * `<<ccr:HASH>>` and stores the original in the native CCR store (Redis). This
 * capability pulls that original back on demand. No proxy in the path — it reads
 * straight from the store, scoped to the caller's org.
 *
 * Returns NOT_FOUND when the ref was never stored or has expired (CCR TTL).
 */

import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { ccrGet } from '../../context/ccr-store.js';
import { CAPABILITY_NAMES } from '../../constants.js';

const HASH_RE = /^[a-f0-9]{12,24}$/;
const MAX_MATCHES = 12;
const MAX_MATCH_CHARS = 4_000;
const MAX_FULL_CONTENT_CHARS = 24_000;
const LINE_CHUNK_SIZE = 40;
const LINE_OVERLAP = 8;

interface SearchChunk {
    index: number;
    label: string;
    text: string;
}

interface SearchMatch {
    index: number;
    label: string;
    score: number;
    content: string;
    truncated: boolean;
}

function queryTerms(query: string): string[] {
    return [...new Set(query.toLowerCase().match(/[a-z0-9_./-]{2,}/g) ?? [])];
}

function textChunks(text: string): SearchChunk[] {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = normalized.split('\n');
    if (lines.length > 1) {
        const chunks: SearchChunk[] = [];
        const stride = LINE_CHUNK_SIZE - LINE_OVERLAP;
        for (let start = 0; start < lines.length; start += stride) {
            const end = Math.min(lines.length, start + LINE_CHUNK_SIZE);
            chunks.push({
                index: chunks.length,
                label: `lines ${start + 1}-${end}`,
                text: lines.slice(start, end).join('\n'),
            });
            if (end === lines.length) break;
        }
        return chunks;
    }

    const words = normalized.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const maxWords = 350;
    const overlap = 50;
    const chunks: SearchChunk[] = [];
    for (let start = 0; start < words.length; start += maxWords - overlap) {
        const end = Math.min(words.length, start + maxWords);
        chunks.push({
            index: chunks.length,
            label: `words ${start + 1}-${end}`,
            text: words.slice(start, end).join(' '),
        });
        if (end === words.length) break;
    }
    return chunks;
}

function scalarHeader(value: Record<string, unknown>): string {
    const scalars = Object.entries(value)
        .filter(([, item]) => item === null || ['string', 'number', 'boolean'].includes(typeof item))
        .slice(0, 8)
        .map(([key, item]) => `${key}: ${String(item)}`);
    return scalars.length > 0 ? `[parent ${scalars.join('; ')}]\n` : '';
}

function jsonChunks(value: unknown, path = '$', parentHeader = ''): SearchChunk[] {
    if (Array.isArray(value)) {
        return value.flatMap((item, index) =>
            jsonChunks(item, `${path}[${index}]`, parentHeader),
        ).map((chunk, index) => ({ ...chunk, index }));
    }
    if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        const header = parentHeader || scalarHeader(record);
        const children = Object.entries(record)
            .filter(([, item]) => item && typeof item === 'object')
            .flatMap(([key, item]) => jsonChunks(item, `${path}.${key}`, header));
        if (children.length > 0) {
            return children.map((chunk, index) => ({ ...chunk, index }));
        }
        return [{
            index: 0,
            label: path,
            text: `${header}${JSON.stringify(value)}`,
        }];
    }
    return [{
        index: 0,
        label: path,
        text: `${parentHeader}${String(value ?? '')}`,
    }];
}

function searchableChunks(content: string): SearchChunk[] {
    try {
        return jsonChunks(JSON.parse(content) as unknown);
    } catch {
        return textChunks(content);
    }
}

function searchContent(content: string, query: string): { matches: SearchMatch[]; totalChunks: number } {
    const terms = queryTerms(query);
    const chunks = searchableChunks(content);
    if (terms.length === 0) return { matches: [], totalChunks: chunks.length };
    const phrase = query.trim().toLowerCase();
    const scored = chunks
        .map((chunk) => {
            const lower = chunk.text.toLowerCase();
            const termHits = terms.reduce((sum, term) => sum + (lower.includes(term) ? 1 : 0), 0);
            const phraseHit = phrase.length > 2 && lower.includes(phrase) ? 2 : 0;
            return { chunk, score: termHits + phraseHit };
        })
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_MATCHES);

    return {
        totalChunks: chunks.length,
        matches: scored.map(({ chunk, score }) => ({
            index: chunk.index,
            label: chunk.label,
            score,
            content: chunk.text.length > MAX_MATCH_CHARS
                ? `${chunk.text.slice(0, MAX_MATCH_CHARS)}\n[match truncated]`
                : chunk.text,
            truncated: chunk.text.length > MAX_MATCH_CHARS,
        })),
    };
}

registerCapability(
    {
        name: CAPABILITY_NAMES.RETRIEVE_OUTPUT,
        description:
            'Retrieve or search the full original content behind a compression marker. When a tool output contains a ' +
            'marker like <<ccr:HASH>>, call this with that HASH as `ref`. `query` performs literal term/phrase search, not semantic search.',
        inputSchema: {
            type: 'object',
            properties: {
                ref: {
                    type: 'string',
                    description: 'The compression ref/hash from a <<ccr:HASH>> marker.',
                },
                query: {
                    type: 'string',
                    description: 'Optional literal term or phrase query. Required when the original is too large to return directly.',
                },
            },
            required: ['ref'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        observedContent: true,
        toolset: 'data',
        maxOutputChars: 60_000,
    },
    async (call) => {
        const { ref, query } = call.input as { ref?: string; query?: string };

        // Accept either a bare hash or the whole `<<ccr:HASH ...>>` marker.
        const hash = String(ref ?? '')
            .trim()
            .replace(/^<<ccr:/, '')
            .replace(/[\s,>].*$/, '');
        if (!HASH_RE.test(hash)) {
            return fail(
                `Invalid ref "${ref}". Expected the hash from a <<ccr:HASH>> marker.`,
                'INVALID_INPUT',
                false,
            );
        }

        try {
            const entry = await ccrGet(call.orgId, hash);
            if (!entry) {
                return fail(
                    `No stored original for ref "${hash}" — it may have expired or was never compressed. ` +
                    'Re-read the source file or re-run the command instead.',
                    'NOT_FOUND',
                    false,
                );
            }
            const q = typeof query === 'string' ? query.trim() : '';
            if (q) {
                const { matches, totalChunks } = searchContent(entry.content, q);
                return ok({
                    ref: hash,
                    query: q,
                    matches,
                    count: matches.length,
                    totalChunks,
                    originalTokens: entry.tokens,
                    sourceTool: entry.sourceTool,
                });
            }
            if (entry.content.length > MAX_FULL_CONTENT_CHARS) {
                const message = `Stored output "${hash}" is ${entry.content.length} chars. Re-call retrieve_output with a literal query to narrow the result.`;
                return {
                    ok: false,
                    safeMessage: message,
                    error: { message, code: 'QUERY_REQUIRED', retryable: false },
                    stateChanged: false,
                    output: {
                        ref: hash,
                        originalTokens: entry.tokens,
                        originalChars: entry.originalChars ?? entry.content.length,
                        sourceTool: entry.sourceTool,
                    },
                };
            }
            return ok({
                ref: hash,
                content: entry.content,
                originalTokens: entry.tokens,
                sourceTool: entry.sourceTool,
                originalChars: entry.originalChars ?? entry.content.length,
            });
        } catch (err) {
            const message = err instanceof Error ? err.message : 'retrieve failed';
            return fail(`Could not retrieve "${hash}": ${message}`, 'RETRIEVE_ERROR', true);
        }
    },
);
