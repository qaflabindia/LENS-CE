/**
 * add_mcp_server capability
 *
 * Lets the agent self-register any MCP server — just like adding an entry to
 * Claude Code's mcp_servers settings block.  The agent provides the transport
 * config (HTTP URL or stdio command); LENS connects, runs initialize + tools/list,
 * persists the record, and returns the discovered tool manifest.
 *
 * From that point on, the agent can call list_mcp_tools (see what's available)
 * and call_mcp_tool (invoke any discovered tool) without re-registering.
 *
 * This is the agent-facing equivalent of:
 *   ~/.claude/settings.json  →  "mcp_servers": { "superset": { "type": "sse", "url": "..." } }
 */

import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { connectAndRegister, type McpTransport } from '../../mcp/mcp-server-registry.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.ADD_MCP_SERVER,
        description:
            'Register an MCP server with LENS so its tools can be discovered and called. ' +
            'Provide the transport type and connection config. ' +
            'LENS will connect to the server, call initialize + tools/list, and cache the tool manifest. ' +
            'After registration, use list_mcp_tools to see available tools and call_mcp_tool to invoke them. ' +
            'Example: register the Superset MCP server running on localhost:5008 with transport "sse".',
        inputSchema: {
            type: 'object',
            properties: {
                name: {
                    type: 'string',
                    description:
                        'Unique identifier for this MCP server, kebab-case. ' +
                        'E.g. "superset", "filesystem", "github". ' +
                        'Must match [a-z0-9][a-z0-9-]*.',
                },
                transport: {
                    type: 'string',
                    enum: ['http', 'sse', 'stdio'],
                    description:
                        'Connection transport. ' +
                        '"http" or "sse" — MCP server exposes an HTTP endpoint; provide url. ' +
                        '"stdio" — MCP server is a subprocess; provide command (and optionally args, env).',
                },
                url: {
                    type: 'string',
                    description:
                        'For http/sse transport: full URL to the MCP endpoint. ' +
                        'Localhost and private IPs are allowed. ' +
                        'E.g. "http://localhost:5008/mcp" or "http://localhost:3001/sse".',
                },
                command: {
                    type: 'string',
                    description:
                        'For stdio transport: executable to spawn. ' +
                        'E.g. "npx", "uvx", "python3", "/usr/local/bin/mcp-server".',
                },
                args: {
                    type: 'array',
                    items: { type: 'string' },
                    description:
                        'For stdio transport: arguments passed to command. ' +
                        'E.g. ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"].',
                },
                allowedEnvVars: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'For stdio transport: names of environment variables from the server process to forward to the subprocess. Values are resolved at runtime — do not pass secrets directly.',
                },
                headers: {
                    type: 'object',
                    additionalProperties: { type: 'string' },
                    description:
                        'For http/sse transport: extra HTTP headers sent with every request. ' +
                        'Use for Authorization or API keys.',
                },
                description: {
                    type: 'string',
                    description: 'Human-readable description of what this MCP server provides.',
                },
            },
            required: ['name', 'transport'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'mcp',
        maxOutputChars: 8000,
        requires: { toolsets: ['mcp'] },
        setup: {
            missingMessage: 'add_mcp_server requires the "mcp" toolset.',
            instructions: 'Add "mcp" to LENS_ENABLED_TOOLSETS and restart.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const {
            name,
            transport,
            url,
            command,
            args = [],
            allowedEnvVars = [],
            headers = {},
            description = '',
        } = call.input as {
            name: string;
            transport: McpTransport;
            url?: string;
            command?: string;
            args?: string[];
            allowedEnvVars?: string[];
            headers?: Record<string, string>;
            description?: string;
        };

        // Validate name
        if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
            return fail(
                `Server name "${name}" is invalid. Use kebab-case: [a-z0-9][a-z0-9-]*.`,
                'INVALID_INPUT', false,
            );
        }

        // Validate transport requirements
        if ((transport === 'http' || transport === 'sse') && !url) {
            return fail(
                `Transport "${transport}" requires a url. E.g. "http://localhost:5008/mcp".`,
                'INVALID_INPUT', false,
            );
        }
        if (transport === 'stdio' && !command) {
            return fail(
                'Transport "stdio" requires a command. E.g. "npx" with args ["-y", "@modelcontextprotocol/server-filesystem", "/path"].',
                'INVALID_INPUT', false,
            );
        }

        let record;
        try {
            record = await connectAndRegister(call.orgId, {
                name,
                transport,
                url,
                command,
                args,
                allowedEnvVars,
                headers,
                description,
            });
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            return fail(
                `Failed to connect to MCP server "${name}": ${msg}. ` +
                `Check that the server is running and the ${transport === 'stdio' ? 'command is valid' : 'URL is reachable'}.`,
                'CONNECTION_ERROR', true,
            );
        }

        const toolList = record.tools.map((t) => ({
            name: t.name,
            description: t.description ?? '',
        }));

        return ok({
            server: name,
            serverInfo: record.serverInfo,
            transport,
            ...(url ? { url } : {}),
            ...(command ? { command } : {}),
            toolCount: record.tools.length,
            tools: toolList,
            message:
                `MCP server "${name}" registered — ${record.tools.length} tool(s) discovered. ` +
                `Use list_mcp_tools to browse them and call_mcp_tool to invoke any tool.`,
        });
    },
);
