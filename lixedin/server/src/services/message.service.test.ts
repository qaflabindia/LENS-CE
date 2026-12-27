import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { messageService } from './message.service.js';
import { relationshipService } from './relationship.service.js';

const PREFIX = `msg-${Date.now()}`;

let senderId = '';
let recipientId = '';
let senderHandle = '';
let recipientHandle = '';

beforeEach(async () => {
  const suffix = `${process.hrtime.bigint()}`;
  const sender = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-from-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Message Sender',
      isPublished: true,
    },
  });
  const recipient = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-to-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Message Recipient',
      isPublished: true,
    },
  });

  senderId = sender.id;
  recipientId = recipient.id;
  senderHandle = sender.handle;
  recipientHandle = recipient.handle;
});

afterEach(async () => {
  await prisma.publicProfile.deleteMany({ where: { handle: { startsWith: PREFIX } } });
});

after(async () => {
  await prisma.$disconnect();
});

async function connectProfiles() {
  const request = await relationshipService.connect(senderId, recipientHandle);
  await relationshipService.acceptConnection(recipientId, request.id);
}

test('startThread requires an active connection', async () => {
  await assert.rejects(
    () => messageService.startThread(senderId, { targetHandle: recipientHandle, body: 'hello' }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );
});

test('connected profiles can start a thread and notify recipient', async () => {
  await connectProfiles();

  const thread = await messageService.startThread(senderId, {
    targetHandle: recipientHandle,
    subject: 'Intro',
    body: 'Hello from Lixedin',
  });

  assert.equal(thread.participants.length, 2);
  assert.equal(thread.messages[0]?.body, 'Hello from Lixedin');

  const notification = await prisma.notification.findFirst({
    where: { recipientId, sourceActorId: senderId, type: 'MESSAGE_RECEIVED', referenceId: thread.id },
  });
  assert.equal(notification?.referenceType, 'message_thread');
});

test('muted participant does not receive message notifications', async () => {
  await connectProfiles();
  const thread = await messageService.startThread(senderId, {
    targetHandle: recipientHandle,
    body: 'first',
  });
  await messageService.setMuted(recipientId, thread.id, true);
  await prisma.notification.deleteMany({ where: { recipientId, type: 'MESSAGE_RECEIVED', referenceId: thread.id } });

  await messageService.sendMessage(senderId, thread.id, 'quiet update');

  const notifications = await prisma.notification.count({
    where: { recipientId, type: 'MESSAGE_RECEIVED', referenceId: thread.id },
  });
  assert.equal(notifications, 0);
});

test('read and archive update participant thread state', async () => {
  await connectProfiles();
  const thread = await messageService.startThread(senderId, {
    targetHandle: recipientHandle,
    body: 'state check',
  });

  const read = await messageService.markRead(recipientId, thread.id);
  assert.ok(read.lastReadAt);

  const archived = await messageService.archive(recipientId, thread.id);
  assert.ok(archived.archivedAt);

  await messageService.sendMessage(senderId, thread.id, 'unarchive on message');
  const participant = await prisma.messageThreadParticipant.findUniqueOrThrow({
    where: { threadId_profileId: { threadId: thread.id, profileId: recipientId } },
  });
  assert.equal(participant.archivedAt, null);
});

test('block prevents sending to an existing thread', async () => {
  await connectProfiles();
  const thread = await messageService.startThread(senderId, {
    targetHandle: recipientHandle,
    body: 'before block',
  });

  await relationshipService.block(recipientId, senderHandle);

  await assert.rejects(
    () => messageService.sendMessage(senderId, thread.id, 'after block'),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );
});
