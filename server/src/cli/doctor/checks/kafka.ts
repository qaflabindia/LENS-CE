import type { Profile, CheckResult } from '../types.js';

const KAFKA_BIN  = '/opt/kafka/bin';
const BOOTSTRAP  = '127.0.0.1:9092';
// Expected topics (from docker-compose env SUPERVISION_EVENTS_TOPIC)
const EXPECTED_TOPICS = ['lens.supervision.events'];
const CONSUMER_GROUP  = 'lens-supervision-metrics';

export async function checkKafka(profile: Profile): Promise<CheckResult[]> {
    const results: CheckResult[] = [];

    // ── Broker connectivity ───────────────────────────────────────────────────
    let topicList: string[] = [];
    try {
        const raw = await profile.dockerExec(
            'lens_kafka',
            `${KAFKA_BIN}/kafka-topics.sh --bootstrap-server ${BOOTSTRAP} --list`,
        );
        topicList = raw.trim().split('\n').filter(Boolean);
        results.push({ service: 'KAFKA', severity: 'ok', summary: `broker reachable · ${topicList.length} topics` });
    } catch {
        return [{ service: 'KAFKA', severity: 'critical', summary: 'broker unreachable', suggestion: 'docker compose up -d kafka' }];
    }

    // ── Expected topics ───────────────────────────────────────────────────────
    const missing = EXPECTED_TOPICS.filter((t) => !topicList.includes(t));
    if (missing.length) {
        results.push({
            service: 'KAFKA',
            severity: 'critical',
            summary: `${missing.length} expected topic(s) missing`,
            details: missing.map((t) => `missing: ${t}`),
            suggestion: 'Run: docker exec lens_api node dist/scripts/ensure-dlt-indexes.js',
        });
    } else {
        results.push({ service: 'KAFKA', severity: 'ok', summary: 'all expected topics present' });
    }

    // ── Consumer group lag ────────────────────────────────────────────────────
    try {
        const raw = await profile.dockerExec(
            'lens_kafka',
            `${KAFKA_BIN}/kafka-consumer-groups.sh --bootstrap-server ${BOOTSTRAP} --group ${CONSUMER_GROUP} --describe 2>/dev/null || echo "no-group"`,
        );

        if (raw.includes('no-group') || raw.includes('does not exist')) {
            results.push({ service: 'KAFKA', severity: 'ok', summary: 'consumer group not yet created (normal on fresh deploy)' });
        } else {
            const totalLag = parseTotalLag(raw);
            const sev = totalLag > 500 ? 'critical' : totalLag > 50 ? 'warn' : 'ok';
            results.push({ service: 'KAFKA', severity: sev, summary: `consumer group lag: ${totalLag}` });
        }
    } catch {
        results.push({ service: 'KAFKA', severity: 'unknown', summary: 'could not read consumer group lag' });
    }

    return results;
}

export async function kafkaTotalLag(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec(
            'lens_kafka',
            `${KAFKA_BIN}/kafka-consumer-groups.sh --bootstrap-server ${BOOTSTRAP} --group ${CONSUMER_GROUP} --describe 2>/dev/null || echo ""`,
        );
        return parseTotalLag(raw);
    } catch {
        return 0;
    }
}

export async function kafkaDirMb(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec('lens_kafka', `du -sm /var/lib/kafka/data 2>/dev/null || echo "0"`);
        return parseInt(raw.trim(), 10) || 0;
    } catch {
        return 0;
    }
}

function parseTotalLag(output: string): number {
    let total = 0;
    for (const line of output.split('\n')) {
        const parts = line.trim().split(/\s+/);
        // kafka-consumer-groups output: GROUP TOPIC PARTITION CURRENT-OFFSET LOG-END-OFFSET LAG ...
        if (parts.length >= 6 && parts[5] !== 'LAG') {
            const lag = parseInt(parts[5], 10);
            if (!isNaN(lag)) total += lag;
        }
    }
    return total;
}
