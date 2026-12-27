const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('node:crypto');
const fs = require('fs');
const path = require('path');

const prisma = new PrismaClient();

async function bootstrap() {
    console.log('🚀 Bootstrapping Phase 1 Pilot: Payroll Workflow...');

    try {
        // 1. Ensure Orgs, Projects, and Users exist
        const org = await prisma.organization.findFirst();
        if (!org) throw new Error('No organization found.');

        const project = await prisma.project.findFirst({ where: { orgId: org.id } });
        if (!project) throw new Error('No project found for organization.');

        const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
        if (!admin) throw new Error('No admin user found.');

        // 2. Load Payroll Policy
        const policyPath = path.resolve(__dirname, '../config/policies/payroll.policy.json');
        const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'));

        // 3. Create the Payroll Task
        const taskId = randomUUID();
        const task = await prisma.task.create({
            data: {
                id: taskId,
                title: 'Monthly Payroll Processing - May 2026',
                description: 'Automated institutional payroll computation and governance release.',
                status: 'PENDING',
                priority: 'HIGH',
                type: 'SLA',
                narration: JSON.stringify({
                    riskLevel: 'ELEVATED',
                    policyId: policy.policy_id,
                    policyVersion: policy.version
                }),
                organization: { connect: { id: org.id } },
                project: { connect: { id: project.id } }
            }
        });

        console.log(`✅ Created Task: ${task.title} [${taskId}]`);

        // 4. Create Delegation Contracts
        const makerDelegationId = `DEL-MAKER-${taskId.slice(0, 8)}`;
        const checkerDelegationId = `DEL-CHECKER-${taskId.slice(0, 8)}`;

        // 5. Create Task Execution Delegations in DB
        await prisma.taskExecutionDelegation.createMany({
            data: [
                {
                    id: makerDelegationId,
                    taskId,
                    orgId: org.id,
                    delegatedById: admin.id,
                    targetAgentRole: 'DOER',
                    candidateKind: 'AI_AGENT',
                    status: 'ACTIVE'
                },
                {
                    id: checkerDelegationId,
                    taskId,
                    orgId: org.id,
                    delegatedById: admin.id,
                    targetAgentRole: 'REVIEWER',
                    candidateKind: 'AI_AGENT',
                    status: 'ACTIVE'
                }
            ]
        });

        console.log('🎯 Pilot Bootstrapped Successfully.');
    } catch (err) {
        console.error('❌ Bootstrap Failed:', err);
    } finally {
        await prisma.$disconnect();
    }
}

bootstrap();
