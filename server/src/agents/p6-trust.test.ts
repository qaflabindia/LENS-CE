/**
 * P6 Trust — acceptance tests for the six P6 cryptographic symbols.
 *
 * Symbols under test:
 *   P6a — promptContextHash (agent-run-control.service.ts)
 *   P6b — toolInvocationHash (lens-capability-executor.service.ts)
 *   P6c — SESSION_SEALED event emission (agent-orchestrator.service.ts sealExecutionCapsule)
 *   P6d — getSessionTrust return shape (agent-session.service.ts)
 *
 * No real database, no network calls, no Anthropic API.
 */

import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ─────────────────────────────────────────────────────────────────────────────
// GROUP 1 — promptContextHash
// Pure hash computation — replicated from agent-run-control.service.ts L165-178
// ─────────────────────────────────────────────────────────────────────────────

function computePromptContextHash(params: {
    systemPrompt?: string | null;
    prompt?: string | null;
    capabilityNames: string[];
    agentRole: 'DOER' | 'REVIEWER';
}): string {
    const riskLevel = params.agentRole === 'REVIEWER' ? 'HIGH' : 'MEDIUM';
    return createHash('sha256')
        .update(
            (params.systemPrompt ?? '') +
            (params.prompt ?? '') +
            params.capabilityNames.join(',') +
            'V1.0' +
            riskLevel,
        )
        .digest('hex');
}

describe('P6a — promptContextHash', () => {
    const base = {
        systemPrompt: 'You are a LENS agent.',
        prompt: 'Claim and complete the task.',
        capabilityNames: ['claim_task', 'submit_task'],
        agentRole: 'DOER' as const,
    };

    it('hash includes systemPrompt, prompt, capability names, version token, and risk level', () => {
        const expected = createHash('sha256')
            .update('You are a LENS agent.' + 'Claim and complete the task.' + 'claim_task,submit_task' + 'V1.0' + 'MEDIUM')
            .digest('hex');
        expect(computePromptContextHash(base)).toBe(expected);
    });

    it('changing prompt alone changes the hash', () => {
        const h1 = computePromptContextHash(base);
        const h2 = computePromptContextHash({ ...base, prompt: 'Review the submitted task.' });
        expect(h1).not.toBe(h2);
    });

    it('changing systemPrompt alone changes the hash', () => {
        const h1 = computePromptContextHash(base);
        const h2 = computePromptContextHash({ ...base, systemPrompt: 'You are a LENS reviewer agent.' });
        expect(h1).not.toBe(h2);
    });

    it('agentRole REVIEWER uses HIGH risk level', () => {
        const hash = computePromptContextHash({ ...base, agentRole: 'REVIEWER' });
        const expected = createHash('sha256')
            .update(
                (base.systemPrompt ?? '') +
                (base.prompt ?? '') +
                base.capabilityNames.join(',') +
                'V1.0' +
                'HIGH',
            )
            .digest('hex');
        expect(hash).toBe(expected);
    });

    it('agentRole DOER uses MEDIUM risk level', () => {
        const hash = computePromptContextHash({ ...base, agentRole: 'DOER' });
        const expected = createHash('sha256')
            .update(
                (base.systemPrompt ?? '') +
                (base.prompt ?? '') +
                base.capabilityNames.join(',') +
                'V1.0' +
                'MEDIUM',
            )
            .digest('hex');
        expect(hash).toBe(expected);
    });

    it('DOER and REVIEWER hashes are different for identical inputs', () => {
        const doer = computePromptContextHash({ ...base, agentRole: 'DOER' });
        const reviewer = computePromptContextHash({ ...base, agentRole: 'REVIEWER' });
        expect(doer).not.toBe(reviewer);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// GROUP 2 — toolInvocationHash
// Pure hash computation — replicated from lens-capability-executor.service.ts L324-326
// ─────────────────────────────────────────────────────────────────────────────

function computeToolInvocationHash(callName: string, callInput: unknown, sessionKey: string): string {
    return createHash('sha256')
        .update(callName + JSON.stringify(callInput ?? {}) + sessionKey)
        .digest('hex');
}

describe('P6b — toolInvocationHash', () => {
    it('same inputs always produce the same hash', () => {
        const h1 = computeToolInvocationHash('claim_task', { taskId: 'task-1' }, 'session-key-abc');
        const h2 = computeToolInvocationHash('claim_task', { taskId: 'task-1' }, 'session-key-abc');
        expect(h1).toBe(h2);
    });

    it('different call.name changes the hash', () => {
        const h1 = computeToolInvocationHash('claim_task', { taskId: 'task-1' }, 'session-key-abc');
        const h2 = computeToolInvocationHash('submit_task', { taskId: 'task-1' }, 'session-key-abc');
        expect(h1).not.toBe(h2);
    });

    it('different sessionKey changes the hash', () => {
        const h1 = computeToolInvocationHash('claim_task', { taskId: 'task-1' }, 'session-key-abc');
        const h2 = computeToolInvocationHash('claim_task', { taskId: 'task-1' }, 'session-key-xyz');
        expect(h1).not.toBe(h2);
    });

    it('null input is treated the same as an empty object', () => {
        const h1 = computeToolInvocationHash('heartbeat', null, 'session-key-abc');
        const h2 = computeToolInvocationHash('heartbeat', {}, 'session-key-abc');
        expect(h1).toBe(h2);
    });

    it('different input payload changes the hash', () => {
        const h1 = computeToolInvocationHash('submit_task', { actualHours: 2 }, 'session-key-abc');
        const h2 = computeToolInvocationHash('submit_task', { actualHours: 5 }, 'session-key-abc');
        expect(h1).not.toBe(h2);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// GROUP 3 — SESSION_SEALED event emission (sealExecutionCapsule)
// ─────────────────────────────────────────────────────────────────────────────

const sealState = vi.hoisted(() => ({
    agentEventCreates: [] as Array<any>,
    anchorCalls: [] as Array<any>,
    vcCalls: [] as Array<any>,
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        task: {
            findUnique: vi.fn(async () => ({ orgId: 'org-1' })),
        },
        agentSession: {
            findUnique: vi.fn(async () => ({
                id: 'db-session-1',
                promptContextHash: 'hash-abc',
                parentAgentDid: null,
                spawnDepth: 0,
            })),
            updateMany: vi.fn(async () => ({ count: 1 })),
        },
        user: {
            findUnique: vi.fn(async () => ({ did: 'did:lens:doer-agent-1' })),
            findMany: vi.fn(async () => [
                { role: 'DOER', did: 'did:lens:doer-1' },
                { role: 'REVIEWER', did: 'did:lens:reviewer-1' },
            ]),
        },
        agentEvent: {
            findMany: vi.fn(async () => []),
            create: vi.fn(async (args: any) => {
                sealState.agentEventCreates.push(args);
                return { id: 'event-sealed-1' };
            }),
        },
        auditLog: {
            findFirst: vi.fn(async () => null),
            findMany: vi.fn(async () => []),
        },
    },
}));

vi.mock('../services/veramo.service.js', () => ({
    VeramoService: {
        issueExecutionCapsuleVC: vi.fn(async (args: any) => {
            sealState.vcCalls.push(args);
            return { type: 'VerifiableCredential', issuer: { id: args.agentDid } };
        }),
    },
}));

vi.mock('../ledger/trust-anchor-provider.js', () => ({
    TrustAnchorProviderRegistry: {
        anchorStateTransition: vi.fn(async (args: any) => {
            sealState.anchorCalls.push(args);
        }),
    },
}));

vi.mock('../lib/socket.js', () => ({
    emitToOrganization: vi.fn(),
}));

vi.mock('./queue.service.js', () => ({
    QueueService: {},
}));

const { AgentOrchestratorService } = await import('../services/agent-orchestrator.service.js');

// Helper: build a minimal ActiveSession-shaped object
function makeActiveSession(overrides: Partial<{
    taskId: string;
    orgId: string;
    sessionKey: string;
    agentRole: 'DOER' | 'REVIEWER';
    agentUserId: string;
    runtimeSessionId: string;
    startedAt: number;
    lastHeartbeatAt: number;
}> = {}) {
    return {
        taskId: 'task-seal-1',
        orgId: 'org-1',
        sessionKey: 'session-seal-1',
        agentRole: 'DOER' as const,
        agentUserId: 'agent-user-1',
        runtimeSessionId: 'runtime-1',
        startedAt: Date.now(),
        lastHeartbeatAt: Date.now(),
        ...overrides,
    };
}

// We need access to the mocked prisma to override per test
const prismaModule = await import('../lib/prisma.js');
const mockPrisma = prismaModule.default as any;

const veramoModule = await import('../services/veramo.service.js');
const mockVeramo = veramoModule.VeramoService as any;

const anchorModule = await import('../ledger/trust-anchor-provider.js');
const mockAnchor = anchorModule.TrustAnchorProviderRegistry as any;

describe('P6c — SESSION_SEALED event emission (sealExecutionCapsule)', () => {
    beforeEach(() => {
        sealState.agentEventCreates.length = 0;
        sealState.anchorCalls.length = 0;
        sealState.vcCalls.length = 0;
        vi.clearAllMocks();

        // Reset to defaults
        mockPrisma.agentSession.findUnique.mockResolvedValue({
            id: 'db-session-1',
            promptContextHash: 'hash-abc',
            parentAgentDid: null,
            spawnDepth: 0,
        });
        mockPrisma.user.findUnique.mockResolvedValue({ did: 'did:lens:doer-agent-1' });
        mockPrisma.agentEvent.findMany.mockResolvedValue([]);
        mockPrisma.agentEvent.create.mockImplementation(async (args: any) => {
            sealState.agentEventCreates.push(args);
            return { id: 'event-sealed-1' };
        });
        mockPrisma.auditLog.findFirst.mockResolvedValue(null);
        mockVeramo.issueExecutionCapsuleVC.mockImplementation(async (args: any) => {
            sealState.vcCalls.push(args);
            return { type: 'VerifiableCredential', issuer: { id: args.agentDid } };
        });
        mockAnchor.anchorStateTransition.mockImplementation(async (args: any) => {
            sealState.anchorCalls.push(args);
        });
        mockPrisma.task.findUnique.mockResolvedValue({ orgId: 'org-1' });
        mockPrisma.agentSession.updateMany.mockResolvedValue({ count: 1 });
    });

    it('creates an agentEvent with eventType SESSION_SEALED', async () => {
        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        const sealed = sealState.agentEventCreates.find(
            (c) => c.data?.eventType === 'SESSION_SEALED',
        );
        expect(sealed).toBeDefined();
        expect(sealed.data.eventType).toBe('SESSION_SEALED');
    });

    it('SESSION_SEALED payload contains capsuleVC and toolInvocationHashes', async () => {
        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        const sealed = sealState.agentEventCreates.find(
            (c) => c.data?.eventType === 'SESSION_SEALED',
        );
        expect(sealed.data.payload).toHaveProperty('capsuleVC');
        expect(sealed.data.payload).toHaveProperty('toolInvocationHashes');
        expect(Array.isArray(sealed.data.payload.toolInvocationHashes)).toBe(true);
    });

    it('anchors SESSION_SEALED event to Fabric via TrustAnchorProviderRegistry', async () => {
        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        const sealedAnchor = sealState.anchorCalls.find(
            (c) => c.eventType === 'SESSION_SEALED',
        );
        expect(sealedAnchor).toBeDefined();
    });

    it('extracts reviewerDid from reviewerAttestationVC.issuer.id when reviewer audit exists', async () => {
        mockPrisma.auditLog.findFirst.mockResolvedValue({
            newValue: {
                reviewerAttestationVC: {
                    issuer: { id: 'did:lens:reviewer-from-audit' },
                    proof: { jwt: 'eyJreviewerjwt' },
                },
            },
        });

        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        expect(sealState.vcCalls[0].reviewerDid).toBe('did:lens:reviewer-from-audit');
    });

    it('sets reviewerDid to empty string when no reviewer audit exists', async () => {
        mockPrisma.auditLog.findFirst.mockResolvedValue(null);

        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        expect(sealState.vcCalls[0].reviewerDid).toBe('');
    });

    it('calls issueExecutionCapsuleVC with promptContextHash from the DB session', async () => {
        mockPrisma.agentSession.findUnique.mockResolvedValue({
            id: 'db-session-1',
            promptContextHash: 'the-expected-hash',
            parentAgentDid: null,
            spawnDepth: 0,
        });

        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        expect(sealState.vcCalls[0].promptContextHash).toBe('the-expected-hash');
    });

    it('passes toolInvocationHashes from AGENT_SIGNED_ACTION events', async () => {
        mockPrisma.agentEvent.findMany.mockResolvedValue([
            { payload: { toolInvocationHash: 'hash-tool-action-1', action: 'claim_task' } },
            { payload: { toolInvocationHash: 'hash-tool-action-2', action: 'approve_task' } },
        ]);

        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        expect(sealState.vcCalls[0].toolInvocationHashes).toEqual([
            'hash-tool-action-1',
            'hash-tool-action-2',
        ]);
    });

    it('passes toolInvocationHashes from AGENT_SIGNED_SUBMISSION events', async () => {
        mockPrisma.agentEvent.findMany.mockResolvedValue([
            { payload: { toolInvocationHash: 'hash-tool-submit-1', action: 'submit_task' } },
        ]);

        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        expect(sealState.vcCalls[0].toolInvocationHashes).toEqual(['hash-tool-submit-1']);
    });

    it('omits entries with no toolInvocationHash from the collected hashes', async () => {
        mockPrisma.agentEvent.findMany.mockResolvedValue([
            { payload: { toolInvocationHash: 'hash-valid', action: 'claim_task' } },
            { payload: { action: 'heartbeat' } }, // no toolInvocationHash
        ]);

        const orchestrator = new AgentOrchestratorService({} as any);
        await (orchestrator as any).sealExecutionCapsule(makeActiveSession(), 'COMPLETED');

        expect(sealState.vcCalls[0].toolInvocationHashes).toEqual(['hash-valid']);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// GROUP 4 — getSessionTrust return shape
// ─────────────────────────────────────────────────────────────────────────────

const { AgentSessionService } = await import('../services/agent-session.service.js');

const SESSION_ID = 'session-trust-1';
const ORG_ID = 'org-trust-1';
const TASK_ID = 'task-trust-1';

function makeDbSession(overrides: Record<string, unknown> = {}) {
    return {
        id: SESSION_ID,
        sessionKey: 'agent:lens:doer:task-trust',
        agentRole: 'DOER',
        status: 'COMPLETED',
        taskId: TASK_ID,
        spawnDepth: 0,
        parentSessionId: null,
        parentAgentDid: null,
        childSessions: [],
        ...overrides,
    };
}

describe('P6d — getSessionTrust return shape', () => {
    beforeEach(() => {
        vi.clearAllMocks();

        mockPrisma.agentSession.findUnique.mockResolvedValue(makeDbSession());
        // findFirst is used by getSessionTrust
        (mockPrisma.agentSession as any).findFirst = vi.fn(async () => makeDbSession());
        mockPrisma.user.findMany.mockResolvedValue([
            { role: 'DOER', did: 'did:lens:doer-1' },
            { role: 'REVIEWER', did: 'did:lens:reviewer-1' },
        ]);
        mockPrisma.agentEvent.findMany.mockResolvedValue([]);
        (mockPrisma.auditLog as any).findMany = vi.fn(async () => []);
        mockPrisma.auditLog.findFirst.mockResolvedValue(null);
    });

    it('returns the five top-level keys: session, agentIdentity, verifiableCredentials, ledgerAnchors, spawnTree', async () => {
        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);

        expect(result).toHaveProperty('session');
        expect(result).toHaveProperty('agentIdentity');
        expect(result).toHaveProperty('verifiableCredentials');
        expect(result).toHaveProperty('ledgerAnchors');
        expect(result).toHaveProperty('spawnTree');
    });

    it('SESSION_SEALED event produces a verifiableCredential with capabilityName execution_capsule', async () => {
        const capsuleVC = { type: 'VerifiableCredential', issuer: { id: 'did:lens:doer-1' }, credentialSubject: { id: 'task-1' } };
        mockPrisma.agentEvent.findMany.mockResolvedValue([
            {
                id: 'evt-sealed-1',
                eventType: 'SESSION_SEALED',
                timestamp: new Date('2026-05-16T10:00:00Z'),
                payload: { capsuleVC, finalStatus: 'COMPLETED', toolInvocationHashes: ['h1'] },
            },
        ]);

        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);

        const sealedVC = result.verifiableCredentials.find((vc: any) => vc.eventType === 'SESSION_SEALED');
        expect(sealedVC).toBeDefined();
        expect(sealedVC!.capabilityName).toBe('execution_capsule');
    });

    it('AGENT_SIGNED_ACTION event produces a verifiableCredential with capabilityName from payload.action', async () => {
        const credential = { type: 'VerifiableCredential', issuer: { id: 'did:lens:doer-1' }, credentialSubject: { id: 'task-1' } };
        mockPrisma.agentEvent.findMany.mockResolvedValue([
            {
                id: 'evt-action-1',
                eventType: 'AGENT_SIGNED_ACTION',
                timestamp: new Date('2026-05-16T10:01:00Z'),
                payload: { credential, action: 'claim_task', toolInvocationHash: 'h-claim' },
            },
        ]);

        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);

        const actionVC = result.verifiableCredentials.find((vc: any) => vc.eventType === 'AGENT_SIGNED_ACTION');
        expect(actionVC).toBeDefined();
        expect(actionVC!.capabilityName).toBe('claim_task');
    });

    it('ledgerAnchors only includes audit entries that have a ledgerTxId in newValue', async () => {
        (mockPrisma.auditLog as any).findMany.mockResolvedValue([
            {
                id: 'audit-with-tx',
                action: 'AGENT_TASK_CLAIMED',
                newValue: { ledgerTxId: 'tx-abc', trustAnchorProvider: 'fabric' },
                timestamp: new Date('2026-05-16T10:00:00Z'),
            },
            {
                id: 'audit-without-tx',
                action: 'AGENT_TASK_SUBMITTED',
                newValue: { someOtherField: 'value' },
                timestamp: new Date('2026-05-16T10:02:00Z'),
            },
        ]);

        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);

        expect(result.ledgerAnchors).toHaveLength(1);
        expect(result.ledgerAnchors[0].ledgerTxId).toBe('tx-abc');
    });

    it('audit entries without ledgerTxId are excluded from ledgerAnchors', async () => {
        (mockPrisma.auditLog as any).findMany.mockResolvedValue([
            {
                id: 'audit-no-tx',
                action: 'AGENT_TASK_APPROVED',
                newValue: { feedback: 'LGTM' },
                timestamp: new Date('2026-05-16T10:03:00Z'),
            },
        ]);

        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);

        expect(result.ledgerAnchors).toHaveLength(0);
    });

    it('spawnTree includes the root session with isRoot: true', async () => {
        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);

        const root = result.spawnTree.find((s: any) => s.isRoot === true);
        expect(root).toBeDefined();
        expect(root!.sessionId).toBe(SESSION_ID);
    });

    it('spawnTree includes child sessions with isRoot: false', async () => {
        (mockPrisma.agentSession as any).findFirst.mockResolvedValue(
            makeDbSession({
                childSessions: [
                    {
                        id: 'child-session-1',
                        sessionKey: 'agent:lens:doer:task-step',
                        agentRole: 'DOER',
                        status: 'COMPLETED',
                        spawnDepth: 1,
                        parentAgentDid: 'did:lens:doer-1',
                    },
                ],
            }),
        );

        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);

        const child = result.spawnTree.find((s: any) => s.isRoot === false);
        expect(child).toBeDefined();
        expect(child!.sessionId).toBe('child-session-1');
        expect(child!.spawnDepth).toBe(1);
    });

    it('agentIdentity.doerDid is the DID of the DOER user', async () => {
        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);
        expect(result.agentIdentity.doerDid).toBe('did:lens:doer-1');
    });

    it('agentIdentity.reviewerDid is the DID of the REVIEWER user', async () => {
        const result = await AgentSessionService.getSessionTrust(ORG_ID, SESSION_ID);
        expect(result.agentIdentity.reviewerDid).toBe('did:lens:reviewer-1');
    });
});
