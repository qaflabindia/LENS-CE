import { describe, expect, it } from 'vitest';
import { CapabilityRegistry, taskCapabilityRegistry } from '../capabilities/capability.registry.js';
import { discoverCapabilityHandlers } from '../capabilities/handler-discovery.js';
import type { AgentCapability } from '../capabilities/capability.types.js';
import { CAPABILITY_NAMES } from '../constants.js';
import { getCapabilitiesForOperator, resolveChatMaxTurns } from './chat-operator-policy.js';

const capability = (overrides: Partial<AgentCapability> & Pick<AgentCapability, 'name'>): AgentCapability => ({
    description: `${overrides.name} capability.`,
    inputSchema: { type: 'object', properties: {}, required: [] },
    allowedRoles: ['DOER'],
    idempotent: true,
    mutatesTask: false,
    riskLevel: 'READ',
    toolset: 'data',
    ...overrides,
});

const claimTask = capability({ name: CAPABILITY_NAMES.CLAIM_TASK, toolset: 'lifecycle', riskLevel: 'WRITE', mutatesTask: true });
const approveTask = capability({
    name: CAPABILITY_NAMES.APPROVE_TASK,
    toolset: 'lifecycle',
    riskLevel: 'WRITE',
    mutatesTask: true,
    allowedRoles: ['REVIEWER'],
});
const readFile = capability({ name: 'code_read_file' });
const writeFile = capability({ name: 'code_write_file', toolset: 'code', riskLevel: 'WRITE' });
const reviewNotes = capability({ name: 'read_review_notes', toolset: 'review', allowedRoles: ['REVIEWER'] });

const registry = new CapabilityRegistry([claimTask, approveTask, readFile, writeFile, reviewNotes]);

const names = (capabilities: AgentCapability[]) => capabilities.map((c) => c.name).sort();

describe('resolveChatMaxTurns — the org limit is a ceiling', () => {
    const org = { agentLoop: { maxToolTurns: 12 } };

    it('caps a request above the org limit', () => {
        expect(resolveChatMaxTurns(40, org, 10)).toBe(12);
    });

    it('honours a request below the org limit', () => {
        expect(resolveChatMaxTurns(5, org, 10)).toBe(5);
    });

    it('uses the org limit when the request names none', () => {
        expect(resolveChatMaxTurns(undefined, org, 10)).toBe(12);
    });

    it('caps requests at 50 and falls back to the default when the org sets no limit', () => {
        expect(resolveChatMaxTurns(80, {}, 10)).toBe(50);
        expect(resolveChatMaxTurns(20, null, 10)).toBe(20);
        expect(resolveChatMaxTurns(undefined, null, 10)).toBe(10);
    });

    it('ignores request values that are not positive integers', () => {
        for (const requested of [0, -3, 2.5, '20', null]) {
            expect(resolveChatMaxTurns(requested, org, 10)).toBe(12);
            expect(resolveChatMaxTurns(requested, undefined, 10)).toBe(10);
        }
    });

    it('treats an org limit of 0 or a non-number as unset', () => {
        expect(resolveChatMaxTurns(undefined, { agentLoop: { maxToolTurns: 0 } }, 10)).toBe(10);
        expect(resolveChatMaxTurns(30, { agentLoop: { maxToolTurns: '5' } }, 10)).toBe(30);
    });
});

describe('getCapabilitiesForOperator — hides only what this operator can never use here', () => {
    it('gives CLIENT users read-only data tools in every mode', () => {
        for (const mode of ['DEFAULT', 'SUPERVISED', 'AUTONOMOUS'] as const) {
            expect(names(getCapabilitiesForOperator(registry, 'CLIENT', 'DOER', true, mode)))
                .toEqual(['code_read_file']);
        }
        expect(names(getCapabilitiesForOperator(registry, 'CLIENT', 'DOER', false, 'DEFAULT')))
            .toEqual(['code_read_file']);
    });

    it('limits non-admins to their own lane on Supervised and Autonomous tasks', () => {
        for (const mode of ['SUPERVISED', 'AUTONOMOUS'] as const) {
            expect(names(getCapabilitiesForOperator(registry, 'DOER', 'DOER', true, mode)))
                .toEqual(['claim_task', 'code_read_file', 'code_write_file']);
            expect(names(getCapabilitiesForOperator(registry, 'REVIEWER', 'REVIEWER', true, mode)))
                .toEqual(['approve_task', 'read_review_notes']);
        }
    });

    it('gives admins every lane on Supervised and Autonomous tasks', () => {
        for (const role of ['ADMIN', 'SOVEREIGN_ADMIN']) {
            expect(names(getCapabilitiesForOperator(registry, role, 'DOER', true, 'AUTONOMOUS')))
                .toEqual(['approve_task', 'claim_task', 'code_read_file', 'code_write_file', 'read_review_notes']);
        }
    });

    it('offers only read-only tools on a Manual task, admins included', () => {
        expect(names(getCapabilitiesForOperator(registry, 'DOER', 'DOER', true, 'DEFAULT')))
            .toEqual(['code_read_file']);
        expect(names(getCapabilitiesForOperator(registry, 'REVIEWER', 'REVIEWER', true, 'DEFAULT')))
            .toEqual(['read_review_notes']);
        for (const role of ['ADMIN', 'SOVEREIGN_ADMIN']) {
            expect(names(getCapabilitiesForOperator(registry, role, 'DOER', true, 'DEFAULT')))
                .toEqual(['code_read_file', 'read_review_notes']);
        }
    });

    it('removes task-changing tools when no task is bound, and keeps the other writes', () => {
        expect(names(getCapabilitiesForOperator(registry, 'DOER', 'DOER', false, 'DEFAULT')))
            .toEqual(['code_read_file', 'code_write_file']);
        expect(names(getCapabilitiesForOperator(registry, 'SOVEREIGN_ADMIN', 'DOER', false, 'DEFAULT')))
            .toEqual(['code_read_file', 'code_write_file', 'read_review_notes']);
    });

    it('offers the Manual and Client chats nothing that writes files or changes skills', async () => {
        await discoverCapabilityHandlers();
        const writers = [CAPABILITY_NAMES.GENERATE_REPORT, CAPABILITY_NAMES.CONVERT_PDF_TO_PPTX, CAPABILITY_NAMES.SKILL_CURATOR];
        const offered = [
            ...getCapabilitiesForOperator(taskCapabilityRegistry, 'DOER', 'DOER', true, 'DEFAULT'),
            ...getCapabilitiesForOperator(taskCapabilityRegistry, 'SOVEREIGN_ADMIN', 'DOER', true, 'DEFAULT'),
            ...getCapabilitiesForOperator(taskCapabilityRegistry, 'CLIENT', 'DOER', true, 'AUTONOMOUS'),
        ].map((c) => c.name);
        for (const writer of writers) {
            expect(taskCapabilityRegistry.get(writer), writer).toBeDefined();
            expect(offered, writer).not.toContain(writer);
        }
    }, 60_000);
});
