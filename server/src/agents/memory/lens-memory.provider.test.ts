import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = {
    rows: [] as any[],
    updateManyCalls: [] as { where: any; data: any }[],
};

vi.mock('../../lib/prisma.js', () => ({
    default: {
        agentMemory: {
            findMany: vi.fn(async ({ where }: any) => {
                // Only the utilisation lookup filters by explicit id list.
                if (where?.id?.in) return db.rows.filter((r) => where.id.in.includes(r.id));
                return db.rows;
            }),
            updateMany: vi.fn(async ({ where, data }: any) => {
                db.updateManyCalls.push({ where, data });
                return { count: 0 };
            }),
            upsert: vi.fn(async () => ({ id: 'new-memory' })),
        },
        $transaction: vi.fn(async (fn: any) => fn({
            agentMemory: {
                upsert: vi.fn(async () => ({ id: 'new-memory' })),
                findMany: vi.fn(async () => db.rows),
                updateMany: vi.fn(async ({ where, data }: any) => {
                    db.updateManyCalls.push({ where, data });
                    return { count: 0 };
                }),
            },
        })),
    },
}));

const { LensMemoryProvider, storeMemory, recordMemoryUtilisation } = await import('./lens-memory.provider.js');

function memory(overrides: Partial<any> = {}) {
    return {
        id: 'm1',
        type: 'SEMANTIC',
        content: 'Capex approval threshold is 50000 rupees for operating units',
        confidence: 0.9,
        createdAt: new Date(),
        sourceTaskId: null,
        sourceSession: null,
        subject: 'capex.approval.threshold',
        status: 'ACTIVE',
        ...overrides,
    };
}

beforeEach(() => {
    db.rows = [];
    db.updateManyCalls = [];
});

describe('prefetch relevance floor', () => {
    it('injects nothing when no memory is relevant to the task', async () => {
        db.rows = [
            memory({ id: 'm1', content: 'Vendor onboarding requires a signed NDA before payment setup' }),
            memory({ id: 'm2', content: 'Quarterly headcount reports are due on the fifth working day' }),
        ];

        const result = await new LensMemoryProvider().prefetch({
            orgId: 'org-1',
            taskDescription: 'Rotate the TLS certificate on the staging load balancer',
        });

        expect(result).toEqual([]);
    });

    it('injects memories that overlap the task description', async () => {
        db.rows = [
            memory({ id: 'm1', content: 'Vendor onboarding requires a signed NDA before payment setup' }),
            memory({ id: 'm2', content: 'Unrelated: quarterly headcount reports are due on the fifth day' }),
        ];

        const result = await new LensMemoryProvider().prefetch({
            orgId: 'org-1',
            taskDescription: 'Complete vendor onboarding for a new supplier — signed NDA and payment setup',
        });

        expect(result.map((m) => m.id)).toEqual(['m1']);
    });

    it('does not inject on relevance alone when the task description is empty', async () => {
        db.rows = [memory({ id: 'm1', confidence: 1.0 })];

        const result = await new LensMemoryProvider().prefetch({ orgId: 'org-1', taskDescription: '' });

        expect(result).toEqual([]);
    });
});

describe('recall', () => {
    it('does not increment injection counters — that would corrupt the utilisation ratio', async () => {
        db.rows = [memory({ id: 'm1', content: 'Vendor onboarding requires a signed NDA before payment setup' })];

        const result = await new LensMemoryProvider().recall({
            orgId: 'org-1',
            query: 'vendor onboarding signed NDA payment setup',
        });

        expect(result.map((m) => m.id)).toEqual(['m1']);
        expect(db.updateManyCalls).toHaveLength(0);
    });

    it('prefetch does increment injection counters', async () => {
        db.rows = [memory({ id: 'm1', content: 'Vendor onboarding requires a signed NDA before payment setup' })];

        await new LensMemoryProvider().prefetch({
            orgId: 'org-1',
            taskDescription: 'vendor onboarding signed NDA payment setup',
        });

        expect(db.updateManyCalls[0]?.data.injectedCount).toEqual({ increment: 1 });
    });

    it('caps the requested limit', async () => {
        db.rows = Array.from({ length: 40 }, (_, i) =>
            memory({ id: `m${i}`, content: 'Vendor onboarding requires a signed NDA before payment setup' }));

        const result = await new LensMemoryProvider().recall({
            orgId: 'org-1',
            query: 'vendor onboarding signed NDA payment setup',
            limit: 500,
        });

        expect(result).toHaveLength(25);
    });

    it('applies the relevance floor to explicit queries too', async () => {
        db.rows = [memory({ id: 'm1', content: 'Quarterly headcount reports are due on the fifth working day' })];

        const result = await new LensMemoryProvider().recall({
            orgId: 'org-1',
            query: 'rotate the TLS certificate on the staging load balancer',
        });

        expect(result).toEqual([]);
    });
});

describe('storeMemory subject collisions', () => {
    it('contests rather than supersedes a same-subject incumbent even when the new memory is more confident', async () => {
        db.rows = [{ id: 'old', confidence: 0.8 }];

        await storeMemory({
            orgId: 'org-1',
            type: 'SEMANTIC',
            content: 'Capex approval threshold is 75000 rupees for operating units',
            confidence: 0.9,
        });

        expect(db.updateManyCalls.some((c) => c.data.status === 'SUPERSEDED')).toBe(false);
        const contestedCall = db.updateManyCalls.find((c) => c.data.status === 'CONTESTED');
        expect(contestedCall?.where.id.in).toEqual(expect.arrayContaining(['old', 'new-memory']));
    });

    it('contests rather than supersedes when the new memory is less confident', async () => {
        db.rows = [{ id: 'old', confidence: 0.95 }];

        await storeMemory({
            orgId: 'org-1',
            type: 'SEMANTIC',
            content: 'Capex approval threshold is 75000 rupees for operating units',
            confidence: 0.5,
        });

        expect(db.updateManyCalls.some((c) => c.data.status === 'SUPERSEDED')).toBe(false);
        const contestedCall = db.updateManyCalls.find((c) => c.data.status === 'CONTESTED');
        // Both the incumbent and the newcomer are flagged so the prompt surfaces the disagreement.
        expect(contestedCall?.where.id.in).toEqual(expect.arrayContaining(['old', 'new-memory']));
    });
});

describe('recordMemoryUtilisation', () => {
    it('credits only memories whose content resurfaced in the session record', async () => {
        db.rows = [
            { id: 'used', content: 'Vendor onboarding requires a signed NDA before payment setup' },
            { id: 'ignored', content: 'Quarterly headcount reports are due on the fifth working day' },
        ];

        await recordMemoryUtilisation(
            ['used', 'ignored'],
            'Tool used: create_document — vendor onboarding packet with signed NDA and payment setup attached',
        );

        expect(db.updateManyCalls).toHaveLength(1);
        expect(db.updateManyCalls[0].where.id.in).toEqual(['used']);
        expect(db.updateManyCalls[0].data.utilizedCount).toEqual({ increment: 1 });
    });

    it('is a no-op when nothing was injected', async () => {
        await recordMemoryUtilisation([], 'some session text');
        expect(db.updateManyCalls).toHaveLength(0);
    });
});
