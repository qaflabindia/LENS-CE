import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import prisma from '../lib/prisma.js';
import { publicationService } from './publication.service.js';
import type { LixedinPublicationPackage } from '../types/index.js';

const PREFIX = `pub-${Date.now()}`;

let tenantDid = '';
let publisher: Awaited<ReturnType<typeof prisma.trustedPublisher.create>>;

beforeEach(async () => {
  tenantDid = `did:lens:test:${process.hrtime.bigint()}`;
  publisher = await prisma.trustedPublisher.create({
    data: {
      tenantDid,
      name: 'Publication Test Publisher',
      publicKeyPem: 'test-key',
    },
  });
});

afterEach(async () => {
  await prisma.publicationEventLog.deleteMany({ where: { sourceTenantDid: tenantDid } });
  await prisma.publicProfile.deleteMany({ where: { did: { startsWith: PREFIX } } });
  await prisma.trustedPublisher.deleteMany({ where: { tenantDid } });
});

after(async () => {
  await prisma.$disconnect();
});

function humanPackage(overrides: Partial<LixedinPublicationPackage>): LixedinPublicationPackage {
  return {
    schemaVersion: '1.0',
    packageId: randomUUID(),
    eventType: 'HUMAN_PROFILE_PUBLISH',
    sourceTenantDid: tenantDid,
    subjectDid: `${PREFIX}:${randomUUID()}`,
    subjectType: 'HUMAN',
    proposedHandle: `${PREFIX}-human`,
    publicPayload: {
      firstName: 'Section',
      lastName: 'Sync',
      openTo: { work: false, hire: false, services: false, projects: false },
      sections: [],
    },
    dltProof: null,
    issuedAt: new Date().toISOString(),
    nonce: randomUUID(),
    signature: 'unused-by-service-test',
    ...overrides,
  };
}

test('profile updates replace stale public sections from earlier packages', async () => {
  const subjectDid = `${PREFIX}:section-sync:${randomUUID()}`;
  const initial = humanPackage({
    subjectDid,
    publicPayload: {
      firstName: 'Section',
      lastName: 'Sync',
      openTo: { work: false, hire: false, services: false, projects: false },
      sections: [
        { sectionType: 'SKILLS', displayOrder: 1, visibility: 'PUBLIC', data: { items: [{ name: 'TypeScript' }] } },
        { sectionType: 'EDUCATION', displayOrder: 2, visibility: 'PUBLIC', data: { items: [{ school: 'Old School' }] } },
      ],
    },
  });

  await publicationService.ingestHumanProfile(initial, publisher, 'initial-hash');
  await publicationService.ingestHumanProfile(
    humanPackage({
      packageId: randomUUID(),
      eventType: 'HUMAN_PROFILE_UPDATE',
      subjectDid,
      publicPayload: {
        firstName: 'Section',
        lastName: 'Sync',
        openTo: { work: false, hire: false, services: false, projects: false },
        sections: [
          { sectionType: 'SKILLS', displayOrder: 1, visibility: 'PUBLIC', data: { items: [{ name: 'TypeScript' }] } },
        ],
      },
    }),
    publisher,
    'update-hash',
  );

  const profile = await prisma.publicProfile.findUniqueOrThrow({
    where: { did: subjectDid },
    include: { sections: { orderBy: { sectionType: 'asc' } } },
  });

  assert.deepEqual(profile.sections.map(section => section.sectionType), ['SKILLS']);
});

test('ingests rich public-safe LENS profile sections and synchronizes claims', async () => {
  const subjectDid = `${PREFIX}:rich-profile:${randomUUID()}`;
  await publicationService.ingestHumanProfile(
    humanPackage({
      subjectDid,
      publicPayload: {
        firstName: 'Portable',
        lastName: 'Identity',
        headline: 'Architect at Tenant B',
        summary: 'Public-safe PIO profile.',
        openTo: { work: true, hire: false, services: true, projects: false },
        sections: [
          { sectionType: 'ABOUT', displayOrder: 1, visibility: 'PUBLIC', data: { body: 'Public-safe PIO profile.' } },
          { sectionType: 'SERVICES', displayOrder: 2, visibility: 'PUBLIC', data: { items: [{ sourceId: 'svc-1', name: 'Architecture review' }] } },
          { sectionType: 'EXPERIENCE', displayOrder: 3, visibility: 'PUBLIC', data: { items: [{ sourceId: 'emp-a', title: 'Architect', company: 'Tenant A', orgDid: 'did:lens:tenant:a', isCurrent: false }, { sourceId: 'emp-b', title: 'Principal Architect', company: 'Tenant B', orgDid: 'did:lens:tenant:b', isCurrent: true }] } },
          { sectionType: 'IT_SKILLS', displayOrder: 4, visibility: 'PUBLIC', data: { items: [{ sourceId: 'it-1', name: 'PostgreSQL', proficiency: 'EXPERT' }] } },
          { sectionType: 'PRESENTATIONS', displayOrder: 5, visibility: 'PUBLIC', data: { items: [{ sourceId: 'talk-1', title: 'Portable identity exchange' }] } },
          { sectionType: 'PATENTS', displayOrder: 6, visibility: 'PUBLIC', data: { items: [{ sourceId: 'patent-1', title: 'Portable identity proof' }] } },
          { sectionType: 'WORK_SAMPLES', displayOrder: 7, visibility: 'PUBLIC', data: { items: [{ sourceId: 'sample-1', title: 'PIO contract', url: 'https://example.test/pio' }] } },
          { sectionType: 'ONLINE_PROFILES', displayOrder: 8, visibility: 'PUBLIC', data: { items: [{ sourceId: 'online-1', platform: 'GitHub', profileName: 'pio-architect', url: 'https://github.com/example' }] } },
        ],
      },
    }),
    publisher,
    'rich-hash',
  );

  const profile = await prisma.publicProfile.findUniqueOrThrow({
    where: { did: subjectDid },
    include: {
      sections: { orderBy: { displayOrder: 'asc' } },
      subjectClaims: { orderBy: { displayOrder: 'asc' } },
    },
  });

  assert.deepEqual(profile.sections.map(section => section.sectionType), [
    'ABOUT',
    'SERVICES',
    'EXPERIENCE',
    'IT_SKILLS',
    'PRESENTATIONS',
    'PATENTS',
    'WORK_SAMPLES',
    'ONLINE_PROFILES',
  ]);
  assert.equal(profile.subjectClaims.length, 9);
  assert.ok(profile.subjectClaims.some(claim => claim.legacyKey?.endsWith(':emp-b')));
});

test('another publisher cannot update or unpublish a profile', async () => {
  const pkg = humanPackage({});
  await publicationService.ingestHumanProfile(pkg, publisher, 'first');
  const other = await prisma.trustedPublisher.create({ data: {
    tenantDid: tenantDid + ':second', name: 'Other', publicKeyPem: 'fixture',
  } });
  try {
    const update = humanPackage({ sourceTenantDid: other.tenantDid, subjectDid: pkg.subjectDid });
    await assert.rejects(publicationService.ingestHumanProfile(update, other, 'second'), /does not own/);
    await assert.rejects(publicationService.unpublish(pkg.subjectDid, 'TENANT_UNPUBLISH', other.tenantDid,
      randomUUID(), 'other', other.tenantDid), /does not own/);
    const profile = await prisma.publicProfile.findUniqueOrThrow({ where: { did: pkg.subjectDid } });
    assert.equal(profile.isPublished, true);
  } finally {
    await prisma.publicationEventLog.deleteMany({ where: { sourceTenantDid: other.tenantDid } });
    await prisma.trustedPublisher.delete({ where: { id: other.id } });
  }
});
