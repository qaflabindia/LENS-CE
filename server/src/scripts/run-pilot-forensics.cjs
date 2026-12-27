const { PrismaClient } = require('@prisma/client');
const { AgenticLedgerService } = require('../ledger/agentic-ledger.service.ts');
const { ForensicReportService } = require('../services/forensic-report.service.ts');
const fs = require('fs');
const path = require('path');

const prisma = new PrismaClient();

async function main() {
    console.log('📜 Generating Institutional Audit Certificate...');

    try {
        // 1. Find the Pilot Task
        const task = await prisma.task.findFirst({
            where: { title: { contains: 'Payroll' } },
            orderBy: { createdAt: 'desc' }
        });

        if (!task) throw new Error('Payroll task not found.');

        console.log(`🔍 Found Task: ${task.title} (${task.id})`);

        // 2. Generate the Certificate
        // Note: Using the service directly for simulation
        const certificate = await ForensicReportService.generateTaskCertificate(task.orgId, task.id);

        console.log('\n--- 🏛️ INSTITUTIONAL AUDIT CERTIFICATE ---');
        console.log(JSON.stringify(certificate, null, 2));
        console.log('--- END OF CERTIFICATE ---\n');

        const exportPath = path.join(__dirname, `../../audit_certificate_${task.id.slice(0, 8)}.json`);
        fs.writeFileSync(exportPath, JSON.stringify(certificate, null, 2));
        
        console.log(`✅ Certificate Exported to: ${exportPath}`);
        console.log(`🔐 Integrity Hash: ${certificate.integrityHash}`);

    } catch (err) {
        console.error('❌ Forensic Export Failed:', err);
    } finally {
        await prisma.$disconnect();
    }
}

// Check if we need to compile first (not needed in this environment if dist exists)
main();
