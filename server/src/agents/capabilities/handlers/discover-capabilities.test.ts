import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CAPABILITY_NAMES } from '../../constants.js';
import { taskCapabilityRegistry } from '../capability.registry.js';
import type { AvailabilityProbe } from '../capability.types.js';
import { discoverCapabilityHandlers } from '../handler-discovery.js';
import { toolsetAvailability } from '../toolset-availability.service.js';
import './index.js';

vi.mock('../../context/ccr-store.js', () => ({
    ccrPut: vi.fn(async () => true),
}));

let originalProbe: AvailabilityProbe | undefined;
let toolsetsEnabledForTest: string[] = [];

beforeAll(async () => {
    await discoverCapabilityHandlers();
}, 30_000);

afterEach(() => {
    const capability = taskCapabilityRegistry.get(CAPABILITY_NAMES.CODE_RUN_SCRIPT);
    if (capability) capability.availabilityCheck = originalProbe;
    for (const toolset of toolsetsEnabledForTest) toolsetAvailability.disableGlobally(toolset);
    toolsetsEnabledForTest = [];
});

describe('discover_capabilities grounding', () => {
    it('returns the original probe cause and diagnostic reference', async () => {
        const capability = taskCapabilityRegistry.get(CAPABILITY_NAMES.CODE_RUN_SCRIPT);
        expect(capability).toBeDefined();
        // discover_capabilities skips probes while a required toolset is disabled, and code_executor is off by default.
        toolsetsEnabledForTest = (capability!.requires?.toolsets ?? []).filter((toolset) => !toolsetAvailability.isEnabled(toolset));
        for (const toolset of toolsetsEnabledForTest) toolsetAvailability.enableGlobally(toolset);
        originalProbe = capability!.availabilityCheck;
        capability!.availabilityCheck = async () => {
            const error = new Error('python executable was not found at /opt/lens-python/bin/python') as Error & { code: string };
            error.code = 'ENOENT';
            throw error;
        };
        const handler = taskCapabilityRegistry.getHandler(CAPABILITY_NAMES.DISCOVER_CAPABILITIES);
        expect(handler).toBeDefined();

        const result = await handler!({
            id: 'discover-1',
            name: CAPABILITY_NAMES.DISCOVER_CAPABILITIES,
            input: { filter: 'coding', checkAvailability: true, force: true },
            orgId: 'org-1',
            taskId: 'task-1',
            agentRole: 'DOER',
            sessionKey: 'session-1',
            workspaceRootId: 'workspace',
        }, {
            agentUserId: 'agent-1',
            agentEmail: 'agent@example.test',
            agentDid: 'did:test',
            sessionKey: 'session-1',
            anchoringFailureMode: 'queue_for_retry',
        });

        expect(result.ok).toBe(true);
        const unavailable = result.output?.unavailable as Array<Record<string, unknown>>;
        const scriptRuntime = unavailable.find((entry) => entry.name === CAPABILITY_NAMES.CODE_RUN_SCRIPT);
        expect(scriptRuntime).toMatchObject({
            probeReason: expect.stringContaining('python executable was not found'),
            probeDiagnostic: expect.objectContaining({
                code: 'CAPABILITY_PROBE_ERROR',
                fingerprint: expect.any(String),
                diagnosticRef: expect.any(String),
            }),
        });
    });
});

describe('discover_capabilities unfiltered', () => {
    it('fits its own output ceiling with the available list intact, so the first call unlocks tools', async () => {
        const capability = taskCapabilityRegistry.get(CAPABILITY_NAMES.DISCOVER_CAPABILITIES);
        const handler = taskCapabilityRegistry.getHandler(CAPABILITY_NAMES.DISCOVER_CAPABILITIES);
        expect(capability?.maxOutputChars).toBeDefined();

        const result = await handler!({
            id: 'discover-all',
            name: CAPABILITY_NAMES.DISCOVER_CAPABILITIES,
            input: { force: true },
            orgId: 'org-1',
            taskId: 'task-1',
            agentRole: 'DOER',
            sessionKey: 'session-unfiltered',
            workspaceRootId: 'workspace',
        }, {
            agentUserId: 'agent-1',
            agentEmail: 'agent@example.test',
            agentDid: 'did:test',
            sessionKey: 'session-unfiltered',
            anchoringFailureMode: 'queue_for_retry',
        });

        expect(result.ok).toBe(true);
        const output = result.output as { available?: Array<{ name: string }>; availableCount?: number };
        expect(JSON.stringify(output).length).toBeLessThanOrEqual(capability!.maxOutputChars!);
        expect(output.available?.length).toBe(output.availableCount);
        expect(output.available?.map((entry) => entry.name)).toContain(CAPABILITY_NAMES.READ_SHARED_FILE);
    });
});
