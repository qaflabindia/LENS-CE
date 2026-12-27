import { Queue, Worker, type Job } from 'bullmq';
import prisma from '../lib/prisma.js';
import { NotificationService } from '../services/notification.service.js';
import { GRC_ANCHOR_QUEUE } from './constants.js';
import { markGrcAnchorFailed, processGrcAnchorJob, setGrcAnchorState, type GrcAnchorJobData, type GrcAnchorTarget } from './grc-anchor.jobs.js';
import { closeRiskRedis, getRiskRedis } from './redis.js';

let queue:  Queue<GrcAnchorJobData> | null = null;
let worker: Worker<GrcAnchorJobData, string> | null = null;

export const GRC_ANCHOR_ATTEMPTS = 5;

// Integration tests share Redis with a locally running API, whose worker would
// otherwise take their jobs. 'bull' is BullMQ's own default prefix.
const QUEUE_PREFIX = process.env.GRC_ANCHOR_QUEUE_PREFIX || 'bull';

const getQueue = (): Queue<GrcAnchorJobData> => {
    if (!queue) {
        queue = new Queue<GrcAnchorJobData>(GRC_ANCHOR_QUEUE, { connection: getRiskRedis(), prefix: QUEUE_PREFIX });
    }
    return queue;
};

export async function enqueueGrcAnchorJob(data: GrcAnchorJobData): Promise<void> {
    await getQueue().add('anchor-receipt', data, {
        // jobId dedupes re-submissions of the same receipt across pods.
        // BullMQ rejects ':' in custom job IDs (it's the internal Redis key
        // delimiter), so this can't use the grc:<entity>:<id> convention —
        // receipt.id is already a UUID, globally unique on its own.
        jobId:    `grc-anchor-${data.receipt.id}`,
        attempts: GRC_ANCHOR_ATTEMPTS,
        backoff:  { type: 'exponential', delay: 5_000 },
    });
}

export function startGrcAnchorWorker(): Worker<GrcAnchorJobData, string> {
    if (worker) return worker;
    worker = new Worker<GrcAnchorJobData, string>(
        GRC_ANCHOR_QUEUE,
        async (job: Job<GrcAnchorJobData>) => processGrcAnchorJob(job.data),
        { connection: getRiskRedis(), prefix: QUEUE_PREFIX, concurrency: 2 },
    );
    worker.on('failed', async (job, err) => {
        if (!job) return;
        const attempts = job.opts.attempts ?? 1;
        console.error(`[GrcAnchor] Job ${job.id} attempt ${job.attemptsMade}/${attempts} failed: ${err.message}`);
        if (job.attemptsMade >= attempts) {
            await markGrcAnchorFailed(job.data).catch((markErr) =>
                console.error(`[GrcAnchor] Failed to mark anchor FAILED for job ${job.id}:`, markErr),
            );
            await alertAnchorExhausted(job.data).catch((alertErr) =>
                console.error(`[GrcAnchor] Failed to alert admins for job ${job.id}:`, alertErr),
            );
        }
    });
    return worker;
}

// A governance-terminal receipt that cannot land is never allowed to stay
// silent (adaptation plan §5d): every Hub Admin gets a durable inbox alert.
async function alertAnchorExhausted(data: GrcAnchorJobData): Promise<void> {
    const admins = await prisma.user.findMany({
        where:  { orgId: data.receipt.orgId, role: 'ADMIN', isActive: true },
        select: { id: true },
    });
    const message = `[GRC_ANCHOR_FAILED] Ledger anchor for ${data.receipt.eventType} receipt ${data.receipt.id} exhausted its retry budget — the record is marked FAILED and needs investigation.`;
    for (const admin of admins) {
        await NotificationService.notify(admin.id, data.receipt.orgId, null, 'REVIEW_REQUESTED', message);
    }
}

/** Test/inspection seam onto the underlying BullMQ queue — the anchor state
 *  machine has no durable record of a receipt's jobId, so a retry has to find
 *  the failed job itself (queue depth here is small: only RISK_ACCEPTED and
 *  FINDING_CLOSED ever anchor, so a linear scan of the failed set is fine). */
export function getGrcAnchorQueue(): Queue<GrcAnchorJobData> {
    return getQueue();
}

async function findFailedGrcAnchorJob(target: GrcAnchorTarget): Promise<Job<GrcAnchorJobData> | null> {
    const failed = await getQueue().getJobs(['failed']);
    return failed.find((job) => job.data.target?.model === target.model && job.data.target?.id === target.id) ?? null;
}

/**
 * Manual re-anchor (P2 — "anchor retry action"): moves a retry-exhausted job
 * back onto the queue with a fresh attempt budget. The job data — including
 * the originally-built receipt — is exactly what was queued at attest time,
 * so this replays the same transition rather than recomputing a new one.
 * Returns false when there is no matching failed job left to retry (already
 * retried by someone else, or the queue was cleared).
 */
export async function retryGrcAnchorJob(target: GrcAnchorTarget): Promise<boolean> {
    const job = await findFailedGrcAnchorJob(target);
    if (!job) return false;
    await setGrcAnchorState(prisma, target, 'PENDING');
    await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true });
    return true;
}

export async function stopGrcAnchorWorker(): Promise<void> {
    await worker?.close();
    worker = null;
    await queue?.close();
    queue = null;
    closeRiskRedis();
}
