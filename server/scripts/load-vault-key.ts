/* Copies one provider key from a local notes file into the tenant secret vault. The key is never printed.
   npx tsx scripts/load-vault-key.ts <file> <anthropic|openai|google-ai|huggingface> [--dry-run] */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import prisma from '../src/lib/prisma.js';
import { TenantSecretVaultService } from '../src/services/tenant-secret-vault.service.js';
import { AGENT_PROVIDER_CATALOG } from '../src/agents/constants.js';

const SHAPES: Record<string, RegExp> = {
  anthropic: /sk-ant-[\w-]{20,}/,
  openai: /sk-(?!ant|or)(?:proj-)?[\w-]{20,}/,
  'google-ai': /AIza[\w-]{30,}/,
  huggingface: /hf_\w{20,}/,
};

async function main() {
  const [file, provider, flag] = process.argv.slice(2);
  const entry = AGENT_PROVIDER_CATALOG.find((p) => p.key === provider);
  if (!file || !entry || !SHAPES[provider]) throw new Error(`Usage: <file> <${Object.keys(SHAPES).join('|')}> [--dry-run]`);
  const value = (await readFile(file, 'utf8')).match(SHAPES[provider])?.[0];
  if (!value) throw new Error(`No ${provider} key found in that file.`);
  const org = await prisma.organization.findFirst({ where: { domain: 'lens.com' }, select: { id: true } });
  if (!org) throw new Error('The lens.com organisation was not found.');
  if (flag !== '--dry-run') await new TenantSecretVaultService().upsertSecret(org.id, entry.defaultSecretReference, value);
  console.log(`${flag === '--dry-run' ? 'Would store' : 'Stored'} ${entry.defaultSecretReference} in the vault.`);
}

main()
  .catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
