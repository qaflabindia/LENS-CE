/**
 * discover_capabilities
 *
 * Pre-flight capability discovery. The agent calls this at the start of a task
 * to learn which capabilities are available, which require setup, and what's
 * needed to enable unavailable ones.
 *
 * This is the LENS equivalent of Hermes model_tools.py line 271 — filtering
 * tools by enabled/disabled toolsets and runtime availability.
 *
 * Agents should call this when:
 *  - The task description mentions capabilities that may not be standard
 *    (web search, file export, email, code execution)
 *  - Before calling request_capability_setup, to confirm what's missing
 */

import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { taskCapabilityRegistry } from '../capability.registry.js';
import { discoverCapabilityHandlers } from '../handler-discovery.js';
import { toolsetAvailability } from '../toolset-availability.service.js';
import { fail, ok } from '../helpers.js';
import { getCachedCapabilities, setCachedCapabilities } from '../session-registry-cache.js';
import {
    describeUnknownError,
    groundAgentErrorResult,
} from '../../cognition/error-grounding.js';
import { ccrPut } from '../../context/ccr-store.js';
import type { AgentErrorDiagnostic } from '../capability.types.js';

registerCapability(
    {
        name: 'discover_capabilities',
        description: 'Resolve the role-allowed capabilities for a relevant toolset and optionally probe runtime availability. Call after resolving file access and before selecting an execution tool.',
        inputSchema: {
            type: 'object',
            properties: {
                filter: {
                    type: 'string',
                    description: 'Filter capabilities by status ("all", "available", "unavailable") or by any discovered toolset name. Defaults to "all".',
                    default: 'all',
                },
                checkAvailability: {
                    type: 'boolean',
                    description: 'Run runtime availability probes for capabilities that have them. Slightly slower but more accurate. Defaults to false.',
                    default: false,
                },
                force: {
                    type: 'boolean',
                    description: 'Bypass the session cache and re-probe the full registry. Use after new capabilities or MCP servers are added.',
                    default: false,
                },
            },
            required: [],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'governance',
        maxOutputChars: 12000,
    },
    async (call) => {
        await discoverCapabilityHandlers(true);

        const { filter = 'all', checkAvailability = false, force = false } = call.input as {
            filter?: string;
            checkAvailability?: boolean;
            force?: boolean;
        };

        const sessionKey = call.sessionKey ?? call.orgId;

        // Return compact summary from session cache on repeat calls (unless force or checkAvailability)
        if (!force && !checkAvailability && filter === 'all') {
            const cached = getCachedCapabilities(call.orgId, sessionKey);
            if (cached) {
                const ageMin = Math.round((Date.now() - cached.cachedAt) / 60_000);
                return ok({
                    cached: true,
                    cachedAgeMinutes: ageMin,
                    availableCount: cached.availableCount,
                    unavailableCount: cached.unavailableCount,
                    toolsets: cached.toolsets,
                    available: cached.available,
                    hint: 'Capability snapshot from session cache. Pass force: true to re-probe, or filter by toolset name to inspect a specific group.',
                });
            }
        }

        const allCaps = taskCapabilityRegistry.listForRole(call.agentRole);
        const capsToInspect = !['all', 'available', 'unavailable'].includes(filter)
            ? allCaps.filter((cap) => cap.toolset === filter)
            : allCaps;
        const results = await Promise.all(
            capsToInspect.map(async (cap) => {
                const missingToolsets = (cap.requires?.toolsets ?? []).filter(
                    (ts) => !toolsetAvailability.isEnabled(ts),
                );
                const missingEnvVars = (cap.requires?.envVars ?? []).filter(
                    (v) => !process.env[v],
                );

                let probeResult: {
                    available: boolean;
                    reason?: string;
                    diagnostic?: AgentErrorDiagnostic;
                } | null = null;
                if (checkAvailability && cap.availabilityCheck && missingToolsets.length === 0 && missingEnvVars.length === 0) {
                    try {
                        probeResult = await cap.availabilityCheck();
                    } catch (error: unknown) {
                        const originalEvidence = error instanceof Error
                            ? error.stack ?? describeUnknownError(error)
                            : describeUnknownError(error);
                        const grounded = groundAgentErrorResult(
                            fail(
                                `Availability probe for "${cap.name}" failed: ${describeUnknownError(error)}`,
                                'CAPABILITY_PROBE_ERROR',
                                true,
                            ),
                            {
                                capabilityName: cap.name,
                                stage: 'TOOL_DISCOVERY',
                                evidence: originalEvidence,
                            },
                        );
                        const diagnostic = grounded.diagnostic!;
                        const stored = await ccrPut(call.orgId, diagnostic.fingerprint, {
                            content: JSON.stringify({ diagnostic, originalEvidence }),
                            tokens: Math.ceil(originalEvidence.length / 3),
                            sourceTool: 'discover_capabilities',
                            toolCallId: call.id,
                            createdAt: new Date().toISOString(),
                            originalChars: originalEvidence.length,
                            previewChars: diagnostic.evidencePreview?.length ?? 0,
                        });
                        if (stored) diagnostic.diagnosticRef = diagnostic.fingerprint;
                        probeResult = {
                            available: false,
                            reason: diagnostic.rootCause,
                            diagnostic,
                        };
                    }
                }

                const isAvailable =
                    missingToolsets.length === 0 &&
                    missingEnvVars.length === 0 &&
                    (probeResult === null || probeResult.available);

                return {
                    name: cap.name,
                    description: cap.description,
                    toolset: cap.toolset,
                    riskLevel: cap.riskLevel,
                    available: isAvailable,
                    missingToolsets: missingToolsets.length > 0 ? missingToolsets : undefined,
                    missingEnvVars: missingEnvVars.length > 0 ? missingEnvVars : undefined,
                    probeReason: probeResult?.reason ?? undefined,
                    probeDiagnostic: probeResult?.diagnostic
                        ? {
                            code: probeResult.diagnostic.code,
                            category: probeResult.diagnostic.category,
                            rootCause: probeResult.diagnostic.rootCause,
                            fingerprint: probeResult.diagnostic.fingerprint,
                            diagnosticRef: probeResult.diagnostic.diagnosticRef,
                        }
                        : undefined,
                    setupInstructions: !isAvailable ? (cap.setup?.instructions ?? null) : null,
                    setupSelfServiceable: !isAvailable ? (cap.setup?.selfServiceable ?? false) : undefined,
                    setupConfigKey: !isAvailable ? (cap.setup?.configKey ?? null) : null,
                    hasFallback: !!cap.fallbackFor,
                    isMcpBacked: !!cap.mcp,
                };
            }),
        );

        let filtered = results;
        if (filter !== 'all' && ['available', 'unavailable'].includes(filter)) {
            if (filter === 'available') {
                filtered = results.filter((r) => r.available);
            } else if (filter === 'unavailable') {
                filtered = results.filter((r) => !r.available);
            }
        }

        const available = filtered.filter((r) => r.available);
        const unavailable = filtered.filter((r) => !r.available);

        // Populate session cache so repeat calls return a compact summary
        if (filter === 'all') {
            const toolsets = [...new Set(results.map((r) => r.toolset))];
            setCachedCapabilities(call.orgId, sessionKey, {
                availableCount: available.length,
                unavailableCount: unavailable.length,
                toolsets,
                available: available.map(({ name, toolset }) => ({ name, toolset })),
            });
        }

        const hint = unavailable.length > 0
            ? `${unavailable.length} capabilities require admin configuration.`
            : 'All capabilities are available.';
        const detailed = {
            totalCapabilities: filtered.length,
            availableCount: available.length,
            unavailableCount: unavailable.length,
            available: available.map(({ name, description, toolset, riskLevel }) => ({
                name, description, toolset, riskLevel,
            })),
            unavailable: unavailable.map(({ name, description, toolset, missingToolsets, missingEnvVars, probeReason, probeDiagnostic, setupInstructions, setupSelfServiceable, setupConfigKey }) => ({
                name, description, toolset, missingToolsets, missingEnvVars, probeReason, probeDiagnostic, setupInstructions, setupSelfServiceable, setupConfigKey,
            })),
            hint,
        };

        // Over this capability's own output ceiling the executor would replace the answer with a
        // truncated preview, and the loop unlocks tools only from an intact `available` list. Every
        // name, toolset and gap still reaches the model; descriptions and setup text wait for a
        // filtered call.
        const ceiling = taskCapabilityRegistry.get(CAPABILITY_NAMES.DISCOVER_CAPABILITIES)?.maxOutputChars;
        if (!ceiling || JSON.stringify(detailed).length <= ceiling) return ok(detailed);
        return ok({
            totalCapabilities: filtered.length,
            availableCount: available.length,
            unavailableCount: unavailable.length,
            toolsets: [...new Set(filtered.map((r) => r.toolset))],
            available: available.map(({ name, toolset, riskLevel }) => ({ name, toolset, riskLevel })),
            unavailable: unavailable.map(({ name, toolset, missingToolsets, missingEnvVars, probeReason, setupSelfServiceable }) => ({
                name, toolset, missingToolsets, missingEnvVars, probeReason, setupSelfServiceable,
            })),
            hint: `${hint} Descriptions and setup details are left out to fit; call again with filter set to a toolset name to see them.`,
        });
    },
);
