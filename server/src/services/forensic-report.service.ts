import prisma from '../lib/prisma.js';
import { AgenticLedgerService } from '../ledger/agentic-ledger.service.js';
import { AppError } from '../lib/app-error.js';
import { createHash } from 'node:crypto';

export class ForensicReportService {
    /**
     * Generates a cryptographically anchored Institutional Audit Certificate for a task.
     */
    static async generateTaskCertificate(orgId: string, taskId: string) {
        // 1. Fetch Task and Metadata
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId },
            include: {
                institutionalSettlement: true,
                organization: { select: { name: true, domain: true } }
            }
        });

        if (!task) {
            throw new AppError('Task not found for certification', 404);
        }

        // 2. Fetch Deep DLT History
        const ledgerHistory = await AgenticLedgerService.getTaskHistory(taskId);

        // 3. Construct the Forensic Audit Bundle
        const certificate = {
            certificateId: `CERT-${taskId.slice(0, 8)}-${Date.now()}`,
            issuedAt: new Date().toISOString(),
            issuer: 'LENS GASTI GOVERNANCE SUBSTRATE',
            subject: {
                taskId: task.id,
                title: task.title,
                organization: task.organization.name,
                domain: task.organization.domain
            },
            lifecycle: ledgerHistory.map((entry: any) => ({
                transition: `${entry.previousState} -> ${entry.newState}`,
                anchoredAt: entry.timestamp,
                txId: entry.id,
                signatures: entry.signatures,
                riskLevel: entry.riskLevel,
                policyVersion: entry.policyVersion
            })),
            settlement: task.institutionalSettlement ? {
                artifactHash: task.institutionalSettlement.artifactHash,
                artifactType: task.institutionalSettlement.artifactType,
                settlementTxId: task.institutionalSettlement.dltAnchorTxId,
                verifiedSignatures: task.institutionalSettlement.signatures
            } : null,
            verification: {
                governanceModel: 'MAKER_CHECKER_GASTI',
                merkleLinking: 'ENABLED',
                trustRoot: 'HYPERLEDGER_FABRIC_V2.5'
            }
        };

        // 4. Generate Certificate Hash (Self-Contained Integrity)
        const certificateHash = createHash('sha256').update(JSON.stringify(certificate)).digest('hex');

        return {
            ...certificate,
            integrityHash: certificateHash
        };
    }
}
