const { PrismaClient } = require('@prisma/client');
const { randomUUID, createHash } = require('node:crypto');
const { connectFabricGateway } = require('./fabric-gateway-client.cjs');

const prisma = new PrismaClient();

async function main() {
    console.log('🏦 Starting Institutional Settlement Run...');
    let fabricConnection;

    try {
        // 1. Find the Pilot Task
        const task = await prisma.task.findFirst({
            where: { title: { contains: 'Payroll' } },
            orderBy: { createdAt: 'desc' }
        });

        if (!task) throw new Error('Payroll task not found.');
        
        // 2. Generate Bank Advice Artifact (Simulated)
        const bankAdvice = {
            institution: 'GLOBAL_RESERVE_BANK',
            instruction: 'PAYROLL_DISPATCH',
            taskId: task.id,
            totalAmount: 45200.00,
            currency: 'USD',
            recipients: 142,
            timestamp: new Date().toISOString()
        };
        const artifactContent = JSON.stringify(bankAdvice);
        const artifactHash = createHash('sha256').update(artifactContent).digest('hex');

        console.log(`📄 Generated Bank Advice. Hash: ${artifactHash}`);

        // 3. Prepare Connection to DLT
        fabricConnection = connectFabricGateway();
        const { contract } = fabricConnection;

        // 4. Record Settlement on DLT
        console.log('📜 Anchoring Settlement to Hyperledger Fabric...');
        const settlementId = `SETTLE-${task.id.slice(0, 8)}`;
        
        await contract.submitTransaction(
            'RecordSettlement',
            settlementId,
            task.id,
            artifactHash,
            'BANK_ADVICE',
            'MERKLE_ROOT_0x556677',
            JSON.stringify(['SETTLEMENT_BOT_SIG_0xCCDD'])
        );

        console.log(`✅ DLT Settlement Anchor Successful. ID: ${settlementId}`);

        // 5. Record in Database
        await prisma.institutionalSettlement.create({
            data: {
                id: settlementId,
                orgId: task.orgId,
                taskId: task.id,
                artifactHash,
                artifactType: 'BANK_ADVICE',
                dltAnchorTxId: settlementId,
                merkleRoot: 'MERKLE_ROOT_0x556677',
                signatures: ['SETTLEMENT_BOT_SIG_0xCCDD']
            }
        });

        console.log('🏆 Settlement Record Synchronized with Database.');

    } catch (err) {
        console.error('❌ Settlement Run Failed:', err);
    } finally {
        fabricConnection?.close();
        await prisma.$disconnect();
    }
}

main();
