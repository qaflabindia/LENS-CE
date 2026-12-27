import prisma from '../lib/prisma.js';

async function main() {
    console.log('🏗️ Seeding IN_PROGRESS task for chaos testing...');
    const task = await prisma.task.create({
        data: {
            id: `TASK-CHAOS-${Date.now()}`,
            orgId: 'org-123',
            title: 'Sensitive Payroll Process',
            status: 'IN_PROGRESS',
            priority: 'HIGH',
            type: 'PROCESS'
        }
    });
    console.log(`✅ Seeded Task: ${task.id}`);
}

main();
