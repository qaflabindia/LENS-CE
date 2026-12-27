import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { makeZip } from '../lib/zip-fixture.js';
import { linkedInArchiveService as archive } from './linkedin-archive.service.js';
import { linkedInAssessService as assess } from './linkedin-assess.service.js';
import { useLlmTransport } from './linkedin-assess.llm.js';

const PREFIX = `asm-${Date.now()}`;
let profileId = '';
const saved = { provider: process.env.LLM_PROVIDER, key: process.env.LLM_API_KEY, model: process.env.LLM_MODEL };
const restore = (key: string, value: string | undefined) => { if (value === undefined) delete process.env[key]; else process.env[key] = value; };

const ZIP = makeZip({
  'Profile.csv': 'First Name,Last Name,Headline,Summary,Geo Location\nAda,Lovelace,Platform engineer,I build payments platforms,London\n',
  'Skills.csv': 'Name\nKubernetes\n',
  'Shares.csv': 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n'
    + '2024-03-01 10:15:00,https://www.linkedin.com/feed/update/urn:li:share:1/,We moved our payments platform to Kubernetes and the engineering team learned a lot,,,PUBLIC\n'
    + '2024-04-01 10:15:00,https://www.linkedin.com/feed/update/urn:li:share:2/,This election is a joke and every politician is a stupid hypocrite!!!,,,PUBLIC\n'
    + '2024-05-01 10:15:00,https://www.linkedin.com/feed/update/urn:li:share:3/,Happy Diwali to my family and friends,,,CONNECTIONS\n',
  'Reactions.csv': 'Date,Type,Link\n2024-06-01 10:00:00,LIKE,https://www.linkedin.com/feed/update/urn:li:activity:5\n',
});

const byText = async (fragment: string) =>
  prisma.linkedInArchiveItem.findFirstOrThrow({ where: { profileId, text: { contains: fragment } } });

beforeEach(async () => {
  const p = await prisma.publicProfile.create({
    data: { handle: `${PREFIX}-${process.hrtime.bigint()}`.slice(0, 32), type: 'HUMAN', displayName: 'Ada', isPublished: true, humanProfile: { create: { firstName: 'Ada', lastName: 'L' } } },
  });
  profileId = p.id;
  await archive.importArchive(profileId, 'a.zip', ZIP);
});

afterEach(async () => {
  useLlmTransport(null);
  restore('LLM_PROVIDER', saved.provider);
  restore('LLM_API_KEY', saved.key);
  restore('LLM_MODEL', saved.model);
  await prisma.publicProfile.deleteMany({ where: { handle: { startsWith: PREFIX } } });
});

after(() => prisma.$disconnect());

test('the quick check scores every item that has words and leaves wordless ones alone', async () => {
  const { assessed } = await assess.runRules(profileId);
  assert.equal(assessed, 3);
  assert.equal((await byText('payments platform to Kubernetes')).sphere, 'PROFESSIONAL');
  assert.equal((await byText('payments platform to Kubernetes')).relevance, 'RELEVANT');
  assert.equal((await byText('stupid hypocrite')).harmScore! >= 60, true);
  assert.equal((await byText('Diwali')).sphere, 'OUTSIDE_PROFESSIONAL');
  const reaction = await prisma.linkedInArchiveItem.findFirstOrThrow({ where: { profileId, kind: 'REACTION' } });
  assert.equal(reaction.assessedAt, null);
});

test('filters and the harm sort find the risky items first', async () => {
  await assess.runRules(profileId);
  const high = await archive.list(profileId, { kind: 'POST', minHarm: 60, page: 1, limit: 10, sort: 'desc' });
  assert.equal(high.items.length, 1);
  assert.match(high.items[0].text!, /election/);
  const ranked = await archive.list(profileId, { kind: 'POST', by: 'harm', page: 1, limit: 10, sort: 'desc' });
  assert.match(ranked.items[0].text!, /election/);
  assert.equal((await archive.list(profileId, { kind: 'POST', sphere: 'OUTSIDE_PROFESSIONAL', page: 1, limit: 10, sort: 'desc' })).items.length >= 2, true);
  assert.equal((await archive.list(profileId, { kind: 'POST', relevance: 'RELEVANT', page: 1, limit: 10, sort: 'desc' })).items.length, 1);
  const facets = await archive.facets(profileId, 'POST');
  assert.equal(facets.assessment.assessed, 3);
  assert.equal(facets.assessment.high, 1);
  const health = await assess.health(profileId);
  assert.deepEqual([health.assessable, health.assessed, health.high], [3, 3, 1]);
});

test('AI review needs a configured provider, the provider the member was shown, and logs the run without text', async () => {
  const ids = (await prisma.linkedInArchiveItem.findMany({ where: { profileId, kind: 'POST' }, select: { id: true } })).map(i => i.id);
  delete process.env.LLM_PROVIDER;
  delete process.env.LLM_API_KEY;
  await assert.rejects(assess.runAi(profileId, ids, 'anthropic'), /not set up/);

  Object.assign(process.env, { LLM_PROVIDER: 'anthropic', LLM_API_KEY: 'k' });
  await assert.rejects(assess.runAi(profileId, ids, 'openai'), /provider changed/);

  let sentText = '';
  useLlmTransport(async (_system, user) => {
    sentText = user;
    return JSON.stringify(ids.map((_, i) => ({ n: i + 1, sphere: 'PROFESSIONAL', relevant: true, harm: 12 + i, reason: 'Looks fine' })));
  });
  const run = await assess.runAi(profileId, ids, 'anthropic');
  assert.deepEqual([run.sent, run.assessed, run.skipped], [3, 3, 0]);
  assert.ok(sentText.includes('Kubernetes'));
  const item = await byText('Diwali');
  assert.equal(item.assessedBy, 'LLM');
  assert.equal(item.harmReason, 'Looks fine');

  const log = await prisma.linkedInAssessmentRun.findUniqueOrThrow({ where: { id: run.runId } });
  assert.deepEqual([log.provider, log.items], ['anthropic', 3]);
  const more = await assess.runAi(profileId, ids.slice(0, 1), 'anthropic', run.runId);
  assert.equal(more.runId, run.runId);
  assert.equal((await prisma.linkedInAssessmentRun.findUniqueOrThrow({ where: { id: run.runId } })).items, 4);
  await assert.rejects(assess.runAi(profileId, ids, 'anthropic', 'someone-elses-run'), /not found/);
});

test('the quick check never overwrites an AI review', async () => {
  const ids = (await prisma.linkedInArchiveItem.findMany({ where: { profileId, kind: 'POST' }, select: { id: true } })).map(i => i.id);
  Object.assign(process.env, { LLM_PROVIDER: 'anthropic', LLM_API_KEY: 'k' });
  useLlmTransport(async () => JSON.stringify(ids.map((_, i) => ({ n: i + 1, sphere: 'PROFESSIONAL', relevant: true, harm: 1, reason: 'AI says fine' }))));
  await assess.runAi(profileId, ids, 'anthropic');
  await assess.runRules(profileId);
  assert.equal((await byText('stupid hypocrite')).harmReason, 'AI says fine');
});

test('an erased item keeps no score, reason or label', async () => {
  await assess.runRules(profileId);
  const item = await byText('stupid hypocrite');
  await archive.erase(profileId, [item.id], 'LOCAL');
  const after = await prisma.linkedInArchiveItem.findUniqueOrThrow({ where: { id: item.id } });
  assert.deepEqual([after.harmScore, after.harmReason, after.sphere, after.relevance, after.assessedBy, after.assessedAt], [null, null, null, null, null, null]);
});

test('forget everything also wipes the scores', async () => {
  await assess.runRules(profileId);
  await archive.forgetAll(profileId, { clearProfileText: false, disconnect: false });
  assert.equal(await prisma.linkedInArchiveItem.count({ where: { profileId, OR: [{ harmScore: { not: null } }, { sphere: { not: null } }] } }), 0);
});
