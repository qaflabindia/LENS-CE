import prisma from '../lib/prisma.js';
import { controlAssurance, type GrcControlAssurance } from './grc-freshness.js';

export type GrcRequirementCoverage = 'COVERED' | 'PARTIAL' | 'GAP';

export interface CoverageMappingInput {
    strength:          'FULL' | 'PARTIAL';
    status:            string;
    controlStatus:     string;
    controlAssurance?: GrcControlAssurance;
}

export interface CoverageRequirementInput {
    requirementId: string;
    ref:           string;
    title:         string;
    mappings:      CoverageMappingInput[];
}

export interface CoverageRequirementResult {
    requirementId: string;
    ref:           string;
    title:         string;
    coverage:      GrcRequirementCoverage;
    /** Best assurance among the full mappings that grant coverage (R3). */
    assurance:     GrcControlAssurance | null;
}

export interface CoverageSummary {
    total:                      number;
    covered:                    number;
    coveredIndependentlyTested: number;
    partiallyCovered:           number;
    gaps:                       number;
    requirements:               CoverageRequirementResult[];
}

// A mapping only contributes coverage when confirmed AND its control is
// implemented and not failing (adaptation plan §3 — discrete counts that
// reconcile exactly against this requirement list, no fractional index).
const ELIGIBLE_CONTROL_STATUSES = new Set(['OPERATING', 'NEEDS_EVIDENCE']);

const ASSURANCE_RANK: Record<GrcControlAssurance, number> = {
    INDEPENDENTLY_TESTED: 2,
    TEST_STALE:           1,
    SELF_ATTESTED:        0,
};

export function computeCoverage(rows: CoverageRequirementInput[]): CoverageSummary {
    const requirements = rows.map((row): CoverageRequirementResult => {
        const eligible = row.mappings.filter(
            (m) => m.status === 'CONFIRMED' && ELIGIBLE_CONTROL_STATUSES.has(m.controlStatus),
        );
        const fullMappings = eligible.filter((m) => m.strength === 'FULL');
        const coverage: GrcRequirementCoverage = fullMappings.length > 0
            ? 'COVERED'
            : eligible.length > 0 ? 'PARTIAL' : 'GAP';
        const assurance = coverage === 'COVERED'
            ? fullMappings
                .map((m) => m.controlAssurance ?? 'SELF_ATTESTED')
                .sort((a, b) => ASSURANCE_RANK[b] - ASSURANCE_RANK[a])[0]
            : null;
        return { requirementId: row.requirementId, ref: row.ref, title: row.title, coverage, assurance };
    });
    return {
        total:                      requirements.length,
        covered:                    requirements.filter((r) => r.coverage === 'COVERED').length,
        coveredIndependentlyTested: requirements.filter((r) => r.assurance === 'INDEPENDENTLY_TESTED').length,
        partiallyCovered:           requirements.filter((r) => r.coverage === 'PARTIAL').length,
        gaps:                       requirements.filter((r) => r.coverage === 'GAP').length,
        requirements,
    };
}

export class GrcCoverageService {
    static async getCoverage(orgId: string, frameworkVersionId: string): Promise<CoverageSummary | null> {
        const framework = await prisma.grcFrameworkVersion.findFirst({
            where:  { id: frameworkVersionId, orgId },
            select: { id: true },
        });
        if (!framework) return null;

        const rows = await prisma.grcRequirement.findMany({
            where:   { orgId, frameworkVersionId },
            orderBy: { ref: 'asc' },
            select:  {
                id:       true,
                ref:      true,
                title:    true,
                mappings: {
                    select: {
                        strength: true,
                        status:   true,
                        control:  {
                            select: {
                                status: true,
                                tests:  {
                                    where:   { testType: 'OPERATING' },
                                    orderBy: { createdAt: 'desc' },
                                    take:    1,
                                    select:  { result: true, periodEnd: true },
                                },
                            },
                        },
                    },
                },
            },
        });

        const now = new Date();
        return computeCoverage(rows.map((r) => ({
            requirementId: r.id,
            ref:           r.ref,
            title:         r.title,
            mappings:      r.mappings.map((m) => ({
                strength:         m.strength,
                status:           m.status,
                controlStatus:    m.control.status,
                controlAssurance: controlAssurance({ latestOperatingTest: m.control.tests[0] ?? null, now }),
            })),
        })));
    }
}
