/**
 * web_fetch capability
 *
 * Fetches content from a public URL and returns it as text.
 * Enables agents to read online documentation, GitHub READMEs, API specs,
 * changelogs, and any public web content relevant to their task.
 *
 * Requires the 'internet_access' toolset (enabled by default).
 * No API key needed — read-only public URL access.
 */

import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import type { AgentCapabilityCall } from '../capability.types.js';

const MAX_RESPONSE_BYTES = 512 * 1024; // 512 KB before truncation
const FETCH_TIMEOUT_MS = 15_000;

const MAX_REDIRECTS = 5;

const PRIVATE_ADDRESSES = new BlockList();
for (const [network, prefix] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16],
] as const) {
    PRIVATE_ADDRESSES.addSubnet(network, prefix, 'ipv4');
}
// IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) are checked against the IPv4 rules.
for (const [network, prefix] of [
    ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10],
] as const) {
    PRIVATE_ADDRESSES.addSubnet(network, prefix, 'ipv6');
}

function isPrivateAddress(address: string): boolean {
    const family = isIP(address);
    return family !== 0 && PRIVATE_ADDRESSES.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

type UrlCheck = { ok: true; url: URL } | { ok: false; message: string; code: 'INVALID_INPUT' | 'BLOCKED' };

/**
 * The one rule for what web_fetch may reach: an http(s) URL whose host is not,
 * and does not resolve to, a loopback, private, link-local or metadata address.
 */
async function checkFetchableUrl(rawUrl: string): Promise<UrlCheck> {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        return { ok: false, message: `Invalid URL: "${rawUrl}"`, code: 'INVALID_INPUT' };
    }
    if (!['https:', 'http:'].includes(url.protocol)) {
        return { ok: false, message: `Only http/https URLs are supported, got: ${url.protocol}`, code: 'INVALID_INPUT' };
    }
    const blocked: UrlCheck = { ok: false, message: 'Fetching internal/private addresses is not allowed.', code: 'BLOCKED' };
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || isPrivateAddress(host)) return blocked;
    if (isIP(host) === 0) {
        const addresses = await lookup(host, { all: true }).catch(() => []);
        if (addresses.some((entry) => isPrivateAddress(entry.address))) return blocked;
    }
    return { ok: true, url };
}

async function guardFetchUrl(call: AgentCapabilityCall): Promise<string | null> {
    const { url } = call.input;
    if (typeof url !== 'string') return null;
    const checked = await checkFetchableUrl(url);
    return checked.ok ? null : checked.message;
}

registerCapability(
    {
        name: CAPABILITY_NAMES.WEB_FETCH,
        description: 'Fetches text content from a public URL. Use this to read online documentation, GitHub READMEs, API specs, research papers, or any publicly accessible web content needed for the task.',
        inputSchema: {
            type: 'object',
            properties: {
                url: {
                    type: 'string',
                    description: 'The URL to fetch. Must be a public HTTPS URL.',
                },
                selector: {
                    type: 'string',
                    description: 'Optional: CSS-like hint to focus on a specific section (e.g. "README", "API", "changelog"). The response will be filtered to the most relevant portion.',
                },
                maxChars: {
                    type: 'integer',
                    description: 'Maximum number of characters to return. Defaults to 8000.',
                    default: 8000,
                    minimum: 100,
                    maximum: 32000,
                },
            },
            required: ['url'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        observedContent: true,
        inputGuard: guardFetchUrl,
        toolset: 'internet',
        maxOutputChars: 32000,
        requires: {
            toolsets: ['internet_access'],
        },
        setup: {
            missingMessage: 'Web fetch requires the internet_access toolset. Add "internet_access" to LENS_ENABLED_TOOLSETS.',
            instructions: 'Add "internet_access" to the LENS_ENABLED_TOOLSETS environment variable and restart the LENS server. No API key is required.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const { url: rawUrl, selector, maxChars = 8000 } = call.input as {
            url: string;
            selector?: string;
            maxChars?: number;
        };

        const checked = await checkFetchableUrl(rawUrl);
        if (!checked.ok) {
            return fail(checked.message, checked.code, false);
        }

        let responseText: string;
        let statusCode: number;
        let contentType: string;

        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

            let target = checked.url;
            let response: Response;
            for (let redirects = 0; ; redirects++) {
                response = await fetch(target.toString(), {
                    signal: controller.signal,
                    redirect: 'manual',
                    headers: {
                        'User-Agent': 'LENS-Agent/1.0 (autonomous agent; read-only)',
                        'Accept': 'text/html,text/plain,application/json,text/markdown,*/*',
                    },
                });
                const location = response.headers.get('location');
                if (response.status < 300 || response.status >= 400 || !location) break;
                if (redirects >= MAX_REDIRECTS) {
                    clearTimeout(timeout);
                    return fail(`Too many redirects for ${rawUrl}`, 'FETCH_ERROR', false);
                }
                const next = await checkFetchableUrl(new URL(location, target).toString());
                if (!next.ok) {
                    clearTimeout(timeout);
                    return fail(`${rawUrl} redirects to an address LENS will not fetch. ${next.message}`, next.code, false);
                }
                target = next.url;
            }

            clearTimeout(timeout);
            statusCode = response.status;
            contentType = response.headers.get('content-type') ?? 'text/plain';

            if (!response.ok) {
                return fail(`HTTP ${response.status}: ${response.statusText} for ${rawUrl}`, 'FETCH_ERROR', false);
            }

            const buffer = await response.arrayBuffer();
            if (buffer.byteLength > MAX_RESPONSE_BYTES) {
                responseText = Buffer.from(buffer.slice(0, MAX_RESPONSE_BYTES)).toString('utf-8') + '\n\n[TRUNCATED — response exceeded 512 KB]';
            } else {
                responseText = Buffer.from(buffer).toString('utf-8');
            }
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Fetch failed';
            if (message.includes('aborted') || message.includes('timeout')) {
                return fail(`Request timed out after ${FETCH_TIMEOUT_MS / 1000}s: ${rawUrl}`, 'TIMEOUT', true);
            }
            return fail(`Fetch failed: ${message}`, 'FETCH_ERROR', true);
        }

        // Strip HTML tags for cleaner text content
        let text = responseText;
        if (contentType.includes('text/html')) {
            text = responseText
                .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
                .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                .replace(/<[^>]+>/g, ' ')
                .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
                .replace(/\s{3,}/g, '\n\n')
                .trim();
        }

        // Focus on selector hint if provided
        if (selector && text.length > (maxChars as number)) {
            const selectorLower = selector.toLowerCase();
            const idx = text.toLowerCase().indexOf(selectorLower);
            if (idx !== -1) {
                const start = Math.max(0, idx - 200);
                text = text.slice(start, start + (maxChars as number));
            }
        }

        if (text.length > (maxChars as number)) {
            text = text.slice(0, maxChars as number) + '\n\n[TRUNCATED]';
        }

        return ok({
            url: rawUrl,
            statusCode,
            contentType,
            charCount: text.length,
            content: text,
        });
    },
);
