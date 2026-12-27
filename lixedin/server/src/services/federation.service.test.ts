import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { federationService, mapLegacySections } from './federation.service.js';

const PREFIX = `federation-${Date.now()}`;

after(async () => {
  await prisma.publicProfile.deleteMany({ where: { handle: { startsWith: PREFIX } } });
  await prisma.$disconnect();
});

test('maps legacy section items into stable professional claims', () => {
  const claims = mapLegacySections('profile-1', 'HUMAN', [
    {
      id: 'experience-section',
      sectionType: 'EXPERIENCE',
      displayOrder: 10,
      visibility: 'PUBLIC',
      data: {
        items: [
          { title: 'Principal Engineer', company: 'Example Corp' },
          { roleTitle: 'Architect', orgName: 'Example Labs' },
        ],
      },
    },
  ]);

  assert.equal(claims.length, 2);
  assert.equal(claims[0]?.legacyKey, 'profile-1:legacy:experience-section:0');
  assert.equal(claims[0]?.type, 'EXPERIENCE');
  assert.equal(claims[0]?.title, 'Principal Engineer');
  assert.equal(claims[0]?.audience, 'PUBLIC');
  assert.equal(claims[0]?.sourceType, 'SELF');
});

test('keeps private agent claims private and maps recommendation sections', () => {
  const claims = mapLegacySections('agent-1', 'PERSONA', [
    {
      id: 'certifications-section',
      sectionType: 'CERTIFICATIONS',
      displayOrder: 20,
      visibility: 'OWNER_ONLY',
      data: { items: [{ name: 'Controlled deployment' }] },
    },
    {
      id: 'recommendations-section',
      sectionType: 'RECOMMENDATIONS',
      displayOrder: 30,
      visibility: 'PUBLIC',
      data: { items: [{ sourceId: 'rec-1', body: 'Strong collaborator' }] },
    },
  ]);

  assert.equal(claims.length, 2);
  assert.equal(claims[0]?.type, 'CERTIFICATION');
  assert.equal(claims[0]?.audience, 'PRIVATE');
  assert.equal(claims[0]?.sourceType, 'AGENT');
  assert.equal(claims[1]?.legacyKey, 'agent-1:legacy:recommendations-section:rec-1');
  assert.equal(claims[1]?.type, 'ACHIEVEMENT');
  assert.equal(claims[1]?.audience, 'PUBLIC');
});

test('maps rich LENS public sections into professional claims', () => {
  const claims = mapLegacySections('profile-rich', 'HUMAN', [
    { id: 'it', sectionType: 'IT_SKILLS', displayOrder: 1, visibility: 'PUBLIC', data: { items: [{ sourceId: 'it-1', name: 'PostgreSQL' }] } },
    { id: 'presentations', sectionType: 'PRESENTATIONS', displayOrder: 2, visibility: 'PUBLIC', data: { items: [{ sourceId: 'talk-1', title: 'PIO Portability' }] } },
    { id: 'patents', sectionType: 'PATENTS', displayOrder: 3, visibility: 'PUBLIC', data: { items: [{ sourceId: 'patent-1', title: 'Portable identity exchange' }] } },
    { id: 'samples', sectionType: 'WORK_SAMPLES', displayOrder: 4, visibility: 'PUBLIC', data: { items: [{ sourceId: 'sample-1', title: 'Reference architecture' }] } },
    { id: 'online', sectionType: 'ONLINE_PROFILES', displayOrder: 5, visibility: 'PUBLIC', data: { items: [{ sourceId: 'online-1', platform: 'GitHub', profileName: 'architect' }] } },
  ]);

  assert.deepEqual(claims.map(claim => claim.type), [
    'SKILL',
    'PUBLICATION',
    'ACHIEVEMENT',
    'ACHIEVEMENT',
    'IDENTITY_SUMMARY',
  ]);
  assert.equal(claims[0]?.legacyKey, 'profile-rich:legacy:it:it-1');
});

test('keeps owner drafts private until explicitly asserted and disclosed', async () => {
  const profile = await prisma.publicProfile.create({
    data: {
      handle: `${PREFIX}-owner`.slice(0, 32),
      type: 'HUMAN',
      displayName: 'Federation Owner',
      isPublished: true,
    },
  });

  const claim = await federationService.createClaim(profile.id, {
    type: 'CERTIFICATION',
    title: 'Security Architecture',
    value: { issuer: 'Example Institute' },
  });
  assert.equal(claim.status, 'DRAFT');
  assert.equal(claim.disclosurePolicy?.audience, 'PRIVATE');
  assert.equal((await federationService.listPublicClaims(profile.id)).length, 0);

  await federationService.updateClaim(profile.id, claim.id, { status: 'ASSERTED', audience: 'PUBLIC' });
  assert.equal((await federationService.listPublicClaims(profile.id)).length, 1);
});
