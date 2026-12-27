import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';

export class RelationshipService {
  private async blocked(fromId: string, toId: string) {
    return prisma.relationship.findFirst({
      where: { type: 'BLOCK', status: 'ACTIVE', OR: [{ fromId, toId }, { fromId: toId, toId: fromId }] },
    });
  }

  async follow(fromId: string, toHandle: string) {
    const target = await prisma.publicProfile.findUnique({ where: { handle: toHandle } });
    if (!target || !target.isPublished) throw new AppError(404, 'Profile not found');
    if (target.id === fromId) throw new AppError(400, 'Cannot follow yourself');

    const blocked = await this.blocked(fromId, target.id);
    if (blocked) throw new AppError(403, 'Cannot follow this profile');

    const rel = await prisma.relationship.upsert({
      where: { fromId_toId_type: { fromId, toId: target.id, type: 'FOLLOW' } },
      create: { fromId, toId: target.id, type: 'FOLLOW', status: 'ACTIVE' },
      update: { status: 'ACTIVE', endedAt: null },
    });

    const sender = await prisma.publicProfile.findUnique({ where: { id: fromId } });
    await prisma.notification.create({
      data: {
        recipientId: target.id,
        sourceActorId: fromId,
        type: 'FOLLOW',
        referenceId: rel.id,
        referenceType: 'relationship',
        title: `${sender?.displayName ?? 'Someone'} followed you`,
      },
    });

    return rel;
  }

  async subscribe(fromId: string, toHandle: string) {
    const target = await prisma.publicProfile.findUnique({ where: { handle: toHandle } });
    if (!target || !target.isPublished) throw new AppError(404, 'Profile not found');
    if (target.id === fromId) throw new AppError(400, 'Cannot subscribe to yourself');

    const blocked = await this.blocked(fromId, target.id);
    if (blocked) throw new AppError(403, 'Cannot subscribe to this profile');

    const rel = await prisma.relationship.upsert({
      where: { fromId_toId_type: { fromId, toId: target.id, type: 'SUBSCRIBE' } },
      create: { fromId, toId: target.id, type: 'SUBSCRIBE', status: 'ACTIVE' },
      update: { status: 'ACTIVE', endedAt: null },
    });

    const sender = await prisma.publicProfile.findUnique({ where: { id: fromId } });
    await prisma.notification.create({
      data: {
        recipientId: target.id,
        sourceActorId: fromId,
        type: 'FOLLOW',
        referenceId: rel.id,
        referenceType: 'relationship',
        title: `${sender?.displayName ?? 'Someone'} subscribed to your updates`,
      },
    });

    return rel;
  }

  async connect(fromId: string, toHandle: string, note?: string) {
    const target = await prisma.publicProfile.findUnique({ where: { handle: toHandle } });
    if (!target || !target.isPublished) throw new AppError(404, 'Profile not found');
    if (target.id === fromId) throw new AppError(400, 'Cannot connect to yourself');

    if (await this.blocked(fromId, target.id)) throw new AppError(403, 'Cannot connect to this profile');
    const existing = await prisma.relationship.findFirst({
      where: { type: 'CONNECT', status: { in: ['PENDING', 'ACTIVE'] },
        OR: [{ fromId, toId: target.id }, { fromId: target.id, toId: fromId }] },
    });
    if (existing?.status === 'ACTIVE') throw new AppError(409, 'Already connected');
    if (existing?.status === 'PENDING') throw new AppError(409, 'Connection request already sent');

    const rel = await prisma.relationship.upsert({
      where: { fromId_toId_type: { fromId, toId: target.id, type: 'CONNECT' } },
      create: { fromId, toId: target.id, type: 'CONNECT', status: 'PENDING', note },
      update: { status: 'PENDING', note, endedAt: null },
    });

    // Notify recipient
    const sender = await prisma.publicProfile.findUnique({ where: { id: fromId } });
    await prisma.notification.create({
      data: {
        recipientId: target.id,
        sourceActorId: fromId,
        type: 'CONNECTION_REQUEST',
        referenceId: rel.id,
        referenceType: 'relationship',
        title: `${sender?.displayName ?? 'Someone'} sent you a connection request`,
      },
    });

    return rel;
  }

  async acceptConnection(actorId: string, relationshipId: string) {
    const rel = await prisma.relationship.findUnique({ where: { id: relationshipId } });
    if (!rel || rel.type !== 'CONNECT' || rel.toId !== actorId) throw new AppError(404, 'Connection request not found');
    if (rel.status !== 'PENDING') throw new AppError(400, 'Request is not pending');

    const accepted = await prisma.relationship.update({
      where: { id: relationshipId },
      data: { status: 'ACTIVE', acceptedAt: new Date() },
    });

    // Notify initiator
    const acceptor = await prisma.publicProfile.findUnique({ where: { id: actorId } });
    await prisma.notification.create({
      data: {
        recipientId: rel.fromId,
        sourceActorId: actorId,
        type: 'CONNECTION_ACCEPTED',
        referenceId: rel.id,
        referenceType: 'relationship',
        title: `${acceptor?.displayName ?? 'Someone'} accepted your connection request`,
      },
    });

    return accepted;
  }

  async removeRelationship(actorId: string, relationshipId: string) {
    const rel = await prisma.relationship.findUnique({ where: { id: relationshipId } });
    if (!rel || (rel.type === 'BLOCK' && rel.fromId !== actorId) || (rel.fromId !== actorId && rel.toId !== actorId)) {
      throw new AppError(404, 'Relationship not found');
    }
    await prisma.relationship.update({
      where: { id: relationshipId },
      data: { status: 'ENDED', endedAt: new Date() },
    });
    return { deleted: true };
  }

  async block(fromId: string, toHandle: string) {
    const target = await prisma.publicProfile.findUnique({ where: { handle: toHandle } });
    if (!target || !target.isPublished) throw new AppError(404, 'Profile not found');
    if (target.id === fromId) throw new AppError(400, 'Cannot block yourself');

    return prisma.$transaction(async (tx) => {
      await tx.relationship.updateMany({
        where: {
          OR: [
            { fromId, toId: target.id },
            { fromId: target.id, toId: fromId },
          ],
          type: { in: ['CONNECT', 'FOLLOW', 'SUBSCRIBE'] },
        },
        data: { status: 'ENDED', endedAt: new Date() },
      });

      return tx.relationship.upsert({
        where: { fromId_toId_type: { fromId, toId: target.id, type: 'BLOCK' } },
        create: { fromId, toId: target.id, type: 'BLOCK', status: 'ACTIVE' },
        update: { status: 'ACTIVE', endedAt: null },
      });
    });
  }

  async unblock(fromId: string, toHandle: string) {
    const target = await prisma.publicProfile.findUnique({ where: { handle: toHandle } });
    if (!target) throw new AppError(404, 'Profile not found');
    const rel = await prisma.relationship.findUnique({
      where: { fromId_toId_type: { fromId, toId: target.id, type: 'BLOCK' } },
    });
    if (!rel) throw new AppError(404, 'Block relationship not found');
    return prisma.relationship.update({
      where: { id: rel.id },
      data: { status: 'ENDED', endedAt: new Date() },
    });
  }

  async listRelationships(actorId: string, type?: string, status?: string, incoming = false) {
    return prisma.relationship.findMany({
      where: {
        ...(incoming ? { toId: actorId, NOT: { type: 'BLOCK' as const } } : { fromId: actorId }),
        ...(type ? { type: type as never } : {}),
        ...(status ? { status: status as never } : {}),
      },
      include: {
        from: { select: { handle: true, displayName: true } },
        to: {
          select: {
            id: true, handle: true, displayName: true, avatarUrl: true, type: true,
            humanProfile: { select: { headline: true } },
            personaProfile: { select: { roleTitle: true } },
          },
        },
      },
      orderBy: { initiatedAt: 'desc' },
    });
  }

  async checkRelationship(actorId: string, targetHandle: string) {
    const target = await prisma.publicProfile.findUnique({
      where: { handle: targetHandle },
      select: { id: true },
    });
    if (!target) return { follow: null, connect: null };

    const [follow, connect, subscription, block] = await Promise.all([
      prisma.relationship.findFirst({
        where: { fromId: actorId, toId: target.id, type: 'FOLLOW', status: { not: 'ENDED' } },
        select: { id: true, type: true, status: true },
      }),
      prisma.relationship.findFirst({
        where: { OR: [{ fromId: actorId, toId: target.id }, { fromId: target.id, toId: actorId }], type: 'CONNECT', status: { in: ['ACTIVE', 'PENDING'] } },
        select: { id: true, type: true, status: true },
      }),
      prisma.relationship.findFirst({
        where: { fromId: actorId, toId: target.id, type: 'SUBSCRIBE', status: 'ACTIVE' },
        select: { id: true, type: true, status: true },
      }),
      prisma.relationship.findFirst({
        where: { fromId: actorId, toId: target.id, type: 'BLOCK', status: 'ACTIVE' },
        select: { id: true, type: true, status: true },
      }),
    ]);

    return { follow, connect, subscription, block };
  }
}

export const relationshipService = new RelationshipService();
