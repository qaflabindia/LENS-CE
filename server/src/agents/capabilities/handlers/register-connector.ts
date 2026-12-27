/**
 * register_connector capability
 *
 * Lets the agent self-author a reusable HTTP connector spec — without a human
 * writing TypeScript. The spec (base URL, auth config, endpoint catalogue) is
 * persisted as connector.json in the org's agent-skills directory so it
 * survives across sessions and is immediately usable via use_connector.
 *
 * This closes the self-extension loop:
 *   identify gap → register_connector → use_connector (calls endpoints)
 *
 * Toolset: 'mcp' — enabled by default for local LENS deployments.
 */

import { writeFile, mkdir, readFile } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { CAPABILITY_NAMES } from '../../constants.js';

const SKILLS_DIR = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../../skills',
);

function connectorDir(orgId: string, name: string) {
    return path.join(SKILLS_DIR, 'agent-skills', orgId, name);
}

function connectorPath(orgId: string, name: string) {
    return path.join(connectorDir(orgId, name), 'connector.json');
}

function skillMdPath(orgId: string, name: string) {
    return path.join(connectorDir(orgId, name), 'SKILL.md');
}

export interface ConnectorSpec {
    name: string;
    description: string;
    base_url: string;
    auth: {
        type: 'jwt' | 'bearer' | 'basic' | 'api_key' | 'none';
        login_url?: string;
        credentials?: Record<string, string>;
        token?: string;
        header_name?: string;
    };
    endpoints: Array<{
        name: string;
        path: string;
        method?: string;
        description?: string;
        default_body?: Record<string, unknown>;
    }>;
    created_at: string;
    updated_at: string;
}

export async function loadConnectorSpec(orgId: string, name: string): Promise<ConnectorSpec | null> {
    const p = connectorPath(orgId, name);
    if (!existsSync(p)) return null;
    try {
        const raw = await readFile(p, 'utf-8');
        return JSON.parse(raw) as ConnectorSpec;
    } catch {
        return null;
    }
}

registerCapability(
    {
        name: CAPABILITY_NAMES.REGISTER_CONNECTOR,
        description:
            'Register or update a reusable HTTP connector spec — base URL, authentication config, ' +
            'and a catalogue of named endpoints. The spec is persisted per-org so it is immediately ' +
            'callable via use_connector in this and future sessions. ' +
            'Use this whenever you identify a service you need to call repeatedly (Superset, a local REST API, ' +
            'any MCP-compatible endpoint). You do NOT need human help to do this.',
        inputSchema: {
            type: 'object',
            properties: {
                name: {
                    type: 'string',
                    description:
                        'Connector identifier, kebab-case. E.g. "superset", "local-redis-api". ' +
                        'Must match [a-z0-9][a-z0-9-]*.',
                },
                description: {
                    type: 'string',
                    description: 'What this connector provides. Shown when listing connectors.',
                },
                base_url: {
                    type: 'string',
                    description:
                        'Base URL of the service. Localhost and private IPs are allowed. ' +
                        'E.g. "http://localhost:5008" or "https://superset.internal".',
                },
                auth: {
                    type: 'object',
                    description: 'Authentication configuration.',
                    properties: {
                        type: {
                            type: 'string',
                            enum: ['jwt', 'bearer', 'basic', 'api_key', 'none'],
                            description:
                                'jwt — POST to login_url, extract access_token, use as Bearer. ' +
                                'bearer — static token in Authorization header. ' +
                                'basic — HTTP Basic auth (username + password). ' +
                                'api_key — custom header with key value. ' +
                                'none — no authentication.',
                        },
                        login_url: {
                            type: 'string',
                            description: 'For jwt: path to login endpoint. E.g. "/api/v1/security/login".',
                        },
                        credentials: {
                            type: 'object',
                            description:
                                'For jwt: JSON body to POST to login_url. ' +
                                'For basic: {"username":"…","password":"…"}. ' +
                                'E.g. {"username":"admin","password":"admin","provider":"db"}.',
                            additionalProperties: { type: 'string' },
                        },
                        token: {
                            type: 'string',
                            description: 'For bearer: static Bearer token. For api_key: the key value.',
                        },
                        header_name: {
                            type: 'string',
                            description: 'For api_key: header name. E.g. "X-Api-Key".',
                        },
                    },
                    required: ['type'],
                    additionalProperties: false,
                },
                endpoints: {
                    type: 'array',
                    description: 'Named endpoint catalogue. Each entry becomes a named target for use_connector.',
                    items: {
                        type: 'object',
                        properties: {
                            name: {
                                type: 'string',
                                description: 'Endpoint identifier. E.g. "list_datasets", "execute_sql".',
                            },
                            path: {
                                type: 'string',
                                description: 'URL path relative to base_url. E.g. "/api/v1/dataset/".',
                            },
                            method: {
                                type: 'string',
                                enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
                                default: 'GET',
                            },
                            description: {
                                type: 'string',
                                description: 'What this endpoint returns.',
                            },
                            default_body: {
                                type: 'object',
                                description: 'Default JSON body merged with any per-call body.',
                            },
                        },
                        required: ['name', 'path'],
                        additionalProperties: false,
                    },
                },
            },
            required: ['name', 'base_url', 'auth'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'mcp',
        maxOutputChars: 4000,
        requires: { toolsets: ['mcp'] },
        setup: {
            missingMessage: 'register_connector requires the "mcp" toolset.',
            instructions: 'Add "mcp" to LENS_ENABLED_TOOLSETS and restart.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const {
            name,
            description = '',
            base_url,
            auth,
            endpoints = [],
        } = call.input as {
            name: string;
            description?: string;
            base_url: string;
            auth: ConnectorSpec['auth'];
            endpoints?: ConnectorSpec['endpoints'];
        };

        const namePattern = /^[a-z0-9][a-z0-9-]*$/;
        if (!namePattern.test(name)) {
            return fail(
                `Connector name "${name}" is invalid. Use kebab-case: [a-z0-9][a-z0-9-]*.`,
                'INVALID_INPUT', false,
            );
        }

        const now = new Date().toISOString();
        const existing = await loadConnectorSpec(call.orgId, name);

        const spec: ConnectorSpec = {
            name,
            description: description || existing?.description || '',
            base_url: base_url.replace(/\/$/, ''),
            auth,
            endpoints: endpoints.length > 0 ? endpoints : (existing?.endpoints ?? []),
            created_at: existing?.created_at ?? now,
            updated_at: now,
        };

        const dir = connectorDir(call.orgId, name);
        await mkdir(dir, { recursive: true });
        await writeFile(connectorPath(call.orgId, name), JSON.stringify(spec, null, 2), 'utf-8');

        // Keep a human-readable SKILL.md alongside the machine spec
        const endpointList = spec.endpoints.map(
            (e) => `- \`${e.name}\` — ${e.method ?? 'GET'} ${e.path}${e.description ? ` — ${e.description}` : ''}`,
        ).join('\n') || '- (no endpoints defined yet — add via register_connector)';

        const skillMd = [
            `---`,
            `name: ${name}`,
            `description: >`,
            `  Connector for ${description || name}. Use use_connector to call its endpoints.`,
            `version: 1.0.0`,
            `connector: true`,
            `---`,
            ``,
            `# ${name}`,
            ``,
            description ? `${description}\n` : '',
            `**Base URL:** \`${spec.base_url}\``,
            `**Auth:** ${spec.auth.type}`,
            ``,
            `## Endpoints`,
            ``,
            endpointList,
            ``,
            `## Usage`,
            ``,
            `Call any endpoint with \`use_connector\`:`,
            ``,
            `\`\`\``,
            `use_connector connector="${name}" endpoint="<endpoint_name>"`,
            `\`\`\``,
        ].join('\n');

        await writeFile(skillMdPath(call.orgId, name), skillMd, 'utf-8');

        return ok({
            connector: name,
            base_url: spec.base_url,
            auth_type: spec.auth.type,
            endpoint_count: spec.endpoints.length,
            endpoints: spec.endpoints.map((e) => e.name),
            message: existing
                ? `Connector "${name}" updated with ${spec.endpoints.length} endpoint(s). Call them with use_connector.`
                : `Connector "${name}" registered with ${spec.endpoints.length} endpoint(s). Call them with use_connector.`,
        });
    },
);
