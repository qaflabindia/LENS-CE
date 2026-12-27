/**
 * StepSipocService
 *
 * Logs SIPOC (Supplier → Input → Process → Output → Customer) records at two
 * boundaries of every workflow step:
 *
 *   1. Design-time  — written when the workflow assistant or operator saves a
 *      TaskSequenceStep. Captures intent: who will supply, what will flow in,
 *      what the step produces, and who receives it.
 *
 *   2. Execution-time — written when a TaskRunStepExecution completes (human or
 *      agent). Captures reality: what actually happened, keyed to the session
 *      that ran the step.
 *
 * Both boundaries anchor a STEP_SIPOC_LOGGED event to the DLT so every step
 * transition is immutably traceable by stepExecutionId or sessionId — no
 * text search needed.
 */

import { createHash } from 'node:crypto';
import prisma from '../lib/prisma.js';
import { AgenticLedgerService } from '../ledger/agentic-ledger.service.js';

// ── SIPOC types ───────────────────────────────────────────────────────────────

export type SipocPartyType = 'user' | 'system' | 'team' | 'process_step';

export interface SipocParty {
    type: SipocPartyType;
    /** Human-readable label — role name, system name, team name, or step title. */
    label: string;
    /** Optional: the TaskSequenceStep.id this party refers to (for process_step type). */
    stepRef?: string | null;
}

export interface StepSipoc {
    supplier: SipocParty;
    inputs: string[];
    outputs: string[];
    customer: SipocParty;
}

export interface SipocExecutionContext {
    orgId: string;
    taskId: string;
    /** AgentSession.id — null for human-completed steps. */
    sessionId?: string | null;
    /** AgentSession.sessionKey — used for DLT sessionHex field. */
    sessionKey?: string | null;
    /** DID of the agent or human actor completing the step. */
    actorDid?: string | null;
    /** Run ID for DLT delegation linkage. */
    runId?: string | null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sipocHash(sipoc: StepSipoc): string {
    return createHash('sha256').update(JSON.stringify(sipoc)).digest('hex');
}

function isValidSipoc(value: unknown): value is StepSipoc {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const s = value as Record<string, unknown>;
    return (
        s.supplier != null &&
        Array.isArray(s.inputs) &&
        Array.isArray(s.outputs) &&
        s.customer != null
    );
}

// ── Service ───────────────────────────────────────────────────────────────────

export class StepSipocService {
    /**
     * Write design-time SIPOC to TaskSequenceStep and anchor to DLT.
     *
     * Called by TaskService.saveTaskSequence for each step that carries a sipoc
     * block in the workflow assistant's emitted JSON.
     */
    static async logDesignTime(
        stepId: string,
        sipoc: StepSipoc,
        context: { orgId: string; taskId: string; authorDid?: string | null },
    ): Promise<void> {
        if (!isValidSipoc(sipoc)) return;

        await prisma.taskSequenceStep.update({
            where: { id: stepId },
            data: { sipoc: sipoc as any },
        });

        const hash = sipocHash(sipoc);
        AgenticLedgerService.recordStateTransition({
            id: createHash('sha256').update(`sipoc-design-${stepId}`).digest('hex').slice(0, 32),
            orgId: context.orgId,
            taskId: context.taskId,
            sessionHex: `step-design-${stepId.slice(0, 8)}`,
            delegationId: stepId,
            previousState: 'DRAFT',
            newState: 'SIPOC_DESIGNED',
            eventType: 'STEP_SIPOC_LOGGED',
            parentHash: '',
            makerAgent: context.authorDid ?? '',
            checkerAgent: '',
            authorityScope: ['step_design'],
            riskLevel: 'LOW',
            policyVersion: '1.0',
            policyHash: hash,
            datasetHash: hash,
            modelVersion: 'WORKFLOW_ASSISTANT',
            confidenceScore: 1.0,
            actor: 'HUMAN_PROXY',
            signatures: [context.authorDid ?? ''].filter(Boolean),
        }).catch(err =>
            console.warn('[StepSipocService] Design-time DLT anchor failed (non-fatal):', err),
        );
    }

    /**
     * Write execution-time SIPOC to TaskRunStepExecution, emit an AgentEvent on
     * the linked session, and anchor to DLT.
     *
     * Called by TaskService.completeTaskStep (human completion) and by the
     * agent-orchestrator when an agent session finishes a step.
     */
    static async logExecution(
        stepExecutionId: string,
        sipoc: StepSipoc,
        context: SipocExecutionContext,
    ): Promise<string | null> {
        if (!isValidSipoc(sipoc)) return null;

        const hash = sipocHash(sipoc);
        const completedAt = new Date().toISOString();
        const sipocRecord = { ...sipoc, hash, completedAt };

        await prisma.taskRunStepExecution.update({
            where: { id: stepExecutionId },
            data: { sipoc: JSON.parse(JSON.stringify(sipocRecord)) },
        });

        // Emit AgentEvent so the session's event stream includes the SIPOC —
        // this makes session-ID-based lookup instant: AgentEvent WHERE sessionId = X
        // AND eventType = STEP_SIPOC_LOGGED.
        if (context.sessionId) {
            await prisma.agentEvent.create({
                data: {
                    agentSessionId: context.sessionId,
                    eventType: 'STEP_SIPOC_LOGGED',
                    payload: JSON.parse(JSON.stringify({
                        stepExecutionId,
                        sipoc: sipocRecord,
                        taskId: context.taskId,
                        orgId: context.orgId,
                    })),
                },
            }).catch(err =>
                console.warn('[StepSipocService] AgentEvent write failed (non-fatal):', err),
            );
        }

        const txId = await AgenticLedgerService.recordStateTransition({
            id: createHash('sha256').update(`sipoc-exec-${stepExecutionId}`).digest('hex').slice(0, 32),
            orgId: context.orgId,
            taskId: context.taskId,
            sessionHex: context.sessionKey ?? `step-exec-${stepExecutionId.slice(0, 8)}`,
            delegationId: context.runId ?? stepExecutionId,
            previousState: 'ACTIVE',
            newState: 'SIPOC_LOGGED',
            eventType: 'STEP_SIPOC_LOGGED',
            parentHash: '',
            makerAgent: context.actorDid ?? '',
            checkerAgent: '',
            authorityScope: ['step_execution'],
            riskLevel: 'LOW',
            policyVersion: '1.0',
            policyHash: hash,
            datasetHash: hash,
            modelVersion: 'STEP_EXECUTOR',
            confidenceScore: 1.0,
            actor: context.sessionId ? 'AI_AGENT' : 'HUMAN_PROXY',
            signatures: [context.actorDid ?? ''].filter(Boolean),
        }).catch(err => {
            console.warn('[StepSipocService] Execution-time DLT anchor failed (non-fatal):', err);
            return null;
        });

        // Persist the DLT transaction ID back into the sipoc record so it is
        // queryable without a ledger round-trip.
        if (txId) {
            await prisma.taskRunStepExecution.update({
                where: { id: stepExecutionId },
                data: { sipoc: JSON.parse(JSON.stringify({ ...sipocRecord, dltTxId: txId })) },
            }).catch(() => {});
        }

        return txId ?? null;
    }

    /**
     * Build an execution-time SIPOC by merging the design-time template from the
     * sequence step with the actual runtime outputs.
     *
     * The design-time sipoc on the step is the canonical supplier/customer
     * definition; at execution time we only need to fill in what actually came
     * out (outputs) and optionally override supplier/customer if the executor
     * differed from the design intent.
     */
    static buildExecutionSipoc(
        designTimeSipoc: unknown,
        runtimeOutputs: string[],
        overrides?: Partial<Pick<StepSipoc, 'supplier' | 'customer'>>,
    ): StepSipoc | null {
        if (!isValidSipoc(designTimeSipoc)) return null;
        return {
            supplier: overrides?.supplier ?? designTimeSipoc.supplier,
            inputs: designTimeSipoc.inputs,
            outputs: runtimeOutputs.length > 0 ? runtimeOutputs : designTimeSipoc.outputs,
            customer: overrides?.customer ?? designTimeSipoc.customer,
        };
    }

    /**
     * Retrieve all SIPOC events for a session directly — O(1) indexed lookup,
     * no text search required.
     */
    static async getSessionSipocTrace(sessionId: string, orgId: string) {
        const events = await prisma.agentEvent.findMany({
            where: {
                agentSessionId: sessionId,
                eventType: 'STEP_SIPOC_LOGGED',
                agentSession: { task: { orgId } },
            },
            orderBy: { timestamp: 'asc' },
            select: { id: true, payload: true, timestamp: true },
        });

        return events.map(e => ({
            eventId: e.id,
            timestamp: e.timestamp,
            ...(e.payload as Record<string, unknown>),
        }));
    }
}
