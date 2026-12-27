import type { Profile, CheckResult } from '../types.js';

// BullMQ Redis key patterns (bull: prefix, BullMQ v5 uses bull: by default)
const QUEUES = ['agent-tasks', 'agent-recovery'];

const redisCmd = (cmd: string) => `redis-cli ${cmd}`;

interface QueueStats {
    name:      string;
    waiting:   number;
    active:    number;
    delayed:   number;
    failed:    number;
    completed: number;
}

async function queueStats(profile: Profile, name: string): Promise<QueueStats> {
    const [waiting, active, delayed, failed, completed] = await Promise.all([
        profile.dockerExec('lens_redis', redisCmd(`llen bull:${name}:wait`)).then(n => parseInt(n, 10) || 0),
        profile.dockerExec('lens_redis', redisCmd(`llen bull:${name}:active`)).then(n => parseInt(n, 10) || 0),
        profile.dockerExec('lens_redis', redisCmd(`zcard bull:${name}:delayed`)).then(n => parseInt(n, 10) || 0),
        profile.dockerExec('lens_redis', redisCmd(`zcard bull:${name}:failed`)).then(n => parseInt(n, 10) || 0),
        profile.dockerExec('lens_redis', redisCmd(`zcard bull:${name}:completed`)).then(n => parseInt(n, 10) || 0),
    ]);
    return { name, waiting, active, delayed, failed, completed };
}

export async function checkBullMQ(profile: Profile): Promise<CheckResult[]> {
    const results: CheckResult[] = [];

    for (const qName of QUEUES) {
        try {
            const stats = await queueStats(profile, qName);
            const details = [
                `waiting: ${stats.waiting}`,
                `active: ${stats.active}`,
                `delayed: ${stats.delayed}`,
                `failed: ${stats.failed}`,
                `completed: ${stats.completed}`,
            ];

            let severity: CheckResult['severity'] = 'ok';
            let summary = `[${qName}] healthy`;

            if (stats.failed > 0) {
                severity = stats.failed > 20 ? 'critical' : 'warn';
                summary  = `[${qName}] ${stats.failed} failed jobs`;
            } else if (stats.waiting > 100) {
                severity = 'warn';
                summary  = `[${qName}] ${stats.waiting} jobs waiting`;
            }

            results.push({ service: 'BULLMQ', severity, summary, details });
        } catch {
            results.push({ service: 'BULLMQ', severity: 'unknown', summary: `[${qName}] could not read queue state` });
        }
    }

    return results;
}

export async function bullmqFailedCount(profile: Profile): Promise<number> {
    let total = 0;
    for (const q of QUEUES) {
        try {
            const n = await profile.dockerExec('lens_redis', redisCmd(`zcard bull:${q}:failed`));
            total += parseInt(n, 10) || 0;
        } catch { /* skip */ }
    }
    return total;
}

export async function retryFailedJobs(profile: Profile): Promise<{ queue: string; retried: number }[]> {
    const out: { queue: string; retried: number }[] = [];

    for (const q of QUEUES) {
        try {
            // Move all failed jobs back to waiting via LPUSH (simplified BullMQ retry)
            // BullMQ stores failed job IDs in a sorted set; we re-enqueue them via
            // a short Node script run inside the container where bullmq is installed.
            const script = [
                `const { Queue } = require('/app/node_modules/bullmq');`,
                `const r = require('/app/node_modules/ioredis');`,
                `(async () => {`,
                `  const conn = new r(process.env.REDIS_URL || 'redis://redis:6379', { maxRetriesPerRequest: null });`,
                `  const q = new Queue(${JSON.stringify(q)}, { connection: conn });`,
                `  const failed = await q.getFailed(0, 999);`,
                `  await Promise.all(failed.map(j => j.retry()));`,
                `  console.log(failed.length);`,
                `  await conn.quit();`,
                `})();`,
            ].join(' ');

            const raw = await profile.dockerExec('lens_api', `node -e "${script.replace(/"/g, '\\"')}"`);
            out.push({ queue: q, retried: parseInt(raw.trim(), 10) || 0 });
        } catch {
            out.push({ queue: q, retried: 0 });
        }
    }
    return out;
}
