import { TaskService } from '../../../src/services/task.service.js';
import type { BenchTask, BenchUser, BenchWorld } from '../fixtures.js';

/**
 * Starts auto-pilot the way the product does when a human delegates a lane to an
 * AI Persona: TaskService.delegateTaskToAgent resolves the run and step, opens
 * the wakeup and heartbeat records, and asks the orchestrator to dispatch. The
 * dispatch ends in QueueService.addAgentTask, which the ApprovalDesk captures;
 * the desk then runs it through AgentRunControlService.execute().
 */
export function autopilotActor(world: BenchWorld, task: BenchTask): BenchUser {
    return task.lane === 'REVIEWER' ? world.reviewer : world.doer;
}

export async function startAutopilot(world: BenchWorld, task: BenchTask): Promise<void> {
    const actor = autopilotActor(world, task);
    await TaskService.delegateTaskToAgent(world.orgId, { userId: actor.id, role: actor.role }, task.id, {
        targetAgentRole: task.lane,
        candidateKind: 'AI_AGENT',
        candidateLabel: 'LENS AI Agent',
        stepNarration: null,
        metadata: { source: 'agent-bench' },
    });
}
