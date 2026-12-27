import { MerkleTree } from 'merkletreejs';
import crypto from 'crypto';
import prisma from '../lib/prisma.js';

export class AuditAnchoringService {
    /**
     * Compute Merkle root for all unanchored audit logs in an organization
     */
    /**
     * `asOf` bounds the batch to logs timestamped at or before it (in addition to the
     * usual anchoredAt: null filter) — used to replay historical weekly batches over
     * backdated seed data without pulling in every unanchored log at once.
     */
    static async anchorDailyLogs(orgId: string, asOf?: Date) {
        const unanchoredLogs = await prisma.auditLog.findMany({
            where: {
                user: { orgId },
                anchoredAt: null,
                ...(asOf ? { timestamp: { lte: asOf } } : {}),
            },
            orderBy: { timestamp: 'asc' },
        });

        if (unanchoredLogs.length === 0) return null;

        const leaves = unanchoredLogs.map(log => {
            const data = JSON.stringify({
                id: log.id,
                action: log.action,
                entityType: log.entityType,
                entityId: log.entityId,
                newValue: log.newValue,
                timestamp: log.timestamp,
            });
            return crypto.createHash('sha256').update(data).digest();
        });

        const tree = new MerkleTree(leaves, (data: Buffer) => crypto.createHash('sha256').update(data).digest(), { sortPairs: true });
        const root = tree.getRoot().toString('hex');

        // Update logs with their leaves
        await Promise.all(unanchoredLogs.map((log, index) => {
            return prisma.auditLog.update({
                where: { id: log.id },
                data: {
                    merkleLeaf: leaves[index].toString('hex'),
                    anchoredAt: new Date(),
                },
            });
        }));

        // Create anchor record
        const anchor = await prisma.auditAnchor.create({
            data: {
                orgId,
                merkleRoot: root,
                startId: unanchoredLogs[0].id,
                endId: unanchoredLogs[unanchoredLogs.length - 1].id,
                txHash: crypto.createHash('sha256')
                    .update(orgId + root + unanchoredLogs[0].id + unanchoredLogs[unanchoredLogs.length - 1].id)
                    .digest('hex'),
            },
        });

        return anchor;
    }

    /**
     * Verify a log entry against an anchor
     */
    static async verifyLog(logId: string) {
        const log = await prisma.auditLog.findUnique({
            where: { id: logId },
            include: { user: { select: { orgId: true } } },
        });

        if (!log || !log.merkleLeaf || !log.anchoredAt) {
            throw new Error('Log not anchored or not found');
        }

        const orgId = log.user!.orgId;

        // Find the anchor that covers this log (first anchor created at or after log.anchoredAt)
        const anchor = await prisma.auditAnchor.findFirst({
            where: {
                orgId,
                anchoredAt: { gte: log.anchoredAt },
            },
            orderBy: { anchoredAt: 'asc' },
        });

        if (!anchor) {
            throw new Error('Anchor not found for log');
        }

        // Find the previous anchor to establish the lower time bound for the batch
        const prevAnchor = await prisma.auditAnchor.findFirst({
            where: {
                orgId,
                anchoredAt: { lt: anchor.anchoredAt },
            },
            orderBy: { anchoredAt: 'desc' },
        });

        const afterTime = prevAnchor ? prevAnchor.anchoredAt : new Date(0);

        // Fetch all logs in the batch window
        const batchLogs = await prisma.auditLog.findMany({
            where: {
                user: { orgId },
                anchoredAt: { gt: afterTime, lte: anchor.anchoredAt },
            },
            orderBy: { timestamp: 'asc' },
            select: { id: true, action: true, entityType: true, entityId: true, newValue: true, timestamp: true },
        });

        // Rebuild the Merkle tree with identical parameters as anchorDailyLogs
        const leaves = batchLogs.map(l => {
            const data = JSON.stringify({
                id: l.id,
                action: l.action,
                entityType: l.entityType,
                entityId: l.entityId,
                newValue: l.newValue,
                timestamp: l.timestamp,
            });
            return crypto.createHash('sha256').update(data).digest();
        });

        const tree = new MerkleTree(leaves, (data: Buffer) => crypto.createHash('sha256').update(data).digest(), { sortPairs: true });
        const computedRoot = tree.getRoot().toString('hex');

        if (computedRoot !== anchor.merkleRoot) {
            throw new Error('Merkle root mismatch — batch integrity check failed');
        }

        // Verify the specific leaf
        const leaf = Buffer.from(log.merkleLeaf, 'hex');
        const proof = tree.getProof(leaf);
        const root = anchor.merkleRoot;

        if (!tree.verify(proof, leaf, Buffer.from(root, 'hex'))) {
            throw new Error('Merkle proof verification failed for log');
        }

        return { verified: true, root: anchor.merkleRoot };
    }
}
