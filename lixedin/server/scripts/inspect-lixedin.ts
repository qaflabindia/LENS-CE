import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  const publishers = await prisma.trustedPublisher.findMany();
  console.log('--- LIXEDIN TRUSTED PUBLISHERS ---');
  for (const p of publishers) {
    console.log(`DID: ${p.tenantDid} | Name: ${p.name} | Status: ${p.status}`);
  }

  const logs = await prisma.publicationEventLog.findMany({
    orderBy: { receivedAt: 'desc' },
  });
  console.log('\n--- LIXEDIN PUBLICATION EVENT LOGS ---');
  for (const l of logs) {
    console.log(`Log ID: ${l.id} | Subject DID: ${l.subjectDid} | Type: ${l.eventType} | Status: ${l.processingStatus} | Error: ${l.failureReason}`);
  }

  const profiles = await prisma.publicProfile.findMany({
    orderBy: { handle: 'asc' },
    include: { humanProfile: true, personaProfile: true },
  });
  console.log('\n--- LIXEDIN PUBLIC PROFILES ---');
  for (const p of profiles) {
    console.log(`Profile ID: ${p.id} | Handle: ${p.handle} | Type: ${p.type} | Published: ${p.isPublished} | DID: ${p.did}`);
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
