/**
 * compress-trajectory.ts
 *
 * Offline trajectory compressor for LENS agent sessions.
 *
 * Reads all events for a given session (or every session for a task),
 * builds a full structured trajectory, runs it through the configured
 * org context compressor, and writes the result to stdout or a file.
 *
 * Usage:
 *   npx tsx scripts/compress-trajectory.ts --sessionId <id>
 *   npx tsx scripts/compress-trajectory.ts --taskId <id>
 *   npx tsx scripts/compress-trajectory.ts --sessionId <id> --out trajectory.json
 *   npx tsx scripts/compress-trajectory.ts --sessionId <id> --format text
 *
 * Options:
 *   --sessionId   Target a single agent session by ID
 *   --taskId      Target all sessions belonging to a task
 *   --orgId       Override org lookup (required when using --taskId on a session
 *                 whose org cannot be inferred)
 *   --out         Write output to this file instead of stdout
 *   --format      Output format: "json" (default) | "text"
 *   --compress    Run LLM/LlamaIndex compression on the trajectory before output
 */

import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import 'dotenv/config';

// Bootstrap Prisma
import prisma from '../src/lib/prisma.js';
import { buildSessionDigest } from '../src/agents/memory/extraction.service.js';
import { getCompressor } from '../src/agents/context/compression.service.js';

// ── Parse CLI args ─────────────────────────────────────────────────────────────

const { values: args } = parseArgs({
    options: {
        sessionId: { type: 'string' },
        taskId:    { type: 'string' },
        orgId:     { type: 'string' },
        out:       { type: 'string' },
        format:    { type: 'string', default: 'json' },
        compress:  { type: 'boolean', default: false },
    },
    strict: true,
});

if (!args.sessionId && !args.taskId) {
    console.error('Error: --sessionId or --taskId is required');
    process.exit(1);
}

// ── Resolve sessions ───────────────────────────────────────────────────────────

async function resolveSessions(): Promise<{ sessionId: string; orgId: string; taskId: string }[]> {
    if (args.sessionId) {
        const session = await prisma.agentSession.findUnique({
            where: { id: args.sessionId },
            select: { id: true, taskId: true, task: { select: { orgId: true } } },
        });
        if (!session) {
            console.error(`Session ${args.sessionId} not found`);
            process.exit(1);
        }
        const orgId = args.orgId ?? session.task?.orgId;
        if (!orgId) {
            console.error('Could not resolve orgId — pass --orgId explicitly');
            process.exit(1);
        }
        return [{ sessionId: session.id, orgId, taskId: session.taskId }];
    }

    // taskId mode — all sessions for the task
    const sessions = await prisma.agentSession.findMany({
        where: { taskId: args.taskId! },
        select: { id: true, taskId: true, task: { select: { orgId: true } } },
        orderBy: { startedAt: 'asc' },
    });
    if (!sessions.length) {
        console.error(`No sessions found for task ${args.taskId}`);
        process.exit(1);
    }
    return sessions.map((s) => ({
        sessionId: s.id,
        orgId: args.orgId ?? s.task?.orgId ?? '',
        taskId: s.taskId,
    }));
}

// ── Build full trajectory ──────────────────────────────────────────────────────

interface TrajectoryEvent {
    eventType: string;
    timestamp: string;
    payload: unknown;
}

interface SessionTrajectory {
    sessionId: string;
    orgId: string;
    taskId: string;
    agentRole: string;
    status: string;
    startedAt: string | null;
    endedAt: string | null;
    events: TrajectoryEvent[];
    digest: string | null;
    compressedDigest?: string;
}

async function buildTrajectory(
    sessionId: string,
    orgId: string,
    taskId: string,
    withCompression: boolean,
): Promise<SessionTrajectory> {
    const session = await prisma.agentSession.findUnique({
        where: { id: sessionId },
        select: {
            id: true,
            agentRole: true,
            status: true,
            startedAt: true,
            endedAt: true,
            events: {
                orderBy: { timestamp: 'asc' },
                select: { eventType: true, timestamp: true, payload: true },
            },
        },
    });

    if (!session) throw new Error(`Session ${sessionId} not found`);

    const digest = await buildSessionDigest(sessionId);

    const trajectory: SessionTrajectory = {
        sessionId,
        orgId,
        taskId,
        agentRole: session.agentRole,
        status: session.status,
        startedAt: session.startedAt?.toISOString() ?? null,
        endedAt: session.endedAt?.toISOString() ?? null,
        events: session.events.map((e) => ({
            eventType: e.eventType,
            timestamp: e.timestamp.toISOString(),
            payload: e.payload,
        })),
        digest,
    };

    if (withCompression && digest) {
        try {
            const compressor = await getCompressor(orgId);
            if (compressor) {
                // Represent the digest as a minimal single-turn history for compression
                const pseudoHistory = [
                    { role: 'user' as const, content: [{ type: 'text' as const, text: `Compress this session trajectory:\n\n${digest}` }] },
                    { role: 'assistant' as const, content: [{ type: 'text' as const, text: digest }] },
                    { role: 'user' as const, content: [{ type: 'text' as const, text: 'Summarise above.' }] },
                    { role: 'assistant' as const, content: [{ type: 'text' as const, text: digest }] },
                    { role: 'user' as const, content: [{ type: 'text' as const, text: 'Summarise above.' }] },
                    { role: 'assistant' as const, content: [{ type: 'text' as const, text: digest }] },
                ];
                const compressed = await compressor.compress({
                    history: pseudoHistory,
                    maxTokens: 1000,
                    orgId,
                    sessionId,
                });
                // Extract the injected summary from the first user message of tail
                const firstUserInTail = compressed.find((m) => m.role === 'user' && m !== compressed[0]);
                const summaryPart = firstUserInTail?.content[0];
                if (summaryPart?.type === 'text') {
                    trajectory.compressedDigest = summaryPart.text
                        .replace(/^\[CONTEXT SUMMARY.*?\]\n/s, '')
                        .replace(/\[END SUMMARY\]\n\n/s, '')
                        .trim();
                }
            } else {
                console.warn('[compress-trajectory] No compressor configured for org — skipping compression');
            }
        } catch (err) {
            console.warn('[compress-trajectory] Compression failed (non-fatal):', err);
        }
    }

    return trajectory;
}

// ── Output helpers ─────────────────────────────────────────────────────────────

function formatText(trajectories: SessionTrajectory[]): string {
    return trajectories
        .map((t) => {
            const lines = [
                `SESSION ${t.sessionId}`,
                `  Task:    ${t.taskId}`,
                `  Role:    ${t.agentRole}`,
                `  Status:  ${t.status}`,
                `  Started: ${t.startedAt ?? 'n/a'}`,
                `  Ended:   ${t.endedAt ?? 'n/a'}`,
                `  Events:  ${t.events.length}`,
                '',
                '  DIGEST',
                '  ──────',
                (t.digest ?? '(none)').split('\n').map((l) => `  ${l}`).join('\n'),
            ];
            if (t.compressedDigest) {
                lines.push('', '  COMPRESSED', '  ──────────');
                lines.push(...t.compressedDigest.split('\n').map((l) => `  ${l}`));
            }
            return lines.join('\n');
        })
        .join('\n\n' + '─'.repeat(80) + '\n\n');
}

// ── Main ───────────────────────────────────────────────────────────────────────

async function main() {
    const sessions = await resolveSessions();
    const trajectories: SessionTrajectory[] = [];

    for (const s of sessions) {
        console.error(`Processing session ${s.sessionId} (org ${s.orgId})…`);
        const t = await buildTrajectory(s.sessionId, s.orgId, s.taskId, args.compress ?? false);
        trajectories.push(t);
    }

    const output =
        args.format === 'text'
            ? formatText(trajectories)
            : JSON.stringify(trajectories, null, 2);

    if (args.out) {
        writeFileSync(args.out, output, 'utf8');
        console.error(`Written to ${args.out}`);
    } else {
        process.stdout.write(output + '\n');
    }

    await prisma.$disconnect();
}

main().catch((err) => {
    console.error('Fatal:', err);
    process.exit(1);
});
