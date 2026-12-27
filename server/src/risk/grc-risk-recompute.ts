import prisma from '../lib/prisma.js';
import { computeResidual, DEFAULT_APPETITE_THRESHOLD, isAppetiteBreach } from './grc-risk-scoring.js';
import { getAppetiteThreshold } from './risk-flag.js';

/**
 * Residual scores are derived caches (adaptation plan §3): whenever a control's
 * status moves, every risk that control mitigates re-derives residual from its
 * standing inherent score and the linked controls' current statuses.
 */
export async function recomputeRisksForControl(orgId: string, controlId: string): Promise<number> {
    const links = await prisma.grcRiskControlLink.findMany({
        where:  { orgId, controlId },
        select: { riskId: true },
    });
    let updated = 0;
    for (const { riskId } of links) {
        if (await recomputeRiskResidual(orgId, riskId)) updated += 1;
    }
    return updated;
}

export async function recomputeRiskResidual(orgId: string, riskId: string): Promise<boolean> {
    const risk = await prisma.grcRisk.findFirst({
        where:  { id: riskId, orgId },
        select: {
            id:            true,
            category:      true,
            inherentScore: true,
            residualScore: true,
            appetiteBreach: true,
            status:        true,
            controls:      { select: { control: { select: { status: true } } } },
        },
    });
    if (!risk || risk.status === 'CLOSED' || risk.inherentScore === 0) return false;

    const residual = computeResidual(
        risk.inherentScore,
        risk.controls.map((l) => l.control.status),
    );
    const threshold = await getAppetiteThreshold(orgId, DEFAULT_APPETITE_THRESHOLD, risk.category);
    const breach = isAppetiteBreach(residual, threshold);
    if (residual === risk.residualScore && breach === risk.appetiteBreach) return false;

    await prisma.grcRisk.update({
        where: { id: risk.id },
        data:  { residualScore: residual, appetiteBreach: breach },
    });
    return true;
}
