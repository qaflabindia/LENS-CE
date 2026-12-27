export type TaskTypeBucket = 'SLA' | 'ADHOC' | 'PROJECT' | 'CALL' | 'MEETING' | 'TRAINING' | 'DOWNTIME';

export type RatingBucket = { rating: number | 'UNRATED'; count: number; percentOfTotal: number };

export type AssigneePerformance = {
    userId: string;
    name: string;
    email: string;
    totalCompleted: number;
    totalHours: number;
    bucketHours: Record<TaskTypeBucket, number>;
    volume: {
        total: number;
        human: number;
        autonomous: number;
    };
    sla: {
        greenHours: number;
        amberHours: number;
        redHours: number;
        onTimeTasks: number;
        breachedTasks: number;
        totalWithDue: number;
        slaTotal: number;
        slaHuman: number;
        slaAutonomous: number;
    };
    quality: {
        errorFreeTasks: number;
        type1Tasks: number;
        type2Tasks: number;
        greenQty: number;
        amberQty: number;
        redQty: number;
    };
    csat: {
        averageRating: number | null;
        ratedCount: number;
        totalCompleted: number;
        distribution: RatingBucket[];
    };
};

export type StageKey = 'ASSIGNED' | 'PICKED_UP' | 'IN_REVIEW' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';

export type CountPercent = { key: string; label: string; count: number; percent: number };

export const TASK_TYPE_BUCKETS: TaskTypeBucket[] = ['SLA', 'ADHOC', 'PROJECT', 'CALL', 'MEETING', 'TRAINING', 'DOWNTIME'];

export const emptyBucketHours = (): Record<TaskTypeBucket, number> => ({
    SLA: 0,
    ADHOC: 0,
    PROJECT: 0,
    CALL: 0,
    MEETING: 0,
    TRAINING: 0,
    DOWNTIME: 0,
});

export const roundOne = (value: number) => Math.round(value * 10) / 10;

export const roundPercent = (count: number, total: number) => total > 0 ? Math.round((count / total) * 1000) / 10 : 0;

export const buildRatingDistribution = (ratings: Array<number | null>, total: number): RatingBucket[] => {
    const rated = ratings.filter((rating): rating is number => rating != null);
    return [
        ...[5, 4, 3, 2, 1].map((rating) => {
            const count = rated.filter((value) => value === rating).length;
            return { rating, count, percentOfTotal: roundPercent(count, total) };
        }),
        {
            rating: 'UNRATED',
            count: Math.max(total - rated.length, 0),
            percentOfTotal: roundPercent(Math.max(total - rated.length, 0), total),
        },
    ];
};

export const countPercentRows = (counts: Map<string, number>, total: number, labels: Record<string, string>): CountPercent[] =>
    Object.entries(labels).map(([key, label]) => {
        const count = counts.get(key) ?? 0;
        return { key, label, count, percent: roundPercent(count, total) };
    });

export const resolveStage = (status: string, queueState: string): StageKey => {
    if (status === 'COMPLETED' || queueState === 'COMPLETED') return 'COMPLETED';
    if (status === 'CANCELLED' || queueState === 'CANCELLED') return 'CANCELLED';
    if (status === 'ON_HOLD' || queueState === 'ON_HOLD') return 'ON_HOLD';
    if (status === 'PENDING_REVIEW' || status === 'REVIEW' || queueState === 'IN_REVIEW') return 'IN_REVIEW';
    if (status === 'IN_PROGRESS' || queueState === 'PICKED_UP' || queueState === 'REWORK') return 'PICKED_UP';
    return 'ASSIGNED';
};

export const buildDeliveryPanel = (subset: any[]) => {
    const withDue = subset.filter((t) => t.dueDate != null && t.completedAt != null);
    const onTime = withDue.filter(
        (t) => new Date(t.completedAt!).getTime() <= new Date(t.dueDate!).getTime(),
    ).length;
    const withTAT = subset.filter((t) => t.pickedUpAt != null && t.completedAt != null);
    const avgTAT = withTAT.length > 0
        ? withTAT.reduce(
            (sum, t) => sum + (new Date(t.completedAt!).getTime() - new Date(t.pickedUpAt!).getTime()) / 3_600_000,
            0,
        ) / withTAT.length
        : null;
    const avgStd = subset.length > 0
        ? subset.reduce((s, t) => s + (t.standardTime ?? 0), 0) / subset.length / 60
        : null;
    const withQueue = subset.filter((t) => t.pickedUpAt != null && t.windowStartAt != null);
    const avgQueueAging = withQueue.length > 0
        ? withQueue.reduce(
            (sum, t) => sum + (new Date(t.pickedUpAt!).getTime() - new Date(t.windowStartAt!).getTime()) / 3_600_000,
            0,
        ) / withQueue.length
        : null;
    return {
        onTimeRate: withDue.length > 0 ? (onTime / withDue.length) * 100 : null,
        avgTATHours: avgTAT,
        avgStandardHours: avgStd,
        avgQueueAgingHours: avgQueueAging,
        breachCount: withDue.length - onTime,
        onTimeCount: onTime,
        totalWithDue: withDue.length,
        totalCompleted: subset.length,
    };
};
