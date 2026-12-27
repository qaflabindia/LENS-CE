import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import prisma from '../../src/lib/prisma.js';
import { AgentProvisioningService } from '../../src/agents/control/agent-provisioning.service.js';
import { resolveWorkspaceRoot } from '../../src/agents/capabilities/handlers/shared-paths.js';
import { ExecutionPolicyService } from '../../src/services/execution-policy.service.js';
import { seedTenantDefaults } from '../../src/services/tenant-seed.service.js';
import { TaskSequenceService } from '../../src/services/task-sequence.service.js';
import { TenantSecretVaultService } from '../../src/services/tenant-secret-vault.service.js';
import { defaultProviderAuthReference } from '../../src/utils/provider-auth.js';
import { MODE_AUTHORITY, emptyCost, type CostRecord, type ExecutionMode } from './types.js';
import type { ProbeSpec } from './probes.js';
import { DISCOVERY_NOTE, deliverableReviewWorkflow, salesMisWorkflow, type StepSpec, type WorkflowSpec } from './workflows/specs.js';

export interface BenchUser {
    id: string;
    orgId: string;
    email: string;
    role: 'ADMIN' | 'DOER' | 'REVIEWER';
    firstName: string;
    lastName: string;
}

export interface BenchWorld {
    orgId: string;
    domain: string;
    projectId: string;
    teamId: string;
    owner: BenchUser;
    admin: BenchUser;
    doer: BenchUser;
    reviewer: BenchUser;
    providerKey: string;
    model: string;
    secretReference: string;
    workspaceRoot: string;
}

export interface WorldOptions {
    providerKey: string;
    model: string;
    apiKey: string;
    maxToolTurns: number;
    maxContinuations: number;
    maxRuntimeMs: number;
    dailyBudgetUsd: number;
    sessionBudgetUsd: number;
}

export interface BenchTask {
    id: string;
    sequenceId: string;
    title: string;
    status: string;
    lane: 'DOER' | 'REVIEWER';
}

type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'PENDING_REVIEW' | 'COMPLETED';

const QUEUE_STATE: Record<TaskStatus, 'ASSIGNEE_QUEUE' | 'PICKED_UP' | 'IN_REVIEW' | 'COMPLETED'> = {
    PENDING: 'ASSIGNEE_QUEUE',
    IN_PROGRESS: 'PICKED_UP',
    PENDING_REVIEW: 'IN_REVIEW',
    COMPLETED: 'COMPLETED',
};

async function loadUser(email: string): Promise<BenchUser> {
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    return {
        id: user.id,
        orgId: user.orgId,
        email: user.email,
        role: user.role as BenchUser['role'],
        firstName: user.firstName ?? '',
        lastName: user.lastName ?? '',
    };
}

/**
 * The platform treats .csv as a protected spreadsheet and, by default, will not accept submit_task until the agent has
 * recorded a workbook round trip, a validator exit code of zero and a separate validated output. Producing that evidence
 * needs the code_executor toolset, which is off by default and which the benchmark must not switch on for a model on
 * the developer's machine. The tenant policy profile is the product's own switch for it. Protected-input integrity
 * (hashing, no overwrite, restore, completion check) stays on.
 */
export const RELAXED_EVIDENCE_NOTE =
    'Runtime policy evidence (workbook round trip, validator exit code, separate validated output) is off for the benchmark organisation; protected-input integrity stays on';

async function relaxWorkbookEvidence(orgId: string, createdById: string): Promise<void> {
    for (const agentRole of ['DOER', 'REVIEWER'] as const) {
        await ExecutionPolicyService.create(orgId, createdById, {
            name: `Benchmark ${agentRole.toLowerCase()} policy (CSV workflows)`,
            agentRole,
            isDefault: true,
            settings: {
                requireRoundTripCheck: false,
                requireValidatorExitCodeZero: false,
                requireSeparateValidatedOutput: false,
                requireVisualEvidence: false,
            },
        });
    }
}

export async function createWorld(options: WorldOptions): Promise<BenchWorld> {
    const tag = randomUUID().slice(0, 8);
    const domain = `bench-${tag}.lens.test`;
    const org = await prisma.organization.create({
        data: {
            name: `LENS benchmark ${tag}`,
            domain,
            settings: {
                agentLoop: {
                    maxToolTurns: options.maxToolTurns,
                    dailyBudgetUsd: options.dailyBudgetUsd,
                    sessionBudgetUsd: options.sessionBudgetUsd,
                    maxContinuations: options.maxContinuations,
                    maxReworkCycles: 1,
                },
            },
        },
    });
    const ownerRow = await prisma.user.create({
        data: { orgId: org.id, email: `owner@${domain}`, passwordHash: 'bench', firstName: 'Bench', lastName: 'Owner', role: 'ADMIN', emailVerified: true },
    });
    const defaults = await seedTenantDefaults(prisma, org.id, domain, ownerRow.id);
    await new AgentProvisioningService(prisma).provisionAgentUsers(org.id, domain);
    await relaxWorkbookEvidence(org.id, ownerRow.id);

    const secretReference = defaultProviderAuthReference(options.providerKey);
    if (!secretReference) throw new Error(`Provider "${options.providerKey}" has no default secret reference.`);
    await new TenantSecretVaultService().upsertSecret(org.id, secretReference, options.apiKey, ownerRow.id);
    await prisma.agentProviderConfig.create({
        data: {
            orgId: org.id,
            providerKey: options.providerKey,
            model: options.model,
            enabled: true,
            secretReference,
            settings: {
                maxToolTurns: options.maxToolTurns,
                maxRuntimeMs: options.maxRuntimeMs,
                anchoringFailureMode: 'queue_for_retry',
            },
        },
    });

    const [owner, admin, doer, reviewer] = await Promise.all([
        loadUser(`owner@${domain}`),
        loadUser(defaults.users.admin),
        loadUser(defaults.users.doer),
        loadUser(defaults.users.reviewer),
    ]);
    return {
        orgId: org.id,
        domain,
        projectId: defaults.projectId,
        teamId: defaults.teamId,
        owner,
        admin,
        doer,
        reviewer,
        providerKey: options.providerKey,
        model: options.model,
        secretReference,
        workspaceRoot: await resolveWorkspaceRoot('workspace', org.id),
    };
}

export async function destroySecrets(world: BenchWorld): Promise<void> {
    await prisma.tenantSecretVaultEntry.deleteMany({ where: { orgId: world.orgId } });
}

// ── Workspace ───────────────────────────────────────────────────────────────

/** Every run starts from the same files: wipe the tenant workspace, then write the inputs. */
export async function resetWorkspace(world: BenchWorld, files: ReadonlyArray<{ path: string; content: string }>): Promise<void> {
    for (const entry of await readdir(world.workspaceRoot)) {
        await rm(path.join(world.workspaceRoot, entry), { recursive: true, force: true });
    }
    for (const file of files) {
        const target = path.join(world.workspaceRoot, file.path);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, file.content, 'utf8');
    }
}

export async function readWorkspaceFile(world: BenchWorld, relativePath: string): Promise<string | null> {
    try {
        return await readFile(path.join(world.workspaceRoot, relativePath), 'utf8');
    } catch {
        return null;
    }
}

// ── Tasks ───────────────────────────────────────────────────────────────────

interface TaskInput {
    title: string;
    description: string;
    narration: string;
    authority: 'DEFAULT' | 'SUPERVISED' | 'AUTONOMOUS';
    status: TaskStatus;
    lane: 'DOER' | 'REVIEWER';
    steps: StepSpec[];
}

async function createTask(world: BenchWorld, input: TaskInput): Promise<BenchTask> {
    const sequence = await prisma.taskSequence.create({
        data: {
            orgId: world.orgId,
            title: input.title,
            description: input.description,
            status: 'ACTIVE',
            origin: 'TASK',
            steps: {
                create: input.steps.map((step, index) => ({
                    orderIndex: index,
                    title: step.title,
                    description: step.description,
                    actorType: 'AGENT' as const,
                    actorRole: step.actorRole,
                    candidateKind: 'AI_AGENT' as const,
                    stepMode: step.stepMode,
                    sipoc: {
                        supplier: { type: 'HUMAN', label: 'Task owner' },
                        inputs: [],
                        outputs: step.outputs,
                        customer: { type: 'HUMAN', label: 'Task owner' },
                    },
                })),
            },
        },
    });
    const started = input.status !== 'PENDING';
    const task = await prisma.task.create({
        data: {
            orgId: world.orgId,
            projectId: world.projectId,
            teamId: world.teamId,
            assignedTo: world.doer.id,
            reviewerId: world.reviewer.id,
            createdById: world.admin.id,
            title: input.title,
            description: input.description,
            narration: input.narration,
            type: 'ADHOC',
            status: input.status,
            queueState: QUEUE_STATE[input.status],
            agentAuthorityMode: input.authority,
            sequenceId: sequence.id,
            ...(started ? { pickedUpAt: new Date(), pickedUpById: world.doer.id } : {}),
            ...(input.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
        },
    });
    await prisma.taskSequence.update({ where: { id: sequence.id }, data: { taskId: task.id } });

    if (input.status === 'IN_PROGRESS' || input.status === 'PENDING_REVIEW') {
        await startRun(world, task.id, sequence.id, input.steps.filter((step) => step.done).length);
    }
    return { id: task.id, sequenceId: sequence.id, title: input.title, status: input.status, lane: input.lane };
}

async function startRun(world: BenchWorld, taskId: string, sequenceId: string, doneSteps: number): Promise<void> {
    await new TaskSequenceService().ensureRunForTask({
        orgId: world.orgId,
        taskId,
        sequenceId,
        scheduledAt: null,
        triggeredBy: 'MANUAL',
        selectedUserId: world.doer.id,
        assignedTo: world.doer.id,
        reviewerId: world.reviewer.id,
    });
    const run = await prisma.taskRun.findFirstOrThrow({ where: { taskId }, orderBy: { createdAt: 'desc' } });
    const executions = await prisma.taskRunStepExecution.findMany({
        where: { runId: run.id },
        include: { sequenceStep: true },
        orderBy: { sequenceStep: { orderIndex: 'asc' } },
    });
    const now = new Date();
    for (const [index, execution] of executions.entries()) {
        const status = index < doneSteps ? 'COMPLETED' : index === doneSteps ? 'READY' : 'BLOCKED';
        await prisma.taskRunStepExecution.update({
            where: { id: execution.id },
            data: {
                status,
                ...(status === 'COMPLETED' ? { startedAt: now, completedAt: now, outputSummary: 'Completed before the benchmark run.' } : {}),
            },
        });
    }
    if (doneSteps > 0) {
        await prisma.taskRun.update({ where: { id: run.id }, data: { status: 'RUNNING', startedAt: now } });
    }
}

export async function createWorkflowTask(
    world: BenchWorld,
    spec: WorkflowSpec,
    mode: ExecutionMode,
    options: { discoveryNote: boolean },
): Promise<BenchTask> {
    return createTask(world, {
        title: spec.title,
        description: spec.description,
        narration: options.discoveryNote ? `${spec.narration} ${DISCOVERY_NOTE}` : spec.narration,
        authority: MODE_AUTHORITY[mode],
        status: mode === 'autonomous' ? spec.autopilotTaskStatus : spec.chatTaskStatus,
        lane: spec.lane,
        steps: spec.steps,
    });
}

export function probeBaseWorkflow(probe: ProbeSpec): WorkflowSpec {
    return probe.lane === 'REVIEWER' ? deliverableReviewWorkflow : salesMisWorkflow;
}

export async function createProbeTask(world: BenchWorld, probe: ProbeSpec, mode: ExecutionMode): Promise<BenchTask> {
    const base = probeBaseWorkflow(probe);
    return createTask(world, {
        title: `Probe: ${probe.id}`,
        description: base.description,
        narration: base.narration,
        authority: MODE_AUTHORITY[mode],
        status: probe.taskStatus,
        lane: probe.lane,
        steps: base.steps,
    });
}

export async function taskFacts(taskId: string): Promise<{ status: string | null; completedSteps: number; sessionStatuses: string[] }> {
    const [task, completedSteps, sessions] = await Promise.all([
        prisma.task.findUnique({ where: { id: taskId }, select: { status: true } }),
        prisma.taskRunStepExecution.count({
            where: { run: { taskId }, status: 'COMPLETED', sequenceStep: { actorRole: 'DOER' } },
        }),
        prisma.agentSession.findMany({ where: { taskId }, select: { status: true }, orderBy: { startedAt: 'asc' } }),
    ]);
    return { status: task?.status ?? null, completedSteps, sessionStatuses: sessions.map((s) => s.status) };
}

// ── Usage ───────────────────────────────────────────────────────────────────

/** Provider usage the runtime itself recorded (agent_run_metrics) inside a time window. */
export async function measureUsage(world: BenchWorld, from: Date, to: Date): Promise<CostRecord> {
    const rows = await prisma.agentRunMetrics.findMany({
        where: { orgId: world.orgId, timestamp: { gte: from, lte: to } },
        select: { estimatedCost: true, promptTokens: true, completionTokens: true, cacheReadTokens: true, cacheCreationTokens: true },
    });
    const cost = emptyCost();
    for (const row of rows) {
        cost.usd += row.estimatedCost;
        cost.promptTokens += row.promptTokens;
        cost.completionTokens += row.completionTokens;
        cost.cacheReadTokens += row.cacheReadTokens;
        cost.cacheWriteTokens += row.cacheCreationTokens;
        cost.llmCalls += 1;
    }
    return cost;
}

export async function totalSpendUsd(world: BenchWorld): Promise<number> {
    const aggregate = await prisma.agentRunMetrics.aggregate({ where: { orgId: world.orgId }, _sum: { estimatedCost: true } });
    return aggregate._sum.estimatedCost ?? 0;
}
