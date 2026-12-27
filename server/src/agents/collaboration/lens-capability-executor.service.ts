/**
 * LensCapabilityExecutorService
 *
 * Pure dispatcher: looks up the registered handler for a capability name
 * and delegates execution to it. Schema, business logic, and service calls
 * live in the individual capability modules under capabilities/handlers/.
 *
 * To add a new capability:
 *   1. Create capabilities/handlers/<name>.ts
 *   2. Call registerCapability(schema, handler) at module scope
 *   3. Import the file in capabilities/handlers/index.ts
 *   No changes needed here.
 *
 * Capability Registry V2 — Hermes/Claude Code-style:
 *   1. Schema coercion  — coerces/validates tool args against schema before
 *      dispatch (Hermes model_tools.py line 503).
 *   2. Requirement gate — checks requires.toolsets, requires.envVars,
 *      requires.packages; returns CAPABILITY_UNAVAILABLE with setup payload.
 *   3. Runtime probe    — runs availabilityCheck() when defined.
 *   4. Fallback routing — auto-promotes to a registered fallback capability.
 *   5. MCP binding      — routes to MCP server tool when capability.mcp is set.
 */

// Side-effect import: triggers all registerCapability() calls at module scope.
import '../capabilities/handlers/index.js';
import { createRequire } from 'node:module';

import { CAPABILITY_NAMES } from '../constants.js';
import type {
    AgentCapabilityCall,
    AgentCapabilityResult,
    AgentCapability,
    CapabilityExecutionContext,
    CapabilityRequirements,
    CapabilitySetupInfo,
    CapabilityUnavailablePayload,
} from '../capabilities/capability.types.js';
import { taskCapabilityRegistry } from '../capabilities/capability.registry.js';
import { discoverCapabilityHandlers } from '../capabilities/handler-discovery.js';
import { toolsetAvailability } from '../capabilities/toolset-availability.service.js';
import { coerceToolInput } from '../capabilities/capability-input-coercer.js';
import { fail } from '../capabilities/helpers.js';
import { formatUnknownCapability } from '../capabilities/unknown-capability-hints.js';
import { getClient } from '../mcp/mcp-server-registry.js';
import { extractResultText } from '../mcp/mcp-protocol-client.js';
import {
    describeUnknownError,
    groundAgentErrorResult,
} from '../cognition/error-grounding.js';
import { getHubEntitlement } from '../../services/hub-entitlement.service.js';

// Re-export so callers that import CapabilityExecutionContext from this module
// continue to work without changes.
export type { CapabilityExecutionContext } from '../capabilities/capability.types.js';

const nodeRequire = createRequire(import.meta.url);

export class LensCapabilityExecutorService {
    async execute(
        call: AgentCapabilityCall,
        ctx: CapabilityExecutionContext,
    ): Promise<AgentCapabilityResult> {
        try {
            const result = await this.dispatch(call, ctx);
            return groundAgentErrorResult(result, {
                capabilityName: call.name,
                toolCallId: call.id,
            });
        } catch (error: unknown) {
            const message = describeUnknownError(error);
            const result = groundAgentErrorResult(
                fail(message, 'EXECUTION_ERROR', true),
                {
                    capabilityName: call.name,
                    toolCallId: call.id,
                    evidence: error instanceof Error ? error.stack ?? message : message,
                },
            );
            return {
                ...result,
                metadata: {
                    ...result.metadata,
                    diagnosticEvidence: error instanceof Error ? error.stack ?? message : message,
                },
            };
        }
    }

    private async dispatch(
        call: AgentCapabilityCall,
        ctx: CapabilityExecutionContext,
    ): Promise<AgentCapabilityResult> {
        await discoverCapabilityHandlers();

        const capability = taskCapabilityRegistry.get(call.name);
        if (!capability) {
            return fail(formatUnknownCapability(call.name), 'UNKNOWN_CAPABILITY', false);
        }

        // ── 0. Hub Entitlement Gate ───────────────────────────────────────────
        if (call.orgId) {
            try {
                const entitlement = await getHubEntitlement(call.orgId);
                if (!entitlement.hasAgenticAccess) {
                    return fail(
                        `Organization "${call.orgId}" is not entitled for agentic execution (${entitlement.tier}).`,
                        'ENTITLEMENT_INACTIVE',
                        false,
                    );
                }
            } catch (err: unknown) {
                if (process.env.NODE_ENV !== 'test') {
                    throw err;
                }
            }
        }

        // ── 0.5 RBAC Gate ─────────────────────────────────────────────────────
        const isAdmin = call.callerRole === 'ADMIN' || call.callerRole === 'SOVEREIGN_ADMIN';
        if (!isAdmin && capability.allowedRoles && capability.allowedRoles.length > 0) {
            if (call.agentRole && !capability.allowedRoles.includes(call.agentRole)) {
                return fail(
                    `Agent role "${call.agentRole}" is not authorized to execute capability "${call.name}". Allowed roles: ${capability.allowedRoles.join(', ')}.`,
                    'PERMISSION_DENIED',
                    false,
                );
            }
        }

        // ── 1. Schema coercion ────────────────────────────────────────────────
        // Mirrors Hermes model_tools.py line 503: coerce model tool args against
        // schema before dispatch. LLMs sometimes emit numbers as strings, etc.
        if (capability.inputSchema?.properties) {
            const coerced = coerceToolInput(capability.inputSchema, call.input);
            if (!coerced.ok) {
                return fail(
                    this.formatInputValidationFailure(call.name, capability, coerced.violations),
                    'INVALID_INPUT',
                    false,
                );
            }
            // Mutate call.input with coerced values for all downstream code.
            call = { ...call, input: coerced.input };
        }

        // ── 2. Requirement gate ───────────────────────────────────────────────
        const unavailable = await this.checkRequirements(
            call.name,
            capability.requires,
            capability.setup,
        );
        if (unavailable) {
            const fallback = this.findFallbackFor(unavailable.missingToolsets ?? []);
            if (fallback) {
                unavailable.fallbackCapability = fallback.name;
                const fallbackHandler = taskCapabilityRegistry.getHandler(fallback.name);
                if (fallbackHandler) {
                    const fallbackCall = { ...call, name: fallback.name };
                    try {
                        const result = await fallbackHandler(fallbackCall, ctx);
                        return this.applyCeiling({
                            ...result,
                            metadata: {
                                ...result.metadata,
                                usedFallback: fallback.name,
                                originalCapability: call.name,
                                unavailableReason: unavailable.missingMessage,
                            },
                        }, capability);
                    } catch (error: unknown) {
                        return {
                            ...fail(
                            `Fallback capability "${fallback.name}" failed: ${describeUnknownError(error)}. `
                            + `Primary capability "${call.name}" was unavailable: ${unavailable.missingMessage}`,
                            'FALLBACK_EXECUTION_ERROR',
                            true,
                            ),
                            metadata: {
                                diagnosticEvidence: error instanceof Error
                                    ? error.stack ?? describeUnknownError(error)
                                    : describeUnknownError(error),
                            },
                        };
                    }
                }
            }
            const result = fail(unavailable.missingMessage, 'CAPABILITY_UNAVAILABLE', false);
            return { ...result, capabilityUnavailable: unavailable };
        }

        // ── 3. Runtime availability probe ────────────────────────────────────
        if (capability.availabilityCheck) {
            try {
                const probe = await capability.availabilityCheck();
                if (!probe.available) {
                    const payload: CapabilityUnavailablePayload = {
                        capabilityName: call.name,
                        missingMessage: probe.reason ?? `Capability "${call.name}" is currently unavailable.`,
                        instructions: capability.setup?.instructions ?? 'Check the LENS server configuration.',
                        selfServiceable: capability.setup?.selfServiceable ?? false,
                        configKey: capability.setup?.configKey,
                    };
                    const result = fail(payload.missingMessage, 'CAPABILITY_UNAVAILABLE', false);
                    return { ...result, capabilityUnavailable: payload };
                }
            } catch (error: unknown) {
                return {
                    ...fail(
                        `Availability probe for "${call.name}" failed: ${describeUnknownError(error)}`,
                        'CAPABILITY_PROBE_ERROR',
                        true,
                    ),
                    metadata: {
                        diagnosticEvidence: error instanceof Error
                            ? error.stack ?? describeUnknownError(error)
                            : describeUnknownError(error),
                    },
                };
            }
        }

        // ── 4. MCP binding ────────────────────────────────────────────────────
        if (capability.mcp) {
            return this.applyCeiling(await this.dispatchViaMcp(call, capability, ctx), capability);
        }

        // ── 5. Local handler dispatch ─────────────────────────────────────────
        const handler = taskCapabilityRegistry.getHandler(call.name);
        if (!handler) {
            return fail(`No handler registered for capability: ${call.name}`, 'UNKNOWN_CAPABILITY', false);
        }

        try {
            return this.applyCeiling(await handler(call, ctx), capability);
        } catch (err: unknown) {
            const message = describeUnknownError(err);
            const isConflict =
                message.includes('not claimable') ||
                message.includes('not ready for review') ||
                message.includes('Task not found');
            return {
                ...fail(message, 'EXECUTION_ERROR', !isConflict),
                metadata: {
                    diagnosticEvidence: err instanceof Error ? err.stack ?? message : message,
                },
            };
        }
    }

    /**
     * Apply the per-capability output ceiling declared in AgentCapability.maxOutputChars.
     * When the serialised output exceeds the ceiling the output is replaced with a
     * truncated preview so the runner's uniform maxToolResultChars acts as a second
     * safety net rather than the primary guard for large-output capabilities.
     */
    private applyCeiling(
        result: AgentCapabilityResult,
        capability: AgentCapability,
    ): AgentCapabilityResult {
        const maxChars = capability.maxOutputChars;
        if (!maxChars || !result.ok || !result.output) return result;

        const serialized = JSON.stringify(result.output);
        if (serialized.length <= maxChars) return result;

        return {
            ...result,
            output: {
                truncated: true,
                preview: serialized.slice(0, maxChars) + '\n[output truncated — use filters or pagination to narrow results]',
            },
        };
    }

    /**
     * Check whether a capability's declared requirements are met.
     * Checks toolsets, env vars, and npm packages.
     */
    private async checkRequirements(
        capabilityName: string,
        requires: CapabilityRequirements | undefined,
        setup: CapabilitySetupInfo | undefined,
    ): Promise<CapabilityUnavailablePayload | null> {
        if (!requires) return null;

        const missingToolsets = (requires.toolsets ?? []).filter(
            (ts) => !toolsetAvailability.isEnabled(ts),
        );

        const missingEnvVars = (requires.envVars ?? []).filter(
            (v) => !process.env[v],
        );

        const missingPackages: string[] = [];
        for (const pkg of (requires.packages ?? [])) {
            try {
                nodeRequire.resolve(pkg);
            } catch {
                missingPackages.push(pkg);
            }
        }

        if (
            missingToolsets.length === 0 &&
            missingEnvVars.length === 0 &&
            missingPackages.length === 0
        ) return null;

        const descriptor = missingToolsets[0]
            ? toolsetAvailability.getDescriptor(missingToolsets[0])
            : null;

        const missingMessage =
            setup?.missingMessage ??
            descriptor?.setupInstructions ??
            `Capability "${capabilityName}" requires [${[...missingToolsets, ...missingEnvVars, ...missingPackages].join(', ')}] which are not available on this LENS instance.`;

        const instructions =
            setup?.instructions ??
            descriptor?.setupInstructions ??
            `Contact your LENS administrator to configure: ${[...missingToolsets, ...missingEnvVars].join(', ')}.`;

        return {
            capabilityName,
            missingToolsets: missingToolsets.length > 0 ? missingToolsets : undefined,
            missingEnvVars: missingEnvVars.length > 0 ? missingEnvVars : undefined,
            missingPackages: missingPackages.length > 0 ? missingPackages : undefined,
            missingMessage,
            instructions,
            selfServiceable: setup?.selfServiceable ?? descriptor?.selfServiceable ?? false,
            configKey: setup?.configKey ?? descriptor?.configKey,
            installCommand: setup?.installCommand,
        };
    }

    /** Find a registered capability that is a fallback for any of the missing toolsets. */
    private findFallbackFor(missingToolsets: string[]): AgentCapability | null {
        if (missingToolsets.length === 0) return null;
        return taskCapabilityRegistry.listAll().find(
            (cap: AgentCapability) => cap.fallbackFor?.some((ts) => missingToolsets.includes(ts)),
        ) ?? null;
    }

    private formatInputValidationFailure(
        capabilityName: string,
        capability: AgentCapability,
        violations: string[],
    ) {
        const required = capability.inputSchema.required ?? [];
        const fieldHints = required
            .map((field) => {
                const description = capability.inputSchema.properties?.[field]?.description;
                return description ? `${field}: ${description}` : field;
            })
            .join('; ');
        const example = capabilityName === CAPABILITY_NAMES.CODE_WRITE_FILE
            ? 'Example: {"filePath":"preprocessing_checks.py","content":"<full script source here>","encoding":"utf-8"}'
            : null;

        return [
            `Input validation failed for ${capabilityName}: ${violations.join('; ')}`,
            required.length ? `Required fields: ${required.join(', ')}.` : null,
            fieldHints ? `Field guidance: ${fieldHints}` : null,
            example,
            'Repair the tool input and retry only when all required fields are present.',
        ].filter(Boolean).join(' ');
    }

    /**
     * Route a capability call through a registered MCP server.
     *
     * When a capability has `mcp` binding, the tool name from the capability
     * schema (or the explicit `mcp.tool` override) is forwarded to the named
     * server via the tools/call JSON-RPC method.  The server must have been
     * registered previously via add_mcp_server.
     */
    private async dispatchViaMcp(
        call: AgentCapabilityCall,
        capability: AgentCapability,
        _ctx: CapabilityExecutionContext,
    ): Promise<AgentCapabilityResult> {
        const mcp = capability.mcp!;
        const orgId = call.orgId;

        // Resolve tool name: binding may override with a different name than the capability name
        const toolName = mcp.toolName ?? call.name;

        // Determine target server — binding is always explicit on McpCapabilityBinding
        const serverName = mcp.server;

        const client = await getClient(orgId, serverName);
        if (!client) {
            const payload: CapabilityUnavailablePayload = {
                capabilityName: call.name,
                missingMessage:
                    `Capability "${call.name}" requires MCP server "${serverName}" which is not registered. ` +
                    `Use add_mcp_server to connect it first.`,
                instructions: `Call add_mcp_server with name="${serverName}" and the server\'s transport config.`,
                selfServiceable: true,
                configKey: 'LENS_ENABLED_TOOLSETS',
            };
            return { ...fail(payload.missingMessage, 'CAPABILITY_UNAVAILABLE', false), capabilityUnavailable: payload };
        }

        const toolArgs = (call.input ?? {}) as Record<string, unknown>;

        try {
            const result = await client.callTool(toolName, toolArgs);
            if (result.isError) {
                const errText = extractResultText(result);
                return fail(`MCP tool "${toolName}" on "${serverName}" returned error: ${errText.slice(0, 500)}`, 'TOOL_ERROR', false);
            }
            const text = extractResultText(result);
            return { ok: true, output: { server: serverName, tool: toolName, result: text } };
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            return fail(`MCP call failed (${serverName}.${toolName}): ${msg}`, 'TOOL_ERROR', true);
        }
    }
}
