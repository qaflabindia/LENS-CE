import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AgenticLedgerService } from '../ledger/agentic-ledger.service';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();

async function bootstrap() {
    console.log('🚀 Bootstrapping Phase 1 Pilot: Payroll Workflow...');

    // 1. Ensure Orgs and Users exist
    const org = await prisma.organization.findFirst();
    if (!org) throw new Error('No organization found. Please run initial setup.');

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
            orgId: org.id,
            title: 'Monthly Payroll Processing - May 2026',
            description: 'Automated institutional payroll computation and governance release.',
            status: 'PENDING',
            priority: 'HIGH',
            type: 'GOVERNED_WORKFLOW',
            metadata: {
                riskLevel: 'HIGH',
                policyId: policy.policy_id,
                policyVersion: policy.version
            }
        }
    });

    console.log(`✅ Created Task: ${task.title} [${taskId}]`);

    // 4. Create Delegation Contracts on DLT
    console.log('📜 Minting Delegation Contracts on Hyperledger Fabric...');
    
    const makerDelegationId = `DEL-MAKER-${taskId.slice(0, 8)}`;
    const checkerDelegationId = `DEL-CHECKER-${taskId.slice(0, 8)}`;

    // Record Maker Delegation
    await AgenticLedgerService.recordStateTransition({
        id: randomUUID(),
        orgId: org.id,
        taskId: taskId,
        sessionHex: '0xGENESIS',
        delegationId: makerDelegationId,
        previousState: 'NONE',
        newState: 'DELEGATED',
        eventType: 'AUTHORITY_DELEGATION',
        parentHash: 'GENESIS',
        makerAgent: 'SYSTEM_REGISTRAR',
        checkerAgent: '',
        authorityScope: policy.authorities.MAKER.scopes,
        riskLevel: 'HIGH',
        policyVersion: policy.version,
        policyHash: 'POLICY_GENESIS',
        datasetHash: 'EMPTY',
        modelVersion: 'LENS_CORE_V1',
        confidenceScore: 1.0,
        actor: 'HUMAN_PROXY',
        signatures: [admin.did || 'ADMIN_DID']
    });

    console.log(`🔗 Maker Delegation Anchored: ${makerDelegationId}`);

    // Record Checker Delegation
    await AgenticLedgerService.recordStateTransition({
        id: randomUUID(),
        orgId: org.id,
        taskId: taskId,
        sessionHex: '0xGENESIS',
        delegationId: checkerDelegationId,
        previousState: 'NONE',
        newState: 'DELEGATED',
        eventType: 'AUTHORITY_DELEGATION',
        parentHash: 'GENESIS',
        makerAgent: 'SYSTEM_REGISTRAR',
        checkerAgent: '',
        authorityScope: policy.authorities.CHECKER.scopes,
        riskLevel: 'HIGH',
        policyVersion: policy.version,
        policyHash: 'POLICY_GENESIS',
        datasetHash: 'EMPTY',
        modelVersion: 'LENS_CORE_V1',
        confidenceScore: 1.0,
        actor: 'HUMAN_PROXY',
        signatures: [admin.did || 'ADMIN_DID']
    });

    console.log(`🔗 Checker Delegation Anchored: ${checkerDelegationId}`);

    // 5. Create Task Execution Delegations in DB
    await prisma.taskExecutionDelegation.createMany({
        data: [
            {
                id: makerDelegationId,
                taskId,
                targetAgentRole: 'DOER',
                candidateKind: 'AI_AGENT',
                status: 'ACTIVATED'
            },
            {
                id: checkerDelegationId,
                taskId,
                targetAgentRole: 'REVIEWER',
                candidateKind: 'AI_AGENT',
                status: 'ACTIVATED'
            }
        ]
    });

    console.log('🎯 Pilot Bootstrapped Successfully.');
    process.exit(0);
}

bootstrap().catch(err => {
    console.error('❌ Bootstrap Failed:', err);
    process.exit(1);
});
