import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { profileService } from './profile.service.js';

const PREFIX = `rich-${Date.now()}`;

let ownerId = '';
let otherId = '';
let recommenderHandle = '';

beforeEach(async () => {
  const suffix = `${process.hrtime.bigint()}`;
  const owner = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-owner-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Rich Owner',
      isPublished: true,
    },
  });
  const other = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-other-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Rich Other',
      isPublished: true,
    },
  });
  const recommender = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-rec-${suffix}`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Rich Recommender',
      isPublished: true,
    },
  });

  ownerId = owner.id;
  otherId = other.id;
  recommenderHandle = recommender.handle;
});

afterEach(async () => {
  await prisma.publicProfile.deleteMany({ where: { handle: { startsWith: PREFIX } } });
});

after(async () => {
  await prisma.$disconnect();
});

test('owner can create a published company resource with an OWN relationship', async () => {
  const resource = await profileService.createOwnedResource(ownerId, {
    type: 'COMPANY',
    displayName: 'Rich Company',
    proposedHandle: `${PREFIX}-company`,
    tagline: 'Human-agent services',
    description: 'A company page owned by a Lixedin member.',
  });

  assert.equal(resource.type, 'COMPANY');
  assert.equal(resource.isPublished, true);

  const ownership = await prisma.relationship.findUnique({
    where: { fromId_toId_type: { fromId: ownerId, toId: resource.id, type: 'OWN' } },
  });
  assert.equal(ownership?.status, 'ACTIVE');

  const publicResource = await profileService.getByHandle(resource.handle);
  assert.equal(publicResource.sections[0]?.sectionType, 'ABOUT');
});

test('owner can add service offerings and recommendations to a resource', async () => {
  const resource = await profileService.createOwnedResource(ownerId, {
    type: 'PROJECT',
    displayName: 'Rich Project',
    proposedHandle: `${PREFIX}-project`,
  });

  const services = await profileService.upsertOwnedResourceSection(ownerId, resource.id, 'SERVICES', {
    displayOrder: 2,
    visibility: 'PUBLIC',
    data: {
      items: [{ name: 'Workflow automation', pricingModel: 'fixed', summary: 'Deploy governed agent workflows.' }],
    },
  });
  assert.equal(services.sectionType, 'SERVICES');

  const recommendations = await profileService.addRecommendation(ownerId, resource.id, {
    recommenderHandle,
    relationshipContext: 'Implementation partner',
    body: 'Delivered with strong governance and clear execution.',
  });
  assert.equal(recommendations.sectionType, 'RECOMMENDATIONS');

  const recommendEdge = await prisma.relationship.findUnique({
    where: {
      fromId_toId_type: {
        fromId: (await prisma.publicProfile.findUniqueOrThrow({ where: { handle: recommenderHandle } })).id,
        toId: resource.id,
        type: 'RECOMMEND',
      },
    },
  });
  assert.equal(recommendEdge?.status, 'ACTIVE');
});

test('non-owner cannot mutate owned resource sections', async () => {
  const resource = await profileService.createOwnedResource(ownerId, {
    type: 'NEWSLETTER',
    displayName: 'Rich Newsletter',
    proposedHandle: `${PREFIX}-newsletter`,
  });

  await assert.rejects(
    () => profileService.upsertOwnedResourceSection(otherId, resource.id, 'SERVICES', {
      data: { items: [{ name: 'Unauthorized' }] },
    }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );
});

test('listOwnedResources returns only resources owned by the profile', async () => {
  const mine = await profileService.createOwnedResource(ownerId, {
    type: 'JOB',
    displayName: 'Rich Job',
    proposedHandle: `${PREFIX}-job`,
  });
  await profileService.createOwnedResource(otherId, {
    type: 'COMPANY',
    displayName: 'Other Company',
    proposedHandle: `${PREFIX}-other-company`,
  });

  const resources = await profileService.listOwnedResources(ownerId);

  assert.deepEqual(resources.map(resource => resource.id), [mine.id]);
}
);

test('public documents exclude private pages and unrelated publication metadata', async () => {
  const { pioDocumentService } = await import('./pio-document.service.js');
  const owner = await prisma.publicProfile.findUniqueOrThrow({ where: { id: ownerId } });
  const tenantDid = 'did:test:' + ownerId;
  await prisma.trustedPublisher.create({ data: {
    tenantDid, name: 'Test publisher', publicKeyPem: 'fixture',
    publications: { create: { packageId: ownerId, eventType: 'HUMAN_PROFILE_PUBLISH',
      subjectDid: 'did:test:other', subjectType: 'HUMAN', rawPackageHash: 'fixture', processingStatus: 'COMPLETED' } },
  } });
  try {
    await profileService.createOwnedResource(ownerId, {
      type: 'PROJECT', proposedHandle: PREFIX + '-hidden', displayName: 'Hidden page', isPublished: false,
    });
    const doc = await pioDocumentService.getByHandle(owner.handle);
    assert.equal(doc.version.packageId, null);
    assert.equal(doc.ownedResources.length, 0);
    assert.equal((await profileService.listOwnedResources(ownerId)).length, 1);
  } finally {
    await prisma.publicationEventLog.deleteMany({ where: { sourceTenantDid: tenantDid } });
    await prisma.trustedPublisher.delete({ where: { tenantDid } });
  }
});
