import type { Profile, EtaAlert, StateReading } from '../types.js';
import { appendReading, projectEta } from '../state/store.js';
import { redisUsedMb } from './redis.js';
import { kafkaTotalLag, kafkaDirMb } from './kafka.js';
import { bullmqFailedCount } from './bullmq.js';
import { agentEventRowCount, postgresConnectionCount } from './postgres.js';
import { dltQueueDepth } from './dlt.js';

// Capacity / alert thresholds
const DISK_WARN_PCT    = 0.80;
const REDIS_WARN_PCT   = 0.80;
const KAFKA_LAG_CRIT   = 1000;
const AGENT_EVENT_WARN = 8_000_000;
const BULLMQ_WARN      = 20;
const DLT_QUEUE_WARN   = 500;
const PG_CONN_WARN_PCT = 0.80;
const PG_MAX_CONN      = 100;

export async function runEta(profile: Profile): Promise<EtaAlert[]> {
    const reading = await sampleReading(profile);
    const state   = appendReading(profile.env, reading);
    const alerts: EtaAlert[] = [];

    // ── Disk ──────────────────────────────────────────────────────────────────
    {
        const diskTotal = await diskTotalGb(profile);
        const projection = projectEta(state.readings, (r) => r.diskUsedGb, diskTotal * DISK_WARN_PCT);
        const pct = diskTotal > 0 ? Math.round((reading.diskUsedGb / diskTotal) * 100) : 0;
        const sev = pct > 90 ? 'critical' : pct > 75 ? 'warn' : 'ok';
        const eta = projection?.etaHours ?? null;
        alerts.push({
            name:      'DISK FULL',
            severity:  eta !== null && eta < 24 ? 'critical' : sev,
            stable:    !projection || (projection.ratePerHour < 0.05),
            etaHours:  eta ?? null,
            etaLabel:  formatEta(eta),
            current:   `${reading.diskUsedGb.toFixed(1)} GB`,
            capacity:  `${diskTotal.toFixed(1)} GB`,
            trend:     projection ? `+${(projection.ratePerHour * 1000).toFixed(0)} MB/hr` : 'stable',
            action:    'docker system prune  OR  expand disk  OR  reduce Kafka retention',
        });
    }

    // ── Redis memory ──────────────────────────────────────────────────────────
    {
        const maxMb = await redisMaxMb(profile);
        const projection = maxMb > 0
            ? projectEta(state.readings, (r) => r.redisMb, maxMb * REDIS_WARN_PCT)
            : null;
        const eta = projection?.etaHours ?? null;
        alerts.push({
            name:      'REDIS MEMORY LIMIT',
            severity:  maxMb > 0 && reading.redisMb / maxMb > 0.85 ? 'critical' : maxMb > 0 && reading.redisMb / maxMb > 0.70 ? 'warn' : 'ok',
            stable:    !projection || Math.abs(projection.ratePerHour) < 1,
            etaHours:  eta,
            etaLabel:  formatEta(eta),
            current:   `${reading.redisMb} MB`,
            capacity:  maxMb > 0 ? `${maxMb} MB limit` : 'no limit',
            trend:     projection ? `${projection.ratePerHour > 0 ? '+' : ''}${projection.ratePerHour.toFixed(1)} MB/hr` : 'stable',
            action:    'Increase maxmemory limit in docker-compose.yml deploy.resources',
        });
    }

    // ── Kafka consumer lag ────────────────────────────────────────────────────
    {
        const projection = projectEta(state.readings, (r) => r.kafkaLagTotal, KAFKA_LAG_CRIT);
        const eta = projection?.etaHours ?? null;
        alerts.push({
            name:      'KAFKA LAG → CRITICAL',
            severity:  reading.kafkaLagTotal > KAFKA_LAG_CRIT ? 'critical' : reading.kafkaLagTotal > 100 ? 'warn' : 'ok',
            stable:    reading.kafkaLagTotal === 0,
            etaHours:  eta,
            etaLabel:  formatEta(eta),
            current:   `lag: ${reading.kafkaLagTotal}`,
            capacity:  `threshold: ${KAFKA_LAG_CRIT}`,
            trend:     projection ? `${projection.ratePerHour > 0 ? '+' : ''}${projection.ratePerHour.toFixed(1)}/hr` : 'stable',
            action:    'Investigate consumer group; restart lens_api if consumer is stuck',
        });
    }

    // ── AgentEvent table bloat ────────────────────────────────────────────────
    {
        const projection = projectEta(state.readings, (r) => r.agentEventRows, AGENT_EVENT_WARN);
        const eta = projection?.etaHours ?? null;
        alerts.push({
            name:      'AGENTEVENT TABLE BLOAT',
            severity:  reading.agentEventRows > AGENT_EVENT_WARN ? 'critical' : reading.agentEventRows > AGENT_EVENT_WARN * 0.75 ? 'warn' : 'ok',
            stable:    !projection || projection.ratePerHour < 100,
            etaHours:  eta,
            etaLabel:  formatEta(eta),
            current:   `${(reading.agentEventRows / 1_000_000).toFixed(1)}M rows`,
            capacity:  `${(AGENT_EVENT_WARN / 1_000_000).toFixed(0)}M row threshold`,
            trend:     projection ? `+${Math.round(projection.ratePerHour * 24).toLocaleString()} rows/day` : 'stable',
            action:    'Schedule AgentEvent archival job — run lens-doctor --fix',
        });
    }

    // ── BullMQ failed jobs ────────────────────────────────────────────────────
    {
        const projection = projectEta(state.readings, (r) => r.bullmqFailed, BULLMQ_WARN);
        const eta = projection?.etaHours ?? null;
        alerts.push({
            name:      'BULLMQ FAILURE BACKLOG',
            severity:  reading.bullmqFailed > BULLMQ_WARN ? 'critical' : reading.bullmqFailed > 5 ? 'warn' : 'ok',
            stable:    reading.bullmqFailed === 0,
            etaHours:  eta,
            etaLabel:  formatEta(eta),
            current:   `${reading.bullmqFailed} failed jobs`,
            capacity:  `threshold: ${BULLMQ_WARN}`,
            trend:     projection ? `growing` : 'stable',
            action:    'Run --fix to retry failed jobs',
        });
    }

    // ── DLT anchoring queue ───────────────────────────────────────────────────
    {
        const projection = projectEta(state.readings, (r) => r.dltQueueDepth, DLT_QUEUE_WARN);
        const eta = projection?.etaHours ?? null;
        alerts.push({
            name:      'DLT ANCHORING QUEUE',
            severity:  reading.dltQueueDepth > DLT_QUEUE_WARN ? 'critical' : reading.dltQueueDepth > 50 ? 'warn' : 'ok',
            stable:    reading.dltQueueDepth === 0,
            etaHours:  eta,
            etaLabel:  formatEta(eta),
            current:   `${reading.dltQueueDepth} events pending`,
            capacity:  `threshold: ${DLT_QUEUE_WARN}`,
            trend:     projection ? `+${projection.ratePerHour.toFixed(1)}/hr` : 'stable',
            action:    'Check DLT peer connectivity; run --fix to flush queue',
        });
    }

    // ── Postgres connections ──────────────────────────────────────────────────
    {
        const projection = projectEta(state.readings, (r) => r.pgConnections, PG_MAX_CONN * PG_CONN_WARN_PCT);
        const eta = projection?.etaHours ?? null;
        alerts.push({
            name:      'POSTGRES CONNECTIONS',
            severity:  reading.pgConnections > PG_MAX_CONN * 0.85 ? 'critical' : reading.pgConnections > PG_MAX_CONN * 0.65 ? 'warn' : 'ok',
            stable:    true,
            etaHours:  eta,
            etaLabel:  formatEta(eta),
            current:   `${reading.pgConnections} / ${PG_MAX_CONN}`,
            capacity:  `max_connections: ${PG_MAX_CONN}`,
            trend:     projection ? `growing` : 'stable',
            action:    'Tune connection pooler or increase max_connections',
        });
    }

    return alerts;
}

async function sampleReading(profile: Profile): Promise<StateReading> {
    const [redisMb, kafkaLag, kafkaMb, agentRows, bullFailed, dltQueue, pgConn, diskGb] = await Promise.all([
        redisUsedMb(profile),
        kafkaTotalLag(profile),
        kafkaDirMb(profile),
        agentEventRowCount(profile),
        bullmqFailedCount(profile),
        dltQueueDepth(profile),
        postgresConnectionCount(profile),
        currentDiskUsedGb(profile),
    ]);
    return {
        ts:              new Date().toISOString(),
        diskUsedGb:      diskGb,
        redisMb,
        kafkaLagTotal:   kafkaLag,
        agentEventRows:  agentRows,
        bullmqFailed:    bullFailed,
        dltQueueDepth:   dltQueue,
        pgConnections:   pgConn,
        kafkaDirMb:      kafkaMb,
    };
}

async function currentDiskUsedGb(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dfH();
        // Parse line: "Filesystem  Size  Used  Avail  Use%  Mounted"
        for (const line of raw.split('\n').slice(1)) {
            const parts = line.trim().split(/\s+/);
            if (parts[5] === '/' || parts[5] === '/data') {
                return parseHumanSize(parts[2]);
            }
        }
    } catch { /* skip */ }
    return 0;
}

async function diskTotalGb(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dfH();
        for (const line of raw.split('\n').slice(1)) {
            const parts = line.trim().split(/\s+/);
            if (parts[5] === '/' || parts[5] === '/data') {
                return parseHumanSize(parts[1]);
            }
        }
    } catch { /* skip */ }
    return 20;
}

async function redisMaxMb(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec('lens_redis', `redis-cli info memory`);
        const line = raw.split('\n').find((l) => l.startsWith('maxmemory:'));
        if (!line) return 0;
        const bytes = parseInt(line.split(':')[1], 10);
        return Math.round(bytes / (1024 * 1024));
    } catch {
        return 0;
    }
}

function parseHumanSize(s: string): number {
    if (!s) return 0;
    const n = parseFloat(s);
    if (s.endsWith('G')) return n;
    if (s.endsWith('M')) return n / 1024;
    if (s.endsWith('T')) return n * 1024;
    return n / (1024 ** 3);
}

function formatEta(hours: number | null): string {
    if (hours === null) return 'stable';
    if (hours < 1)  return `~${Math.round(hours * 60)}min`;
    if (hours < 24) return `~${hours.toFixed(1)}h`;
    const days = hours / 24;
    return `~${days.toFixed(0)}d`;
}
