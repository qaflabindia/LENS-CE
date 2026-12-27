/**
 * request_capability_setup
 *
 * Agent-initiated signal that a toolset is needed but unavailable on this
 * platform instance. Logs the need to the task timeline for admin visibility
 * so the platform can be configured appropriately via LENS_ENABLED_TOOLSETS.
 *
 * This is informational only — there is no runtime approval gate. Toolset
 * availability is a platform-level admin decision (env var / admin config).
 * The agent receives the availability status and decides its own next step.
 */

import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { toolsetAvailability } from '../toolset-availability.service.js';
import prisma from '../../../lib/prisma.js';

registerCapability(
    {
        name: 'request_capability_setup',
        description: 'Signals that a toolset needed for this task is not available on the platform. Logs the requirement for admin visibility. Toolset availability is configured by platform admins via LENS_ENABLED_TOOLSETS — there is no runtime approval gate.',
        inputSchema: {
            type: 'object',
            properties: {
                toolset: {
                    type: 'string',
                    description: 'The toolset name that is needed (e.g. "internet_search", "pdf_renderer_rich", "code_executor").',
                },
                capabilityName: {
                    type: 'string',
                    description: 'Optional: the specific capability that requires this toolset.',
                },
                reason: {
                    type: 'string',
                    description: 'Why this toolset is needed for the task.',
                },
                urgency: {
                    type: 'string',
                    enum: ['low', 'medium', 'high'],
                    description: 'Priority of this toolset for the task.',
                    default: 'medium',
                },
            },
            required: ['toolset', 'reason'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'governance',
        maxOutputChars: 2000,
    },
    async (call) => {
        const { toolset, capabilityName, reason, urgency = 'medium' } = call.input as {
            toolset: string;
            capabilityName?: string;
            reason: string;
            urgency?: string;
        };

        const descriptor = toolsetAvailability.getDescriptor(toolset);
        const isAlreadyEnabled = toolsetAvailability.isEnabled(toolset);

        if (isAlreadyEnabled) {
            return ok({
                status: 'available',
                toolset,
                message: `The "${toolset}" toolset is already enabled on this platform.`,
            });
        }

        // Log to the task timeline so admins can see what toolsets agents need.
        try {
            const session = await prisma.agentSession.findFirst({
                where: { sessionKey: call.sessionKey ?? '' },
                select: { id: true },
            });
            if (session) {
                await prisma.agentEvent.create({
                    data: {
                        agentSessionId: session.id,
                        eventType: 'NOTE' as any,
                        payload: {
                            toolset,
                            capabilityName: capabilityName ?? null,
                            reason,
                            urgency,
                            setupInstructions: descriptor?.setupInstructions ?? null,
                            selfServiceable: descriptor?.selfServiceable ?? false,
                            configKey: descriptor?.configKey ?? null,
                            requestedAt: new Date().toISOString(),
                            sessionKey: call.sessionKey,
                        },
                    },
                });
            }
        } catch (err) {
            console.warn('[request_capability_setup] Event logging failed (non-fatal):', err);
        }

        return ok({
            status: 'unavailable',
            toolset,
            capabilityName: capabilityName ?? null,
            message: `The "${toolset}" toolset is not enabled on this platform. A platform admin can enable it via LENS_ENABLED_TOOLSETS.`,
            setupInstructions: descriptor?.setupInstructions ?? `Contact your LENS administrator to enable the "${toolset}" toolset.`,
            selfServiceable: descriptor?.selfServiceable ?? false,
            configKey: descriptor?.configKey ?? null,
        });
    },
);
