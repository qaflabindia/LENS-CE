/**
 * call_mcp_tool capability
 *
 * Invokes any tool discovered from a registered MCP server.
 * Routes the call through the live MCP protocol client (tools/call JSON-RPC).
 *
 * The agent can either specify the server explicitly, or omit it to have LENS
 * auto-resolve from the cached tool manifest.  This mirrors Claude Code routing
 * a tool call to the MCP server that owns it.
 */

import prisma from '../../../lib/prisma.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { getClient, resolveToolServer, listAllTools } from '../../mcp/mcp-server-registry.js';
import { extractResultText } from '../../mcp/mcp-protocol-client.js';

export const ADMIN_MCP_TOOLS = new Set([
    // Flat holiday tools
    'lens_create_holiday_set',
    'lens_update_holiday_set',
    'lens_delete_holiday_set',
    'lens_add_holidays',
    'lens_update_holiday',
    'lens_delete_holiday',
    'lens_assign_holiday_set',
    // Domain holiday tools
    'lens.holiday_set.create',
    'lens.holiday_set.update',
    'lens.holiday_set.delete',
    'lens.holiday.add',
    'lens.holiday.update',
    'lens.holiday.delete',
    'lens.holiday_set.assign_user',
    // Schedule admin
    'lens_create_schedule',
    'lens_rollback_schedule',
    // Skills admin
    'lens_upsert_skill',
    'lens.skill.create',
    'lens.skill.update',
    'lens.skill.delete',
    // Session & memory admin
    'lens.session.cancel',
    'lens.memory.delete',
]);

registerCapability(
    {
        name: CAPABILITY_NAMES.CALL_MCP_TOOL,
        description:
            'Invoke any tool from a registered MCP server using the MCP tools/call protocol. ' +
            'If you know which server owns the tool, pass server; otherwise LENS auto-resolves it. ' +
            'Use list_mcp_tools first to discover available tools and their argument schemas. ' +
            'This is the main entry point for using Superset, filesystem tools, GitHub tools, ' +
            'or any other MCP-compatible service you have registered.',
        inputSchema: {
            type: 'object',
            properties: {
                server: {
                    type: 'string',
                    description:
                        'Name of the registered MCP server to call. ' +
                        'If omitted, LENS resolves the server from the tool name (fails if ambiguous).',
                },
                tool: {
                    type: 'string',
                    description:
                        'Exact tool name as returned by list_mcp_tools. ' +
                        'E.g. "execute_sql_query", "list_dashboards", "read_file".',
                },
                arguments: {
                    type: 'object',
                    description:
                        'Arguments to pass to the tool. Must match the tool\'s inputSchema. ' +
                        'Check list_mcp_tools with include_schemas:true to see the exact schema.',
                    additionalProperties: true,
                },
                maxChars: {
                    type: 'integer',
                    description: 'Maximum response characters to return. Default 16000.',
                    default: 16000,
                    minimum: 100,
                    maximum: 64000,
                },
            },
            required: ['tool'],
            additionalProperties: false,
        },
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        observedContent: true,
        toolset: 'mcp',
        maxOutputChars: 64000,
        requires: { toolsets: ['mcp'] },
        setup: {
            missingMessage: 'call_mcp_tool requires the "mcp" toolset.',
            instructions: 'Add "mcp" to LENS_ENABLED_TOOLSETS and restart.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const {
            server: serverNameHint,
            tool: toolName,
            arguments: toolArgs = {},
            maxChars = 16000,
        } = call.input as {
            server?: string;
            tool: string;
            arguments?: Record<string, unknown>;
            maxChars?: number;
        };

        // RBAC validation for administrative MCP tools
        if (ADMIN_MCP_TOOLS.has(toolName)) {
            let isAuthorizedAdmin = call.callerRole === 'ADMIN' || call.callerRole === 'SOVEREIGN_ADMIN';
            if (!isAuthorizedAdmin && call.workspaceUserId) {
                try {
                    const user = await prisma.user.findUnique({
                        where: { id: call.workspaceUserId },
                        select: { role: true },
                    });
                    if (user && (user.role === 'ADMIN' || user.role === 'SOVEREIGN_ADMIN')) {
                        isAuthorizedAdmin = true;
                    }
                } catch {
                    // ignore in mock/test environment
                }
            }
            if (!isAuthorizedAdmin && call.taskId) {
                try {
                    const task = await prisma.task.findUnique({
                        where: { id: call.taskId },
                        select: { createdById: true },
                    });
                    if (task?.createdById) {
                        const creator = await prisma.user.findUnique({
                            where: { id: task.createdById },
                            select: { role: true },
                        });
                        if (creator && (creator.role === 'ADMIN' || creator.role === 'SOVEREIGN_ADMIN')) {
                            isAuthorizedAdmin = true;
                        }
                    }
                } catch {
                    // ignore in mock/test environment
                }
            }

            if (!isAuthorizedAdmin) {
                return fail(
                    `Permission denied: Administrative tool "${toolName}" requires an ADMIN or SOVEREIGN_ADMIN role or an administrative task assignment.`,
                    'PERMISSION_DENIED',
                    false,
                );
            }
        }

        // Resolve server
        let serverName = serverNameHint;
        if (!serverName) {
            const resolved = await resolveToolServer(call.orgId, toolName);
            if (!resolved) {
                const allTools = await listAllTools(call.orgId);
                if (allTools.length === 0) {
                    return fail(
                        'No MCP servers registered. Use add_mcp_server to connect one first.',
                        'NOT_FOUND', false,
                    );
                }
                const toolNames = allTools.map((t) => t.name).slice(0, 20).join(', ');
                return fail(
                    `Tool "${toolName}" was not found in any registered MCP server. ` +
                    `Available tools: ${toolNames}${allTools.length > 20 ? ' (and more)' : ''}. ` +
                    `Use list_mcp_tools to browse all available tools.`,
                    'NOT_FOUND', false,
                );
            }
            serverName = resolved;
        }

        // Get live client
        const client = await getClient(call.orgId, serverName);
        if (!client) {
            return fail(
                `MCP server "${serverName}" is not registered. ` +
                `Use add_mcp_server to connect it first.`,
                'NOT_FOUND', false,
            );
        }

        // Invoke the tool
        let result;
        try {
            result = await client.callTool(toolName, toolArgs as Record<string, unknown>);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes('timed out') || msg.includes('aborted')) {
                return fail(
                    `MCP tool call timed out: ${serverName}.${toolName}`,
                    'TIMEOUT', true,
                );
            }
            return fail(
                `MCP tool "${toolName}" on server "${serverName}" failed: ${msg}`,
                'TOOL_ERROR', false,
            );
        }

        if (result.isError) {
            const errText = extractResultText(result);
            return fail(
                `MCP tool "${toolName}" returned an error: ${errText.slice(0, 500)}`,
                'TOOL_ERROR', false,
            );
        }

        const fullText = extractResultText(result);
        const text = fullText.length > maxChars
            ? fullText.slice(0, maxChars) + '\n[TRUNCATED]'
            : fullText;

        return ok({
            server: serverName,
            tool: toolName,
            charCount: text.length,
            result: text,
        });
    },
);
