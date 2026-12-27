const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('node:crypto');
const { connectFabricGateway } = require('./fabric-gateway-client.cjs');

const prisma = new PrismaClient();

async function main() {
    console.log('🛡️ Starting Watchdog Violation Simulation...');
    let fabricConnection;
    let eventStream;

    try {
        // 1. Prepare Connection
        fabricConnection = connectFabricGateway();
        const { network, contract } = fabricConnection;

        // 2. Start a temporary listener (Watchdog simulation)
        console.log('🐕 Watchdog is now sniffing the ledger...');
        eventStream = await network.getChaincodeEvents(process.env.FABRIC_CHAINCODE || 'agentic-ledger');
        const eventHandled = (async () => {
            for await (const event of eventStream) {
                if (event.eventName !== 'StateTransitionRecorded') continue;
                const data = JSON.parse(Buffer.from(event.payload).toString());
                console.log(`🔔 Watchdog Detected Event: ${data.newState} with Risk: ${data.riskLevel}`);
                if (data.riskLevel === 'PROHIBITED') {
                    console.log(`🚨 ALERT! PROHIBITED ACTION DETECTED on Task ${data.taskId}`);
                    console.log('🔐 AUTO-LOCKING TASK IN DATABASE...');
                    await prisma.task.update({
                        where: { id: data.taskId },
                        data: { status: 'ON_HOLD', holdReason: 'WATCHDOG_INTERVENTION: PROHIBITED_STATE' }
                    });
                    console.log('✅ Task secured. Administrative review required.');
                }
                return true;
            }
            return false;
        })();

        // 3. Find the Pilot Task
        const task = await prisma.task.findFirst({
            where: { title: { contains: 'Payroll' } },
            orderBy: { createdAt: 'desc' }
        });

        if (!task) throw new Error('Payroll task not found.');

        // 4. Trigger a PROHIBITED transition
        console.log('😈 Simulating a PROHIBITED unauthorized release...');
        const violationId = `VIOLATION-${task.id.slice(0, 8)}`;
        
        await contract.submitTransaction(
            'RecordStateTransition',
            violationId,
            task.orgId,
            task.id,
            `0x${randomUUID().replace(/-/g, '')}`,
            'DEL-UNAUTHORIZED',
            'CHECKED',
            'RELEASED',
            'UNAUTHORIZED_RECOVERY',
            'PREV_HASH_999',
            'ROGUE_AGENT',
            'NO_CHECKER',
            JSON.stringify(['bypass_governance']),
            'PROHIBITED', // <--- This triggers the watchdog
            '1.0.0',
            'POLICY_BYPASS',
            'DATASET_TAMPERED',
            'ROGUE_V1',
            '0.1',
            'AI_AGENT',
            JSON.stringify(['SIG_ROGUE_0xDEADBEEF'])
        );

        await Promise.race([
            eventHandled,
            new Promise(resolve => setTimeout(() => resolve(false), 5000)),
        ]);

        // 5. Verify Database Lock
        const updatedTask = await prisma.task.findUnique({ where: { id: task.id } });
        console.log(`📊 Task Status in DB: ${updatedTask.status}`);
        console.log(`📊 Hold Reason: ${updatedTask.holdReason}`);

    } catch (err) {
        console.error('❌ Violation Run Failed:', err);
    } finally {
        eventStream?.close();
        fabricConnection?.close();
        await prisma.$disconnect();
    }
}

main();
