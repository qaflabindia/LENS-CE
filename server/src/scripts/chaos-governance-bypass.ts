import prisma from '../lib/prisma.js';

async function main() {
    console.log('🕵️ Running Chaos Governance Simulation: Ledger Bypass Test...');

    // 1. Pick any task and force to IN_PROGRESS
    let task = await prisma.task.findFirst();
    if (!task) {
        console.log('⚠️ No tasks found. Simulation aborted.');
        return;
    }

    await prisma.task.update({
        where: { id: task.id },
        data: { status: 'IN_PROGRESS' }
    });

    console.log(`🎯 Target Task: ${task.id} (${task.title})`);

    // 2. ATTEMPT BYPASS: Update the database DIRECTLY without anchoring to Fabric
    console.log('🚫 Attempting UNAUTHORIZED state transition in PostgreSQL (Bypassing GASTI)...');
    
    await prisma.task.update({
        where: { id: task.id },
        data: { status: 'COMPLETED' } // Jumping from IN_PROGRESS to COMPLETED without Reviewer!
    });

    console.log('📝 Local DB Updated. Now waiting for GASTI Watchdog to detect divergence...');

    // 3. Verification Loop
    let detected = false;
    for (let i = 0; i < 5; i++) {
        await new Promise(r => setTimeout(r, 1000));
        
        const auditLog = await prisma.auditLog.findFirst({
            where: { entityId: task.id, action: 'GOVERNANCE_INTERVENTION' }
        });

        if (auditLog) {
            console.log('\n✅ WATCHDOG INTERVENTION DETECTED!');
            console.log(`🛡️ Action: ${auditLog.action}`);
            console.log(`📄 Reason: ${auditLog.details}`);
            detected = true;
            break;
        }
        console.log('...watching ledger stream...');
    }

    if (!detected) {
        console.log('\n❌ SYSTEM VULNERABLE: Watchdog failed to detect local state divergence.');
    }
}

main();
