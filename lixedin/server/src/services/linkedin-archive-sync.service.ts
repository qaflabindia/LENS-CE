import type { LinkedInArchiveItem } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { profileService } from './profile.service.js';

export const ARCHIVE_SOURCE = 'linkedin-archive';

type Entry = Record<string, unknown>;
type SyncKind = 'POSITION' | 'EDUCATION' | 'SKILL' | 'PROJECT' | 'PUBLICATION' | 'RECOMMENDATION';
type SectionName = 'EXPERIENCE' | 'EDUCATION' | 'SKILLS' | 'PROJECTS' | 'PUBLICATIONS' | 'RECOMMENDATIONS';

const SECTION_FOR: Record<SyncKind, SectionName> = { POSITION: 'EXPERIENCE', EDUCATION: 'EDUCATION', SKILL: 'SKILLS', PROJECT: 'PROJECTS', PUBLICATION: 'PUBLICATIONS', RECOMMENDATION: 'RECOMMENDATIONS' };
const SECTIONS = Object.values(SECTION_FOR);
const TEXT_FIELDS = ['headline', 'summary', 'location'] as const;
type TextField = (typeof TEXT_FIELDS)[number];

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const norm = (...parts: unknown[]): string => parts.map(p => str(p).toLowerCase()).join('|');

function entryFor(item: LinkedInArchiveItem): Entry {
  const d = (item.data ?? {}) as Record<string, string>;
  const base = { source: ARCHIVE_SOURCE, archiveFingerprint: item.fingerprint };
  if (item.kind === 'POSITION') {
    return { ...base, title: d.title, company: d.company, location: d.location, startDate: d.startDate, endDate: d.endDate, description: item.text ?? '' };
  }
  if (item.kind === 'EDUCATION') {
    return { ...base, school: d.school, degree: d.degree, startDate: d.startDate, endDate: d.endDate, description: item.text ?? '' };
  }
  if (item.kind === 'PROJECT' || item.kind === 'PUBLICATION') return { ...base, ...d, description: item.text ?? '' };
  if (item.kind === 'RECOMMENDATION') return { ...base, ...d, body: item.text ?? '' };
  return { ...base, name: d.name };
}

function keyOfEntry(section: SectionName, e: Entry): string {
  if (section === 'EXPERIENCE') return norm(e.title ?? e.roleTitle, e.company ?? e.orgName);
  if (section === 'EDUCATION') return norm(e.school ?? e.schoolName, e.degree);
  if (section === 'PROJECTS' || section === 'PUBLICATIONS') return norm(e.title ?? e.name);
  if (section === 'RECOMMENDATIONS') return norm(e.giverName ?? e.recommenderName, e.body ?? e.recommendationText);
  return norm(e.skillName ?? e.name);
}

function loadItems(section: { data: unknown } | null): Entry[] {
  const items = (section?.data as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items.filter((i): i is Entry => typeof i === 'object' && i !== null) : [];
}

async function ownHuman(profileId: string) {
  const human = await prisma.humanProfile.findUnique({ where: { profileId } });
  if (!human) throw new AppError(400, 'Portal sync is only available for personal profiles');
  return human;
}

export async function previewSync(profileId: string) {
  const human = await ownHuman(profileId);
  const items = await prisma.linkedInArchiveItem.findMany({
    where: { profileId, status: { not: 'ERASED' }, kind: { in: [...Object.keys(SECTION_FOR) as SyncKind[], 'PROFILE'] } },
  });
  const existing = await prisma.profileSection.findMany({ where: { profileId, sectionType: { in: SECTIONS } } });

  const sections = Object.fromEntries(SECTIONS.map(name => {
    const have = new Set((existing.find(s => s.sectionType === name)?.data as { items?: Entry[] } | undefined)?.items?.map(e => keyOfEntry(name, e)) ?? []);
    const incoming = items.filter(i => SECTION_FOR[i.kind as SyncKind] === name).map(entryFor);
    const add = incoming.filter(e => !have.has(keyOfEntry(name, e)));
    return [name, { add, alreadyPresent: incoming.length - add.length }];
  }));

  const profileItem = items.find(i => i.kind === 'PROFILE');
  const pd = (profileItem?.data ?? {}) as Record<string, string>;
  const incomingText: Record<TextField, string> = { headline: pd.headline ?? '', summary: profileItem?.text ?? '', location: pd.location ?? '' };
  const text = Object.fromEntries(TEXT_FIELDS.map(field => {
    const current = str(human[field]);
    const incoming = str(incomingText[field]);
    const action = !incoming ? 'none' : !current ? 'fill' : current === incoming ? 'same' : 'differs';
    return [field, { current, incoming, action }];
  }));
  return { sections, text };
}

export async function applySync(profileId: string, options: { overwrite: TextField[]; selected?: string[] }) {
  const preview = await previewSync(profileId);

  let added = 0;
  for (const name of SECTIONS) {
    const optional = ['PROJECTS', 'PUBLICATIONS', 'RECOMMENDATIONS'].includes(name);
    const add = (preview.sections[name].add as Entry[]).filter(entry =>
      !optional || options.selected?.includes(str(entry.archiveFingerprint)));
    if (add.length === 0) continue;
    const section = await prisma.profileSection.findUnique({ where: { profileId_sectionType: { profileId, sectionType: name } } });
    const current = loadItems(section);
    await profileService.upsertSection(profileId, name, {
      data: { ...((section?.data as Record<string, unknown> | null) ?? {}), items: [...current, ...add] },
      displayOrder: section?.displayOrder,
      visibility: section?.visibility,
    });
    added += add.length;
  }

  const patch: Partial<Record<TextField, string>> = {};
  for (const field of TEXT_FIELDS) {
    const t = preview.text[field] as { action: string; incoming: string };
    if (t.action === 'fill' || (t.action === 'differs' && options.overwrite.includes(field))) patch[field] = t.incoming;
  }
  if (Object.keys(patch).length > 0) {
    await profileService.updateHumanProfile(profileId, patch);
    const profileItem = await prisma.linkedInArchiveItem.findFirst({ where: { profileId, kind: 'PROFILE', status: { not: 'ERASED' } } });
    if (profileItem) {
      await prisma.linkedInArchiveItem.update({
        where: { id: profileItem.id },
        data: { data: { ...((profileItem.data ?? {}) as Record<string, string>), applied: Object.keys(patch).join(',') } },
      });
    }
  }
  return { addedEntries: added, updatedFields: Object.keys(patch) };
}

/** Removes portal entries that came from the archive: all of them, or only those with the given fingerprints. */
export async function removeSyncedEntries(profileId: string, fingerprints?: string[]): Promise<number> {
  const only = fingerprints ? new Set(fingerprints) : null;
  let removed = 0;
  for (const name of SECTIONS) {
    const section = await prisma.profileSection.findUnique({ where: { profileId_sectionType: { profileId, sectionType: name } } });
    if (!section) continue;
    const current = loadItems(section);
    const kept = current.filter(e => !(e.source === ARCHIVE_SOURCE && (!only || only.has(str(e.archiveFingerprint)))));
    if (kept.length === current.length) continue;
    removed += current.length - kept.length;
    await profileService.upsertSection(profileId, name, {
      data: { ...(section.data as Record<string, unknown>), items: kept },
      displayOrder: section.displayOrder,
      visibility: section.visibility,
    });
  }
  return removed;
}

/** Clears headline/summary/location only where the archive filled them in. */
export async function clearAppliedText(profileId: string): Promise<TextField[]> {
  const item = await prisma.linkedInArchiveItem.findFirst({ where: { profileId, kind: 'PROFILE' } });
  const applied = str((item?.data as Record<string, string> | null)?.applied).split(',').filter((f): f is TextField => (TEXT_FIELDS as readonly string[]).includes(f));
  if (applied.length > 0) await profileService.updateHumanProfile(profileId, Object.fromEntries(applied.map(f => [f, ''])));
  return applied;
}
