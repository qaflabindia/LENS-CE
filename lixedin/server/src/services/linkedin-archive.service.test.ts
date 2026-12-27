import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { makeZip } from '../lib/zip-fixture.js';
import { linkedInArchiveService as svc } from './linkedin-archive.service.js';
import { applySync, previewSync } from './linkedin-archive-sync.service.js';

const PREFIX = `arc-${Date.now()}`;
let profileId = '';

const ZIP = makeZip({
  'Profile.csv': 'First Name,Last Name,Headline,Summary,Geo Location\nAda,Lovelace,Analyst,I write programs,London\n',
  'Positions.csv': 'Company Name,Title,Description,Location,Started On,Finished On\nAcme,Engineer,Built things,Pune,Jan 2020,\n',
  'Skills.csv': 'Name\nTypeScript\n',
  'Shares.csv': 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n2024-03-01 10:15:00,https://www.linkedin.com/feed/update/urn:li:share:7001/,First post,,,CONNECTIONS\n2024-04-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:share:7002/,Second post,https://example.com/a,https://media.example.com/1.png,PUBLIC\n',
  'Comments.csv': 'Date,Link,Message\n2024-05-02 08:00:00,https://www.linkedin.com/feed/update/urn:li:activity:900?commentUrn=urn%3Ali%3Acomment%3A%28activity%3A900%2C555%29,Nice work\n',
});

const all = () => prisma.linkedInArchiveItem.findMany({ where: { profileId } });
const idOf = async (kind: 'POST' | 'COMMENT' | 'POSITION', text?: string) =>
  (await prisma.linkedInArchiveItem.findFirstOrThrow({ where: { profileId, kind, ...(text ? { text } : {}) } })).id;

beforeEach(async () => {
  const p = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-${process.hrtime.bigint()}`.slice(0, 32), type: 'HUMAN', displayName: 'Ada', isPublished: true,
      humanProfile: { create: { firstName: 'Ada', lastName: 'Lovelace' } },
    },
  });
  profileId = p.id;
});
afterEach(async () => { await prisma.publicProfile.deleteMany({ where: { handle: { startsWith: PREFIX } } }); });
after(async () => { await prisma.$disconnect(); });

test('import is idempotent and counts what it added', async () => {
  const first = await svc.importArchive(profileId, 'x.zip', ZIP);
  assert.deepEqual(first.added, { PROFILE: 1, POSITION: 1, SKILL: 1, POST: 2, COMMENT: 1 });
  const again = await svc.importArchive(profileId, 'x.zip', ZIP);
  assert.deepEqual(again.added, {});
  assert.equal(again.alreadyKnown, 6);
  assert.equal((await all()).length, 6);
});

test('portal sync adds entries and fills empty profile text, never overwriting by default', async () => {
  await svc.importArchive(profileId, 'x.zip', ZIP);
  const preview = await previewSync(profileId);
  assert.equal((preview.sections.EXPERIENCE as { add: unknown[] }).add.length, 1);
  assert.equal((preview.text.headline as { action: string }).action, 'fill');

  await applySync(profileId, { overwrite: [] });
  const section = await prisma.profileSection.findUniqueOrThrow({ where: { profileId_sectionType: { profileId, sectionType: 'EXPERIENCE' } } });
  assert.equal((section.data as { items: { source: string }[] }).items[0].source, 'linkedin-archive');
  assert.equal((await prisma.humanProfile.findUniqueOrThrow({ where: { profileId } })).headline, 'Analyst');

  await prisma.humanProfile.update({ where: { profileId }, data: { headline: 'My own words' } });
  await applySync(profileId, { overwrite: [] });
  assert.equal((await prisma.humanProfile.findUniqueOrThrow({ where: { profileId } })).headline, 'My own words');
  assert.equal((await previewSync(profileId)).sections.EXPERIENCE.add.length, 0);
});

test('local erasure wipes the content, keeps only a hash, and a re-upload cannot bring it back', async () => {
  await svc.importArchive(profileId, 'x.zip', ZIP);
  const id = await idOf('POST', 'First post');
  await svc.erase(profileId, [id], 'LOCAL');

  const row = await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id } });
  assert.equal(row.status, 'ERASED');
  assert.equal(row.erasedVia, 'LOCAL_ONLY');
  assert.deepEqual([row.text, row.url, row.urn, row.data, row.occurredAt], [null, null, null, null, null]);
  assert.match(row.fingerprint, /^[0-9a-f]{64}$/);

  const again = await svc.importArchive(profileId, 'x.zip', ZIP);
  assert.equal(again.skippedErased, 1);
  assert.equal((await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id } })).text, null);
});

test('deleting on LinkedIn without a connection never claims success, and marking it deleted keeps it listed', async () => {
  await svc.importArchive(profileId, 'x.zip', ZIP);
  const id = await idOf('COMMENT');
  const { results } = await svc.erase(profileId, [id], 'LINKEDIN');
  assert.equal(results[0].outcome, 'FAILED');
  const stuck = await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id } });
  assert.equal(stuck.status, 'ACTIVE');
  assert.ok(stuck.failureReason && stuck.text);

  assert.deepEqual(await svc.markDeleted(profileId, [id]), { deleted: 1 });
  const done = await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([done.status, done.erasedVia, done.failureReason], ['DELETED', 'MANUAL_CONFIRMED', null]);
  assert.ok(done.text && done.url, 'a deleted entry keeps its text and link so the member can check it');

  assert.deepEqual(await svc.markNotDeleted(profileId, [id]), { restored: 1 });
  const back = await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([back.status, back.erasedVia, back.erasedAt], ['ACTIVE', null, null]);
});

test('erasing a synced position also removes it from the public profile', async () => {
  await svc.importArchive(profileId, 'x.zip', ZIP);
  await applySync(profileId, { overwrite: [] });
  await svc.erase(profileId, [await idOf('POSITION')], 'LOCAL');
  const section = await prisma.profileSection.findUniqueOrThrow({ where: { profileId_sectionType: { profileId, sectionType: 'EXPERIENCE' } } });
  assert.deepEqual((section.data as { items: unknown[] }).items, []);
});

test('forget everything leaves no archive content anywhere', async () => {
  await svc.importArchive(profileId, 'x.zip', ZIP);
  await applySync(profileId, { overwrite: [] });
  const result = await svc.forgetAll(profileId, { clearProfileText: true, disconnect: true });
  assert.equal(result.itemsErased, 6);
  assert.deepEqual(result.profileFieldsCleared.sort(), ['headline', 'location', 'summary']);

  for (const row of await all()) {
    assert.deepEqual([row.status, row.text, row.url, row.data], ['ERASED', null, null, null]);
  }
  assert.equal(await prisma.linkedInArchiveImport.count({ where: { profileId } }), 0);
  const human = await prisma.humanProfile.findUniqueOrThrow({ where: { profileId } });
  assert.deepEqual([human.headline, human.summary], ['', '']);
  const skills = await prisma.profileSection.findUniqueOrThrow({ where: { profileId_sectionType: { profileId, sectionType: 'SKILLS' } } });
  assert.deepEqual((skills.data as { items: unknown[] }).items, []);
});

test('filters by text and date, and select-all-matching skips erased items', async () => {
  await svc.importArchive(profileId, 'x.zip', ZIP);
  const from = new Date('2024-03-15');

  const late = await svc.list(profileId, { kind: 'POST', from, page: 1, limit: 25, sort: 'desc' });
  assert.deepEqual(late.items.map(i => i.text), ['Second post']);

  const found = await svc.list(profileId, { search: 'nice', page: 1, limit: 25, sort: 'asc' });
  assert.deepEqual(found.items.map(i => i.kind), ['COMMENT']);

  const oldestFirst = await svc.list(profileId, { kind: 'POST', page: 1, limit: 25, sort: 'asc' });
  assert.deepEqual(oldestFirst.items.map(i => i.text), ['First post', 'Second post']);

  await svc.erase(profileId, [await idOf('POST', 'First post')], 'LOCAL');
  const { ids, truncated } = await svc.selectableIds(profileId, { kind: 'POST' });
  assert.equal(ids.length, 1);
  assert.equal(truncated, false);
});

test('every field in the data can be filtered on, and facets list only what exists', async () => {
  await svc.importArchive(profileId, 'x.zip', ZIP);
  await svc.importArchive(profileId, 'r.zip', makeZip({
    'Reactions.csv': 'Date,Type,Link\n2023-01-05 08:00:00,LIKE,https://www.linkedin.com/feed/update/urn:li:activity:11/\n2023-02-05 08:00:00,PRAISE,https://www.linkedin.com/feed/update/urn:li:activity:11/\n2024-02-05 08:00:00,LIKE,https://www.linkedin.com/feed/update/urn:li:activity:12/\n',
  }));
  const ids = async (q: Parameters<typeof svc.selectableIds>[1]) => (await svc.selectableIds(profileId, q)).ids.length;

  assert.equal(await ids({ kind: 'POST', visibility: 'CONNECTIONS' }), 1);
  assert.equal(await ids({ kind: 'POST', hasLink: true }), 1);
  assert.equal(await ids({ kind: 'POST', hasLink: false }), 1);
  assert.equal(await ids({ kind: 'POST', hasMedia: true }), 1);
  assert.equal(await ids({ kind: 'REACTION', reactionType: 'LIKE' }), 2);
  assert.equal(await ids({ kind: 'REACTION', onPost: 'urn:li:activity:11' }), 2);
  assert.equal(await ids({ kind: 'REACTION', reactionType: 'LIKE', onPost: 'urn:li:activity:11', to: new Date('2023-12-31') }), 1);
  assert.equal(await ids({ kind: 'COMMENT', autoDeletable: true }), 1);
  assert.equal(await ids({ kind: 'REACTION', autoDeletable: true }), 0);
  assert.equal(await ids({ kind: 'REACTION', autoDeletable: false }), 3);

  const facets = await svc.facets(profileId, 'REACTION');
  assert.deepEqual(facets.reactionTypes, [{ value: 'LIKE', count: 2 }, { value: 'PRAISE', count: 1 }]);
  assert.deepEqual(facets.years, [{ value: '2024', count: 1 }, { value: '2023', count: 2 }]);
  assert.deepEqual(facets.posts[0], { value: 'urn:li:activity:11', count: 2 });
  const posts = await svc.facets(profileId, 'POST');
  assert.deepEqual([posts.withLink, posts.withMedia, posts.autoDeletable], [1, 1, 2]);

  const [gone] = (await svc.selectableIds(profileId, { kind: 'REACTION', reactionType: 'PRAISE' })).ids;
  await svc.markDeleted(profileId, [gone]);
  assert.deepEqual((await svc.facets(profileId, 'REACTION', 'ACTIVE')).reactionTypes, [{ value: 'LIKE', count: 2 }]);
  assert.deepEqual((await svc.facets(profileId, 'REACTION', 'DELETED')).reactionTypes, [{ value: 'PRAISE', count: 1 }]);
  assert.equal((await svc.facets(profileId, 'REACTION')).total, 3);
});

test('posts can be filtered by theme, and the choices list only themes that occur', async () => {
  await svc.importArchive(profileId, 'x.zip', ZIP);
  const [first, second] = (await svc.selectableIds(profileId, { kind: 'POST' })).ids;
  await prisma.linkedInArchiveItem.update({ where: { id: first! }, data: { themes: ['ai', 'finance'], assessedAt: new Date() } });
  await prisma.linkedInArchiveItem.update({ where: { id: second! }, data: { themes: [], assessedAt: new Date() } });
  const ids = async (theme: string) => (await svc.selectableIds(profileId, { kind: 'POST', theme })).ids.length;
  assert.equal(await ids('ai'), 1);
  assert.equal(await ids('finance'), 1);
  assert.equal(await ids('quantum'), 0);
  assert.equal(await ids('none'), 1);
  const facets = await svc.facets(profileId, 'POST');
  assert.deepEqual(facets.themes.map(t => [t.value, t.label, t.count]), [['ai', 'AI & machine learning', 1], ['finance', 'Finance & banking', 1]]);
  assert.equal(facets.unclassified, 1);
  const listed = await svc.list(profileId, { kind: 'POST', theme: 'ai', page: 1, limit: 10, sort: 'desc' });
  assert.deepEqual(listed.items[0]!.themes, ['AI & machine learning', 'Finance & banking']);
});

test('reposts and group posts can only be finished by hand, and are never counted as deletable', async () => {
  await svc.importArchive(profileId, 'real.zip', makeZip({
    'InstantReposts.csv': 'Date,Link\n2026-02-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:activity:55\n',
    'Shares.csv': 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n2026-02-02 09:00:00,https://www.linkedin.com/feed/update/urn:li:groupPost:1-2,In a group,,,MEMBER_NETWORK\n2026-02-03 09:00:00,https://www.linkedin.com/feed/update/urn:li:share:9,Normal,,,MEMBER_NETWORK\n',
  }));
  assert.equal((await svc.selectableIds(profileId, { kind: 'POST', autoDeletable: true })).ids.length, 1);
  assert.equal((await svc.facets(profileId, 'POST')).autoDeletable, 1);
  const { ids } = await svc.selectableIds(profileId, { kind: 'REPOST' });
  assert.equal(ids.length, 1);
  const { results } = await svc.erase(profileId, ids, 'LINKEDIN');
  assert.equal(results[0].outcome, 'FAILED');
});

test('articles, media and votes are governed like posts: manual-only, filterable by year, and stay listed once deleted', async () => {
  await svc.importArchive(profileId, 'activity.zip', makeZip({
    'Rich_Media.csv': 'Date/Time,Media Description,Media Link\n"You uploaded a feed photo on June 12, 2026 at 9:15 AM (GMT)", -,https://media.licdn.com/x/1.png\n',
    'Votes.csv': 'Date,Link,OptionText\n2025-02-01 08:00:00,https://www.linkedin.com/feed/update/urn:li:ugcPost:42,Option A\n',
    'Articles/Articles/one.html': '<title>One</title><a href="https://www.linkedin.com/pulse/one-1">x</a>Created on 2026-01-01 00:00',
  }));
  for (const kind of ['ARTICLE', 'MEDIA', 'VOTE'] as const) {
    assert.equal((await svc.selectableIds(profileId, { kind })).ids.length, 1, kind);
    assert.equal((await svc.facets(profileId, kind)).autoDeletable, 0, kind);
  }
  assert.equal((await svc.selectableIds(profileId, { kind: 'VOTE', from: new Date('2026-01-01') })).ids.length, 0);
  const { ids } = await svc.selectableIds(profileId, { kind: 'ARTICLE' });
  const { results } = await svc.erase(profileId, ids, 'LINKEDIN');
  assert.equal(results[0].outcome, 'FAILED');
  await svc.markDeleted(profileId, ids);
  const item = await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id: ids[0] } });
  assert.equal(item.status, 'DELETED');
  assert.ok(item.url);
});

test('with LinkedIn connected: delete loops over the selection, edit patches the post, and refusals are queued', async () => {
  const keep = { ...process.env };
  Object.assign(process.env, { LINKEDIN_CLIENT_ID: 'id', LINKEDIN_CLIENT_SECRET: 'secret', LINKEDIN_TOKEN_KEY: 'test-key' });
  const { encryptToken } = await import('./linkedin-api.service.js');
  const connectionId = `member:${profileId}`;
  await prisma.linkedInConnection.create({
    data: { id: connectionId, personUrn: 'urn:li:person:abc', name: 'Ada', accessToken: encryptToken('tok', 'test-key'), scopes: 'w_member_social', expiresAt: new Date(Date.now() + 3600_000) },
  });
  const calls: { method: string; url: string; headers: Record<string, string>; body: string | undefined }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ method: String(init.method), url: String(url), headers: init.headers as Record<string, string>, body: init.body as string | undefined });
    return String(url).includes('7002') ? new Response('{"message":"nope"}', { status: 403 }) : new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    await svc.importArchive(profileId, 'real.zip', makeZip({
      'Shares.csv': 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n2024-03-01 10:15:00,https://www.linkedin.com/feed/update/urn:li:share:7001/,First (post),,,CONNECTIONS\n2024-04-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:share:7002/,Second,,,PUBLIC\n2024-05-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:groupPost:1-2,Group,,,PUBLIC\n',
      'Comments.csv': 'Date,Link,Message\n2024-05-02 08:00:00,https://www.linkedin.com/feed/update/urn:li:activity:900,No comment id\n',
    }));

    const { items } = await svc.list(profileId, { kind: 'POST', page: 1, limit: 25, sort: 'asc' });
    const flags = Object.fromEntries(items.map(i => [i.text, [i.canEdit, i.canDeleteOnLinkedIn]]));
    assert.deepEqual(flags, { 'First (post)': [true, true], Second: [true, true], Group: [false, false] });
    const comment = (await svc.list(profileId, { kind: 'COMMENT', page: 1, limit: 25, sort: 'asc' })).items[0];
    assert.deepEqual([comment.canEdit, comment.canDeleteOnLinkedIn], [false, false]);

    const first = items.find(i => i.text === 'First (post)')!;
    await svc.editPost(profileId, first.id, 'Changed (text)');
    const patch = calls.at(-1)!;
    assert.equal(patch.method, 'POST');
    assert.equal(patch.headers['X-RestLi-Method'], 'PARTIAL_UPDATE');
    assert.match(patch.url, /\/rest\/posts\/urn%3Ali%3Ashare%3A7001$/);
    assert.deepEqual(JSON.parse(patch.body!), { patch: { $set: { commentary: 'Changed \\(text\\)' } } });
    assert.equal((await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id: first.id } })).text, 'Changed (text)');

    const group = items.find(i => i.text === 'Group')!;
    await assert.rejects(svc.editPost(profileId, group.id, 'x'), /open this one on LinkedIn/);
    await assert.rejects(svc.editPost(profileId, comment.id, 'x'), /open this one on LinkedIn/);

    const { ids } = await svc.selectableIds(profileId, { kind: 'POST' });
    const { results } = await svc.erase(profileId, ids, 'LINKEDIN');
    const outcome = (text: string) => results.find(r => r.id === items.find(i => i.text === text)!.id)!.outcome;
    assert.equal(outcome('First (post)'), 'DELETED');
    assert.equal(outcome('Second'), 'FAILED');
    assert.equal(outcome('Group'), 'FAILED');
    assert.equal(calls.filter(c => c.method === 'DELETE').length, 2, 'the group post never reaches the API');
    const erased = await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id: first.id } });
    assert.deepEqual([erased.status, erased.erasedVia], ['DELETED', 'LINKEDIN_API']);
    assert.ok(erased.text && erased.url);
  } finally {
    globalThis.fetch = realFetch;
    await prisma.linkedInConnection.deleteMany({ where: { id: connectionId } });
    for (const key of ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_TOKEN_KEY']) {
      if (keep[key] === undefined) delete process.env[key]; else process.env[key] = keep[key];
    }
  }
});

test('a newer export that lacks items reports them as missing, and confirming marks them removed', async () => {
  await svc.importArchive(profileId, 'old.zip', ZIP);
  const newer = makeZip({
    'Shares.csv': 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n2024-03-01 10:15:00,https://www.linkedin.com/feed/update/urn:li:share:7001/,First post,,,CONNECTIONS\n',
  });
  const r = await svc.importArchive(profileId, 'new.zip', newer);
  assert.deepEqual(r.gone, { POST: 1 });
  assert.equal((await all()).filter(i => i.kind === 'COMMENT' && i.status === 'ACTIVE').length, 1);

  const before = (await svc.compare(profileId)).kinds.POST!;
  assert.deepEqual([before.loaded, before.linkedin, before.lixedin, before.missing], [2, 1, 2, 1]);
  assert.equal((await svc.compare(profileId)).inSync, false);

  assert.deepEqual(await svc.reconcile(profileId), { deleted: 1 });
  const gone = (await all()).find(i => i.kind === 'POST' && i.status === 'DELETED')!;
  assert.equal(gone.erasedVia, 'MANUAL_CONFIRMED');
  assert.ok(gone.text);
  assert.equal(gone.firstImportId !== null, true);

  const after = await svc.compare(profileId);
  assert.deepEqual([after.kinds.POST!.loaded, after.kinds.POST!.linkedin, after.kinds.POST!.lixedin, after.kinds.POST!.removedByHand], [2, 1, 1, 1]);
  assert.equal(after.inSync, true);
  assert.deepEqual(await svc.reconcile(profileId), { deleted: 0 });
  assert.ok(after.recent.some(e => e.type === 'GONE_FROM_EXPORT'));
});

test('an item removed through lixedin that a later export still lists is reported, not forgotten', async () => {
  await svc.importArchive(profileId, 'old.zip', ZIP);
  const id = await idOf('POST', 'First post');
  await svc.erase(profileId, [id], 'LINKEDIN');
  await svc.markDeleted(profileId, [id]);
  const mid = await svc.compare(profileId);
  assert.deepEqual([mid.kinds.POST!.loaded, mid.kinds.POST!.linkedin, mid.kinds.POST!.removedByHand], [2, 1, 1]);
  assert.equal(mid.inSync, true);

  const again = await svc.importArchive(profileId, 'later.zip', ZIP);
  assert.deepEqual(again.stillThere, { POST: 1 });
  assert.equal(again.skippedErased, 0);
  const after = await svc.compare(profileId);
  assert.deepEqual([after.kinds.POST!.linkedin, after.kinds.POST!.stillThere, after.inSync], [2, 1, false]);
  assert.equal((await all()).find(i => i.id === id)!.status, 'DELETED');
  assert.ok(after.recent.some(e => e.type === 'REMOVED_BY_HAND'));
});

test('forgetting everything also clears the change log', async () => {
  await svc.importArchive(profileId, 'old.zip', ZIP);
  await svc.erase(profileId, [await idOf('POST', 'First post')], 'LOCAL');
  assert.equal((await svc.compare(profileId)).recent[0]?.type, 'FORGOTTEN_HERE');
  await svc.forgetAll(profileId, { clearProfileText: false, disconnect: false });
  assert.equal((await svc.compare(profileId)).recent.length, 0);
});

test('items deleted on LinkedIn can be marked in bulk and stay listed as deleted', async () => {
  await svc.importArchive(profileId, 'old.zip', ZIP);
  const first = await idOf('POST', 'First post');
  const second = await idOf('POST', 'Second post');
  await svc.erase(profileId, [first], 'LINKEDIN');
  assert.deepEqual(await svc.markDeleted(profileId, [first, second]), { deleted: 2 });
  assert.deepEqual(await svc.markDeleted(profileId, [first, second]), { deleted: 0 });
  const rows = (await all()).filter(i => i.kind === 'POST');
  assert.ok(rows.every(i => i.status === 'DELETED' && i.erasedVia === 'MANUAL_CONFIRMED' && i.text && i.url));
  assert.equal((await svc.list(profileId, { kind: 'POST', status: 'DELETED', page: 1, limit: 25, sort: 'desc' })).total, 2);
  const c = await svc.compare(profileId);
  assert.deepEqual([c.kinds.POST!.lixedin, c.kinds.POST!.removedByHand, c.kinds.POST!.loaded], [0, 2, 2]);
});

test('paging through ties never repeats or skips an item', async () => {
  const csv = 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n' + Array.from({ length: 30 }, (_, i) =>
    `2024-03-01 10:15:00,https://www.linkedin.com/feed/update/urn:li:share:${8000 + i}/,Same time ${i},,,PUBLIC`).join('\n') + '\n';
  await svc.importArchive(profileId, 'ties.zip', makeZip({ 'Shares.csv': csv }));
  const seen: string[] = [];
  for (let page = 1; page <= 3; page++) seen.push(...(await svc.list(profileId, { kind: 'POST', page, limit: 10, sort: 'desc' })).items.map(i => i.id));
  assert.equal(new Set(seen).size, 30);
});

test('a media upload links to the post made at the same minute, by caption or when only one post exists', async () => {
  await svc.importArchive(profileId, 'm.zip', makeZip({
    'Shares.csv': 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n'
      + '2024-06-01 09:16:02,https://www.linkedin.com/feed/update/urn:li:share:8001/,Dear Parents you have put your children,,,CONNECTIONS\n'
      + '2024-07-01 10:00:10,https://www.linkedin.com/feed/update/urn:li:share:8002/,Launch day,,,CONNECTIONS\n'
      + '2024-07-01 10:00:40,https://www.linkedin.com/feed/update/urn:li:share:8003/,Second note,,,CONNECTIONS\n',
    'Rich_Media.csv': 'Date/Time,Media Description,Media Link\n'
      + '"You uploaded a feed photo on June 1, 2024 at 9:16 AM (GMT)",Dear Parents you have put,\n'
      + '"You uploaded a feed photo on July 1, 2024 at 10:00 AM (GMT)",Second note,https://media.example/a.jpg\n'
      + '"You uploaded a feed photo on July 1, 2024 at 10:00 AM (GMT)",,https://media.example/b.jpg\n'
      + '"You uploaded a feed photo on August 5, 2024 at 10:00 AM (GMT)",,https://media.example/c.jpg\n',
  }));
  const { items } = await svc.list(profileId, { kind: 'MEDIA', page: 1, limit: 20, sort: 'asc' });
  const urlOf = (pred: (i: (typeof items)[number]) => boolean) => items.find(pred)?.postUrl ?? null;
  assert.equal(items.length, 4);
  assert.ok(urlOf(i => (i.occurredAt?.getUTCMonth() ?? 0) === 5)?.endsWith('8001/'));
  assert.ok(urlOf(i => i.text === 'Second note')?.endsWith('8003/'));
  assert.equal(urlOf(i => i.url === 'https://media.example/b.jpg'), null);
  assert.equal(urlOf(i => i.url === 'https://media.example/c.jpg'), null);
});

test('additional LinkedIn entries need explicit selection and hidden recommendations are never imported', async () => {
  const zip = makeZip({
    'Projects.csv': 'Title,Description,Url\nEngine,Design,https://example.com\n',
    'Publications.csv': 'Name,Description,Publisher\nNotes,History,Press\n',
    'Recommendations_Received.csv': 'First Name,Last Name,Text,Status\nAlan,Test,Great,VISIBLE\nHidden,Person,Private,HIDDEN\n',
  });
  const result = await svc.importArchive(profileId, 'profile.zip', zip);
  assert.deepEqual(result.added, { PROJECT: 1, PUBLICATION: 1, RECOMMENDATION: 1 });
  assert.equal((await applySync(profileId, { overwrite: [] })).addedEntries, 0);
  const selected = (await all()).map(row => row.fingerprint);
  assert.equal((await applySync(profileId, { overwrite: [], selected })).addedEntries, 3);
  assert.equal((await applySync(profileId, { overwrite: [], selected })).addedEntries, 0);
});

test('incremental network ZIP deduplicates bulk inserts, updates only changes and preserves reviews', async () => {
  const { importNetwork } = await import('./audience/network.js');
  const zip = (title: string) => makeZip({
    'Shares.csv': 'Date,ShareLink,ShareCommentary\n2024-04-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:share:7002/,Second post\n',
    'Connections.csv': 'First Name,Last Name,URL,Email Address,Company,Position,Connected On\n' +
      Array.from({ length: 502 }, (_, i) =>
        'Name,Test,https://linkedin.com/in/' + (i % 501) + ',,Acme,' + (i === 2 ? title : 'Engineer') + ',01 Apr 2026').join('\n'),
    'Company Follows.csv': 'Organization,Followed On\nAcme,\nACME,\nDelta,\n',
  });
  const first = await importNetwork(profileId, zip('Lead'), 'full.zip');
  assert.equal(first.inserted, 501);
  assert.equal(first.companies, 2);
  assert.equal(first.duplicates, 1);
  await prisma.linkedInArchiveItem.updateMany({ where: { profileId }, data: { assessedBy: 'LLM' } });
  const next = await importNetwork(profileId, zip('Director'), 'updated.zip');
  assert.equal(next.updated, 1);
  assert.equal(next.unchanged, 500);
  assert.equal(next.networkChanged, false);
  assert.equal((await importNetwork(profileId, zip('Director'), 'again.zip')).unchanged, 501);
  assert.equal(await prisma.linkedInArchiveImport.count({ where: { profileId } }), 1);
  assert.equal((await all())[0].assessedBy, 'LLM');
});
