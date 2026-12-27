/**
 * SkillOptEngineService — ReflACT Optimization Pipeline
 *
 * Processes accumulated session trajectories to derive skill improvement proposals.
 * Runs on a daily schedule (see jobs.ts). The Gate stage requires human approval
 * before any skill mutations are applied.
 *
 * Pipeline stages:
 *   Rollout   → fetch a balanced minibatch of success/failure trajectories
 *   Reflect   → LLM analyzes patterns and proposes skill changes
 *   Aggregate → group proposals by skill name
 *   Select    → filter by confidence threshold
 *   Update    → propose changes (gated — requires human approval)
 *   Gate      → emit HUMAN_CHECKPOINT_REQUIRED; operator approves in UI
 *
 * Reference: /Referrence/SkillOpt/skillopt/engine/trainer.py
 */

import prisma from '../../lib/prisma.js';
import { createAgentProvider } from '../providers/provider.factory.js';
import { TenantAgentPolicyService } from '../governance/tenant-agent-policy.service.js';
import { SkillOptTrajectoryService, type Trajectory } from './skillopt-trajectory.service.js';

const CONFIDENCE_THRESHOLD = 0.7;
const DEFAULT_BATCH_SIZE = 8;
const MAX_AGE_HOURS = 72;

export interface SkillChangeProposal {
    skillName: string;
    change: string;
    rationale: string;
    confidence: number;
    sourceSessions: string[];
}

export class SkillOptEngineService {

    // ── Rollout ────────────────────────────────────────────────────────────────

    async rollout(orgId: string): Promise<Trajectory[]> {
        return SkillOptTrajectoryService.buildMinibatch(orgId, DEFAULT_BATCH_SIZE, MAX_AGE_HOURS);
    }

    // ── Reflect ────────────────────────────────────────────────────────────────

    async reflect(orgId: string, trajectories: Trajectory[]): Promise<SkillChangeProposal[]> {
        if (trajectories.length === 0) return [];

        const policyService = new TenantAgentPolicyService();
        let credentials;
        try {
            credentials = await policyService.resolveProviderCredentials({ orgId, agentRole: 'DOER' });
        } catch {
            console.warn('[SkillOpt] Cannot resolve provider credentials — skipping reflection.');
            return [];
        }

        const provider = createAgentProvider(
            credentials.providerConfig.providerKey,
            credentials.apiKey,
            credentials.providerConfig.settings,
        );

        const trajectorySummary = trajectories.map(t => (
            `Session: ${t.sessionKey} | outcome: ${t.outcome} | turns: ${t.turns.length} | ` +
            `tool sequence: ${t.turns.flatMap(turn => (turn.toolCalls ?? []).map(tc => tc.name)).join('→')}`
        )).join('\n');

        const prompt =
            `You are a LENS skill optimization analyst.\n\n` +
            `Analyze the following agent session trajectories and identify skill improvements:\n\n` +
            `${trajectorySummary}\n\n` +
            `Return a JSON array of skill change proposals. Each proposal must have:\n` +
            `  skillName: string (existing skill name or "new" for a new skill)\n` +
            `  change: string (what to add, remove, or clarify)\n` +
            `  rationale: string (why this change would improve future sessions)\n` +
            `  confidence: number between 0 and 1\n\n` +
            `Only include proposals with confidence >= ${CONFIDENCE_THRESHOLD}.\n` +
            `Return [] if no improvements are warranted.\n` +
            `Return only valid JSON — no prose, no markdown fences.`;

        const parts: string[] = [];
        for await (const event of provider.run({
            runId: `skillopt-reflect-${Date.now()}`,
            orgId,
            taskId: 'skillopt',
            agentRole: 'DOER',
            sessionKey: `skillopt-reflect-${Date.now()}`,
            prompt,
            systemPrompt: 'You are a skill optimization analyst. Return only valid JSON arrays.',
            capabilities: [],
            providerConfig: credentials.providerConfig,
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        })) {
            if (event.type === 'text_delta') parts.push(event.text);
            if (event.type === 'error') return [];
        }

        const text = parts.join('').trim()
            .replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '').trim();

        const start = text.indexOf('[');
        const end = text.lastIndexOf(']');
        if (start === -1 || end <= start) return [];

        try {
            const raw = JSON.parse(text.slice(start, end + 1)) as unknown[];
            return raw
                .filter((p): p is SkillChangeProposal =>
                    typeof (p as any).skillName === 'string' &&
                    typeof (p as any).change === 'string' &&
                    typeof (p as any).rationale === 'string' &&
                    typeof (p as any).confidence === 'number',
                )
                .map(p => ({
                    ...p,
                    sourceSessions: trajectories.map(t => t.sessionKey),
                }));
        } catch {
            return [];
        }
    }

    // ── Aggregate ──────────────────────────────────────────────────────────────

    aggregate(proposals: SkillChangeProposal[]): Map<string, SkillChangeProposal[]> {
        const bySkill = new Map<string, SkillChangeProposal[]>();
        for (const p of proposals) {
            const existing = bySkill.get(p.skillName) ?? [];
            existing.push(p);
            bySkill.set(p.skillName, existing);
        }
        return bySkill;
    }

    // ── Select ─────────────────────────────────────────────────────────────────

    select(grouped: Map<string, SkillChangeProposal[]>): SkillChangeProposal[] {
        const selected: SkillChangeProposal[] = [];
        for (const [, proposals] of grouped) {
            const avgConfidence = proposals.reduce((sum, p) => sum + p.confidence, 0) / proposals.length;
            if (avgConfidence >= CONFIDENCE_THRESHOLD) {
                // Merge: take the highest-confidence proposal as the canonical one
                const best = proposals.reduce((a, b) => a.confidence >= b.confidence ? a : b);
                selected.push(best);
            }
        }
        return selected;
    }

    // ── Gate ───────────────────────────────────────────────────────────────────

    /**
     * Persists selected proposals as a pending governance checkpoint.
     * Operators review and approve in the UI before any skill writes happen.
     * Returns the number of proposals queued.
     */
    async gate(orgId: string, proposals: SkillChangeProposal[]): Promise<number> {
        if (proposals.length === 0) return 0;

        // Find the most recent agent session for this org to attach the checkpoint to
        const session = await prisma.agentSession.findFirst({
            where: { task: { orgId } },
            orderBy: { startedAt: 'desc' },
            select: { id: true, sessionKey: true },
        });

        if (!session) {
            console.warn('[SkillOpt] No session found for org — cannot emit gate checkpoint.');
            return 0;
        }

        await prisma.agentEvent.create({
            data: {
                agentSession: { connect: { id: session.id } },
                eventType: 'HUMAN_CHECKPOINT_REQUIRED',
                payload: {
                    reason: 'SKILLOPT_GATE',
                    proposals,
                    orgId,
                    requiresApproval: true,
                } as any,
            },
        }).catch(() => {});

        console.log(`[SkillOpt] Gate: ${proposals.length} proposals queued for org ${orgId}.`);
        return proposals.length;
    }

    // ── Full pipeline ──────────────────────────────────────────────────────────

    async runForOrg(orgId: string): Promise<{ queued: number }> {
        const trajectories = await this.rollout(orgId);
        if (trajectories.length === 0) {
            console.log(`[SkillOpt] No trajectories for org ${orgId} — skipping.`);
            return { queued: 0 };
        }

        const proposals = await this.reflect(orgId, trajectories);
        const grouped = this.aggregate(proposals);
        const selected = this.select(grouped);
        const queued = await this.gate(orgId, selected);

        console.log(
            `[SkillOpt] Org ${orgId}: ${trajectories.length} trajectories → ` +
            `${proposals.length} proposals → ${queued} queued for approval.`,
        );
        return { queued };
    }
}
