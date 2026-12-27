import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { notificationService } from './notification.service.js';

const PREFIX = `notif-${Date.now()}`;

let recipientId = '';
let sourceId = '';

beforeEach(async () => {
  const suffix = `${process.hrtime.bigint()}`;
  const recipient = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-r-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Notification Recipient',
      isPublished: true,
    },
  });
  const source = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-s-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Notification Source',
      isPublished: true,
    },
  });

  recipientId = recipient.id;
  sourceId = source.id;
});

afterEach(async () => {
  await prisma.publicProfile.deleteMany({ where: { handle: { startsWith: PREFIX } } });
});

after(async () => {
  await prisma.$disconnect();
});

test('list returns unread notifications with source actor context', async () => {
  const notification = await prisma.notification.create({
    data: {
      recipientId,
      sourceActorId: sourceId,
      type: 'FOLLOW',
      title: 'followed you',
    },
  });
  await prisma.notification.create({
    data: {
      recipientId,
      sourceActorId: sourceId,
      type: 'FOLLOW',
      title: 'read item',
      isRead: true,
      readAt: new Date(),
    },
  });

  const result = await notificationService.list(recipientId, true);

  assert.equal(result.total, 1);
  assert.equal(result.data[0]?.id, notification.id);
  assert.equal(result.data[0]?.sourceActor?.displayName, 'Notification Source');
});

test('markRead and markAllRead update only owned notifications', async () => {
  const first = await prisma.notification.create({
    data: { recipientId, sourceActorId: sourceId, type: 'FOLLOW', title: 'first' },
  });
  await prisma.notification.create({
    data: { recipientId, sourceActorId: sourceId, type: 'FOLLOW', title: 'second' },
  });

  const marked = await notificationService.markRead(recipientId, first.id);
  assert.equal(marked?.isRead, true);
  assert.ok(marked?.readAt);

  const all = await notificationService.markAllRead(recipientId);
  assert.equal(all.count, 1);

  const unread = await notificationService.list(recipientId, true);
  assert.equal(unread.total, 0);
});
