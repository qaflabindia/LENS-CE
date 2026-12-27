type DbLike = {
    teamMember: {
        findFirst: (args: Record<string, unknown>) => Promise<any>;
    };
};

export class TeamResolverService {
    static async resolveAssignmentContext(
        db: DbLike,
        input: { orgId?: string; assignedTo?: string | null },
    ) {
        const assignedTo = input.assignedTo || null;
        if (!assignedTo) {
            return { teamId: null as string | null, reviewerId: null as string | null };
        }

        const membershipWhere: Record<string, unknown> = { userId: assignedTo, leftAt: null };
        if (input.orgId) {
            membershipWhere.team = { orgId: input.orgId };
        }

        const membership = await db.teamMember.findFirst({
            where: membershipWhere,
            select: { teamId: true },
        });

        if (!membership?.teamId) {
            return { teamId: null as string | null, reviewerId: null as string | null };
        }

        const reviewerWhere: Record<string, unknown> = {
            teamId: membership.teamId,
            isReviewer: true,
            leftAt: null,
        };
        if (input.orgId) {
            reviewerWhere.team = { orgId: input.orgId };
        }

        const reviewer = await db.teamMember.findFirst({
            where: reviewerWhere,
            select: { userId: true },
        });

        return {
            teamId: membership.teamId as string,
            reviewerId: reviewer?.userId || null,
        };
    }
}
