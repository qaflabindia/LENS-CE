import prisma from '../lib/prisma.js';
import { lixedinPublisherService } from './lixedin-publisher.service.js';

const MAX_RETRIES = 5;
type LixedinPublicationEvent =
    | 'HUMAN_PROFILE_PUBLISH'
    | 'HUMAN_PROFILE_UPDATE'
    | 'AGENT_PROFILE_PUBLISH'
    | 'AGENT_PROFILE_UPDATE'
    | 'UNPUBLISH';

export class LixedinOutboxService {

    /**
     * Write a publication event to the outbox.
     * For UPDATE events, upsert so rapid profile edits don't spam the queue —
     * a single PENDING row per pioDid is kept and `scheduledAt` is bumped.
     * Fire-and-forget (never throws back to caller).
     */
    enqueue(
        pioDid: string,
        eventType: LixedinPublicationEvent,
    ): void {
        this._writeOutbox(pioDid, eventType).catch(err =>
            console.error(`[LixedinOutbox] enqueue failed for ${pioDid}:`, err),
        );
    }

    /**
     * Enqueue an UPDATE only if the profile is currently published to the exchange.
     * Calling this from any profile mutation is safe — it is a no-op when not published.
     */
    enqueueUpdateIfPublished(pioDid: string): void {
        prisma.professionalIdentityObject.findUnique({
            where: { did: pioDid },
            select: { publishedToExchange: true },
        }).then(pio => {
            if (pio?.publishedToExchange) this.enqueue(pioDid, 'HUMAN_PROFILE_UPDATE');
        }).catch(err =>
            console.error(`[LixedinOutbox] enqueueUpdateIfPublished check failed for ${pioDid}:`, err),
        );
    }

    private async _writeOutbox(
        pioDid: string,
        eventType: LixedinPublicationEvent,
    ): Promise<void> {
        if (eventType === 'HUMAN_PROFILE_UPDATE' || eventType === 'AGENT_PROFILE_UPDATE') {
            // Upsert: bump scheduledAt on existing PENDING UPDATE row to debounce rapid edits
            const existing = await prisma.lixedinPublicationOutbox.findFirst({
                where: { pioDid, eventType, status: 'PENDING' },
            });
            if (existing) {
                await prisma.lixedinPublicationOutbox.update({
                    where: { id: existing.id },
                    data: { scheduledAt: new Date() },
                });
                return;
            }
        }

        await prisma.lixedinPublicationOutbox.create({
            data: { pioDid, eventType, status: 'PENDING', scheduledAt: new Date() },
        });
    }

    async enqueuePublishedProfileUpdates(): Promise<{ humanProfiles: number; personaProfiles: number; enqueued: number }> {
        const [humanProfiles, personaProfiles] = await Promise.all([
            prisma.professionalIdentityObject.findMany({
                where: { publishedToExchange: true, exchangeHandle: { not: null } },
                select: { did: true },
            }),
            prisma.agenticPersonaProfile.findMany({
                where: { publishedToLixedin: true, lixedinHandle: { not: null } },
                select: { did: true },
            }),
        ]);

        for (const profile of humanProfiles) {
            await this._writeOutbox(profile.did, 'HUMAN_PROFILE_UPDATE');
        }
        for (const profile of personaProfiles) {
            await this._writeOutbox(profile.did, 'AGENT_PROFILE_UPDATE');
        }

        return {
            humanProfiles: humanProfiles.length,
            personaProfiles: personaProfiles.length,
            enqueued: humanProfiles.length + personaProfiles.length,
        };
    }

    /**
     * Drain PENDING rows — called every 30s by the job poller.
     */
    async drain(): Promise<void> {
        const rows = await prisma.lixedinPublicationOutbox.findMany({
            where: { status: 'PENDING', retryCount: { lt: MAX_RETRIES } },
            orderBy: { scheduledAt: 'asc' },
            take: 20,
        });

        for (const row of rows) {
            // Mark PROCESSING to prevent double-delivery
            await prisma.lixedinPublicationOutbox.update({
                where: { id: row.id },
                data: { status: 'PROCESSING' },
            });

            try {
                let packageId: string | undefined;

                if (row.eventType === 'HUMAN_PROFILE_PUBLISH') {
                    const result = await lixedinPublisherService.publishHumanProfile(row.pioDid);
                    packageId = result.packageId;
                } else if (row.eventType === 'HUMAN_PROFILE_UPDATE') {
                    const result = await lixedinPublisherService.updateHumanProfile(row.pioDid);
                    packageId = result.packageId;
                } else if (row.eventType === 'AGENT_PROFILE_PUBLISH') {
                    const result = await lixedinPublisherService.publishAgentProfile(row.pioDid);
                    packageId = result.packageId;
                } else if (row.eventType === 'AGENT_PROFILE_UPDATE') {
                    const result = await lixedinPublisherService.updateAgentProfile(row.pioDid);
                    packageId = result.packageId;
                } else if (row.eventType === 'UNPUBLISH') {
                    await lixedinPublisherService.unpublishProfile(row.pioDid);
                }

                await prisma.lixedinPublicationOutbox.update({
                    where: { id: row.id },
                    data: { status: 'SENT', sentAt: new Date(), packageId: packageId ?? null },
                });

                console.log(`[LixedinOutbox] ${row.eventType} sent for ${row.pioDid}`);

            } catch (err) {
                const lastError = err instanceof Error ? err.message : String(err);
                const newRetry  = row.retryCount + 1;
                await prisma.lixedinPublicationOutbox.update({
                    where: { id: row.id },
                    data: {
                        status: newRetry >= MAX_RETRIES ? 'FAILED' : 'PENDING',
                        retryCount: newRetry,
                        lastError,
                    },
                });
                console.error(`[LixedinOutbox] ${row.eventType} failed for ${row.pioDid} (attempt ${newRetry}):`, lastError);
            }
        }
    }
}

export const lixedinOutboxService = new LixedinOutboxService();
