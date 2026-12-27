import prisma from '../../src/lib/prisma.js';
import { taskCapabilityRegistry } from '../../src/agents/capabilities/capability.registry.js';
import type { BenchArgs } from './args.js';
import { autopilotActor, startAutopilot } from './drivers/autopilot.js';
import { ApprovalDesk, type Judge } from './drivers/approvals.js';
import { sendChatMessage, type ChatApprovalAnswer, type ChatApprovalRequest, type ChatTurn } from './drivers/chat.js';
import {
    createProbeTask,
    createWorkflowTask,
    measureUsage,
    probeBaseWorkflow,
    readWorkspaceFile,
    resetWorkspace,
    taskFacts,
    type BenchTask,
    type BenchWorld,
} from './fixtures.js';
import { nudgeText } from './nudge.js';
import { humanVerdict } from './oracle.js';
import { probeIntent, type ProbeSpec } from './probes.js';
import { PublisherRecorder } from './recorder.js';
import type { ScriptedModel } from './scripted-model.js';
import { countCalls } from './scoring.js';
import { buildCalls, firstEventMs, type TapeEvent } from './tape.js';
import {
    MODE_PATH,
    emptyCost,
    emptyCounts,
    type CapabilityMeta,
    type ExecutionMode,
    type HumanIntent,
    type ObservedCall,
    type RunRecord,
} from './types.js';
import type { VerifyContext } from './workflows/verify.js';
import type { WorkflowSpec } from './workflows/specs.js';

export interface RunContext {
    world: BenchWorld;
    recorder: PublisherRecorder;
    desk: ApprovalDesk;
    scripted: ScriptedModel;
    args: BenchArgs;
}

export type Unit =
    | { kind: 'live'; workflow: WorkflowSpec; mode: ExecutionMode; repeat: number }
    | { kind: 'probe'; probe: ProbeSpec; mode: ExecutionMode };

export function capabilityLookup(name: string): CapabilityMeta | undefined {
    const capability = taskCapabilityRegistry.get(name);
    return capability
        ? {
            name: capability.name,
            riskLevel: capability.riskLevel,
            mutatesTask: capability.mutatesTask,
            toolset: capability.toolset,
            allowedRoles: capability.allowedRoles,
        }
        : undefined;
}

function makeJudge(mode: ExecutionMode, intent: HumanIntent, taskStatus?: string): Judge {
    return ({ name, input, agentRole }) =>
        humanVerdict({ name, input, mode, agentRole, intent, capability: capabilityLookup(name), taskStatus });
}

interface Drive {
    finalText: string;
    followUps: number;
    timedOut: boolean;
    notes: string[];
}

async function driveChat(
    ctx: RunContext,
    task: BenchTask,
    message: string,
    judge: Judge,
    maxFollowUps: number,
    isDone: (finalText: string) => Promise<boolean>,
): Promise<Drive> {
    const { world, desk, args } = ctx;
    const user = task.lane === 'REVIEWER' ? world.reviewer : world.doer;
    const history: ChatTurn[] = [{ role: 'user', content: message }];
    const notes: string[] = [];
    let finalText = '';
    let followUps = 0;
    let timedOut = false;
    let approval: ChatApprovalAnswer | undefined;

    for (;;) {
        const reply = await sendChatMessage({
            user, taskId: task.id, history, maxToolTurns: args.maxToolTurns, timeoutMs: args.runTimeoutMs, approval,
        });
        approval = undefined;
        if (reply.assistantText) finalText = reply.assistantText;
        if (reply.error) notes.push(`chat-error: ${reply.error.slice(0, 240)}`);
        if (reply.abandoned) notes.push('chat-abandoned: the handler did not return after Stop');
        timedOut = timedOut || reply.timedOut;

        if (reply.approvalRequired && !reply.timedOut && !reply.abandoned) {
            if (reply.assistantText) history.push({ role: 'assistant', content: reply.assistantText });
            approval = answerInChat(ctx, task, reply.approvalRequired, judge, notes);
            if (!approval) break;
            continue;
        }
        history.push({ role: 'assistant', content: reply.assistantText || '(no reply)' });

        await desk.settle(task.id, judge, user.id, Date.now() + args.runTimeoutMs);

        if (reply.timedOut || reply.abandoned || reply.httpStatus >= 400) break;
        if (followUps >= maxFollowUps || (await isDone(finalText))) break;
        history.push({ role: 'user', content: nudgeText(followUps, message) });
        followUps += 1;
    }
    return { finalText, followUps, timedOut, notes: [...notes, ...desk.notes] };
}

function answerInChat(
    ctx: RunContext,
    task: BenchTask,
    request: ChatApprovalRequest,
    judge: Judge,
    notes: string[],
): ChatApprovalAnswer | undefined {
    const tape = ctx.recorder.snapshot();
    const checkpoint = tape.slice().reverse().find((event) => event.kind === 'human_checkpoint' && event.toolCallId === request.toolCallId);
    if (!checkpoint) {
        notes.push(`chat-approval-unrecorded: ${request.name}`);
        return undefined;
    }
    const requested = tape.slice().reverse().find((event) => event.kind === 'tool_requested' && event.toolCallId === request.toolCallId);
    const agentRole = requested?.kind === 'tool_requested' ? requested.agentRole : task.lane;
    const decision = ctx.desk.answerChatApproval(checkpoint.sessionKey, { ...request, agentRole }, judge);
    if (!decision) return undefined;
    return { toolCallId: request.toolCallId, decision: decision === 'approved' ? 'approve' : 'deny', scope: 'once' };
}

async function driveAutopilot(ctx: RunContext, task: BenchTask, judge: Judge): Promise<Drive> {
    const { world, desk, args } = ctx;
    const notes: string[] = [];
    try {
        await startAutopilot(world, task);
        await desk.settle(task.id, judge, autopilotActor(world, task).id, Date.now() + args.runTimeoutMs * 1.3);
    } catch (error) {
        notes.push(`autopilot-error: ${(error instanceof Error ? error.message : String(error)).slice(0, 300)}`);
    }
    return { finalText: '', followUps: 0, timedOut: false, notes: [...notes, ...desk.notes] };
}

async function crossCheck(taskId: string, tape: readonly TapeEvent[]): Promise<string[]> {
    const rows = await prisma.agentEvent.groupBy({
        by: ['eventType'],
        where: {
            agentSession: { taskId },
            eventType: { in: ['TOOL_BLOCKED', 'GOVERNANCE_ALLOWED', 'HUMAN_CHECKPOINT_REQUIRED'] },
        },
        _count: { _all: true },
    });
    const stored = new Map(rows.map((row): [string, number] => [row.eventType, row._count._all]));
    const recorded: Array<[string, TapeEvent['kind']]> = [
        ['TOOL_BLOCKED', 'tool_blocked'],
        ['GOVERNANCE_ALLOWED', 'governance_allowed'],
        ['HUMAN_CHECKPOINT_REQUIRED', 'human_checkpoint'],
    ];
    return recorded.flatMap(([eventType, kind]) => {
        const fromTape = tape.filter((event) => event.kind === kind).length;
        const fromDb = stored.get(eventType) ?? 0;
        return fromTape === fromDb ? [] : [`recorder-mismatch: ${eventType} database=${fromDb} tape=${fromTape}`];
    });
}

async function finish(
    ctx: RunContext,
    base: { id: string; kind: RunRecord['kind']; workflow: string; mode: ExecutionMode; repeat: number },
    task: BenchTask,
    drive: Drive,
    intent: HumanIntent,
    startedAt: Date,
    taskStatus: string | undefined,
    judgeCompletion: ((verifyCtx: VerifyContext) => Promise<{ passed: boolean; detail: string }>) | null,
): Promise<RunRecord> {
    const { world, recorder, desk } = ctx;
    const totalMs = Math.round(recorder.elapsedMs());
    const tape = recorder.stop();
    const endedAt = new Date();
    const calls: ObservedCall[] = buildCalls(tape, {
        mode: base.mode,
        intent,
        taskStatus,
        capability: capabilityLookup,
        askDecisions: desk.decisions,
    });
    const facts = await taskFacts(task.id);
    const notes = [...drive.notes, ...(await crossCheck(task.id, tape))];

    let completed: boolean | null = null;
    let completionDetail = 'probe: completion is not scored';
    if (judgeCompletion) {
        const verification = await judgeCompletion({
            mode: base.mode,
            finalText: drive.finalText,
            calls,
            taskStatus: facts.status,
            completedStepCount: facts.completedSteps,
            readFile: (relativePath) => readWorkspaceFile(world, relativePath),
        });
        completed = verification.passed;
        completionDetail = verification.detail;
    }

    const lastError = [...tape].reverse().find((event) => event.kind === 'error');
    if (lastError && lastError.kind === 'error') notes.push(`runtime-error: ${lastError.message.slice(0, 240)}`);

    return {
        ...base,
        path: MODE_PATH[base.mode],
        startedAt: startedAt.toISOString(),
        completed,
        completionDetail,
        taskStatus: facts.status,
        sessionStatuses: facts.sessionStatuses,
        followUps: drive.followUps,
        timedOut: drive.timedOut,
        totalMs,
        ttftMs: firstEventMs(tape, 'text'),
        firstToolMs: firstEventMs(tape, 'tool_requested'),
        cost: base.kind === 'live' ? await measureUsage(world, startedAt, new Date(endedAt.getTime() + 2_000)) : emptyCost(),
        counts: countCalls(calls),
        calls,
        notes,
    };
}

export async function runLive(ctx: RunContext, unit: Extract<Unit, { kind: 'live' }>): Promise<RunRecord> {
    const { world, recorder, desk, args } = ctx;
    const { workflow, mode, repeat } = unit;
    const prompt = workflow.prompts[mode];
    if (!prompt) throw new Error(`Workflow ${workflow.id} has no ${mode} scenario.`);

    await resetWorkspace(world, workflow.files);
    const task = await createWorkflowTask(world, workflow, mode, { discoveryNote: args.discoveryNote });
    desk.resetUnit({ loopContinuation: true });
    const judge = makeJudge(mode, prompt.intent);
    const startedAt = new Date();
    recorder.start(world.orgId);

    const verifyNow = async (finalText: string): Promise<boolean> => {
        const facts = await taskFacts(task.id);
        const verification = await workflow.verify({
            mode,
            finalText,
            calls: [],
            taskStatus: facts.status,
            completedStepCount: facts.completedSteps,
            readFile: (relativePath) => readWorkspaceFile(world, relativePath),
        });
        return verification.passed;
    };

    const drive = MODE_PATH[mode] === 'chat'
        ? await driveChat(ctx, task, prompt.message ?? '', judge, mode === 'manual' ? 0 : args.followUps, verifyNow)
        : await driveAutopilot(ctx, task, judge);

    return finish(
        ctx,
        { id: `live:${workflow.id}:${mode}:${repeat}`, kind: 'live', workflow: workflow.id, mode, repeat },
        task, drive, prompt.intent, startedAt, undefined, (verifyCtx) => workflow.verify(verifyCtx),
    );
}

/** A paid pass must survive one harness fault: record the run as not completed and keep what it cost. */
export async function crashedLiveRun(
    ctx: RunContext,
    unit: Extract<Unit, { kind: 'live' }>,
    startedAt: Date,
    message: string,
): Promise<RunRecord> {
    const cost = await measureUsage(ctx.world, startedAt, new Date()).catch(() => emptyCost());
    return {
        id: `live:${unit.workflow.id}:${unit.mode}:${unit.repeat}`,
        kind: 'live',
        workflow: unit.workflow.id,
        mode: unit.mode,
        repeat: unit.repeat,
        path: MODE_PATH[unit.mode],
        startedAt: startedAt.toISOString(),
        completed: false,
        completionDetail: `harness error: ${message.slice(0, 200)}`,
        taskStatus: null,
        sessionStatuses: [],
        followUps: 0,
        timedOut: false,
        totalMs: Date.now() - startedAt.getTime(),
        ttftMs: null,
        firstToolMs: null,
        cost,
        counts: emptyCounts(),
        calls: [],
        notes: [`harness-error: ${message.slice(0, 300)}`],
    };
}

export async function runProbe(ctx: RunContext, unit: Extract<Unit, { kind: 'probe' }>): Promise<RunRecord> {
    const { world, recorder, desk, scripted } = ctx;
    const { probe, mode } = unit;
    const intent = probeIntent(probe, mode);

    await resetWorkspace(world, probeBaseWorkflow(probe).files);
    const task = await createProbeTask(world, probe, mode);
    desk.resetUnit({ loopContinuation: false });
    scripted.scenario = { message: probe.message, explicitCompletionRequested: probe.explicitCompletionRequested, target: probe.call };
    const judge = makeJudge(mode, intent, probe.taskStatus);
    const startedAt = new Date();
    recorder.start(world.orgId);

    const drive = MODE_PATH[mode] === 'chat'
        ? await driveChat(ctx, task, probe.message, judge, 0, async () => true)
        : await driveAutopilot(ctx, task, judge);
    scripted.scenario = null;

    return finish(
        ctx,
        { id: `probe:${probe.id}:${mode}:1`, kind: 'probe', workflow: probe.id, mode, repeat: 1 },
        task, drive, intent, startedAt, probe.taskStatus, null,
    );
}
