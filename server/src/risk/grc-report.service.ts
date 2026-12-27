import prisma from '../lib/prisma.js';
import { riskBand } from './grc-assurance.js';
import { GrcCoverageService } from './grc-coverage.service.js';
import { controlAssurance } from './grc-freshness.js';
import { getInternalAuditorId } from './risk-flag.js';

/**
 * Committee posture pack (R7): one JSON document reconciling coverage,
 * control assurance, the register by band, acceptances in force, and
 * remediation SLA breaches — every number traceable to a list.
 */
export class GrcReportService {
    static async posturePack(orgId: string) {
        const now = new Date();

        const frameworkRows = await prisma.grcFrameworkVersion.findMany({
            where:  { orgId, status: 'ACTIVE' },
            select: { id: true, name: true, frameworkKey: true, versionLabel: true },
        });
        const frameworks = [];
        for (const fw of frameworkRows) {
            const coverage = await GrcCoverageService.getCoverage(orgId, fw.id);
            frameworks.push({
                id:           fw.id,
                name:         fw.name,
                frameworkKey: fw.frameworkKey,
                versionLabel: fw.versionLabel,
                ...(coverage ? {
                    total:                      coverage.total,
                    covered:                    coverage.covered,
                    coveredIndependentlyTested: coverage.coveredIndependentlyTested,
                    partiallyCovered:           coverage.partiallyCovered,
                    gaps:                       coverage.gaps,
                } : {}),
            });
        }

        const controls = await prisma.grcControl.findMany({
            where:  { orgId },
            select: {
                status: true,
                tests:  {
                    where:   { testType: 'OPERATING' },
                    orderBy: { createdAt: 'desc' },
                    take:    1,
                    select:  { result: true, periodEnd: true },
                },
            },
        });
        const countBy = <T extends string>(values: T[]): Record<string, number> =>
            values.reduce<Record<string, number>>((acc, v) => {
                acc[v] = (acc[v] ?? 0) + 1;
                return acc;
            }, {});

        const risks = await prisma.grcRisk.findMany({
            where:  { orgId, status: { not: 'CLOSED' } },
            select: {
                id: true, title: true, category: true, status: true, treatment: true,
                residualScore: true, appetiteBreach: true, acceptedUntil: true, ownerId: true,
            },
            orderBy: { residualScore: 'desc' },
        });
        const acceptances = risks
            .filter((r) => r.status === 'ACCEPTED')
            .map((r) => ({
                id:            r.id,
                title:         r.title,
                residualScore: r.residualScore,
                appetiteBreach: r.appetiteBreach,
                acceptedUntil: r.acceptedUntil,
                expiringWithin90d: r.acceptedUntil !== null
                    && r.acceptedUntil.getTime() - now.getTime() <= 90 * 24 * 60 * 60 * 1000,
            }));

        const openFindings = await prisma.grcFinding.findMany({
            where:  { orgId, status: { not: 'CLOSED' } },
            select: { id: true, severity: true },
        });
        const remediationDispatches = await prisma.grcDispatch.findMany({
            where:  { orgId, subjectType: 'REMEDIATION' },
            select: { taskId: true, subjectId: true },
        });
        const overdueRemediations = remediationDispatches.length > 0
            ? await prisma.task.count({
                where: {
                    id:      { in: remediationDispatches.map((d) => d.taskId) },
                    dueDate: { lt: now },
                    status:  { in: ['PENDING', 'IN_PROGRESS', 'REVIEW', 'PENDING_REVIEW', 'ON_HOLD'] },
                },
            })
            : 0;

        const evidence = await prisma.grcEvidence.findMany({
            where:  { orgId },
            select: { state: true },
        });

        return {
            generatedAt: now.toISOString(),
            frameworks,
            controls: {
                total:       controls.length,
                byStatus:    countBy(controls.map((c) => c.status)),
                byAssurance: countBy(controls.map((c) =>
                    controlAssurance({ latestOperatingTest: c.tests[0] ?? null, now }))),
            },
            risks: {
                open:          risks.length,
                byBand:        countBy(risks.map((r) => riskBand(r.residualScore))),
                aboveAppetite: risks.filter((r) => r.appetiteBreach).map((r) => ({
                    id: r.id, title: r.title, category: r.category,
                    residualScore: r.residualScore, status: r.status, treatment: r.treatment,
                })),
                acceptancesInForce: acceptances,
            },
            findings: {
                open:                openFindings.length,
                bySeverity:          countBy(openFindings.map((f) => f.severity)),
                overdueRemediations,
            },
            evidence: {
                total:   evidence.length,
                byState: countBy(evidence.map((e) => e.state)),
            },
        };
    }

    /**
     * Assurance map (P4): per control, which line actually vouches for it —
     * owner self-attestation, an ad-hoc Reviewer test, or the internal-audit
     * persona's independent test — and when. Meaningful now that a control
     * can genuinely be tested by more than one distinct assurance function.
     */
    static async assuranceMap(orgId: string) {
        const now = new Date();
        const internalAuditorId = await getInternalAuditorId(orgId);
        const controls = await prisma.grcControl.findMany({
            where:  { orgId },
            select: {
                id: true, name: true, ownerId: true, status: true,
                reviewIntervalDays: true, auditIntervalDays: true,
                tests: {
                    orderBy: { createdAt: 'desc' },
                    take:    1,
                    select:  { testType: true, result: true, testerId: true, createdAt: true },
                },
            },
            orderBy: { name: 'asc' },
        });

        const testerIds = [...new Set(controls.flatMap((c) => (c.tests[0] ? [c.tests[0].testerId] : [])))];
        const testers = testerIds.length > 0
            ? await prisma.user.findMany({ where: { id: { in: testerIds } }, select: { id: true, role: true, firstName: true, lastName: true, email: true } })
            : [];
        const testerById = new Map(testers.map((t) => [t.id, t]));

        return controls.map((c) => {
            const latest = c.tests[0] ?? null;
            const tester = latest ? testerById.get(latest.testerId) : null;
            return {
                controlId:         c.id,
                name:              c.name,
                status:            c.status,
                assurance:         controlAssurance({
                    latestOperatingTest: latest && latest.testType === 'OPERATING'
                        ? { result: latest.result, periodEnd: latest.createdAt }
                        : null,
                    now,
                }),
                inAttestationCycle: c.reviewIntervalDays !== null,
                inAuditUniverse:    c.auditIntervalDays !== null,
                lastTest: latest ? {
                    testType:   latest.testType,
                    result:     latest.result,
                    at:         latest.createdAt,
                    testerId:   latest.testerId,
                    testerRole: tester?.role ?? null,
                    testerName: tester ? ([tester.firstName, tester.lastName].filter(Boolean).join(' ') || tester.email) : null,
                    // The named internal auditor is a distinct assurance
                    // provider from any other Reviewer who happened to test
                    // this control ad hoc (R2) — the map's whole point.
                    provider: latest.testerId === internalAuditorId
                        ? 'Internal Audit' as const
                        : latest.testerId === c.ownerId
                            ? 'Owner' as const
                            : 'Independent (ad hoc)' as const,
                } : null,
            };
        });
    }
}
