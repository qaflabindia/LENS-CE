import { describe, expect, it } from 'vitest';
import { CapabilityRegistry, getTaskCapabilitiesForRole, taskCapabilityRegistry } from './capability.registry.js';
import { TASK_CAPABILITIES } from './task.capabilities.js';
import { CAPABILITY_NAMES } from '../constants.js';
import type { AgentCapability } from './capability.types.js';

describe('CapabilityRegistry', () => {
    describe('listAll', () => {
        it('returns all registered capabilities', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            expect(registry.listAll()).toHaveLength(TASK_CAPABILITIES.length);
        });

        it('returns an independent copy each call', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            const first = registry.listAll();
            const second = registry.listAll();
            expect(first).not.toBe(second);
        });
    });

    describe('get', () => {
        it('returns the capability for a known name', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            const cap = registry.get(CAPABILITY_NAMES.CLAIM_TASK);
            expect(cap).not.toBeNull();
            expect(cap!.name).toBe(CAPABILITY_NAMES.CLAIM_TASK);
        });

        it('returns null for an unknown name', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            expect(registry.get('not_a_real_capability')).toBeNull();
        });
    });

    describe('listForRole', () => {
        it('returns only DOER-allowed capabilities for DOER', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            const caps = registry.listForRole('DOER');
            expect(caps.length).toBeGreaterThan(0);
            caps.forEach((cap) => expect(cap.allowedRoles).toContain('DOER'));
        });

        it('returns only REVIEWER-allowed capabilities for REVIEWER', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            const caps = registry.listForRole('REVIEWER');
            expect(caps.length).toBeGreaterThan(0);
            caps.forEach((cap) => expect(cap.allowedRoles).toContain('REVIEWER'));
        });

        it('returns only RECEIVER-allowed capabilities for RECEIVER', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            const caps = registry.listForRole('RECEIVER');
            expect(caps.length).toBeGreaterThan(0);
            caps.forEach((cap) => expect(cap.allowedRoles).toContain('RECEIVER'));
        });

        it('returns an empty list for an unknown role', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            // @ts-expect-error intentional invalid role for test
            const caps = registry.listForRole('UNKNOWN_ROLE');
            expect(caps).toHaveLength(0);
        });
    });

    describe('isAllowedForRole', () => {
        it('returns true when the role can call the capability', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            expect(registry.isAllowedForRole(CAPABILITY_NAMES.CLAIM_TASK, 'DOER')).toBe(true);
            expect(registry.isAllowedForRole(CAPABILITY_NAMES.APPROVE_TASK, 'REVIEWER')).toBe(true);
        });

        it('returns false when the role cannot call the capability', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            expect(registry.isAllowedForRole(CAPABILITY_NAMES.APPROVE_TASK, 'DOER')).toBe(false);
            expect(registry.isAllowedForRole(CAPABILITY_NAMES.SUBMIT_TASK, 'REVIEWER')).toBe(false);
        });

        it('returns false for an unknown capability name', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            expect(registry.isAllowedForRole('nonexistent_cap', 'DOER')).toBe(false);
        });
    });

    describe('requireForRole', () => {
        it('returns the capability when role is allowed', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            const cap = registry.requireForRole(CAPABILITY_NAMES.SUBMIT_TASK, 'DOER');
            expect(cap.name).toBe(CAPABILITY_NAMES.SUBMIT_TASK);
        });

        it('throws when the capability does not exist', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            expect(() => registry.requireForRole('ghost_capability', 'DOER')).toThrow(/Unknown agent capability/);
        });

        it('throws when the role is not allowed for the capability', () => {
            const registry = new CapabilityRegistry(TASK_CAPABILITIES);
            expect(() => registry.requireForRole(CAPABILITY_NAMES.APPROVE_TASK, 'DOER')).toThrow(
                /not allowed for DOER/,
            );
        });
    });

    describe('custom registry', () => {
        it('accepts a custom capability set', () => {
            const custom: AgentCapability[] = [
                {
                    name: 'custom_op',
                    description: 'Test capability',
                    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
                    allowedRoles: ['DOER'],
                    idempotent: true,
                    mutatesTask: false,
                    riskLevel: 'READ',
                    toolset: 'test',
                },
            ];
            const registry = new CapabilityRegistry(custom);
            expect(registry.listAll()).toHaveLength(1);
            expect(registry.get('custom_op')).not.toBeNull();
        });
    });
});

describe('task capability role separation', () => {
    it('DOER cannot call approve_task', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.APPROVE_TASK);
        expect(cap!.allowedRoles).not.toContain('DOER');
    });

    it('DOER cannot call reject_task', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.REJECT_TASK);
        expect(cap!.allowedRoles).not.toContain('DOER');
    });

    it('DOER cannot call request_rework', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.REQUEST_REWORK);
        expect(cap!.allowedRoles).not.toContain('DOER');
    });

    it('REVIEWER cannot call submit_task', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.SUBMIT_TASK);
        expect(cap!.allowedRoles).not.toContain('REVIEWER');
    });

    it('RECEIVER cannot call submit_task', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.SUBMIT_TASK);
        expect(cap!.allowedRoles).not.toContain('RECEIVER');
    });

    it('RECEIVER cannot call approve_task', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.APPROVE_TASK);
        expect(cap!.allowedRoles).not.toContain('RECEIVER');
    });

    it('all roles can call heartbeat', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.HEARTBEAT);
        expect(cap!.allowedRoles).toContain('DOER');
        expect(cap!.allowedRoles).toContain('REVIEWER');
        expect(cap!.allowedRoles).toContain('RECEIVER');
    });

    it('all roles can call log_event', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.LOG_EVENT);
        expect(cap!.allowedRoles).toContain('DOER');
        expect(cap!.allowedRoles).toContain('REVIEWER');
        expect(cap!.allowedRoles).toContain('RECEIVER');
    });
});

describe('capability schema validity', () => {
    it('every capability has a non-empty name', () => {
        TASK_CAPABILITIES.forEach((cap) => {
            expect(typeof cap.name).toBe('string');
            expect(cap.name.length).toBeGreaterThan(0);
        });
    });

    it('every capability has an object inputSchema', () => {
        TASK_CAPABILITIES.forEach((cap) => {
            expect(cap.inputSchema).toBeDefined();
            expect(cap.inputSchema.type).toBe('object');
        });
    });

    it('every capability has at least one allowed role', () => {
        TASK_CAPABILITIES.forEach((cap) => {
            expect(cap.allowedRoles.length).toBeGreaterThan(0);
        });
    });

    it('submit_task requires actualHours and actualQty', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.SUBMIT_TASK);
        expect(cap!.inputSchema.required).toContain('actualHours');
        expect(cap!.inputSchema.required).toContain('actualQty');
    });

    it('log_event requires eventType', () => {
        const cap = TASK_CAPABILITIES.find((c) => c.name === CAPABILITY_NAMES.LOG_EVENT);
        expect(cap!.inputSchema.required).toContain('eventType');
    });
});

describe('deferred capabilities', () => {
    it('hold_task is reversible without a capability checkpoint', () => {
        const holdTask = taskCapabilityRegistry.get(CAPABILITY_NAMES.HOLD_TASK);
        expect(holdTask).not.toBeNull();
        expect(holdTask?.requiresHumanCheckpoint).toBeUndefined();
        expect(holdTask?.allowedRoles).toEqual(['DOER', 'REVIEWER']);
    });

    it('cancel_task is not in the initial registry', () => {
        expect(taskCapabilityRegistry.get('cancel_task')).toBeNull();
    });

    it('create_followup_task is not in the initial registry', () => {
        expect(taskCapabilityRegistry.get('create_followup_task')).toBeNull();
    });
});

describe('getTaskCapabilitiesForRole', () => {
    it('is consistent with taskCapabilityRegistry.listForRole', () => {
        const doerDirect = taskCapabilityRegistry.listForRole('DOER');
        const doerHelper = getTaskCapabilitiesForRole('DOER');
        expect(doerHelper.map((c) => c.name).sort()).toEqual(doerDirect.map((c) => c.name).sort());
    });
});
