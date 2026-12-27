import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { contentService } from './content.service.js';

const PREFIX = `content-${Date.now()}`;

let authorId = '';
let authorHandle = '';

beforeEach(async () => {
  const suffix = `${process.hrtime.bigint()}`;
  const author = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Content Author',
      isPublished: true,
    },
  });

  authorId = author.id;
  authorHandle = author.handle;
});

afterEach(async () => {
  await prisma.publicProfile.deleteMany({ where: { handle: { startsWith: PREFIX } } });
});

after(async () => {
  await prisma.$disconnect();
});

test('create stores public content and feed returns only public visible items', async () => {
  const publicItem = await contentService.create({
    authorId,
    type: 'POST',
    body: 'Public update',
    tags: ['phase2'],
  });
  await contentService.create({
    authorId,
    type: 'POST',
    body: 'Owner note',
    visibility: 'OWNER_ONLY',
  });

  const feed = await contentService.getFeed(authorHandle);

  assert.equal(feed.total, 1);
  assert.equal(feed.data[0]?.id, publicItem.id);
  assert.equal(feed.data[0]?.body, 'Public update');
});

test('feed paginates public content', async () => {
  await contentService.create({ authorId, type: 'POST', body: 'first' });
  await contentService.create({ authorId, type: 'POST', body: 'second' });

  const firstPage = await contentService.getFeed(authorHandle, 1, 1);
  const secondPage = await contentService.getFeed(authorHandle, 2, 1);

  assert.equal(firstPage.total, 2);
  assert.equal(firstPage.limit, 1);
  assert.equal(firstPage.hasMore, true);
  assert.equal(secondPage.hasMore, false);
  assert.notEqual(firstPage.data[0]?.id, secondPage.data[0]?.id);
});

test('only authors can edit or remove a post and private profiles have no public feed', async () => {
  const post = await contentService.create({ authorId, type: 'POST', body: 'Initial' });
  await assert.rejects(contentService.changePost('other', post.id, 'Changed'), /not found/);
  await assert.rejects(contentService.changePost('other', post.id, null), /not found/);
  await contentService.changePost(authorId, post.id, 'Edited');
  assert.equal((await contentService.getFeed(authorHandle)).data[0].body, 'Edited');
  await contentService.changePost(authorId, post.id, null);
  assert.equal((await contentService.getFeed(authorHandle)).total, 0);
  await prisma.publicProfile.update({ where: { id: authorId }, data: { isPublished: false } });
  await assert.rejects(contentService.getFeed(authorHandle), /not found/);
});
