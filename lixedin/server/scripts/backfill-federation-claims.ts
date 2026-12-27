import prisma from '../src/lib/prisma.js';
import { federationService } from '../src/services/federation.service.js';

async function main(): Promise<void> {
  const profiles = await prisma.publicProfile.findMany({ select: { id: true, handle: true } });
  let synchronized = 0;

  for (const profile of profiles) {
    const result = await federationService.syncProfileSections(profile.id);
    synchronized += result.synchronized;
    process.stdout.write(`${profile.handle}: ${result.synchronized} claims\n`);
  }

  process.stdout.write(`Synchronized ${synchronized} claims across ${profiles.length} profiles.\n`);
}

main()
  .catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
