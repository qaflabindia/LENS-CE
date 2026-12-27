/**
 * GRC / Risk-module demo fill for LENS Default Org.
 * Run: tsx scripts/seed-risk-demo.ts   (or install.sh --risk-demo)
 *
 * Drives the real service state machines (not raw inserts) so posture, coverage,
 * assurance, and residual scores compute exactly as they would in the product:
 *   Enables settings.risk.enabled for the org (the module is flag-gated; without
 *     this the seeded data below is invisible in the UI — see Master Setup).
 *   Framework deploy — TWO packs (SOC 2 + ISO/IEC 27001:2022 Annex A) → materialized
 *     controls → confirmed mappings. Several control templates (MFA, encryption at
 *     rest, backup/restore, incident response, security awareness, data retention)
 *     are shared by key across both packs, so those controls map to requirements in
 *     BOTH frameworks — the actual point of a multi-framework register: one control,
 *     multiple compliance obligations satisfied.
 *   Controls across every status: OPERATING (independently tested + self-attested),
 *     NEEDS_EVIDENCE (expired), NOT_IMPLEMENTED, FAILING (open HIGH finding)
 *   Evidence (fresh + expired) · control tests (design/operating)
 *   Findings (open · remediation · closed) · Risk register (all lifecycle states)
 *   Engagement Room: engagement + PBC requests (open + submitted)
 *
 * Idempotent: purges the org's prior GRC rows first, so re-runs don't duplicate.
 */

import dotenv from 'dotenv';
dotenv.config();

import prisma from '../src/lib/prisma.js';
import { GrcPackImportService, type GrcPackImportSummary } from '../src/risk/grc-pack-import.service.js';
import { GrcMappingService } from '../src/risk/grc-mapping.service.js';
import { GrcEvidenceService } from '../src/risk/grc-evidence.service.js';
import { GrcControlTestService } from '../src/risk/grc-control-test.service.js';
import { GrcFindingService } from '../src/risk/grc-finding.service.js';
import { GrcRiskService } from '../src/risk/grc-risk.service.js';
import { GrcEngagementService } from '../src/risk/grc-engagement.service.js';

const mappingService   = new GrcMappingService();
const evidenceService  = new GrcEvidenceService();
const controlTestService = new GrcControlTestService();
const findingService   = new GrcFindingService();
const riskService      = new GrcRiskService();
const engagementService = new GrcEngagementService();

const NOW = new Date();
const daysAgo   = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const daysAhead = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

async function purgeOrgGrc(orgId: string) {
    // FK-safe order: leaf children first, framework roots last.
    await prisma.grcAuditRequestMessage.deleteMany({ where: { orgId } });
    await prisma.grcAuditRequestEvidence.deleteMany({ where: { orgId } });
    await prisma.grcAuditRequest.deleteMany({ where: { orgId } });
    await prisma.grcEngagement.deleteMany({ where: { orgId } });
    await prisma.grcRiskAssessment.deleteMany({ where: { orgId } });
    await prisma.grcRiskControlLink.deleteMany({ where: { orgId } });
    await prisma.grcRisk.deleteMany({ where: { orgId } });
    await prisma.grcDispatch.deleteMany({ where: { orgId } });
    await prisma.grcFinding.deleteMany({ where: { orgId } });
    await prisma.grcEvidence.deleteMany({ where: { orgId } });
    await prisma.grcControlTest.deleteMany({ where: { orgId } });
    await prisma.grcControlRequirementMap.deleteMany({ where: { orgId } });
    await prisma.grcRequirement.deleteMany({ where: { orgId } });
    await prisma.grcControl.deleteMany({ where: { orgId } });
    await prisma.grcFrameworkVersion.deleteMany({ where: { orgId } });
}

async function main() {
    const org = await prisma.organization.findUniqueOrThrow({ where: { domain: 'lens.com' } });
    const orgId = org.id;

    const userByEmail = async (email: string) =>
        prisma.user.findFirstOrThrow({ where: { orgId, email }, select: { id: true, role: true } });
    const admin    = await userByEmail('admin@lens.com');
    const reviewer = await userByEmail('reviewer@lens.com');
    const doer     = await userByEmail('doer@lens.com');
    const client   = await userByEmail('client@lens.com');

    console.log(`Org: ${org.name} (${orgId})`);

    console.log('\n── Enabling risk module ──');
    const existingSettings = (org.settings as Record<string, unknown> | null) ?? {};
    const existingRisk = (existingSettings.risk ?? {}) as Record<string, unknown>;
    await prisma.organization.update({
        where: { id: orgId },
        data: { settings: { ...existingSettings, risk: { ...existingRisk, enabled: true } } },
    });
    console.log('  ✓ settings.risk.enabled = true (the module is flag-gated — without this the data below is invisible in the UI)');

    console.log('\n── Purging prior GRC data ──');
    await purgeOrgGrc(orgId);
    console.log('  ✓ purged');

    // ── 1. Deploy framework packs (materializes controls) ──────────────────────
    // Several control-template keys are shared across the two packs (MFA,
    // encryption at rest, backup/restore, incident response, security awareness,
    // data retention) — GrcPackImportService reuses the existing control rather
    // than duplicating it, so those controls end up mapped to requirements in
    // BOTH frameworks. That's the point of a multi-framework register: one
    // control satisfying more than one compliance obligation.
    const FRAMEWORK_PACKS = ['soc2-2017-tsc', 'iso27001-2022-annex-a'] as const;
    const frameworkSummaries: GrcPackImportSummary[] = [];
    for (const packKey of FRAMEWORK_PACKS) {
        console.log(`\n── Deploying framework pack: ${packKey} ──`);
        const pack = await GrcPackImportService.loadBuiltinPack(packKey);
        const summary = await GrcPackImportService.importPack(orgId, pack, {
            createdById:         admin.id,
            materializeControls: true,
            reviewAssigneeId:    reviewer.id,
        });
        console.log(`  ✓ ${summary.name}: ${summary.requirementCount} requirements · ${summary.materializedControlCount} new controls · ${summary.proposedMappingCount} proposed mappings`);
        frameworkSummaries.push(summary);
    }

    // ── 2. Confirm all proposed control→requirement mappings, per framework ───
    let confirmedCount = 0;
    for (const summary of frameworkSummaries) {
        const proposed = await mappingService.list(orgId, summary.frameworkVersionId, 'PROPOSED');
        for (const m of proposed) await mappingService.confirm(orgId, m.id, admin.id);
        confirmedCount += proposed.length;
    }
    console.log(`  ✓ confirmed ${confirmedCount} mappings across ${frameworkSummaries.length} frameworks`);

    // ── 3. Controls: owners + evidence + tests across every status ────────────
    const controls = await prisma.grcControl.findMany({
        where: { orgId }, orderBy: { name: 'asc' }, select: { id: true, name: true },
    });
    // Owner = doer (control tester must differ from owner; reviewer tests).
    await prisma.grcControl.updateMany({ where: { orgId }, data: { ownerId: doer.id } });

    // Profile per control index. 14 controls in the SOC 2 starter subset.
    type Profile = 'TESTED' | 'SELF_ATTESTED' | 'NEEDS_EVIDENCE' | 'NOT_IMPLEMENTED' | 'FAILING';
    const profileFor = (i: number, n: number): Profile => {
        if (i === n - 1) return 'NOT_IMPLEMENTED';
        if (i === n - 2) return 'FAILING';
        if (i === n - 3 || i === n - 4) return 'NEEDS_EVIDENCE';
        if (i === n - 5 || i === n - 6) return 'SELF_ATTESTED';
        return 'TESTED';
    };

    let evidenceCount = 0, testCount = 0;
    const freshEvidenceIds: string[] = [];
    for (let i = 0; i < controls.length; i++) {
        const c = controls[i];
        const profile = profileFor(i, controls.length);
        if (profile === 'NOT_IMPLEMENTED') continue;

        const expired = profile === 'NEEDS_EVIDENCE';
        const ev = await evidenceService.attach({
            orgId, controlId: c.id,
            name: `${c.name} — ${expired ? 'FY25 sample (stale)' : 'FY26 Q2 sample'}`,
            source: i % 3 === 0 ? 'LINK' : 'MANUAL',
            refreshIntervalDays: 180,
            collectedAt: expired ? daysAgo(260) : daysAgo(20),
            ownerId: doer.id,
            actorId: doer.id,
            actor: 'HUMAN_PROXY',
        });
        evidenceCount++;
        if (ev && !expired) freshEvidenceIds.push(ev.id);

        if (profile === 'TESTED') {
            await controlTestService.record({
                orgId, controlId: c.id, testType: 'DESIGN', result: 'EFFECTIVE',
                periodStart: daysAgo(120), periodEnd: daysAgo(100), testerId: reviewer.id,
                rationale: 'Design walkthrough performed; control design meets the criterion.',
            });
            await controlTestService.record({
                orgId, controlId: c.id, testType: 'OPERATING', result: 'EFFECTIVE',
                periodStart: daysAgo(90), periodEnd: daysAgo(15), testerId: reviewer.id,
                rationale: 'Sample of 25 items tested with no exceptions.',
                samplingNote: '25 of population; attribute sampling, 0 deviations.',
            });
            testCount += 2;
        }
    }
    console.log(`  ✓ ${evidenceCount} evidence · ${testCount} control tests`);

    // ── 4. Findings: open (HIGH, drives FAILING) · remediation · closed ───────
    const failingControl = controls[controls.length - 2];
    const openHigh = await findingService.create({
        orgId, title: `Access review not completed for ${failingControl.name}`,
        severity: 'HIGH', source: 'Operating effectiveness test', verifierId: reviewer.id,
        controlId: failingControl.id,
        description: 'Quarterly access review evidence missing for two of three months in scope.',
        rootCause: 'Owner offboarding left the review unassigned for one quarter.',
    });

    const remediating = await findingService.create({
        orgId, title: 'Backup restore test overdue', severity: 'MEDIUM',
        source: 'Internal audit', verifierId: reviewer.id, controlId: controls[controls.length - 3].id,
        description: 'Restore drill not evidenced this period.',
    });
    if (remediating) {
        await findingService.dispatchRemediation({
            orgId, findingId: remediating.id, title: 'Run and evidence a backup restore drill',
            assigneeId: doer.id, createdById: admin.id, dueDate: daysAhead(21),
            description: 'Perform a full restore in staging and attach the runbook output as evidence.',
        });
    }

    const lowClosed = await findingService.create({
        orgId, title: 'Minor policy version mismatch', severity: 'LOW',
        source: 'Self review', verifierId: reviewer.id, controlId: controls[0].id,
        description: 'Policy header showed prior revision date.',
    });
    if (lowClosed) await findingService.close(orgId, lowClosed.id, reviewer.id);
    console.log(`  ✓ findings: open HIGH${openHigh ? '' : ' (skipped)'} · remediation · closed`);

    // ── 5. Risk register: full lifecycle ──────────────────────────────────────
    const mkRisk = (title: string, category: string, controlIdx: number[]) =>
        riskService.create({
            orgId, title, description: `${title} — tracked on the enterprise risk register.`,
            category, ownerId: doer.id,
            controlIds: controlIdx.map(i => controls[i].id), reviewIntervalDays: 90,
        });

    const rIdentified = await mkRisk('Unauthorized access to customer data', 'Security', [0, 1]);
    const rAssessed   = await mkRisk('Service availability below SLA', 'Availability', [2]);
    const rTreatment  = await mkRisk('Vendor concentration risk', 'Operational', [3, 4]);
    const rAccepted   = await mkRisk('Residual phishing exposure', 'Security', [5]);
    const rClosed     = await mkRisk('Legacy TLS ciphers in use', 'Compliance', [6]);

    // IDENTIFIED: rIdentified left un-assessed.
    if (rAssessed) await riskService.assess({ orgId, riskId: rAssessed.id, likelihood: 3, impact: 4, rationale: 'Two SLA breaches in the last two quarters.', assessorId: reviewer.id });
    if (rTreatment) {
        await riskService.assess({ orgId, riskId: rTreatment.id, likelihood: 4, impact: 4, rationale: 'Single-vendor dependency for core processing.', assessorId: reviewer.id });
        await riskService.setTreatment(orgId, rTreatment.id, 'MITIGATE');
    }
    if (rAccepted) {
        await riskService.assess({ orgId, riskId: rAccepted.id, likelihood: 2, impact: 2, rationale: 'Low residual after MFA rollout and training.', assessorId: reviewer.id });
        await riskService.accept(orgId, rAccepted.id, admin.id, admin.role, 'Within appetite post-controls; revisit next cycle.', 180);
    }
    if (rClosed) {
        await riskService.assess({ orgId, riskId: rClosed.id, likelihood: 1, impact: 2, rationale: 'Ciphers disabled fleet-wide.', assessorId: reviewer.id });
        await riskService.close(orgId, rClosed.id, admin.id, 'Remediated — legacy ciphers removed and verified.');
    }
    console.log('  ✓ risks: identified · assessed · under-treatment · accepted · closed');

    // ── 6. Engagement Room: engagement + PBC requests ─────────────────────────
    const engagement = await engagementService.create({
        orgId, name: 'SOC 2 Type II — FY26', firm: 'Ashwood & Clarke LLP',
        periodStart: daysAgo(120), periodEnd: daysAhead(240),
        auditorUserId: client.id, accessExpiresAt: daysAhead(260),
    });
    let requestCount = 0, submittedCount = 0;
    if (engagement) {
        const reqSpecs = [
            { title: 'Access control policy and last two access reviews', ref: 'PBC-01' },
            { title: 'Change management tickets for Q2 releases',          ref: 'PBC-02' },
            { title: 'Encryption configuration for data at rest',          ref: 'PBC-03' },
            { title: 'Backup and restore drill evidence',                  ref: 'PBC-04' },
        ];
        for (let i = 0; i < reqSpecs.length; i++) {
            const r = await engagementService.createRequest({
                orgId, engagementId: engagement.id, title: reqSpecs[i].title,
                assigneeId: doer.id, createdById: admin.id, ref: reqSpecs[i].ref, dueAt: daysAhead(14 + i * 7),
            });
            requestCount++;
            // Submit the first two with real evidence attached.
            if (r && i < 2 && freshEvidenceIds.length >= 2) {
                await engagementService.submitRequest(orgId, r.id, doer.id, [freshEvidenceIds[i]]);
                submittedCount++;
            }
        }
    }
    console.log(`  ✓ engagement + ${requestCount} PBC requests (${submittedCount} submitted)`);

    console.log('\n✅ GRC demo data complete');
    console.log('─────────────────────────────────────────────');
    const [ctl, ev, fnd, rsk, eng] = await Promise.all([
        prisma.grcControl.count({ where: { orgId } }),
        prisma.grcEvidence.count({ where: { orgId } }),
        prisma.grcFinding.count({ where: { orgId } }),
        prisma.grcRisk.count({ where: { orgId } }),
        prisma.grcEngagement.count({ where: { orgId } }),
    ]);
    const byStatus = await prisma.grcControl.groupBy({ by: ['status'], where: { orgId }, _count: { id: true } });
    console.log(`Controls: ${ctl}  (${byStatus.map(s => `${s.status}:${s._count.id}`).join(' · ')})`);
    console.log(`Evidence: ${ev} · Findings: ${fnd} · Risks: ${rsk} · Engagements: ${eng}`);
}

// Explicit exit on both paths: this script imports real application service
// modules (TaskService, GrcEngagementService, ...) that pull in a large
// transitive graph (queues, the ledger client, etc.). Something in that graph
// leaves a handle registered on the event loop as an import side effect, so
// relying on natural drain-to-exit after main() resolves hangs indefinitely
// even though the seed's own DB work has already committed successfully.
main()
    .then(async () => { await prisma.$disconnect(); process.exit(0); })
    .catch(async (e) => { console.error(e); await prisma.$disconnect().catch(() => {}); process.exit(1); });
