import type { Profile, FixItem } from '../types.js';
import { bullmqFailedCount, retryFailedJobs } from '../checks/bullmq.js';

export async function buildJobFixes(profile: Profile): Promise<FixItem[]> {
    const failedCount = await bullmqFailedCount(profile);
    if (failedCount === 0) return [];

    return [
        {
            id:          'retry-failed-bullmq-jobs',
            description: `Retry ${failedCount} failed BullMQ job(s) across all queues`,
            impact:      'Jobs are re-queued; if the underlying error persists they will fail again.',
            execute:     async () => {
                try {
                    const results = await retryFailedJobs(profile);
                    const total   = results.reduce((s, r) => s + r.retried, 0);
                    const detail  = results.map((r) => `[${r.queue}]: ${r.retried} retried`).join(', ');
                    return { fixed: total, message: `${total} job(s) re-queued — ${detail}` };
                } catch (e: any) {
                    return { fixed: 0, message: 'retry failed', error: e.message };
                }
            },
        },
    ];
}
