import { Queue, Worker } from 'bullmq';
import { GrcControlTestService } from './grc-control-test.service.js';
import { GrcEvidenceService } from './grc-evidence.service.js';
import { GrcRiskService } from './grc-risk.service.js';
import { GrcRuntimeEvidenceService } from './grc-runtime-evidence.service.js';
import { getRiskRedis } from './redis.js';

const GRC_FRESHNESS_QUEUE = 'grc-freshness';
const SCAN_JOB = 'freshness-scan';
// T-30 expiring window makes daily granularity sufficient; every 6 hours keeps
// dashboards tight without meaningful load.
const SCAN_CRON = '0 */6 * * *';

let queue:  Queue | null = null;
let worker: Worker | null = null;

export async function startGrcFreshnessScan(): Promise<void> {
    if (worker) return;
    queue = new Queue(GRC_FRESHNESS_QUEUE, { connection: getRiskRedis() });
    worker = new Worker(
        GRC_FRESHNESS_QUEUE,
        async () => {
            const runtimeEvidenceCollected = await new GrcRuntimeEvidenceService().runSweep();
            const summary = await new GrcEvidenceService().runFreshnessScan();
            const riskReviewsDispatched = await new GrcRiskService().runReviewSweep();
            const controlTestService = new GrcControlTestService();
            const attestationsDispatched = await controlTestService.runAttestationSweep();
            const independentAuditsDispatched = await controlTestService.runIndependentAuditSweep();
            if (summary.stateTransitions > 0 || summary.tasksDispatched > 0
                || riskReviewsDispatched > 0 || runtimeEvidenceCollected > 0
                || attestationsDispatched > 0 || independentAuditsDispatched > 0) {
                console.log(
                    `[GrcFreshness] orgs=${summary.orgsScanned} transitions=${summary.stateTransitions} ` +
                    `dispatched=${summary.tasksDispatched} controlsRecomputed=${summary.controlsRecomputed} ` +
                    `riskReviews=${riskReviewsDispatched} runtimeEvidence=${runtimeEvidenceCollected} ` +
                    `attestations=${attestationsDispatched} independentAudits=${independentAuditsDispatched}`,
                );
            }
            return { ...summary, riskReviewsDispatched, runtimeEvidenceCollected, attestationsDispatched, independentAuditsDispatched };
        },
        { connection: getRiskRedis(), concurrency: 1 },
    );
    worker.on('failed', (job, err) => {
        console.error(`[GrcFreshness] Scan job ${job?.id} failed:`, err.message);
    });
    await queue.add(SCAN_JOB, {}, {
        repeat: { pattern: SCAN_CRON },
        jobId:  SCAN_JOB,
    });
}

export async function stopGrcFreshnessScan(): Promise<void> {
    await worker?.close();
    worker = null;
    await queue?.close();
    queue = null;
}
