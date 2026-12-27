/**
 * SkillOptTrajectoryService
 *
 * Collects and structures agent execution trajectories from completed sessions
 * for use by the SkillOpt ReflACT optimization pipeline.
 *
 * A trajectory is: [session metadata, turn sequence, terminal outcome, skill version used]
 *
 * This service is the data collection layer. The actual ReflACT pipeline
 * (Rollout → Reflect → Aggregate → Select → Update → Gate) will be
 * implemented as a separate SkillOptEngineService in a future phase.
 *
 * Reference: /Referrence/SkillOpt/skillopt/engine/trainer.py
 */

import prisma from '../../lib/prisma.js';

export interface Trajectory {
    sessionKey: string;
    orgId: string;
    taskId: string;
    agentRole: string;
    outcome: 'success' | 'failure';
    turns: TrajectoryTurn[];
    skillVersion: string | null;
    durationMs: number;
    recordedAt: Date;
}

export interface TrajectoryTurn {
    turnIndex: number;
    assistantText: string | null;
    toolCalls: Array<{
        id: string;
        name: string;
        input: Record<string, unknown>;
    }> | null;
    toolResults: Array<{
        toolCallId: string;
        content: string;
        isError: boolean;
    }> | null;
    inputTokens: number;
    outputTokens: number;
}

export class SkillOptTrajectoryService {
    /**
     * Record a completed session as a training trajectory.
     * Called from AgentLoopService after session:ended.
     *
     * Stores the trajectory in the AgentSession.summary field as a
     * JSON blob with type='SKILLOPT_TRAJECTORY'. This piggybacks on
     * the existing schema without requiring a new table.
     */
    static async recordTrajectory(sessionKey: string, outcome: 'success' | 'failure'): Promise<void> {
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: {
                id: true,
                taskId: true,
                agentRole: true,
                startedAt: true,
                endedAt: true,
                runtimeConfigSnapshot: true,
                task: { select: { orgId: true } },
            },
        });
        if (!session?.task?.orgId) return;

        // Load turns
        const turns = await prisma.agentTurn.findMany({
            where: { sessionKey },
            orderBy: { turnIndex: 'asc' },
            select: {
                turnIndex: true,
                assistantText: true,
                toolCalls: true,
                toolResults: true,
                inputTokens: true,
                outputTokens: true,
            },
        }).catch(() => [] as any[]);

        if (turns.length === 0) return;

        // Extract skill version from runtime config if available
        const runtimeCfg = session.runtimeConfigSnapshot as Record<string, unknown> | null;
        const skillVersion = (runtimeCfg?.skillVersion as string) ?? null;

        const startMs = session.startedAt ? new Date(session.startedAt).getTime() : 0;
        const endMs = session.endedAt ? new Date(session.endedAt).getTime() : Date.now();

        const trajectory: Trajectory = {
            sessionKey,
            orgId: session.task.orgId,
            taskId: session.taskId,
            agentRole: session.agentRole,
            outcome,
            turns: turns.map((t: any) => ({
                turnIndex: t.turnIndex,
                assistantText: t.assistantText,
                toolCalls: t.toolCalls,
                toolResults: t.toolResults,
                inputTokens: t.inputTokens ?? 0,
                outputTokens: t.outputTokens ?? 0,
            })),
            skillVersion,
            durationMs: endMs - startMs,
            recordedAt: new Date(),
        };

        await prisma.agentEvent.create({
            data: {
                agentSession: { connect: { sessionKey } },
                eventType: 'SKILLOPT_TRAJECTORY',
                payload: trajectory as any,
            },
        }).catch((err: any) => {
            console.warn('[SkillOptTrajectory] Failed to persist trajectory:', err);
        });

        console.log(
            `[SkillOptTrajectory] Recorded ${outcome} trajectory for session ${sessionKey} ` +
            `(${turns.length} turns, ${trajectory.durationMs}ms)`,
        );
    }

    /**
     * Build a minibatch of trajectories for reflection.
     * Called by the future SkillOptEngineService on schedule.
     *
     * Samples from recent trajectories with balanced success/failure ratio.
     */
    static async buildMinibatch(
        orgId: string,
        batchSize: number = 8,
        maxAgeHours: number = 72,
    ): Promise<Trajectory[]> {
        const cutoff = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000);

        const events = await prisma.agentEvent.findMany({
            where: {
                eventType: 'SKILLOPT_TRAJECTORY',
                timestamp: { gte: cutoff },
                agentSession: {
                    task: { orgId },
                },
            },
            orderBy: { timestamp: 'desc' },
            take: batchSize * 4, // over-fetch to allow balanced sampling
            select: { payload: true },
        });

        const trajectories = events
            .map(e => e.payload as unknown as Trajectory)
            .filter(t => t && t.turns && t.turns.length > 0);

        // Balance success/failure
        const successes = trajectories.filter(t => t.outcome === 'success');
        const failures = trajectories.filter(t => t.outcome === 'failure');
        const halfBatch = Math.floor(batchSize / 2);

        return [
            ...failures.slice(0, halfBatch),
            ...successes.slice(0, batchSize - Math.min(failures.length, halfBatch)),
        ].slice(0, batchSize);
    }
}
