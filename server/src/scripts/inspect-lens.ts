import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
    const users = await prisma.user.findMany({
        orderBy: { email: 'asc' },
    });
    console.log('--- LENS USERS ---');
    for (const u of users) {
        console.log(`User ID: ${u.id} | Email: ${u.email} | Role: ${u.role} | Active: ${u.isActive}`);
    }

    const pios = await prisma.professionalIdentityObject.findMany({
        orderBy: { userId: 'asc' },
    });
    console.log('\n--- LENS PIOs (Human profiles) ---');
    for (const p of pios) {
        console.log(`PIO ID: ${p.id} | User ID: ${p.userId} | Handle: ${p.exchangeHandle} | Published: ${p.publishedToExchange}`);
    }

    const agentProfiles = await prisma.agenticPersonaProfile.findMany({
        orderBy: { personaId: 'asc' },
    });
    console.log('\n--- LENS AGENT PASSPORTS ---');
    for (const ap of agentProfiles) {
        console.log(`Passport ID: ${ap.id} | Persona ID: ${ap.personaId} | Handle: ${ap.lixedinHandle} | Published: ${ap.publishedToLixedin} | DID: ${ap.did}`);
    }

    const exchangeProfiles = await prisma.exchangeProfile.findMany({
        orderBy: { subjectUserId: 'asc' },
    });
    console.log('\n--- LENS EXCHANGE PROFILES ---');
    for (const ep of exchangeProfiles) {
        console.log(`EP ID: ${ep.id} | User ID: ${ep.subjectUserId} | Type: ${ep.subjectType} | Slug: ${ep.slug} | Verification: ${ep.verificationStatus}`);
    }

    const outbox = await prisma.lixedinPublicationOutbox.findMany({
        orderBy: { createdAt: 'asc' },
    });
    console.log('\n--- LENS LIXEDIN OUTBOX ---');
    for (const o of outbox) {
        console.log(`Outbox ID: ${o.id} | Subject DID: ${o.pioDid} | Event Type: ${o.eventType} | Status: ${o.status}`);
    }
}

main()
    .catch(console.error)
    .finally(() => prisma.$disconnect());
