/**
 * web_search capability
 *
 * Searches the internet using a configurable search API.
 * Supports Tavily (recommended), Serper, and Bing Search.
 *
 * Requires 'internet_search' toolset AND LENS_SEARCH_API_KEY env var.
 * On CAPABILITY_UNAVAILABLE, the agent receives exact setup instructions
 * so it can call request_capability_setup and hold_task.
 *
 * Setup (Tavily — free tier):
 *   1. Register at tavily.com
 *   2. Set LENS_SEARCH_API_KEY=tvly-...
 *   3. Set LENS_SEARCH_PROVIDER=tavily (default)
 *   4. Add internet_search to LENS_ENABLED_TOOLSETS
 */

import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';

const PROVIDERS = {
    tavily: {
        search: async (query: string, maxResults: number, apiKey: string) => {
            const res = await fetch('https://api.tavily.com/search', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
                body: JSON.stringify({
                    query,
                    max_results: maxResults,
                    search_depth: 'basic',
                    include_answer: true,
                    include_raw_content: false,
                }),
            });
            if (!res.ok) throw new Error(`Tavily API ${res.status}: ${res.statusText}`);
            const data = await res.json() as any;
            return {
                answer: data.answer ?? null,
                results: (data.results ?? []).map((r: any) => ({
                    title: r.title,
                    url: r.url,
                    snippet: r.content?.slice(0, 500) ?? '',
                    score: r.score ?? null,
                })),
            };
        },
    },
    serper: {
        search: async (query: string, maxResults: number, apiKey: string) => {
            const res = await fetch('https://google.serper.dev/search', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
                body: JSON.stringify({ q: query, num: maxResults }),
            });
            if (!res.ok) throw new Error(`Serper API ${res.status}: ${res.statusText}`);
            const data = await res.json() as any;
            return {
                answer: data.answerBox?.answer ?? null,
                results: (data.organic ?? []).slice(0, maxResults).map((r: any) => ({
                    title: r.title,
                    url: r.link,
                    snippet: r.snippet ?? '',
                    score: null,
                })),
            };
        },
    },
};

registerCapability(
    {
        name: 'web_search',
        description: 'Searches the internet for information. Use this when the task requires up-to-date information, documentation, prices, news, or anything not available in the task context. Returns a summary answer and top result URLs with snippets.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: 'The search query. Be specific for better results.',
                },
                maxResults: {
                    type: 'integer',
                    description: 'Maximum number of results to return. Defaults to 5.',
                    default: 5,
                    minimum: 1,
                    maximum: 10,
                },
                intent: {
                    type: 'string',
                    enum: ['research', 'documentation', 'news', 'pricing', 'general'],
                    description: 'Search intent — helps the provider tune results.',
                },
            },
            required: ['query'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        observedContent: true,
        toolset: 'internet',
        maxOutputChars: 8000,
        requires: {
            toolsets: ['internet_search'],
            envVars: ['LENS_SEARCH_API_KEY'],
        },
        setup: {
            missingMessage: 'Web search requires an API key. Get a free key from tavily.com and set LENS_SEARCH_API_KEY.',
            instructions: '1. Sign up at https://tavily.com (free tier: 1000 searches/month)\n2. Copy your API key\n3. Set LENS_SEARCH_API_KEY=<your-key> in the LENS server environment\n4. Set LENS_SEARCH_PROVIDER=tavily (default)\n5. Add "internet_search" to LENS_ENABLED_TOOLSETS\n6. Restart the LENS server',
            selfServiceable: true,
            configKey: 'LENS_SEARCH_API_KEY',
        },
        availabilityCheck: async () => {
            const apiKey = process.env.LENS_SEARCH_API_KEY;
            if (!apiKey) {
                return { available: false, reason: 'LENS_SEARCH_API_KEY environment variable is not set.' };
            }
            return { available: true };
        },
    },
    async (call) => {
        const { query, maxResults = 5 } = call.input as {
            query: string;
            maxResults?: number;
            intent?: string;
        };

        const apiKey = process.env.LENS_SEARCH_API_KEY!;
        const providerName = (process.env.LENS_SEARCH_PROVIDER ?? 'tavily') as keyof typeof PROVIDERS;
        const provider = PROVIDERS[providerName] ?? PROVIDERS.tavily;

        try {
            const searchResult = await provider.search(query, maxResults, apiKey);
            return ok({
                query,
                provider: providerName,
                answer: searchResult.answer,
                resultCount: searchResult.results.length,
                results: searchResult.results,
            });
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Search failed';
            return fail(`Search failed: ${message}`, 'SEARCH_ERROR', true);
        }
    },
);
