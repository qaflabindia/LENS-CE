import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { fail, ok } from '../helpers.js';
import prisma from '../../../lib/prisma.js';
import { GrcCoverageService } from '../../../risk/grc-coverage.service.js';
import { isRiskModuleEnabled } from '../../../risk/risk-flag.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.GRC_QUERY_POSTURE,
        description: 'Read the organization\'s compliance posture: framework coverage, controls, evidence freshness, open findings, or the risk register. Use before collecting evidence or drafting a gap assessment.',
        inputSchema: {
            type: 'object',
            properties: {
                view: {
                    type: 'string',
                    enum: ['frameworks', 'coverage', 'controls', 'evidence', 'findings', 'risks'],
                    description: 'Which posture slice to read.',
                },
                frameworkVersionId: { type: 'string', description: 'Required for view=coverage.' },
            },
            required: ['view'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'evidence',
        maxOutputChars: 6000,
    },
    async (call) => {
        if (!(await isRiskModuleEnabled(call.orgId))) {
            return fail('The risk module is not enabled for this organization.', 'RISK_MODULE_DISABLED');
        }
        const input = call.input as { view: string; frameworkVersionId?: string };
        const orgId = call.orgId;

        switch (input.view) {
            case 'frameworks': {
                const frameworks = await prisma.grcFrameworkVersion.findMany({
                    where:  { orgId },
                    select: { id: true, frameworkKey: true, versionLabel: true, name: true, status: true },
                });
                return ok({ frameworks });
            }
            case 'coverage': {
                if (!input.frameworkVersionId) {
                    return fail('frameworkVersionId is required for view=coverage.', 'MISSING_FRAMEWORK');
                }
                const coverage = await GrcCoverageService.getCoverage(orgId, input.frameworkVersionId);
                if (!coverage) return fail('Framework not found.', 'FRAMEWORK_NOT_FOUND');
                return ok({
                    total:            coverage.total,
                    covered:          coverage.covered,
                    partiallyCovered: coverage.partiallyCovered,
                    gaps:             coverage.gaps,
                    gapRequirements:  coverage.requirements
                        .filter((r) => r.coverage === 'GAP')
                        .map((r) => ({ ref: r.ref, title: r.title })),
                });
            }
            case 'controls': {
                const controls = await prisma.grcControl.findMany({
                    where:  { orgId },
                    select: { id: true, name: true, domain: true, status: true, templateKey: true },
                });
                return ok({ controls });
            }
            case 'evidence': {
                const evidence = await prisma.grcEvidence.findMany({
                    where:  { orgId },
                    select: { id: true, name: true, state: true, controlId: true, collectedAt: true, dltTxId: true },
                });
                return ok({ evidence });
            }
            case 'findings': {
                const findings = await prisma.grcFinding.findMany({
                    where:  { orgId, status: { not: 'CLOSED' } },
                    select: { id: true, title: true, severity: true, status: true, controlId: true },
                });
                return ok({ findings });
            }
            case 'risks': {
                const risks = await prisma.grcRisk.findMany({
                    where:  { orgId },
                    select: {
                        id: true, title: true, category: true, status: true,
                        inherentScore: true, residualScore: true, appetiteBreach: true,
                    },
                    orderBy: { residualScore: 'desc' },
                });
                return ok({ risks });
            }
            default:
                return fail(`Unknown view "${input.view}".`, 'BAD_VIEW');
        }
    },
);
