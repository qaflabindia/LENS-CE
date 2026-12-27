import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';

export class MessageService {
  async listThreads(profileId: string) {
    const participants = await prisma.messageThreadParticipant.findMany({
      where: { profileId, deletedAt: null },
      include: {
        thread: {
          include: {
            participants: {
              where: { deletedAt: null },
              include: {
                profile: { select: { id: true, handle: true, displayName: true, avatarUrl: true, type: true } },
              },
            },
            messages: {
              where: { deletedAt: null },
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { sender: { select: { id: true, handle: true, displayName: true } } },
            },
          },
        },
      },
      orderBy: [{ archivedAt: 'asc' }, { thread: { lastMessageAt: 'desc' } }],
    });
    return participants.map(participant => ({
      ...participant.thread,
      viewerState: {
        lastReadAt: participant.lastReadAt,
        mutedAt: participant.mutedAt,
        archivedAt: participant.archivedAt,
      },
    }));
  }

  async getThread(profileId: string, threadId: string, page = 1, limit = 50) {
    await this.assertParticipant(profileId, threadId);
    const take = Math.min(limit, 100);
    const skip = (page - 1) * take;
    const [thread, messages, total] = await Promise.all([
      prisma.messageThread.findUnique({
        where: { id: threadId },
        include: {
          participants: {
            where: { deletedAt: null },
            include: {
              profile: { select: { id: true, handle: true, displayName: true, avatarUrl: true, type: true } },
            },
          },
        },
      }),
      prisma.message.findMany({
        where: { threadId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        include: { sender: { select: { id: true, handle: true, displayName: true, avatarUrl: true } } },
        take,
        skip,
      }),
      prisma.message.count({ where: { threadId, deletedAt: null } }),
    ]);
    if (!thread) throw new AppError(404, 'Message thread not found');
    return { data: { ...thread, messages }, total, page, limit: take, hasMore: skip + take < total };
  }

  async startThread(senderId: string, input: { targetHandle: string; body: string; subject?: string }) {
    const target = await prisma.publicProfile.findUnique({ where: { handle: input.targetHandle } });
    if (!target || !target.isPublished) throw new AppError(404, 'Profile not found');
    if (target.id === senderId) throw new AppError(400, 'Cannot message yourself');
    await this.assertCanMessage(senderId, target.id);

    const existing = await this.findDirectThread(senderId, target.id);
    if (existing) return this.sendMessage(senderId, existing.id, input.body);

    const now = new Date();
    const thread = await prisma.messageThread.create({
      data: {
        subject: input.subject,
        lastMessageAt: now,
        participants: {
          create: [
            { profileId: senderId, lastReadAt: now },
            { profileId: target.id },
          ],
        },
        messages: {
          create: {
            senderId,
            body: input.body,
            createdAt: now,
          },
        },
      },
      include: {
        messages: { include: { sender: { select: { id: true, handle: true, displayName: true } } } },
        participants: true,
      },
    });

    await this.notifyRecipients(thread.id, senderId, input.body);
    return thread;
  }

  async sendMessage(senderId: string, threadId: string, body: string) {
    const participant = await this.assertParticipant(senderId, threadId);
    const recipients = await prisma.messageThreadParticipant.findMany({
      where: { threadId, profileId: { not: senderId }, deletedAt: null },
      select: { profileId: true },
    });
    for (const recipient of recipients) {
      await this.assertCanMessage(senderId, recipient.profileId);
    }

    const now = new Date();
    const message = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: { threadId, senderId, body, createdAt: now },
        include: { sender: { select: { id: true, handle: true, displayName: true, avatarUrl: true } } },
      });
      await tx.messageThread.update({ where: { id: threadId }, data: { lastMessageAt: now } });
      await tx.messageThreadParticipant.update({
        where: { id: participant.id },
        data: { lastReadAt: now, archivedAt: null },
      });
      await tx.messageThreadParticipant.updateMany({
        where: { threadId, profileId: { not: senderId } },
        data: { archivedAt: null },
      });
      return created;
    });

    await this.notifyRecipients(threadId, senderId, body);
    return message;
  }

  async markRead(profileId: string, threadId: string) {
    const participant = await this.assertParticipant(profileId, threadId);
    return prisma.messageThreadParticipant.update({
      where: { id: participant.id },
      data: { lastReadAt: new Date() },
    });
  }

  async setMuted(profileId: string, threadId: string, muted: boolean) {
    const participant = await this.assertParticipant(profileId, threadId);
    return prisma.messageThreadParticipant.update({
      where: { id: participant.id },
      data: { mutedAt: muted ? new Date() : null },
    });
  }

  async archive(profileId: string, threadId: string) {
    const participant = await this.assertParticipant(profileId, threadId);
    return prisma.messageThreadParticipant.update({
      where: { id: participant.id },
      data: { archivedAt: new Date() },
    });
  }

  private async assertParticipant(profileId: string, threadId: string) {
    const participant = await prisma.messageThreadParticipant.findUnique({
      where: { threadId_profileId: { threadId, profileId } },
    });
    if (!participant || participant.deletedAt) throw new AppError(404, 'Message thread not found');
    return participant;
  }

  private async assertCanMessage(fromId: string, toId: string) {
    const [connection, blockedByTarget, blockedBySender] = await Promise.all([
      prisma.relationship.findFirst({
        where: {
          type: 'CONNECT',
          status: 'ACTIVE',
          OR: [
            { fromId, toId },
            { fromId: toId, toId: fromId },
          ],
        },
      }),
      prisma.relationship.findUnique({
        where: { fromId_toId_type: { fromId: toId, toId: fromId, type: 'BLOCK' } },
      }),
      prisma.relationship.findUnique({
        where: { fromId_toId_type: { fromId, toId, type: 'BLOCK' } },
      }),
    ]);
    if (blockedByTarget?.status === 'ACTIVE' || blockedBySender?.status === 'ACTIVE') throw new AppError(403, 'Cannot message this profile');
    if (!connection) throw new AppError(403, 'Messages require an active connection');
  }

  private async findDirectThread(firstId: string, secondId: string) {
    const candidates = await prisma.messageThreadParticipant.findMany({
      where: { profileId: firstId, deletedAt: null },
      select: { threadId: true },
    });
    if (candidates.length === 0) return null;
    return prisma.messageThread.findFirst({
      where: {
        id: { in: candidates.map(candidate => candidate.threadId) },
        participants: {
          every: { profileId: { in: [firstId, secondId] }, deletedAt: null },
        },
        AND: [
          { participants: { some: { profileId: firstId, deletedAt: null } } },
          { participants: { some: { profileId: secondId, deletedAt: null } } },
        ],
      },
    });
  }

  private async notifyRecipients(threadId: string, senderId: string, body: string) {
    const sender = await prisma.publicProfile.findUnique({ where: { id: senderId } });
    const recipients = await prisma.messageThreadParticipant.findMany({
      where: { threadId, profileId: { not: senderId }, deletedAt: null, mutedAt: null },
    });
    if (recipients.length === 0) return;
    await prisma.notification.createMany({
      data: recipients.map(recipient => ({
        recipientId: recipient.profileId,
        sourceActorId: senderId,
        type: 'MESSAGE_RECEIVED',
        referenceId: threadId,
        referenceType: 'message_thread',
        title: `${sender?.displayName ?? 'Someone'} sent you a message`,
        body: body.slice(0, 240),
        ctaUrl: `/me/messages/${threadId}`,
      })),
    });
  }
}

export const messageService = new MessageService();
