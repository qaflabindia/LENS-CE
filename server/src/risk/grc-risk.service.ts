import prisma from '../lib/prisma.js';
import { TaskService } from '../services/task.service.js';
import { GRC_LEDGER_EVENTS } from './constants.js';
import { acceptanceExpiry, needsSovereignAcceptance, type GrcTreatment } from './grc-assurance.js';
import { GrcAttestationService, hashCanonical } from './grc-attestation.service.js';
import { recomputeRiskResidual } from './grc-risk-recompute.js';
import {
    computeResidual,
    DEFAULT_APPETITE_THRESHOLD,
    inherentScore,
    isAppetiteBreach,
    RISK_METHOD_VERSION,
} from './grc-risk-scoring.js';
import { getAppetiteThreshold, getSovereignAcceptanceBand } from './risk-flag.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface GrcCreateRiskParams {
    orgId:               string;
    title:               string;
    description:         string;
    category:            string;
    ownerId:             string;
    controlIds?:         string[];
    reviewIntervalDays?: number;
}

export interface GrcAssessRiskParams {
    orgId:      string;
    riskId:     string;
    likelihood: number;
    impact:     number;
    rationale:  string;
    assessorId: string;
}

export type GrcAcceptResult =
    | { ok: true; risk: { id: string; status: string; residualScore: number } }
    | { ok: false; reason: string };

export class GrcRiskService {
    constructor(private readonly attestation = new GrcAttestationService()) {}

    async create(params: GrcCreateRiskParams) {
        const controlIds = [...new Set(params.controlIds ?? [])];
        if (controlIds.length > 0) {
            const owned = await prisma.grcControl.count({
                where: { id: { in: controlIds }, orgId: params.orgId },
            });
            if (owned !== controlIds.length) return null;
        }
        return prisma.grcRisk.create({
            data: {
                orgId:              params.orgId,
                title:              params.title,
                description:        params.description,
                category:           params.category,
                ownerId:            params.ownerId,
                reviewIntervalDays: params.reviewIntervalDays ?? null,
                controls: {
                    create: controlIds.map((controlId) => ({ orgId: params.orgId, controlId })),
                },
            },
            include: { controls: { select: { controlId: true } } },
        });
    }

    async list(orgId: string, status?: 'IDENTIFIED' | 'ASSESSED' | 'UNDER_TREATMENT' | 'ACCEPTED' | 'CLOSED') {
        return prisma.grcRisk.findMany({
            where:   { orgId, ...(status ? { status } : {}) },
            include: { controls: { select: { control: { select: { id: true, name: true, status: true } } } } },
            orderBy: [{ residualScore: 'desc' }, { createdAt: 'asc' }],
        });
    }

    async get(orgId: string, riskId: string) {
        return prisma.grcRisk.findFirst({
            where:   { id: riskId, orgId },
            include: {
                controls:    { select: { control: { select: { id: true, name: true, status: true } } } },
                assessments: { orderBy: { createdAt: 'desc' } },
            },
        });
    }

    async assess(params: GrcAssessRiskParams) {
        const risk = await prisma.grcRisk.findFirst({
            where:   { id: params.riskId, orgId: params.orgId, status: { not: 'CLOSED' } },
            include: { controls: { select: { control: { select: { status: true } } } } },
        });
        if (!risk) return null;

        const inherent = inherentScore(params.likelihood, params.impact);
        const residual = computeResidual(inherent, risk.controls.map((l) => l.control.status));
        const threshold = await getAppetiteThreshold(params.orgId, DEFAULT_APPETITE_THRESHOLD, risk.category);
        const breach = isAppetiteBreach(residual, threshold);

        const payloadHash = hashCanonical({
            riskId:        risk.id,
            likelihood:    params.likelihood,
            impact:        params.impact,
            inherent,
            residual,
            methodVersion: RISK_METHOD_VERSION,
        });

        const assessment = await prisma.grcRiskAssessment.create({
            data: {
                orgId:         params.orgId,
                riskId:        risk.id,
                likelihood:    params.likelihood,
                impact:        params.impact,
                inherentScore: inherent,
                residualScore: residual,
                methodVersion: RISK_METHOD_VERSION,
                rationale:     params.rationale,
                assessorId:    params.assessorId,
                payloadHash,
                eventType:     GRC_LEDGER_EVENTS.RISK_ASSESSED,
            },
        });

        await prisma.grcRisk.update({
            where: { id: risk.id },
            data:  {
                status:         risk.status === 'IDENTIFIED' ? 'ASSESSED' : risk.status,
                inherentScore:  inherent,
                residualScore:  residual,
                appetiteBreach: breach,
                ...(risk.reviewIntervalDays
                    ? { nextReviewAt: new Date(Date.now() + risk.reviewIntervalDays * DAY_MS) }
                    : {}),
            },
        });

        await this.attestation.attest({
            orgId:         params.orgId,
            eventType:     GRC_LEDGER_EVENTS.RISK_ASSESSED,
            subject:       { entity: 'risk', id: risk.id },
            previousState: risk.status,
            newState:      'ASSESSED',
            maker:         params.assessorId,
            actor:         'HUMAN_PROXY',
            riskLevel:     breach ? 'HIGH' : 'MEDIUM',
            payloadHash,
            policyVersion: 'appetite-v1',
            policyHash:    hashCanonical({ appetiteThreshold: threshold }),
            anchorTarget:  { model: 'riskAssessment', id: assessment.id },
        });

        return prisma.grcRiskAssessment.findUnique({ where: { id: assessment.id } });
    }

    /**
     * Acceptance is governance-terminal: approver must not be the risk owner
     * (maker-checker), an assessment must exist, and a residual above the org
     * appetite demands an explicit waiver justification. The acceptance itself
     * is an append-only assessment row carrying the anchor, attested
     * anchor-required on the ledger.
     */
    async accept(
        orgId: string,
        riskId: string,
        callerId: string,
        callerRole: string,
        waiverJustification?: string,
        acceptUntilDays?: number,
    ): Promise<GrcAcceptResult> {
        const risk = await prisma.grcRisk.findFirst({
            where:   { id: riskId, orgId },
            include: { assessments: { orderBy: { createdAt: 'desc' }, take: 1 } },
        });
        if (!risk) return { ok: false, reason: 'Risk not found' };
        if (risk.status === 'CLOSED') return { ok: false, reason: 'Risk is closed' };
        if (risk.status === 'ACCEPTED') return { ok: false, reason: 'Risk is already accepted' };
        if (risk.assessments.length === 0) return { ok: false, reason: 'Risk must be assessed before acceptance' };
        if (callerId === risk.ownerId) {
            return { ok: false, reason: 'The risk owner cannot accept their own risk' };
        }
        if (risk.appetiteBreach && !waiverJustification?.trim()) {
            return { ok: false, reason: 'Residual exceeds the org risk appetite — a waiver justification is required' };
        }
        const band = await getSovereignAcceptanceBand(orgId);
        if (needsSovereignAcceptance(risk.residualScore, band) && callerRole !== 'SOVEREIGN_ADMIN') {
            return { ok: false, reason: `Residual ${risk.residualScore} exceeds the Hub acceptance authority band (${band}) — Sovereign Admin approval is required` };
        }

        const latest = risk.assessments[0];
        const threshold = await getAppetiteThreshold(orgId, DEFAULT_APPETITE_THRESHOLD, risk.category);
        const acceptedAt = new Date();
        const rationale = risk.appetiteBreach
            ? `Accepted above appetite (threshold ${threshold}). Waiver: ${waiverJustification!.trim()}`
            : (waiverJustification?.trim() || 'Accepted within org risk appetite.');

        const payloadHash = hashCanonical({
            riskId:        risk.id,
            inherent:      latest.inherentScore,
            residual:      risk.residualScore,
            appetiteBreach: risk.appetiteBreach,
            acceptedAt:    acceptedAt.toISOString(),
        });

        const acceptance = await prisma.grcRiskAssessment.create({
            data: {
                orgId,
                riskId:        risk.id,
                likelihood:    latest.likelihood,
                impact:        latest.impact,
                inherentScore: latest.inherentScore,
                residualScore: risk.residualScore,
                methodVersion: latest.methodVersion,
                rationale,
                assessorId:    callerId,
                payloadHash,
                eventType:     GRC_LEDGER_EVENTS.RISK_ACCEPTED,
            },
        });

        // Acceptance is never permanent: it carries an expiry, after which the
        // sweep returns the risk to ASSESSED and dispatches a re-review.
        const updated = await prisma.grcRisk.update({
            where: { id: risk.id },
            data:  {
                status:        'ACCEPTED',
                treatment:     'ACCEPT',
                acceptedUntil: acceptanceExpiry(acceptedAt, acceptUntilDays),
            },
        });

        await this.attestation.attest({
            orgId,
            eventType:     GRC_LEDGER_EVENTS.RISK_ACCEPTED,
            subject:       { entity: 'risk', id: risk.id },
            previousState: risk.status,
            newState:      'ACCEPTED',
            maker:         risk.ownerId,
            checker:       callerId,
            actor:         'HUMAN_PROXY',
            riskLevel:     risk.appetiteBreach ? 'CRITICAL' : 'MEDIUM',
            payloadHash,
            policyVersion: 'appetite-v1',
            policyHash:    hashCanonical({ appetiteThreshold: threshold }),
            anchorTarget:  { model: 'riskAssessment', id: acceptance.id },
        });

        return { ok: true, risk: updated };
    }

    /**
     * Review-cadence sweep (shares the periodic scan job): risks past
     * nextReviewAt get a reassessment task dispatched to their owner, deduped
     * through GrcDispatch against open tasks.
     */
    async runReviewSweep(now = new Date()): Promise<number> {
        const enabledOrgs = await prisma.organization.findMany({
            where:  { settings: { path: ['risk', 'enabled'], equals: true } },
            select: { id: true },
        });
        if (enabledOrgs.length === 0) return 0;

        // Expired acceptances re-enter the review cycle before the due query
        // runs, so the same sweep dispatches their reassessment Mission.
        await prisma.grcRisk.updateMany({
            where: {
                orgId:         { in: enabledOrgs.map((o) => o.id) },
                status:        'ACCEPTED',
                acceptedUntil: { lte: now },
            },
            data: { status: 'ASSESSED', nextReviewAt: now },
        });

        const due = await prisma.grcRisk.findMany({
            where: {
                orgId:        { in: enabledOrgs.map((o) => o.id) },
                nextReviewAt: { lte: now },
                status:       { notIn: ['CLOSED'] },
            },
            select: { id: true, orgId: true, title: true, ownerId: true, reviewIntervalDays: true },
        });

        let dispatched = 0;
        for (const risk of due) {
            if (await this.hasOpenReviewTask(risk.orgId, risk.id)) continue;
            const task = await TaskService.createRequest(risk.orgId, risk.ownerId, {
                title:       `Reassess risk — ${risk.title}`,
                description: `The periodic review for risk "${risk.title}" is due. Reassess likelihood and impact; the residual score and appetite check recompute on assessment.`,
                type:        'ADHOC',
                priority:    'MEDIUM',
                assignedTo:  risk.ownerId,
            });
            if (!('id' in task)) continue;
            await prisma.grcDispatch.create({
                data: {
                    orgId:       risk.orgId,
                    taskId:      task.id,
                    subjectType: 'RISK_REVIEW',
                    subjectId:   risk.id,
                },
            });
            await prisma.grcRisk.update({
                where: { id: risk.id },
                data:  {
                    nextReviewAt: risk.reviewIntervalDays
                        ? new Date(now.getTime() + risk.reviewIntervalDays * DAY_MS)
                        : null,
                },
            });
            dispatched += 1;
        }
        return dispatched;
    }

    /**
     * ISO 31000 treatment options beyond acceptance. ACCEPT is set only by the
     * governed accept() path; MITIGATE moves an assessed risk under treatment
     * (execution rides linked controls and remediation Missions).
     */
    async setTreatment(
        orgId: string,
        riskId: string,
        treatment: Exclude<GrcTreatment, 'ACCEPT'>,
    ) {
        const risk = await prisma.grcRisk.findFirst({
            where:  { id: riskId, orgId, status: { notIn: ['CLOSED', 'ACCEPTED'] } },
            select: { id: true, status: true },
        });
        if (!risk) return null;
        return prisma.grcRisk.update({
            where: { id: risk.id },
            data:  {
                treatment,
                // MITIGATE always advances an active risk toward treatment,
                // whether or not it had been formally assessed first — a risk
                // sitting at IDENTIFIED must not silently ignore the call.
                status: treatment === 'MITIGATE' && risk.status !== 'UNDER_TREATMENT'
                    ? 'UNDER_TREATMENT'
                    : risk.status,
            },
        });
    }

    /** Retiring a risk (e.g. AVOID realized) — maker-checker like acceptance. */
    async close(
        orgId: string,
        riskId: string,
        callerId: string,
        rationale: string,
    ): Promise<GrcAcceptResult> {
        const risk = await prisma.grcRisk.findFirst({
            where:   { id: riskId, orgId },
            include: { assessments: { orderBy: { createdAt: 'desc' }, take: 1 } },
        });
        if (!risk) return { ok: false, reason: 'Risk not found' };
        if (risk.status === 'CLOSED') return { ok: false, reason: 'Risk is already closed' };
        if (callerId === risk.ownerId) {
            return { ok: false, reason: 'The risk owner cannot close their own risk' };
        }

        const latest = risk.assessments[0];
        const closedAt = new Date();
        const payloadHash = hashCanonical({
            riskId:   risk.id,
            residual: risk.residualScore,
            closedAt: closedAt.toISOString(),
        });
        const closure = await prisma.grcRiskAssessment.create({
            data: {
                orgId,
                riskId:        risk.id,
                likelihood:    latest?.likelihood ?? 0,
                impact:        latest?.impact ?? 0,
                inherentScore: latest?.inherentScore ?? risk.inherentScore,
                residualScore: risk.residualScore,
                methodVersion: latest?.methodVersion ?? 'unassessed',
                rationale,
                assessorId:    callerId,
                payloadHash,
                eventType:     GRC_LEDGER_EVENTS.RISK_TREATMENT_CLOSED,
            },
        });
        const updated = await prisma.grcRisk.update({
            where: { id: risk.id },
            data:  { status: 'CLOSED' },
        });
        await this.attestation.attest({
            orgId,
            eventType:     GRC_LEDGER_EVENTS.RISK_TREATMENT_CLOSED,
            subject:       { entity: 'risk', id: risk.id },
            previousState: risk.status,
            newState:      'CLOSED',
            maker:         risk.ownerId,
            checker:       callerId,
            actor:         'HUMAN_PROXY',
            riskLevel:     'MEDIUM',
            payloadHash,
            anchorTarget:  { model: 'riskAssessment', id: closure.id },
        });
        return { ok: true, risk: updated };
    }

    async recompute(orgId: string, riskId: string): Promise<boolean> {
        return recomputeRiskResidual(orgId, riskId);
    }

    private async hasOpenReviewTask(orgId: string, riskId: string): Promise<boolean> {
        const dispatches = await prisma.grcDispatch.findMany({
            where:  { orgId, subjectType: 'RISK_REVIEW', subjectId: riskId },
            select: { taskId: true },
        });
        if (dispatches.length === 0) return false;
        const open = await prisma.task.count({
            where: {
                id:     { in: dispatches.map((d) => d.taskId) },
                status: { in: ['PENDING', 'IN_PROGRESS', 'REVIEW', 'PENDING_REVIEW', 'ON_HOLD'] },
            },
        });
        return open > 0;
    }
}
