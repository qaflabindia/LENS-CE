/**
 * Seed the first Lixedin super admin.
 * Run once: cd lixedin/server && npx tsx scripts/seed-admin.ts
 */
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const email    = process.env.ADMIN_EMAIL    ?? 'admin@lixedin.com';
  const password = process.env.ADMIN_PASSWORD || randomBytes(18).toString('base64url');
  const name     = process.env.ADMIN_NAME     ?? 'Lixedin Admin';

  const count = await prisma.adminUser.count();
  if (count > 0) {
    console.info('Admin already exists — skipping seed');
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await prisma.adminUser.create({
    data: { email, passwordHash, name, role: 'SUPER_ADMIN' },
  });

  console.info(`✓ Admin created: ${admin.email} (${admin.id})`);
  if (!process.env.ADMIN_PASSWORD) {
    console.info(`  Password: ${password}`);
    console.info('  Save it now. It is generated once and is not shown again.');
  }
  console.info('  Set ADMIN_EMAIL / ADMIN_PASSWORD env vars to customise.');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
