import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { toolsetAvailability } from '../capabilities/toolset-availability.service.js';
import {
    BUILTIN_LENS_SERVER,
    isLensServer,
    listRegisteredServers,
    getServerRecord,
    resolveToolServer,
} from './mcp-server-registry.js';
import { LensCapabilityExecutorService } from '../collaboration/lens-capability-executor.service.js';
import { registerCapability } from '../capabilities/capability.registry.js';
import { discoverCapabilityHandlers } from '../capabilities/handler-discovery.js';
import { ok } from '../capabilities/helpers.js';
import { ADMIN_MCP_TOOLS } from '../capabilities/handlers/call-mcp-tool.js';
import type { AgentCapabilityCall } from '../capabilities/capability.types.js';

vi.mock('../../lib/prisma.js', () => ({
    default: {
        mcpServerConfig: {
            findMany: vi.fn().mockResolvedValue([]),
            findFirst: vi.fn().mockResolvedValue(null),
            upsert: vi.fn(),
            delete: vi.fn(),
        },
        user: {
            findFirst: vi.fn().mockResolvedValue({
                id: 'admin-user-1',
                orgId: 'org-test-1',
                email: 'admin@lens.test',
                role: 'ADMIN',
                isActive: true,
            }),
            findUnique: vi.fn().mockImplementation(({ where }) => {
                if (where.id === 'admin-user-1') {
                    return Promise.resolve({ id: 'admin-user-1', role: 'ADMIN', isActive: true });
                }
                return Promise.resolve({ id: 'doer-user-1', role: 'DOER', isActive: true });
            }),
        },
        task: {
            findUnique: vi.fn().mockImplementation(({ where }) => {
                if (where.id === 'admin-task-1') {
                    return Promise.resolve({ id: 'admin-task-1', createdById: 'admin-user-1' });
                }
                return Promise.resolve({ id: 'regular-task-1', createdById: 'doer-user-1' });
            }),
        },
        organization: {
            findUnique: vi.fn().mockResolvedValue({ id: 'org-test-1', createdAt: new Date() }),
        },
        subscription: {
            findUnique: vi.fn().mockResolvedValue(null),
        },
    },
}));

vi.mock('../../services/hub-entitlement.service.js', () => ({
    getHubEntitlement: vi.fn().mockImplementation((orgId: string) => {
        if (orgId === 'org-unentitled') {
            return Promise.resolve({
                tier: 'TRIAL_EXPIRED',
                hasAgenticAccess: false,
                seatLimit: 1,
                trialDaysLeft: 0,
                trialExpiresAt: null,
                reason: 'Subscription expired',
            });
        }
        return Promise.resolve({
            tier: 'PRO',
            hasAgenticAccess: true,
            seatLimit: 20,
            trialDaysLeft: null,
            trialExpiresAt: null,
        });
    }),
}));

describe('LENS Built-in MCP Server & Registry Discovery', () => {
    it('recognizes "lens" and "default" as built-in lens servers', () => {
        expect(isLensServer('lens')).toBe(true);
        expect(isLensServer('LENS')).toBe(true);
        expect(isLensServer('default')).toBe(true);
        expect(isLensServer('other-server')).toBe(false);
    });

    it('listRegisteredServers includes built-in lens server even with no DB records', async () => {
        const servers = await listRegisteredServers('org-test-1');
        expect(servers.length).toBeGreaterThanOrEqual(1);
        const lensRecord = servers.find((s) => s.config.name === BUILTIN_LENS_SERVER);
        expect(lensRecord).toBeDefined();
        expect(lensRecord?.config.transport).toBe('stdio');
        expect(lensRecord?.serverInfo?.name).toBe('lens');
    });

    it('getServerRecord returns built-in lens record for "lens"', async () => {
        const record = await getServerRecord('org-test-1', 'lens');
        expect(record).not.toBeNull();
        expect(record?.config.name).toBe(BUILTIN_LENS_SERVER);
        expect(record?.config.command).toBe('node');
    });

    it('resolveToolServer routes lens.* and lens_* tools directly to built-in lens server', async () => {
        expect(await resolveToolServer('org-test-1', 'lens.holiday_set.create')).toBe('lens');
        expect(await resolveToolServer('org-test-1', 'lens_create_holiday_set')).toBe('lens');
        expect(await resolveToolServer('org-test-1', 'lens.task.list')).toBe('lens');
        expect(await resolveToolServer('org-test-1', 'lens.user.find_available')).toBe('lens');
    });
});

describe('RBAC & Entitlement Gate in LensCapabilityExecutorService', () => {
    const executor = new LensCapabilityExecutorService();

    beforeAll(async () => {
        await discoverCapabilityHandlers();
    }, 30_000);

    // Register a test capability with reviewer-only role
    const TEST_REVIEWER_CAP = 'test_reviewer_capability';
    registerCapability(
        {
            name: TEST_REVIEWER_CAP,
            description: 'Test capability restricted to reviewer lane',
            inputSchema: { type: 'object', properties: {} },
            allowedRoles: ['REVIEWER'],
            idempotent: true,
            mutatesTask: false,
            riskLevel: 'READ',
            toolset: 'core',
        },
        async () => ok({ status: 'reviewed' }),
    );

    it('blocks a DOER from executing a REVIEWER-only capability', async () => {
        const call: AgentCapabilityCall = {
            id: 'call-1',
            name: TEST_REVIEWER_CAP,
            input: {},
            orgId: 'org-test-1',
            taskId: 'task-1',
            agentRole: 'DOER',
            workspaceRootId: 'workspace',
        };

        const result = await executor.execute(call, {} as any);
        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('PERMISSION_DENIED');
        expect(result.error?.message).toContain('not authorized to execute capability');
    });

    it('allows a DOER when caller has ADMIN role (admin override)', async () => {
        const call: AgentCapabilityCall = {
            id: 'call-2',
            name: TEST_REVIEWER_CAP,
            input: {},
            orgId: 'org-test-1',
            taskId: 'task-1',
            agentRole: 'DOER',
            workspaceRootId: 'workspace',
            callerRole: 'ADMIN',
        };

        const result = await executor.execute(call, {} as any);
        expect(result.ok).toBe(true);
        expect((result.output as any)?.status).toBe('reviewed');
    });

    it('blocks capability execution when organization is not entitled for agentic execution', async () => {
        const call: AgentCapabilityCall = {
            id: 'call-3',
            name: TEST_REVIEWER_CAP,
            input: {},
            orgId: 'org-unentitled',
            taskId: 'task-1',
            agentRole: 'REVIEWER',
            workspaceRootId: 'workspace',
        };

        const result = await executor.execute(call, {} as any);
        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('ENTITLEMENT_INACTIVE');
        expect(result.error?.message).toContain('not entitled for agentic execution');
    });
});

describe('Administrative MCP Tools RBAC via call_mcp_tool', () => {
    const executor = new LensCapabilityExecutorService();

    beforeEach(() => {
        toolsetAvailability.enableGlobally('mcp');
    });

    it('identifies administrative holiday set tools in ADMIN_MCP_TOOLS', () => {
        expect(ADMIN_MCP_TOOLS.has('lens.holiday_set.create')).toBe(true);
        expect(ADMIN_MCP_TOOLS.has('lens.holiday_set.delete')).toBe(true);
        expect(ADMIN_MCP_TOOLS.has('lens.holiday.add')).toBe(true);
        expect(ADMIN_MCP_TOOLS.has('lens_create_holiday_set')).toBe(true);
        expect(ADMIN_MCP_TOOLS.has('lens_rollback_schedule')).toBe(true);
        expect(ADMIN_MCP_TOOLS.has('lens.holiday_set.list')).toBe(false); // read-only is not admin-only
    });

    it('blocks non-admin caller without admin delegation from calling admin tool', async () => {
        const call: AgentCapabilityCall = {
            id: 'call-admin-1',
            name: 'call_mcp_tool',
            input: {
                tool: 'lens.holiday_set.create',
                arguments: { name: 'Unauthorized Set', year: 2026 },
            },
            orgId: 'org-test-1',
            taskId: 'regular-task-1',
            agentRole: 'DOER',
            workspaceRootId: 'workspace',
            workspaceUserId: 'doer-user-1',
            callerRole: 'DOER',
        };

        const result = await executor.execute(call, {} as any);
        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('PERMISSION_DENIED');
        expect(result.error?.message).toContain('Administrative tool "lens.holiday_set.create" requires an ADMIN');
    });

    it('allows admin caller (callerRole: ADMIN) to pass RBAC check for admin tool', async () => {
        const call: AgentCapabilityCall = {
            id: 'call-admin-2',
            name: 'call_mcp_tool',
            input: {
                server: 'unregistered-mock-server', // Will pass RBAC, then fail at MCP server lookup
                tool: 'lens.holiday_set.create',
                arguments: { name: 'Admin Set', year: 2026 },
            },
            orgId: 'org-test-1',
            taskId: 'regular-task-1',
            agentRole: 'DOER',
            workspaceRootId: 'workspace',
            callerRole: 'ADMIN',
        };

        const result = await executor.execute(call, {} as any);
        // It should NOT be rejected with PERMISSION_DENIED; it passed RBAC!
        expect(result.error?.code).not.toBe('PERMISSION_DENIED');
    });

    it('allows agent assigned to an ADMIN task to pass RBAC check for admin tool', async () => {
        const call: AgentCapabilityCall = {
            id: 'call-admin-3',
            name: 'call_mcp_tool',
            input: {
                server: 'unregistered-mock-server',
                tool: 'lens.holiday_set.create',
                arguments: { name: 'Task Admin Set', year: 2026 },
            },
            orgId: 'org-test-1',
            taskId: 'admin-task-1', // task.type === 'ADMIN'
            agentRole: 'DOER',
            workspaceRootId: 'workspace',
            workspaceUserId: 'doer-user-1',
        };

        const result = await executor.execute(call, {} as any);
        // It passed RBAC because task is type 'ADMIN'!
        expect(result.error?.code).not.toBe('PERMISSION_DENIED');
    });
});
