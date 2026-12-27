/**
 * Import a LinkedIn "Complete data export" folder into Know your audience.
 * Run: cd lixedin/server && npx tsx scripts/import-linkedin-export.ts <export-dir> <profile-handle> [--dry-run]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { convertLinkedInExport } from '../src/services/audience/linkedin-export.js';

const [dir, handle, flag] = process.argv.slice(2);
if (!dir || !handle) {
  console.error('Usage: npx tsx scripts/import-linkedin-export.ts <export-dir> <profile-handle> [--dry-run]');
  process.exit(1);
}

const read = (name: string) => readFileSync(join(dir, name), 'utf8');
const summary = convertLinkedInExport({
  connections: read('Connections.csv'),
  invitations: read('Invitations.csv'),
});

console.info(`connections ${summary.connections}, incoming invitations ${summary.incomingInvites}`);
console.info(`responses to import ${summary.responses.length}, skipped ${summary.skipped}`);

async function main() {
  if (flag === '--dry-run') return;
  const { default: prisma } = await import('../src/lib/prisma.js');
  const { audienceService } = await import('../src/services/audience/audience.service.js');
  const profile = await prisma.publicProfile.findUnique({ where: { handle }, select: { id: true } });
  if (!profile) throw new Error(`No profile with handle "${handle}"`);
  for (let i = 0; i < summary.responses.length; i += 500) {
    await audienceService.importLinkedInResponses(profile.id, { responses: summary.responses.slice(i, i + 500) });
  }
  console.info(`imported into @${handle}`);
  await prisma.$disconnect();
}

main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
