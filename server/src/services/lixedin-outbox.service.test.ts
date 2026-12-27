import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    humanFindMany: vi.fn(),
    personaFindMany: vi.fn(),
    outboxFindFirst: vi.fn(),
    outboxCreate: vi.fn(),
    outboxUpdate: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        professionalIdentityObject: {
            findMany: mocks.humanFindMany,
        },
        agenticPersonaProfile: {
            findMany: mocks.personaFindMany,
        },
        lixedinPublicationOutbox: {
            findFirst: mocks.outboxFindFirst,
            create: mocks.outboxCreate,
            update: mocks.outboxUpdate,
        },
    },
}));

vi.mock('./lixedin-publisher.service.js', () => ({
    lixedinPublisherService: {},
}));

const { lixedinOutboxService } = await import('./lixedin-outbox.service.js');

describe('LixedIn outbox reconciliation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.outboxFindFirst.mockResolvedValue(null);
        mocks.outboxCreate.mockResolvedValue({});
    });

    it('queues updates for all published public profiles and persona passports', async () => {
        mocks.humanFindMany.mockResolvedValue([{ did: 'did:lens:user:1' }]);
        mocks.personaFindMany.mockResolvedValue([{ did: 'did:lens:persona:1' }]);

        const result = await lixedinOutboxService.enqueuePublishedProfileUpdates();

        expect(result).toEqual({ humanProfiles: 1, personaProfiles: 1, enqueued: 2 });
        expect(mocks.humanFindMany).toHaveBeenCalledWith({
            where: { publishedToExchange: true, exchangeHandle: { not: null } },
            select: { did: true },
        });
        expect(mocks.personaFindMany).toHaveBeenCalledWith({
            where: { publishedToLixedin: true, lixedinHandle: { not: null } },
            select: { did: true },
        });
        expect(mocks.outboxCreate).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ pioDid: 'did:lens:user:1', eventType: 'HUMAN_PROFILE_UPDATE', status: 'PENDING' }),
        }));
        expect(mocks.outboxCreate).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ pioDid: 'did:lens:persona:1', eventType: 'AGENT_PROFILE_UPDATE', status: 'PENDING' }),
        }));
    });

    it('debounces an existing pending persona update', async () => {
        mocks.humanFindMany.mockResolvedValue([]);
        mocks.personaFindMany.mockResolvedValue([{ did: 'did:lens:persona:2' }]);
        mocks.outboxFindFirst.mockResolvedValueOnce({ id: 'pending-agent-update' });

        const result = await lixedinOutboxService.enqueuePublishedProfileUpdates();

        expect(result).toEqual({ humanProfiles: 0, personaProfiles: 1, enqueued: 1 });
        expect(mocks.outboxUpdate).toHaveBeenCalledWith({
            where: { id: 'pending-agent-update' },
            data: { scheduledAt: expect.any(Date) },
        });
        expect(mocks.outboxCreate).not.toHaveBeenCalled();
    });
});
