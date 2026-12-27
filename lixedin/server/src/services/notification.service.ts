import prisma from '../lib/prisma.js';

export class NotificationService {
  async list(profileId: string, unreadOnly = false, page = 1, limit = 20) {
    const take = Math.min(limit, 50);
    const skip = (page - 1) * take;

    const where = { recipientId: profileId, ...(unreadOnly ? { isRead: false } : {}) };

    const [items, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        include: {
          sourceActor: { select: { handle: true, displayName: true, avatarUrl: true } },
        },
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
      prisma.notification.count({ where }),
    ]);

    return { data: items, total, page, limit: take, hasMore: skip + take < total };
  }

  async markRead(profileId: string, notificationId: string) {
    const notif = await prisma.notification.findFirst({
      where: { id: notificationId, recipientId: profileId },
    });
    if (!notif) return null;
    return prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllRead(profileId: string) {
    const result = await prisma.notification.updateMany({
      where: { recipientId: profileId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { count: result.count };
  }
}

export const notificationService = new NotificationService();
