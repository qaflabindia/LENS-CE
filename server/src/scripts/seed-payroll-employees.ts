/**
 * Seed: Monthly Payroll Processing — 10 employees @ lens.com
 *
 * Creates:
 *   - 1 project: "Monthly Payroll Processing"
 *   - 1 team:    "Payroll Processing Team"
 *   - 10 users with roles DOER (5), REVIEWER (2), ADMIN (2), CLIENT (1)
 *   - TeamMember rows linking every user to the payroll team
 *
 * Idempotent — uses upsert throughout. Safe to re-run.
 *
 * Usage:
 *   cd server && PAYROLL_SEED_PASSWORD=<password> npx tsx src/scripts/seed-payroll-employees.ts
 *   or: PAYROLL_SEED_PASSWORD=<password> npm run seed:payroll
 */

import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ── Fixed seed IDs (stable across re-runs) ──────────────────────────────────
const PAYROLL_PROJECT_ID = 'payroll-project-lens-2026';
const PAYROLL_TEAM_ID    = 'payroll-team-lens-2026';

// ── Employee roster ──────────────────────────────────────────────────────────
// Role distribution: 5 DOER · 2 REVIEWER · 2 ADMIN · 1 CLIENT
const EMPLOYEES = [
    // ── DOERs (Payroll Processors) ──────────────────────────────────────────
    { email: 'priya.sharma@lens.com',   firstName: 'Priya',   lastName: 'Sharma',   role: 'DOER'     as const, isReviewer: false },
    { email: 'arjun.mehta@lens.com',    firstName: 'Arjun',   lastName: 'Mehta',    role: 'DOER'     as const, isReviewer: false },
    { email: 'kavitha.nair@lens.com',   firstName: 'Kavitha', lastName: 'Nair',     role: 'DOER'     as const, isReviewer: false },
    { email: 'vikram.iyer@lens.com',    firstName: 'Vikram',  lastName: 'Iyer',     role: 'DOER'     as const, isReviewer: false },
    { email: 'ritu.verma@lens.com',     firstName: 'Ritu',    lastName: 'Verma',    role: 'DOER'     as const, isReviewer: false },

    // ── REVIEWERs (Payroll Approvers) ────────────────────────────────────────
    { email: 'deepak.pillai@lens.com',  firstName: 'Deepak',  lastName: 'Pillai',   role: 'REVIEWER' as const, isReviewer: true  },
    { email: 'sunita.rao@lens.com',     firstName: 'Sunita',  lastName: 'Rao',      role: 'REVIEWER' as const, isReviewer: true  },

    // ── ADMINs (Payroll Managers) ─────────────────────────────────────────────
    { email: 'manish.joshi@lens.com',   firstName: 'Manish',  lastName: 'Joshi',    role: 'ADMIN'    as const, isReviewer: false },
    { email: 'ananya.gupta@lens.com',   firstName: 'Ananya',  lastName: 'Gupta',    role: 'ADMIN'    as const, isReviewer: false },

    // ── CLIENT (Finance Director) ─────────────────────────────────────────────
    { email: 'sanjay.kapoor@lens.com',  firstName: 'Sanjay',  lastName: 'Kapoor',   role: 'CLIENT'   as const, isReviewer: false },
] as const;

const seedPassword = process.env.PAYROLL_SEED_PASSWORD;

async function main() {
    if (!seedPassword) {
        throw new Error('Set PAYROLL_SEED_PASSWORD to the password the new payroll users should get.');
    }
    console.log('🌱  Seeding payroll employees for lens.com...\n');

    // ── 1. Resolve org ───────────────────────────────────────────────────────
    const org = await prisma.organization.findUnique({ where: { domain: 'lens.com' } });
    if (!org) {
        console.error('❌  Organization lens.com not found. Run `npm run prisma:seed` first.');
        process.exit(1);
    }
    console.log(`✅  Org: ${org.name} (${org.id})`);

    // ── 2. Hash password once (all employees share the default seed password) ─
    const passwordHash = await bcrypt.hash(seedPassword, 10);

    // ── 3. Create project ────────────────────────────────────────────────────
    const project = await prisma.project.upsert({
        where: { id: PAYROLL_PROJECT_ID },
        update: { name: 'Monthly Payroll Processing' },
        create: {
            id:          PAYROLL_PROJECT_ID,
            orgId:       org.id,
            name:        'Monthly Payroll Processing',
            description: 'Project covering all monthly payroll computation, review, and disbursement tasks for lens.com employees.',
            isActive:    true,
        },
    });
    console.log(`✅  Project: ${project.name} (${project.id})`);

    // ── 4. Create team ───────────────────────────────────────────────────────
    const team = await prisma.team.upsert({
        where: { id: PAYROLL_TEAM_ID },
        update: { name: 'Payroll Processing Team' },
        create: {
            id:          PAYROLL_TEAM_ID,
            orgId:       org.id,
            projectId:   project.id,
            name:        'Payroll Processing Team',
            description: 'Cross-functional team responsible for monthly payroll processing, review, and approval.',
        },
    });
    console.log(`✅  Team: ${team.name} (${team.id})\n`);

    // ── 5. Upsert users and team memberships ─────────────────────────────────
    console.log('👤  Creating employees...\n');
    const created: string[] = [];

    for (const emp of EMPLOYEES) {
        // Create/update user
        const user = await prisma.user.upsert({
            where:  { email: emp.email },
            update: { firstName: emp.firstName, lastName: emp.lastName, role: emp.role, isActive: true },
            create: {
                orgId:        org.id,
                email:        emp.email,
                passwordHash,
                firstName:    emp.firstName,
                lastName:     emp.lastName,
                role:         emp.role,
                isActive:     true,
            },
        });

        // Add to payroll team (idempotent on the active tenure — partial unique).
        const activeMember = await prisma.teamMember.findFirst({
            where: { teamId: team.id, userId: user.id, leftAt: null },
            select: { id: true },
        });
        await (activeMember
            ? prisma.teamMember.update({
                where: { id: activeMember.id },
                data: { isReviewer: emp.isReviewer, allocationPct: 100 },
            })
            : prisma.teamMember.create({
                data: {
                    teamId:        team.id,
                    userId:        user.id,
                    allocationPct: 100,
                    isReviewer:    emp.isReviewer,
                },
            })
        );

        const roleTag = emp.role.padEnd(8);
        const reviewerTag = emp.isReviewer ? ' [reviewer]' : '';
        console.log(`  ${roleTag}  ${emp.firstName} ${emp.lastName} <${emp.email}>${reviewerTag}`);
        created.push(user.id);
    }

    // ── 6. Summary ───────────────────────────────────────────────────────────
    const counts = { DOER: 0, REVIEWER: 0, ADMIN: 0, CLIENT: 0 };
    for (const emp of EMPLOYEES) counts[emp.role]++;

    console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✅  Payroll seed complete
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Organization : ${org.name}
  Project      : ${project.name}
  Team         : ${team.name}
  Employees    : ${created.length} total
    DOER       : ${counts.DOER}  (Payroll Processors)
    REVIEWER   : ${counts.REVIEWER}  (Payroll Approvers)
    ADMIN      : ${counts.ADMIN}  (Payroll Managers)
    CLIENT     : ${counts.CLIENT}  (Finance Director)

  Password     : value of PAYROLL_SEED_PASSWORD (new users only)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
}

main()
    .catch((e) => {
        console.error('❌  Seed failed:', e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
