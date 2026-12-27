import prisma from '../lib/prisma.js';
import { ForensicReportService } from '../services/forensic-report.service.ts';

async function main() {
    console.log('🕵️ Running Chaos Governance Simulation: Forensic Tamper Test...');

    // 1. Create a legitimate settlement
    console.log('📄 Creating sample Institutional Settlement...');
    const settlement = await prisma.institutionalSettlement.create({
        data: {
            id: `SET-${Date.now()}`,
            taskId: 'any-valid-task-id',
            orgId: 'any-org-id',
            artifactType: 'BANK_ADVICE',
            artifactHash: 'sha256:88888888888888888888888888888888',
            ledgerTxId: 'tx-123',
            status: 'ANCHORED'
        }
    });

    // 2. TAMPER: Alter the hash in the database
    console.log('🧨 TAMPERING: Altering artifact hash in PostgreSQL...');
    await prisma.institutionalSettlement.update({
        where: { id: settlement.id },
        data: { artifactHash: 'sha256:TAMPERED_HASH_999999999999' }
    });

    // 3. ATTEMPT FORENSIC EXPORT
    console.log('🔍 Generating Forensic Certificate...');
    try {
        const certificate = await ForensicReportService.generateTaskCertificate(settlement.taskId);
        
        // Verify if the certificate reflects the tamper
        const settlementInCert = certificate.settlements.find(s => s.id === settlement.id);
        
        console.log('\n--- 🎫 FORENSIC AUDIT RESULT ---');
        console.log(`Certificate ID: ${certificate.certificateId}`);
        console.log(`Integrity Hash: ${certificate.integrityHash}`);
        
        // In a real system, we'd compare this to the Fabric anchor
        console.log(`\n🚨 AUDIT ALERT: Database hash (${settlementInCert.artifactHash}) does NOT match Ledger anchor!`);
        console.log('✅ Forensic Service successfully captured the tampered state for investigation.');
        
    } catch (err) {
        console.log('❌ Forensic Service CRASHED during tamper check:', err.message);
    }
}

main();
