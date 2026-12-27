import prisma from '../lib/prisma.js';
import { emitToUser } from '../lib/socket.js';
import { ApnsService } from './apns.service.js';

export class NotificationService {
    // Notification types worth a lock-screen push. The chatty queue/pickup
    // markers stay in-app only to avoid push spam.
    private static readonly PUSHABLE_TYPES = new Set([
        'REVIEW_REQUESTED', 'TASK_DUE', 'TASK_OVERDUE', 'SLA_BREACH',
        'TASK_REASSIGNED', 'TASK_REOPENED', 'TASK_HEARTBEAT',
    ]);

    private static pushTitle(type: string) {
        switch (type) {
            case 'REVIEW_REQUESTED': return 'Review requested';
            case 'TASK_DUE': return 'Mission deadline approaching';
            case 'TASK_OVERDUE':
            case 'SLA_BREACH': return 'Mission overdue';
            case 'TASK_REASSIGNED': return 'Mission reassigned';
            case 'TASK_REOPENED': return 'Mission reopened';
            case 'TASK_HEARTBEAT': return 'Mission reminder';
            default: return 'LENS';
        }
    }

    /** Register / refresh a device's APNs token for the user. */
    static async registerDevice(userId: string, orgId: string, token: string, platform: 'ios' | 'android' = 'ios') {
        await prisma.deviceToken.upsert({
            where: { token },
            create: { userId, orgId, token, platform },
            update: { userId, orgId, platform },
        });
    }

    static async unregisterDevice(userId: string, token: string) {
        await prisma.deviceToken.deleteMany({ where: { userId, token } });
    }

    static async getUserDeviceTokens(userId: string): Promise<string[]> {
        const rows = await prisma.deviceToken.findMany({ where: { userId }, select: { token: true } });
        return rows.map(r => r.token);
    }

    private static async pushNotification(userId: string, type: string, cleanMessage: string, taskId: string | null) {
        if (!ApnsService.isConfigured || !this.PUSHABLE_TYPES.has(type)) return;
        try {
            const tokens = await this.getUserDeviceTokens(userId);
            if (tokens.length === 0) return;
            await ApnsService.sendToTokens(tokens, {
                title: this.pushTitle(type),
                body: cleanMessage,
                data: taskId ? { taskId } : undefined,
            });
        } catch (e) {
            console.warn('[Push] notification push failed:', e);
        }
    }
    private static readonly QUEUE_ENTERED_MARKER = '[QUEUE_ENTERED]';
    private static readonly SEQUENCE_REQUIRED_MARKER = '[SEQUENCE_REQUIRED]';
    private static readonly PICKED_UP_MARKER = '[PICKED_UP]';
    private static readonly FIRST_ASSIGNMENT_MARKER = '[FIRST_ASSIGNMENT]';
    private static readonly MARKER_REGEX = /^\[([A-Z_]+)\]\s*/;
    private static readonly DEFAULT_ALERT_BATCH_SIZE = 200;
    private static readonly MAX_ALERT_BATCH_SIZE = 1000;
    private static readonly DEFAULT_TASK_HEARTBEAT_INTERVAL_HOURS = 3;

    private static parseMarker(message: string | null | undefined) {
        if (!message) return { marker: null as string | null, cleanMessage: '' };
        const match = message.match(this.MARKER_REGEX);
        if (!match) {
            return { marker: null as string | null, cleanMessage: message };
        }
        return {
            marker: match[1],
            cleanMessage: message.replace(this.MARKER_REGEX, '').trim(),
        };
    }

    private static deriveIntent(type: string, marker: string | null) {
        if (type === 'TASK_OVERDUE' || type === 'SLA_BREACH') return 'critical-risk';
        if (type === 'TASK_DUE') return 'deadline-watch';
        if (type === 'TASK_HEARTBEAT') return 'task-heartbeat';
        if (type === 'REVIEW_REQUESTED') return 'review-action';
        if (type === 'TASK_REASSIGNED' || type === 'TASK_REOPENED') return 'workflow-change';
        if (marker === 'FIRST_ASSIGNMENT' || marker === 'QUEUE_ENTERED') return 'assignment-action';
        if (marker === 'SEQUENCE_REQUIRED') return 'sequence-required';
        if (marker === 'PICKED_UP') return 'pickup-info';
        if (type === 'TASK_FEEDBACK') return 'feedback-loop';
        if (type === 'TASK_COMPLETED') return 'completion';
        return 'general';
    }

    private static deriveSeverity(type: string, marker: string | null) {
        if (type === 'TASK_OVERDUE' || type === 'SLA_BREACH') return 'critical';
        if (type === 'TASK_DUE' || type === 'TASK_REASSIGNED' || type === 'TASK_REOPENED') return 'high';
        if (type === 'TASK_HEARTBEAT') return 'medium';
        if (type === 'REVIEW_REQUESTED' || marker === 'SEQUENCE_REQUIRED') return 'medium';
        return 'low';
    }

    private static severityScore(severity: 'critical' | 'high' | 'medium' | 'low') {
        switch (severity) {
            case 'critical':
                return 400;
            case 'high':
                return 300;
            case 'medium':
                return 200;
            default:
                return 100;
        }
    }

    private static intentScore(intent: string) {
        switch (intent) {
            case 'critical-risk':
                return 50;
            case 'assignment-action':
            case 'sequence-required':
            case 'review-action':
            case 'workflow-change':
                return 35;
            case 'deadline-watch':
            case 'task-heartbeat':
                return 25;
            default:
                return 10;
        }
    }

    private static resolveHeartbeatIntervalHours(value: unknown) {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 1) return this.DEFAULT_TASK_HEARTBEAT_INTERVAL_HOURS;
        return Math.min(24, Math.floor(parsed));
    }

    private static enhanceNotification(notification: any, dedupeCount = 1) {
        const parsed = this.parseMarker(String(notification?.message || ''));
        const intent = this.deriveIntent(String(notification?.type || ''), parsed.marker);
        const severity = this.deriveSeverity(String(notification?.type || ''), parsed.marker);
        return {
            ...notification,
            dedupeCount,
            messageClean: parsed.cleanMessage || notification?.message || '',
            marker: parsed.marker,
            intelligence: {
                intent,
                severity,
                score: this.severityScore(severity) + this.intentScore(intent),
                actionUrl: notification?.taskId ? `/tasks/${notification.taskId}` : null,
            },
        };
    }

    private static async hasRecentNotification(input: {
        userId: string;
        taskId: string;
        type: any;
        marker: string;
        windowMinutes?: number;
    }) {
        const now = Date.now();
        const since = new Date(now - (input.windowMinutes ?? 6 * 60) * 60 * 1000);
        const existing = await prisma.notification.findFirst({
            where: {
                userId: input.userId,
                taskId: input.taskId,
                type: input.type,
                message: { contains: input.marker },
                createdAt: { gte: since },
            },
            select: { id: true },
        });

        return Boolean(existing);
    }

    private static async hasAnyAssignmentNotification(input: {
        userId: string;
        taskId: string;
    }) {
        const existing = await prisma.notification.findFirst({
            where: {
                userId: input.userId,
                taskId: input.taskId,
                type: 'TASK_ASSIGNED',
            },
            select: { id: true },
        });

        return Boolean(existing);
    }

    private static getAlertBatchSize() {
        const configured = Number(process.env.NOTIFICATION_ALERT_BATCH_SIZE || this.DEFAULT_ALERT_BATCH_SIZE);
        if (!Number.isFinite(configured) || configured <= 0) {
            return this.DEFAULT_ALERT_BATCH_SIZE;
        }
        return Math.min(this.MAX_ALERT_BATCH_SIZE, Math.max(25, Math.floor(configured)));
    }

    private static toPairKey(userId: string, taskId: string) {
        return `${userId}:${taskId}`;
    }

    private static async iterateTasksInBatches<TTask>(params: {
        where: any;
        select: any;
        process: (tasks: TTask[]) => Promise<void>;
    }) {
        const take = this.getAlertBatchSize();
        let cursorId: string | null = null;

        while (true) {
            const tasks = await prisma.task.findMany({
                where: params.where,
                select: params.select,
                orderBy: { id: 'asc' },
                take,
                ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
            }) as TTask[];

            if (!tasks.length) {
                break;
            }

            await params.process(tasks);

            if (tasks.length < take) {
                break;
            }

            cursorId = String((tasks[tasks.length - 1] as any).id);
        }
    }

    /**
     * Create a notification in DB and emit via socket
     */
    static async notify(userId: string, orgId: string, taskId: string | null, type: any, message: string) {
        try {
            const notification = await prisma.notification.create({
                data: {
                    userId,
                    orgId,
                    taskId,
                    type,
                    message,
                }
            });

            const enriched = this.enhanceNotification(notification);
            emitToUser(userId, 'notification', enriched);
            // Fire-and-forget lock-screen push (no-op unless APNs is configured).
            void this.pushNotification(userId, String(type), enriched.messageClean, taskId);
            return enriched;
        } catch (e) {
            console.error('Failed to create notification:', e);
            return null;
        }
    }

    static async notifyQueueEntered(input: {
        orgId: string;
        taskId: string;
        taskTitle: string;
        assigneeUserId: string | null | undefined;
    }) {
        if (!input.assigneeUserId) return;

        // Assignment notification should only be emitted once per task-user pair.
        const alreadyAssigned = await this.hasAnyAssignmentNotification({
            userId: input.assigneeUserId,
            taskId: input.taskId,
        });
        if (alreadyAssigned) return;

        const alreadyNotified = await this.hasRecentNotification({
            userId: input.assigneeUserId,
            taskId: input.taskId,
            type: 'TASK_ASSIGNED',
            marker: this.QUEUE_ENTERED_MARKER,
            windowMinutes: 24 * 60,
        });

        if (alreadyNotified) return;

        await this.notify(
            input.assigneeUserId,
            input.orgId,
            input.taskId,
            'TASK_ASSIGNED',
            `${this.QUEUE_ENTERED_MARKER} Mission ${input.taskTitle} is parked in your assignee queue and ready for pickup.`,
        );
    }

    static async notifySequenceRequired(input: {
        orgId: string;
        taskId: string;
        taskTitle: string;
        assigneeUserId: string | null | undefined;
        sequenceId?: string | null;
    }) {
        if (!input.assigneeUserId || input.sequenceId) return;

        // First assignment alert is already present; avoid additional assignment-notification spam.
        const alreadyAssigned = await this.hasAnyAssignmentNotification({
            userId: input.assigneeUserId,
            taskId: input.taskId,
        });
        if (alreadyAssigned) return;

        const alreadyNotified = await this.hasRecentNotification({
            userId: input.assigneeUserId,
            taskId: input.taskId,
            type: 'TASK_ASSIGNED',
            marker: this.SEQUENCE_REQUIRED_MARKER,
            windowMinutes: 24 * 60,
        });

        if (alreadyNotified) return;

        await this.notify(
            input.assigneeUserId,
            input.orgId,
            input.taskId,
            'TASK_ASSIGNED',
            `${this.SEQUENCE_REQUIRED_MARKER} Pick up mission ${input.taskTitle}, then define task steps before delegating to agents.`,
        );
    }

    static async notifyFirstAssignment(input: {
        orgId: string;
        taskId: string;
        taskTitle: string;
        assigneeUserId: string | null | undefined;
        dueDate?: Date | null;
    }) {
        if (!input.assigneeUserId) return;

        const alreadyAssigned = await this.hasAnyAssignmentNotification({
            userId: input.assigneeUserId,
            taskId: input.taskId,
        });
        if (alreadyAssigned) return;

        const dueLabel = input.dueDate ? new Date(input.dueDate).toLocaleString() : 'N/A';
        await this.notify(
            input.assigneeUserId,
            input.orgId,
            input.taskId,
            'TASK_ASSIGNED',
            `${this.FIRST_ASSIGNMENT_MARKER} New assignment: ${input.taskTitle}. Deliver on or before ${dueLabel}.`,
        );
    }

    private static readonly STEP_REVIEWER_MARKER = '[STEP_REVIEWER]';

    /**
     * Notify users who have been assigned as reviewer for a specific step in a flow.
     * Deduplicates within a 24-hour window to prevent spam on repeated saves.
     */
    static async notifyStepReviewerAssigned(input: {
        orgId: string;
        taskId: string;
        taskTitle: string;
        reviewerUserIds: string[];
    }) {
        for (const reviewerUserId of input.reviewerUserIds) {
            const alreadyNotified = await this.hasRecentNotification({
                userId: reviewerUserId,
                taskId: input.taskId,
                type: 'REVIEW_REQUESTED',
                marker: this.STEP_REVIEWER_MARKER,
                windowMinutes: 24 * 60,
            });
            if (alreadyNotified) continue;

            await this.notify(
                reviewerUserId,
                input.orgId,
                input.taskId,
                'REVIEW_REQUESTED',
                `${this.STEP_REVIEWER_MARKER} You have been assigned as reviewer for a step in: ${input.taskTitle}`,
            );
        }
    }

    static async notifyPickedUp(input: {
        orgId: string;
        taskId: string;
        taskTitle: string;
        pickedByLabel: string;
        notifyUserIds: Array<string | null | undefined>;
    }) {
        const targets = [...new Set(input.notifyUserIds.filter(Boolean) as string[])];
        for (const targetUserId of targets) {
            const alreadyNotified = await this.hasRecentNotification({
                userId: targetUserId,
                taskId: input.taskId,
                type: 'TASK_FEEDBACK',
                marker: this.PICKED_UP_MARKER,
            });
            if (alreadyNotified) continue;

            await this.notify(
                targetUserId,
                input.orgId,
                input.taskId,
                'TASK_FEEDBACK',
                `${this.PICKED_UP_MARKER} Mission ${input.taskTitle} has been picked up by ${input.pickedByLabel}.`,
            );
        }
    }


    /**
     * Fetch unread notifications for a user.
     * Intelligence layer:
     * - marker parsing + clean message
     * - severity / intent scoring
     * - dedupe repeated task-intent spam into one card with dedupeCount
     */
    static async getMyNotifications(userId: string, limit = 20) {
        const take = Math.min(100, Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : 20));
        const raw = await prisma.notification.findMany({
            where: {
                userId,
                isRead: false,
                OR: [
                    { task: null },
                    { task: { staleAt: null } }
                ]
            },
            orderBy: { createdAt: 'desc' },
            // Fetch a wider window to allow intelligent dedupe while still returning `take`.
            take: Math.min(400, take * 4),
        });

        const deduped = new Map<string, any>();
        for (const notification of raw) {
            const enriched = this.enhanceNotification(notification);
            const intent = enriched?.intelligence?.intent || 'general';
            const aggregateKey = `${(notification as any).taskId || 'global'}:${intent}:${String((notification as any).type)}`;

            if (!deduped.has(aggregateKey)) {
                deduped.set(aggregateKey, {
                    ...enriched,
                });
                continue;
            }

            const existing = deduped.get(aggregateKey);
            deduped.set(aggregateKey, {
                ...existing,
                dedupeCount: (existing?.dedupeCount ?? 1) + 1,
            });
        }

        const ranked = [...deduped.values()].sort((a, b) => {
            const scoreDiff = ((b.intelligence?.score ?? 0) - (a.intelligence?.score ?? 0));
            if (scoreDiff !== 0) return scoreDiff;
            return new Date((b as any).createdAt).getTime() - new Date((a as any).createdAt).getTime();
        });

        return ranked.slice(0, take);
    }

    /**
     * Mark notification as read
     */
    static async markAsRead(notificationId: string, userId: string) {
        const result = await prisma.notification.updateMany({
            where: { id: notificationId, userId },
            data: { isRead: true }
        });
        return result.count > 0;
    }

    static async snoozeTaskHeartbeat(taskId: string, orgId: string, userId: string) {
        const rows = await prisma.$queryRaw<Array<{ heartbeatIntervalHours: number | null }>>`
            SELECT "heartbeatIntervalHours"
            FROM tasks
            WHERE id = ${taskId}
              AND "orgId" = ${orgId}
              AND "staleAt" IS NULL
            LIMIT 1
        `;
        if (rows.length === 0) return null;

        const intervalHours = this.resolveHeartbeatIntervalHours(rows[0].heartbeatIntervalHours);
        const snoozedUntil = new Date(Date.now() + intervalHours * 3_600_000);
        await prisma.$executeRaw`
            INSERT INTO task_heartbeat_preferences ("taskId", "userId", "orgId", "snoozedUntil", "updatedAt")
            VALUES (${taskId}, ${userId}, ${orgId}, ${snoozedUntil}, NOW())
            ON CONFLICT ("taskId", "userId") DO UPDATE SET
                "snoozedUntil" = EXCLUDED."snoozedUntil",
                "updatedAt" = NOW()
        `;
        await this.clearTaskHeartbeatNotifications(taskId, userId);
        return { taskId, snoozedUntil };
    }

    static async stopTaskHeartbeat(taskId: string, orgId: string, userId: string) {
        const rows = await prisma.$queryRaw<Array<{ id: string }>>`
            SELECT id
            FROM tasks
            WHERE id = ${taskId}
              AND "orgId" = ${orgId}
              AND "staleAt" IS NULL
            LIMIT 1
        `;
        if (rows.length === 0) return false;

        await prisma.$executeRaw`
            INSERT INTO task_heartbeat_preferences ("taskId", "userId", "orgId", "stoppedAt", "updatedAt")
            VALUES (${taskId}, ${userId}, ${orgId}, NOW(), NOW())
            ON CONFLICT ("taskId", "userId") DO UPDATE SET
                "stoppedAt" = NOW(),
                "updatedAt" = NOW()
        `;
        await this.clearTaskHeartbeatNotifications(taskId, userId);
        return true;
    }

    private static async clearTaskHeartbeatNotifications(taskId: string, userId: string) {
        await prisma.notification.updateMany({
            where: { taskId, userId, type: 'TASK_HEARTBEAT', isRead: false },
            data: { isRead: true },
        });
    }

    private static heartbeatRecipient(task: { status: string; assignedTo: string | null; reviewerId: string | null }) {
        if (task.status === 'PENDING_REVIEW' || task.status === 'REVIEW') return task.reviewerId;
        return task.assignedTo;
    }

    private static async taskHasRecentHeartbeatActivity(taskId: string, since: Date, now: Date) {
        const rows = await prisma.$queryRaw<Array<{ hasActivity: boolean }>>`
            SELECT EXISTS (
                SELECT 1
                FROM execution_leases l
                WHERE l.task_id = ${taskId}
                  AND l.status IN ('CREATED'::"ExecutionLeaseStatus", 'ACTIVE'::"ExecutionLeaseStatus")
                  AND (l.lease_until IS NULL OR l.lease_until >= ${now})
                  AND COALESCE(l.heartbeat_at, l.updated_at, l.created_at) > ${since}
            ) OR EXISTS (
                SELECT 1
                FROM agent_sessions s
                WHERE s."taskId" = ${taskId}
                  AND s.status IN (
                    'RUNNING'::"AgentSessionStatus",
                    'QUEUED'::"AgentSessionStatus",
                    'WAITING_FOR_TOOL'::"AgentSessionStatus",
                    'BLOCKED'::"AgentSessionStatus"
                  )
                  AND COALESCE(s."lastHeartbeatAt", s."startedAt") > ${since}
            ) AS "hasActivity"
        `;
        return Boolean(rows[0]?.hasActivity);
    }

    static async checkTaskHeartbeatReminders(now = new Date()) {
        const candidates = await prisma.$queryRaw<Array<{
            id: string;
            orgId: string;
            title: string;
            status: string;
            assignedTo: string | null;
            reviewerId: string | null;
            updatedAt: Date;
            windowStartAt: Date;
            heartbeatIntervalHours: number | null;
            lastSentAt: Date | null;
        }>>`
            SELECT
                t.id,
                t."orgId" AS "orgId",
                t.title,
                t.status::text AS status,
                t."assignedTo" AS "assignedTo",
                t."reviewerId" AS "reviewerId",
                t."updatedAt" AS "updatedAt",
                t."windowStartAt" AS "windowStartAt",
                t."heartbeatIntervalHours" AS "heartbeatIntervalHours",
                hn."lastSentAt" AS "lastSentAt"
            FROM tasks t
            LEFT JOIN task_heartbeat_preferences hp
              ON hp."taskId" = t.id
             AND hp."userId" = CASE
                WHEN t.status IN ('PENDING_REVIEW'::"TaskStatus", 'REVIEW'::"TaskStatus") THEN t."reviewerId"
                ELSE t."assignedTo"
             END
            LEFT JOIN LATERAL (
                SELECT MAX(n."createdAt") AS "lastSentAt"
                FROM notifications n
                WHERE n."taskId" = t.id
                  AND n."userId" = CASE
                    WHEN t.status IN ('PENDING_REVIEW'::"TaskStatus", 'REVIEW'::"TaskStatus") THEN t."reviewerId"
                    ELSE t."assignedTo"
                  END
                  AND n.type = 'TASK_HEARTBEAT'::"NotificationType"
                  AND n."createdAt" >= t."windowStartAt"
            ) hn ON TRUE
            WHERE t."staleAt" IS NULL
              AND t.status NOT IN ('COMPLETED'::"TaskStatus", 'CANCELLED'::"TaskStatus", 'ON_HOLD'::"TaskStatus")
              AND t."agentAuthorityMode" IN ('DEFAULT', 'SUPERVISED')
              AND t."windowStartAt" IS NOT NULL
              AND t."windowStartAt" <= ${now}
              AND (
                CASE
                  WHEN t.status IN ('PENDING_REVIEW'::"TaskStatus", 'REVIEW'::"TaskStatus") THEN t."reviewerId"
                  ELSE t."assignedTo"
                END
              ) IS NOT NULL
              AND hp."stoppedAt" IS NULL
              AND (hp."snoozedUntil" IS NULL OR hp."snoozedUntil" <= ${now})
              AND (
                hn."lastSentAt" IS NULL
                OR hn."lastSentAt" <= ${now} - (
                  LEAST(24, GREATEST(1, COALESCE(t."heartbeatIntervalHours", ${this.DEFAULT_TASK_HEARTBEAT_INTERVAL_HOURS}))) * INTERVAL '1 hour'
                )
              )
            ORDER BY t."windowStartAt" ASC
            LIMIT ${this.getAlertBatchSize()}
        `;

        let sent = 0;
        let checked = 0;
        const skipped: Array<{ taskId: string; reason: string }> = [];

        for (const task of candidates) {
            checked++;
            const recipientId = this.heartbeatRecipient(task);
            if (!recipientId) {
                skipped.push({ taskId: task.id, reason: 'NO_RECIPIENT' });
                continue;
            }

            const intervalHours = this.resolveHeartbeatIntervalHours(task.heartbeatIntervalHours);
            const intervalMs = intervalHours * 3_600_000;
            const activitySince = new Date(Math.max(
                (task.lastSentAt ?? task.windowStartAt).getTime(),
                now.getTime() - intervalMs,
            ));
            if (task.updatedAt > activitySince || await this.taskHasRecentHeartbeatActivity(task.id, activitySince, now)) {
                skipped.push({ taskId: task.id, reason: 'RECENT_ACTIVITY' });
                continue;
            }

            const usersToClear = [...new Set([task.assignedTo, task.reviewerId].filter(Boolean) as string[])];
            for (const userId of usersToClear) {
                await this.clearTaskHeartbeatNotifications(task.id, userId);
            }
            const notification = await this.notify(
                recipientId,
                task.orgId,
                task.id,
                'TASK_HEARTBEAT',
                `Mission ${task.title} is idle past its workflow start window. Pick it up or skip this reminder.`,
            );
            if (notification) sent++;
        }

        return { checked, sent, skipped };
    }

    /**
     * Background job to check for overdue tasks and approaching deadlines
     */
    static async checkAndAlertDeadlines() {
        const now = new Date();
        const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const upcomingNotificationSince = new Date(now.getTime() - 12 * 60 * 60 * 1000);
        const overdueNotificationSince = new Date(now.getTime() - 24 * 60 * 60 * 1000);

        await this.iterateTasksInBatches<{
            id: string;
            orgId: string;
            title: string;
            assignedTo: string | null;
        }>({
            where: {
                status: { notIn: ['COMPLETED', 'CANCELLED'] },
                dueDate: { gte: now, lte: tomorrow },
                assignedTo: { not: null },
            },
            select: {
                id: true,
                orgId: true,
                title: true,
                assignedTo: true,
            },
            process: async (tasks) => {
                const assigneeIds = [...new Set(tasks.map((task) => task.assignedTo).filter(Boolean) as string[])];
                const taskIds = tasks.map((task) => task.id);

                const existing = await prisma.notification.findMany({
                    where: {
                        userId: { in: assigneeIds },
                        taskId: { in: taskIds },
                        type: 'TASK_DUE',
                        createdAt: { gte: upcomingNotificationSince },
                    },
                    select: {
                        userId: true,
                        taskId: true,
                    },
                });
                const existingKeys = new Set(existing.map((row) => this.toPairKey(row.userId, row.taskId || '')));

                for (const task of tasks) {
                    const assigneeUserId = task.assignedTo;
                    if (!assigneeUserId) continue;

                    const pairKey = this.toPairKey(assigneeUserId, task.id);
                    if (existingKeys.has(pairKey)) continue;

                    await this.notify(
                        assigneeUserId,
                        task.orgId,
                        task.id,
                        'TASK_DUE',
                        `Mission ${task.title} is reaching its deadline in < 24h.`,
                    );
                }
            },
        });

        await this.iterateTasksInBatches<{
            id: string;
            orgId: string;
            title: string;
            assignedTo: string | null;
        }>({
            where: {
                status: { notIn: ['COMPLETED', 'CANCELLED'] },
                dueDate: { lt: now },
                assignedTo: { not: null },
            },
            select: {
                id: true,
                orgId: true,
                title: true,
                assignedTo: true,
            },
            process: async (tasks) => {
                const assigneeIds = [...new Set(tasks.map((task) => task.assignedTo).filter(Boolean) as string[])];
                const taskIds = tasks.map((task) => task.id);

                const existing = await prisma.notification.findMany({
                    where: {
                        userId: { in: assigneeIds },
                        taskId: { in: taskIds },
                        type: 'TASK_OVERDUE',
                        createdAt: { gte: overdueNotificationSince },
                    },
                    select: {
                        userId: true,
                        taskId: true,
                    },
                });
                const existingKeys = new Set(existing.map((row) => this.toPairKey(row.userId, row.taskId || '')));

                for (const task of tasks) {
                    const assigneeUserId = task.assignedTo;
                    if (!assigneeUserId) continue;

                    const pairKey = this.toPairKey(assigneeUserId, task.id);
                    if (existingKeys.has(pairKey)) continue;

                    await this.notify(
                        assigneeUserId,
                        task.orgId,
                        task.id,
                        'TASK_OVERDUE',
                        `CRITICAL: Mission ${task.title} has exceeded its SLA window.`,
                    );
                }
            },
        });
    }

    /**
     * Queue-state lifecycle alerts:
     * - entered assignee queue
     * - waiting for sequence definition
     * - picked up by Doer
     */
    static async checkAndAlertQueueStates() {
        const now = Date.now();
        const pickupReconciliationSince = new Date(now - 2 * 60 * 60 * 1000);
        const assignmentRecentSince = new Date(now - 24 * 60 * 60 * 1000);
        const pickupRecentSince = new Date(now - 6 * 60 * 60 * 1000);

        await this.iterateTasksInBatches<{
            id: string;
            orgId: string;
            title: string;
            assignedTo: string | null;
            sequenceId: string | null;
        }>({
            where: {
                OR: [
                    { queueState: 'ASSIGNEE_QUEUE' },
                    { status: 'PENDING' },
                ],
                assignedTo: { not: null },
            },
            select: {
                id: true,
                orgId: true,
                title: true,
                assignedTo: true,
                sequenceId: true,
            },
            process: async (tasks) => {
                const assigneeIds = [...new Set(tasks.map((task) => task.assignedTo).filter(Boolean) as string[])];
                const taskIds = tasks.map((task) => task.id);

                const [existingAssignments, recentQueueNotices, recentSequenceNotices] = await Promise.all([
                    prisma.notification.findMany({
                        where: {
                            userId: { in: assigneeIds },
                            taskId: { in: taskIds },
                            type: 'TASK_ASSIGNED',
                        },
                        select: { userId: true, taskId: true },
                    }),
                    prisma.notification.findMany({
                        where: {
                            userId: { in: assigneeIds },
                            taskId: { in: taskIds },
                            type: 'TASK_ASSIGNED',
                            message: { contains: this.QUEUE_ENTERED_MARKER },
                            createdAt: { gte: assignmentRecentSince },
                        },
                        select: { userId: true, taskId: true },
                    }),
                    prisma.notification.findMany({
                        where: {
                            userId: { in: assigneeIds },
                            taskId: { in: taskIds },
                            type: 'TASK_ASSIGNED',
                            message: { contains: this.SEQUENCE_REQUIRED_MARKER },
                            createdAt: { gte: assignmentRecentSince },
                        },
                        select: { userId: true, taskId: true },
                    }),
                ]);

                const assignmentKeys = new Set(existingAssignments.map((row) => this.toPairKey(row.userId, row.taskId || '')));
                const queueMarkerKeys = new Set(recentQueueNotices.map((row) => this.toPairKey(row.userId, row.taskId || '')));
                const sequenceMarkerKeys = new Set(recentSequenceNotices.map((row) => this.toPairKey(row.userId, row.taskId || '')));

                for (const task of tasks) {
                    const assigneeUserId = task.assignedTo;
                    if (!assigneeUserId) continue;

                    const pairKey = this.toPairKey(assigneeUserId, task.id);

                    if (!assignmentKeys.has(pairKey) && !queueMarkerKeys.has(pairKey)) {
                        await this.notify(
                            assigneeUserId,
                            task.orgId,
                            task.id,
                            'TASK_ASSIGNED',
                            `${this.QUEUE_ENTERED_MARKER} Mission ${task.title} is parked in your assignee queue and ready for pickup.`,
                        );
                        assignmentKeys.add(pairKey);
                    }

                    if (!task.sequenceId && !assignmentKeys.has(pairKey) && !sequenceMarkerKeys.has(pairKey)) {
                        await this.notify(
                            assigneeUserId,
                            task.orgId,
                            task.id,
                            'TASK_ASSIGNED',
                            `${this.SEQUENCE_REQUIRED_MARKER} Pick up mission ${task.title}, then define task steps before delegating to agents.`,
                        );
                        assignmentKeys.add(pairKey);
                    }
                }
            },
        });

        await this.iterateTasksInBatches<{
            id: string;
            orgId: string;
            title: string;
            reviewerId: string | null;
            createdById: string | null;
            assignee: {
                firstName: string | null;
                lastName: string | null;
                email: string | null;
            } | null;
        }>({
            where: {
                OR: [
                    { queueState: { in: ['PICKED_UP', 'REWORK'] } },
                    { status: 'IN_PROGRESS' },
                ],
                assignedTo: { not: null },
                pickedUpAt: { gte: pickupReconciliationSince },
            },
            select: {
                id: true,
                orgId: true,
                title: true,
                reviewerId: true,
                createdById: true,
                assignee: {
                    select: { firstName: true, lastName: true, email: true },
                },
            },
            process: async (tasks) => {
                const taskIds = tasks.map((task) => task.id);
                const targetUserIds = [...new Set(
                    tasks.flatMap((task) => [task.createdById, task.reviewerId]).filter(Boolean) as string[],
                )];
                if (!targetUserIds.length || !taskIds.length) {
                    return;
                }

                const existingPickups = await prisma.notification.findMany({
                    where: {
                        userId: { in: targetUserIds },
                        taskId: { in: taskIds },
                        type: 'TASK_FEEDBACK',
                        message: { contains: this.PICKED_UP_MARKER },
                        createdAt: { gte: pickupRecentSince },
                    },
                    select: { userId: true, taskId: true },
                });
                const pickupKeys = new Set(existingPickups.map((row) => this.toPairKey(row.userId, row.taskId || '')));

                for (const task of tasks) {
                    const pickedByLabel = [task.assignee?.firstName, task.assignee?.lastName].filter(Boolean).join(' ').trim()
                        || task.assignee?.email
                        || 'Doer';

                    const notifyUserIds = [...new Set([task.createdById, task.reviewerId].filter(Boolean) as string[])];
                    for (const notifyUserId of notifyUserIds) {
                        const pairKey = this.toPairKey(notifyUserId, task.id);
                        if (pickupKeys.has(pairKey)) continue;

                        await this.notify(
                            notifyUserId,
                            task.orgId,
                            task.id,
                            'TASK_FEEDBACK',
                            `${this.PICKED_UP_MARKER} Mission ${task.title} has been picked up by ${pickedByLabel}.`,
                        );
                        pickupKeys.add(pairKey);
                    }
                }
            },
        });
    }
}
