import prisma from '../lib/prisma.js';
import { lixedinOutboxService } from '../services/lixedin-outbox.service.js';

const drain = process.argv.includes('--drain');

try {
    const result = await lixedinOutboxService.enqueuePublishedProfileUpdates();
    console.log(`[LixedinReconcile] queued ${result.enqueued} update(s): ${result.humanProfiles} human PIO(s), ${result.personaProfiles} persona passport(s).`);
    if (drain) {
        await lixedinOutboxService.drain();
        console.log('[LixedinReconcile] drain completed.');
    }
} finally {
    await prisma.$disconnect();
}
