/**
 * use_connector capability
 *
 * Executes a named endpoint from a connector spec previously registered with
 * register_connector. Handles the full auth flow automatically:
 *   jwt    → POST to login_url, extract access_token, use as Bearer
 *   bearer → static token in Authorization header
 *   basic  → HTTP Basic auth from stored credentials
 *   api_key→ custom header (header_name: token)
 *   none   → unauthenticated
 *
 * The agent can call this immediately after register_connector — no human
 * involvement needed.
 */

import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { loadConnectorSpec } from './register-connector.js';

const FETCH_TIMEOUT_MS   = 20_000;
const MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MB

async function resolveAuthHeader(
    spec: Awaited<ReturnType<typeof loadConnectorSpec>>,
): Promise<Record<string, string>> {
    if (!spec) return {};

    const { auth, base_url } = spec;

    if (auth.type === 'none') return {};

    if (auth.type === 'bearer') {
        if (!auth.token) return {};
        return { Authorization: `Bearer ${auth.token}` };
    }

    if (auth.type === 'api_key') {
        if (!auth.token || !auth.header_name) return {};
        return { [auth.header_name]: auth.token };
    }

    if (auth.type === 'basic') {
        const creds = auth.credentials ?? {};
        const encoded = Buffer.from(`${creds.username ?? ''}:${creds.password ?? ''}`).toString('base64');
        return { Authorization: `Basic ${encoded}` };
    }

    if (auth.type === 'jwt') {
        if (!auth.login_url || !auth.credentials) return {};

        const loginUrl = auth.login_url.startsWith('http')
            ? auth.login_url
            : `${base_url}${auth.login_url}`;

        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

            const resp = await fetch(loginUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'User-Agent': 'LENS-MCP-Connector/1.0',
                },
                body: JSON.stringify(auth.credentials),
                signal: controller.signal,
            });

            clearTimeout(timeout);

            if (!resp.ok) {
                return {};
            }

            const json = await resp.json() as Record<string, unknown>;
            const token = json.access_token ?? json.token ?? json.jwt ?? json.id_token;
            if (typeof token === 'string') {
                return { Authorization: `Bearer ${token}` };
            }
        } catch {
            // auth failure — caller will get a 401 and can surface the error
        }
    }

    return {};
}

async function doFetch(
    url: string,
    method: string,
    headers: Record<string, string>,
    body?: unknown,
): Promise<{ statusCode: number; contentType: string; text: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    const fetchOptions: RequestInit = {
        method: method.toUpperCase(),
        headers: {
            'User-Agent': 'LENS-MCP-Connector/1.0',
            Accept: 'application/json, text/plain, */*',
            ...headers,
        },
        signal: controller.signal,
    };

    if (body !== undefined && method.toUpperCase() !== 'GET') {
        const serialized = typeof body === 'string' ? body : JSON.stringify(body);
        fetchOptions.body = serialized;
        if (!(headers['Content-Type'] || headers['content-type'])) {
            (fetchOptions.headers as Record<string, string>)['Content-Type'] = 'application/json';
        }
    }

    const resp = await fetch(url, fetchOptions);
    clearTimeout(timeout);

    const contentType = resp.headers.get('content-type') ?? 'application/octet-stream';
    const buffer = await resp.arrayBuffer();
    const raw = Buffer.from(buffer.slice(0, MAX_RESPONSE_BYTES)).toString('utf-8');
    const text = buffer.byteLength > MAX_RESPONSE_BYTES
        ? raw + '\n[TRUNCATED — response exceeded 1 MB]'
        : raw;

    return { statusCode: resp.status, contentType, text };
}

registerCapability(
    {
        name: CAPABILITY_NAMES.USE_CONNECTOR,
        description:
            'Call a named endpoint from a connector registered with register_connector. ' +
            'Handles JWT login, Bearer, Basic, and API-key auth automatically — ' +
            'you never need to manage tokens manually. ' +
            'The endpoint can be a named shortcut (e.g. "list_datasets") or a raw path (e.g. "/api/v1/dataset/"). ' +
            'Use this to query Superset dashboards and datasets, call local REST APIs, ' +
            'or invoke any MCP-compatible service you have registered.',
        inputSchema: {
            type: 'object',
            properties: {
                connector: {
                    type: 'string',
                    description: 'Connector name as registered with register_connector. E.g. "superset".',
                },
                endpoint: {
                    type: 'string',
                    description:
                        'Named endpoint (from connector catalogue) OR a raw path. ' +
                        'E.g. "list_datasets" or "/api/v1/dataset/?q=(page:0,page_size:100)".',
                },
                method: {
                    type: 'string',
                    enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
                    description: 'HTTP method override. Defaults to the endpoint definition or GET.',
                },
                params: {
                    type: 'object',
                    description: 'Query-string parameters appended to the URL.',
                    additionalProperties: { type: 'string' },
                },
                body: {
                    description:
                        'Request body for POST/PUT/PATCH. Merged with any default_body from the endpoint definition.',
                },
                extra_headers: {
                    type: 'object',
                    description: 'Additional headers merged with auto-generated auth headers.',
                    additionalProperties: { type: 'string' },
                },
                maxChars: {
                    type: 'integer',
                    description: 'Maximum response characters to return. Default 16000.',
                    default: 16000,
                    minimum: 100,
                    maximum: 64000,
                },
            },
            required: ['connector'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'mcp',
        maxOutputChars: 64000,
        requires: { toolsets: ['mcp'] },
        setup: {
            missingMessage: 'use_connector requires the "mcp" toolset.',
            instructions: 'Add "mcp" to LENS_ENABLED_TOOLSETS and restart.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const {
            connector: connectorName,
            endpoint: endpointRef,
            method: methodOverride,
            params,
            body: inputBody,
            extra_headers: extraHeaders = {},
            maxChars = 16000,
        } = call.input as {
            connector: string;
            endpoint?: string;
            method?: string;
            params?: Record<string, string>;
            body?: unknown;
            extra_headers?: Record<string, string>;
            maxChars?: number;
        };

        const spec = await loadConnectorSpec(call.orgId, connectorName);
        if (!spec) {
            return fail(
                `Connector "${connectorName}" is not registered. ` +
                `Call register_connector first to set it up — you can do this autonomously.`,
                'NOT_FOUND', false,
            );
        }

        // Resolve endpoint
        let resolvedPath: string;
        let resolvedMethod: string = 'GET';
        let defaultBody: Record<string, unknown> | undefined;

        if (!endpointRef) {
            // No endpoint specified — call base_url itself
            resolvedPath = '/';
        } else if (endpointRef.startsWith('/') || endpointRef.startsWith('http')) {
            // Raw path or full URL
            resolvedPath = endpointRef;
        } else {
            // Named endpoint lookup
            const ep = spec.endpoints.find((e) => e.name === endpointRef);
            if (!ep) {
                const names = spec.endpoints.map((e) => e.name).join(', ') || '(none)';
                return fail(
                    `Endpoint "${endpointRef}" not found in connector "${connectorName}". ` +
                    `Available endpoints: ${names}. ` +
                    `You can also pass a raw path like "/api/v1/dataset/".`,
                    'NOT_FOUND', false,
                );
            }
            resolvedPath = ep.path;
            resolvedMethod = ep.method ?? 'GET';
            defaultBody = ep.default_body;
        }

        const method = (methodOverride ?? resolvedMethod).toUpperCase();

        // Build URL
        const base = spec.base_url.replace(/\/$/, '');
        const pathPart = resolvedPath.startsWith('http')
            ? resolvedPath
            : `${base}${resolvedPath.startsWith('/') ? '' : '/'}${resolvedPath}`;

        let finalUrl = pathPart;
        if (params && Object.keys(params).length > 0) {
            const qs = new URLSearchParams(params).toString();
            finalUrl = `${pathPart}${pathPart.includes('?') ? '&' : '?'}${qs}`;
        }

        // Resolve auth
        const authHeaders = await resolveAuthHeader(spec);

        // Merge body
        const mergedBody =
            inputBody !== undefined
                ? (defaultBody
                    ? { ...(defaultBody as object), ...(inputBody as object) }
                    : inputBody)
                : defaultBody;

        const headers: Record<string, string> = {
            ...authHeaders,
            ...(extraHeaders || {}),
        };

        let result: { statusCode: number; contentType: string; text: string };
        try {
            result = await doFetch(finalUrl, method, headers, method !== 'GET' ? mergedBody : undefined);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes('aborted') || msg.includes('timeout')) {
                return fail(`Request timed out after ${FETCH_TIMEOUT_MS / 1000}s: ${finalUrl}`, 'TIMEOUT', true);
            }
            return fail(`Network error calling ${finalUrl}: ${msg}`, 'FETCH_ERROR', true);
        }

        const { statusCode, contentType, text } = result;

        if (statusCode >= 400) {
            const preview = text.slice(0, 500);
            if (statusCode === 401) {
                return fail(
                    `Authentication failed (HTTP 401) for connector "${connectorName}". ` +
                    `Check the auth credentials in the connector spec and update with register_connector if needed. ` +
                    `Response: ${preview}`,
                    'AUTH_ERROR', false,
                );
            }
            return fail(
                `HTTP ${statusCode} from ${finalUrl}: ${preview}`,
                'HTTP_ERROR', false,
            );
        }

        // Parse JSON
        let parsedJson: unknown = null;
        if (contentType.includes('application/json')) {
            try { parsedJson = JSON.parse(text); } catch { /* keep raw */ }
        }

        const bodyOutput = parsedJson !== null
            ? JSON.stringify(parsedJson, null, 2)
            : text;

        const truncated = bodyOutput.length > maxChars
            ? bodyOutput.slice(0, maxChars) + '\n[TRUNCATED]'
            : bodyOutput;

        return ok({
            connector: connectorName,
            url: finalUrl,
            method,
            statusCode,
            contentType,
            charCount: truncated.length,
            body: parsedJson ?? null,
            bodyText: truncated,
        });
    },
);
