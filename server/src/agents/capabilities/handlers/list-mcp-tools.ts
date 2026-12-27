/**
 * list_mcp_tools capability
 *
 * Returns the tool manifest from all registered MCP servers (or a specific one).
 * Uses cached discovery results from the last add_mcp_server / connect — does
 * not re-query the servers on every call (use refresh:true to force re-discovery).
 *
 * Equivalent to Claude Code listing the tools from connected MCP servers in its
 * tool palette, grouped by server.
 */

import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { listAllTools, listRegisteredServers, connectAndRegister } from '../../mcp/mcp-server-registry.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.LIST_MCP_TOOLS,
        description:
            'List all tools available from registered MCP servers. ' +
            'Returns tool names, descriptions, and input schemas grouped by server. ' +
            'Use this to discover what tools are available before calling call_mcp_tool. ' +
            'Optionally filter by server name, or pass refresh:true to re-query servers and update the cache.',
        inputSchema: {
            type: 'object',
            properties: {
                server: {
                    type: 'string',
                    description: 'Filter to tools from this server only. Omit to list all servers.',
                },
                refresh: {
                    type: 'boolean',
                    description:
                        'If true, reconnect to server(s) and re-run tools/list to refresh the cached manifest. ' +
                        'Use when a server has been updated since it was registered.',
                    default: false,
                },
                include_schemas: {
                    type: 'boolean',
                    description: 'If true, include the full inputSchema for each tool. Default false.',
                    default: false,
                },
            },
            additionalProperties: false,
        },
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'mcp',
        maxOutputChars: 32000,
        requires: { toolsets: ['mcp'] },
        setup: {
            missingMessage: 'list_mcp_tools requires the "mcp" toolset.',
            instructions: 'Add "mcp" to LENS_ENABLED_TOOLSETS and restart.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const {
            server: serverFilter,
            refresh = false,
            include_schemas = false,
        } = (call.input ?? {}) as {
            server?: string;
            refresh?: boolean;
            include_schemas?: boolean;
        };

        const registeredServers = await listRegisteredServers(call.orgId);

        if (registeredServers.length === 0) {
            return fail(
                'No MCP servers registered for this org. ' +
                'Use add_mcp_server to connect an MCP server first. ' +
                'Example: add_mcp_server name="superset" transport="sse" url="http://localhost:5008/mcp"',
                'NOT_FOUND', false,
            );
        }

        const targetServers = serverFilter
            ? registeredServers.filter((s) => s.config.name === serverFilter)
            : registeredServers;

        if (serverFilter && targetServers.length === 0) {
            const names = registeredServers.map((s) => s.config.name).join(', ');
            return fail(
                `MCP server "${serverFilter}" is not registered. ` +
                `Registered servers: ${names}. ` +
                `Use add_mcp_server to register it first.`,
                'NOT_FOUND', false,
            );
        }

        // Optionally refresh tool manifests by reconnecting
        if (refresh) {
            for (const srv of targetServers) {
                try {
                    await connectAndRegister(call.orgId, {
                        name: srv.config.name,
                        transport: srv.config.transport,
                        url: srv.config.url,
                        command: srv.config.command,
                        args: srv.config.args,
                        allowedEnvVars: srv.config.allowedEnvVars,
                        headers: srv.config.headers,
                        description: srv.config.description,
                    });
                } catch {
                    // Non-fatal: return stale data for this server
                }
            }
        }

        const tools = await listAllTools(call.orgId, serverFilter);

        const byServer: Record<string, unknown[]> = {};
        for (const tool of tools) {
            if (!byServer[tool.server]) byServer[tool.server] = [];
            byServer[tool.server].push(
                include_schemas
                    ? { name: tool.name, description: tool.description ?? '', inputSchema: tool.inputSchema }
                    : { name: tool.name, description: tool.description ?? '' },
            );
        }

        return ok({
            serverCount: targetServers.length,
            toolCount: tools.length,
            servers: byServer,
            hint: 'Call any tool with: call_mcp_tool server="<server>" tool="<tool_name>" arguments={...}',
        });
    },
);
