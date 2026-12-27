import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { relationshipService } from './relationship.service.js';

const PREFIX = `phase2-${Date.now()}`;

let fromId = '';
let toId = '';
let toHandle = '';

beforeEach(async () => {
  const suffix = `${process.hrtime.bigint()}`;
  const from = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-from-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Phase Two From',
      isPublished: true,
    },
  });
  const to = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-to-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Phase Two To',
      isPublished: true,
    },
  });

  fromId = from.id;
  toId = to.id;
  toHandle = to.handle;
});

afterEach(async () => {
  await prisma.publicProfile.deleteMany({ where: { handle: { startsWith: PREFIX } } });
});

after(async () => {
  await prisma.$disconnect();
});

test('follow creates an active relationship and recipient notification', async () => {
  const rel = await relationshipService.follow(fromId, toHandle);

  assert.equal(rel.fromId, fromId);
  assert.equal(rel.toId, toId);
  assert.equal(rel.type, 'FOLLOW');
  assert.equal(rel.status, 'ACTIVE');

  const notification = await prisma.notification.findFirst({
    where: { recipientId: toId, sourceActorId: fromId, referenceId: rel.id },
  });
  assert.equal(notification?.type, 'FOLLOW');
});

test('subscribe creates an active subscription relationship', async () => {
  const rel = await relationshipService.subscribe(fromId, toHandle);

  assert.equal(rel.fromId, fromId);
  assert.equal(rel.toId, toId);
  assert.equal(rel.type, 'SUBSCRIBE');
  assert.equal(rel.status, 'ACTIVE');
});

test('connect creates a pending request and accept activates it', async () => {
  const rel = await relationshipService.connect(fromId, toHandle, 'hello');

  assert.equal(rel.type, 'CONNECT');
  assert.equal(rel.status, 'PENDING');

  const accepted = await relationshipService.acceptConnection(toId, rel.id);
  assert.equal(accepted.status, 'ACTIVE');
  assert.ok(accepted.acceptedAt);

  const notification = await prisma.notification.findFirst({
    where: { recipientId: fromId, sourceActorId: toId, referenceId: rel.id },
  });
  assert.equal(notification?.type, 'CONNECTION_ACCEPTED');
});

test('block relationship prevents follow and subscribe', async () => {
  await prisma.relationship.create({
    data: { fromId: toId, toId: fromId, type: 'BLOCK', status: 'ACTIVE' },
  });

  await assert.rejects(() => relationshipService.follow(fromId, toHandle), /Cannot follow this profile/);
  await assert.rejects(() => relationshipService.subscribe(fromId, toHandle), /Cannot subscribe to this profile/);
});

test('recipients see invitations and established connections in both directions', async () => {
  const rel = await relationshipService.connect(fromId, toHandle);
  const inbox = await relationshipService.listRelationships(toId, 'CONNECT', 'PENDING', true);
  assert.equal(inbox[0].id, rel.id);
  const handle = inbox[0].from.handle;
  await assert.rejects(relationshipService.connect(toId, handle), /already sent/);
  await relationshipService.acceptConnection(toId, rel.id);
  assert.equal((await relationshipService.checkRelationship(toId, handle)).connect?.status, 'ACTIVE');
});

test('only the blocker can lift a block and ended blocks allow reconnection', async () => {
  const block = await relationshipService.block(fromId, toHandle);
  await assert.rejects(relationshipService.removeRelationship(toId, block.id));
  await assert.rejects(relationshipService.connect(fromId, toHandle));
  await relationshipService.unblock(fromId, toHandle);
  await relationshipService.connect(fromId, toHandle);
  await relationshipService.follow(fromId, toHandle);
});

test('network filters include received connections, mutual contacts and open results before pagination', async () => {
  const { searchService } = await import('./search.service.js');
  const mutual = await prisma.publicProfile.create({ data: {
    handle: PREFIX + '-mutual', displayName: 'Mutual contact', type: 'HUMAN', isPublished: true,
  } });
  const direct = await relationshipService.connect(fromId, toHandle);
  await relationshipService.acceptConnection(toId, direct.id);
  await prisma.relationship.create({ data: { fromId: mutual.id, toId: fromId, type: 'CONNECT', status: 'ACTIVE' } });
  const search = (layer: 'FIRST'|'SECOND'|'THIRD', query?: string) =>
    searchService.search({network:{viewerId:toId, layer}, query});
  assert.equal((await search('FIRST')).data[0].id, fromId);
  assert.equal((await search('SECOND','Mutual')).data[0].id, mutual.id);
  assert.equal((await search('THIRD',PREFIX)).total, 0);
});
