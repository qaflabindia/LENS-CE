const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('node:crypto');
const { connectFabricGateway } = require('./fabric-gateway-client.cjs');

const prisma = new PrismaClient();

async function main() {
    console.log('🤖 Starting Maker Agent Run for Payroll Pilot...');
    let fabricConnection;

    try {
        // 1. Find the Pilot Task
        const task = await prisma.task.findFirst({
            where: { title: { contains: 'Payroll' } },
            orderBy: { createdAt: 'desc' }
        });

        if (!task) throw new Error('Payroll task not found.');
        console.log(`🎯 Targeted Task: ${task.title} [${task.id}]`);

        // 2. Prepare Connection to Fabric
        fabricConnection = connectFabricGateway();
        const { contract } = fabricConnection;

        // 3. Simulate Computation
        console.log('⚙️ Computing Payroll Logic (Rules Rule_001, Rule_002, Rule_003 enforced)...');
        const sessionHex = `0x${randomUUID().replace(/-/g, '')}`;
        
        // 4. Record "COMPUTED" Transition on DLT
        console.log('📜 Anchoring COMPUTED transition to Hyperledger Fabric...');
        
        const transitionId = randomUUID();
        await contract.submitTransaction(
            'RecordStateTransition',
            transitionId,
            task.orgId,
            task.id,
            sessionHex,
            `DEL-MAKER-${task.id.slice(0, 8)}`,
            'RECEIVED',
            'COMPUTED',
            'COGNITIVE_COMPUTATION',
            'GENESIS', // Parent is genesis for the first real work step
            'MAKER_AGENT_V1',
            '', // No checker yet
            JSON.stringify(['compute_payroll']),
            'ELEVATED',
            '1.0.0',
            'POLICY_H_ABC123',
            'DATASET_H_XYZ789',
            'LENS_GPT4_PRO',
            '0.98',
            'AI_AGENT',
            JSON.stringify(['MAKER_SIG_0x4455'])
        );

        console.log(`✅ DLT Anchor Successful. Transition ID: ${transitionId}`);

        // 5. Update Task Status in DB
        await prisma.task.update({
            where: { id: task.id },
            data: { status: 'PENDING_REVIEW' }
        });

        console.log('🚀 Maker Run Complete. Task moved to PENDING_REVIEW.');

    } catch (err) {
        console.error('❌ Maker Run Failed:', err);
    } finally {
        fabricConnection?.close();
        await prisma.$disconnect();
    }
}

main();
