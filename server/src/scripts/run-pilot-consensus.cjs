const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('node:crypto');
const { connectFabricGateway } = require('./fabric-gateway-client.cjs');

const prisma = new PrismaClient();

async function main() {
    console.log('⚖️ Starting Multi-Agent Consensus Run...');
    let fabricConnection;

    try {
        // 1. Find the Pilot Task
        const task = await prisma.task.findFirst({
            where: { title: { contains: 'Payroll' } },
            orderBy: { createdAt: 'desc' }
        });

        if (!task) throw new Error('Payroll task not found.');
        
        // 2. Prepare Connection
        fabricConnection = connectFabricGateway();
        const { contract } = fabricConnection;

        const releaseId = `REL-${task.id.slice(0, 8)}`;
        const sessionHex = `0x${randomUUID().replace(/-/g, '')}`;

        // 3. First Signatory: Human Proxy (Checker 1)
        console.log('✍️ Signatory 1 (Human Proxy): Validating institutional alignment...');
        await contract.submitTransaction(
            'RecordStateTransition',
            releaseId,
            task.orgId,
            task.id,
            sessionHex,
            'DEL-CHECKER-1',
            'CHECKED',
            'RELEASED',
            'INSTITUTIONAL_RELEASE',
            'PREV_HASH_123',
            'MAKER_AGENT_V1',
            'CHECKER_HUMAN_PROXY',
            JSON.stringify(['release_execution']),
            'ELEVATED',
            '1.0.0',
            'POLICY_H_ABC123',
            'DATASET_H_XYZ789',
            'LENS_GOV_BOT',
            '1.0',
            'AI_AGENT',
            JSON.stringify(['SIG_HUMAN_PROXY_0xAAA111'])
        );
        console.log('✅ Signature 1 recorded on DLT.');

        // 4. Second Signatory: Compliance Bot (Checker 2)
        console.log('✍️ Signatory 2 (Compliance Bot): Validating regulatory bounds...');
        await contract.submitTransaction(
            'RecordStateTransition',
            releaseId, // SAME ID -> Signature Stacking
            task.orgId,
            task.id,
            sessionHex,
            'DEL-CHECKER-2',
            'CHECKED',
            'RELEASED',
            'INSTITUTIONAL_RELEASE',
            'PREV_HASH_123',
            'MAKER_AGENT_V1',
            'CHECKER_COMPLIANCE_BOT',
            JSON.stringify(['release_execution']),
            'ELEVATED',
            '1.0.0',
            'POLICY_H_ABC123',
            'DATASET_H_XYZ789',
            'LENS_COMPLIANCE_V2',
            '1.0',
            'AI_AGENT',
            JSON.stringify(['SIG_COMPLIANCE_BOT_0xBBB222'])
        );
        console.log('✅ Signature 2 recorded on DLT. Quorum Reached.');

        // 5. Final State Check
        const result = await contract.evaluateTransaction('QueryStateTransition', releaseId);
        const receipt = JSON.parse(Buffer.from(result).toString());
        console.log('📊 Final DLT Record Signatures:', receipt.signatures);
    } catch (err) {
        console.error('❌ Consensus Run Failed:', err);
    } finally {
        fabricConnection?.close();
        await prisma.$disconnect();
    }
}

main();
