/**
 * mcp_fetch capability
 *
 * Makes HTTP requests to MCP-compatible services — including localhost and
 * private-network endpoints that web_fetch intentionally blocks.
 *
 * Designed for:
 *   • Apache Superset (dashboards, datasets, SQL lab)
 *   • Any local REST/MCP server reachable from the LENS server host
 *   • Auth flows: JWT, Bearer token, Basic auth, API-key header
 *
 * Toolset: 'mcp' — enable by adding "mcp" to LENS_ENABLED_TOOLSETS.
 */

import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { CAPABILITY_NAMES } from '../../constants.js';

const MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MB
const FETCH_TIMEOUT_MS   = 20_000;

registerCapability(
    {
        name: CAPABILITY_NAMES.MCP_FETCH,
        description:
            'Make an authenticated HTTP request to a local or remote MCP-compatible service ' +
            '(including localhost endpoints). Supports GET, POST, PUT, PATCH, DELETE. ' +
            'Use this to call Apache Superset, local REST APIs, or any MCP server: ' +
            'first POST to the auth endpoint to get a token, then call data endpoints with that token. ' +
            'Returns the full response body as text or parsed JSON.',
        inputSchema: {
            type: 'object',
            properties: {
                url: {
                    type: 'string',
                    description:
                        'Full URL to call. Localhost and private IPs are allowed. ' +
                        'Examples: http://localhost:5008/api/v1/security/login  ' +
                        'or https://my-superset.example.com/api/v1/dashboard/',
                },
                method: {
                    type: 'string',
                    enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
                    default: 'GET',
                    description: 'HTTP method. Default: GET.',
                },
                headers: {
                    type: 'object',
                    description:
                        'Key/value HTTP headers. Use to pass Authorization, Content-Type, X-Api-Key, etc. ' +
                        'Example: {"Authorization": "Bearer <token>", "Content-Type": "application/json"}',
                    additionalProperties: { type: 'string' },
                },
                body: {
                    description:
                        'Request body. Pass a JSON object (will be serialized automatically) or a plain string.',
                },
                maxChars: {
                    type: 'integer',
                    description: 'Maximum characters to return from the response body. Default: 16000.',
                    default: 16000,
                    minimum: 100,
                    maximum: 64000,
                },
            },
            required: ['url'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        observedContent: true,
        toolset: 'mcp',
        maxOutputChars: 64000,
        requires: {
            toolsets: ['mcp'],
        },
        setup: {
            missingMessage:
                'MCP connector requires the "mcp" toolset. ' +
                'Add "mcp" to the LENS_ENABLED_TOOLSETS environment variable and restart LENS.',
            instructions:
                'Set LENS_ENABLED_TOOLSETS=mcp (or append ",mcp" to the existing value) in your .env file, then restart the LENS server. No API key is needed.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const {
            url: rawUrl,
            method = 'GET',
            headers: inputHeaders = {},
            body: inputBody,
            maxChars = 16000,
        } = call.input as {
            url: string;
            method?: string;
            headers?: Record<string, string>;
            body?: unknown;
            maxChars?: number;
        };

        let parsedUrl: URL;
        try {
            parsedUrl = new URL(rawUrl);
        } catch {
            return fail(`Invalid URL: "${rawUrl}"`, 'INVALID_INPUT', false);
        }

        if (!['https:', 'http:'].includes(parsedUrl.protocol)) {
            return fail(
                `Only http/https URLs are supported, got: ${parsedUrl.protocol}`,
                'INVALID_INPUT',
                false,
            );
        }

        // Build headers — always include Content-Type for non-GET with a body
        const headers: Record<string, string> = {
            'User-Agent': 'LENS-MCP-Connector/1.0',
            Accept: 'application/json, text/plain, */*',
            ...(inputHeaders || {}),
        };

        let serializedBody: string | undefined;
        if (inputBody !== undefined && inputBody !== null) {
            if (typeof inputBody === 'string') {
                serializedBody = inputBody;
                if (!headers['Content-Type']) headers['Content-Type'] = 'text/plain';
            } else {
                serializedBody = JSON.stringify(inputBody);
                if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
            }
        }

        let responseText: string;
        let statusCode: number;
        let contentType: string;

        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

            const fetchOptions: RequestInit = {
                method: method.toUpperCase(),
                headers,
                signal: controller.signal,
            };
            if (serializedBody !== undefined && method.toUpperCase() !== 'GET') {
                fetchOptions.body = serializedBody;
            }

            const response = await fetch(parsedUrl.toString(), fetchOptions);
            clearTimeout(timeout);

            statusCode  = response.status;
            contentType = response.headers.get('content-type') ?? 'application/octet-stream';

            const buffer = await response.arrayBuffer();
            const raw    = Buffer.from(buffer.slice(0, MAX_RESPONSE_BYTES)).toString('utf-8');
            responseText = buffer.byteLength > MAX_RESPONSE_BYTES
                ? raw + '\n\n[TRUNCATED — response exceeded 1 MB]'
                : raw;

            if (!response.ok) {
                return fail(
                    `HTTP ${statusCode} from ${rawUrl}: ${responseText.slice(0, 500)}`,
                    'HTTP_ERROR',
                    false,
                );
            }
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            if (message.includes('aborted') || message.includes('timeout')) {
                return fail(`Request timed out after ${FETCH_TIMEOUT_MS / 1000}s: ${rawUrl}`, 'TIMEOUT', true);
            }
            return fail(`Fetch failed for ${rawUrl}: ${message}`, 'FETCH_ERROR', true);
        }

        // Parse JSON for cleaner output
        let parsedJson: unknown = null;
        if (contentType.includes('application/json')) {
            try { parsedJson = JSON.parse(responseText); } catch { /* keep raw text */ }
        }

        const output = parsedJson !== null
            ? JSON.stringify(parsedJson, null, 2)
            : responseText;

        const truncated = output.length > maxChars
            ? output.slice(0, maxChars) + '\n\n[TRUNCATED]'
            : output;

        return ok({
            url:         rawUrl,
            method:      method.toUpperCase(),
            statusCode,
            contentType,
            charCount:   truncated.length,
            body:        parsedJson ?? null,
            bodyText:    truncated,
        });
    },
);
