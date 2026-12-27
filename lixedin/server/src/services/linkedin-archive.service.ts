import {clearCareer} from './career/strategy.js';
import {invalidateDirectory} from './audience/directory.js';
import { disconnectAnalytics } from './linkedin-analytics.service.js';
import { Prisma, type LinkedInArchiveItem, type LinkedInArchiveKind, type LinkedInArchiveStatus, type LinkedInRelevance, type LinkedInSphere } from '@prisma/client';
import { THEMES, themeLabels } from './linkedin-assess.themes.js';
import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { LinkedInUnconfirmedError, escapeCommentary, linkedInWrite } from './linkedin-api.service.js';
import { linkedInService, memberConnectionId, session } from './linkedin.service.js';
import { clearAppliedText, removeSyncedEntries } from './linkedin-archive-sync.service.js';
import { isApiDeletablePost, parseArchive } from './linkedin-archive.parser.js';

export type EraseMode = 'LOCAL' | 'LINKEDIN';
export type EraseOutcome = 'ERASED' | 'DELETED' | 'FAILED';

export interface ItemFilter {
  kind?: LinkedInArchiveKind;
  status?: LinkedInArchiveStatus;
  search?: string;
  from?: Date;
  to?: Date;
  visibility?: string;
  reactionType?: string;
  hasLink?: boolean;
  hasMedia?: boolean;
  onPost?: string;
  autoDeletable?: boolean;
  erasedVia?: string;
  sphere?: LinkedInSphere;
  relevance?: LinkedInRelevance;
  theme?: string;
  minHarm?: number;
  maxHarm?: number;
  assessed?: boolean;
}

const MAX_BULK = 5000;

const GOVERNED: LinkedInArchiveKind[] = ['POST', 'REPOST', 'ARTICLE', 'MEDIA', 'VOTE', 'COMMENT', 'REACTION'];
const LIVE: LinkedInArchiveStatus[] = ['ACTIVE', 'FAILED'];
const SEEN_CHUNK = 2000;
const EVENT_FOR: Record<string, string> = { LOCAL_ONLY: 'FORGOTTEN_HERE', LINKEDIN_API: 'REMOVED_VIA_LINKEDIN', MANUAL_CONFIRMED: 'REMOVED_BY_HAND' };
const PORTAL_KINDS: LinkedInArchiveKind[] = ['POSITION', 'EDUCATION', 'SKILL', 'PROJECT', 'PUBLICATION', 'RECOMMENDATION'];

const deleted = (erasedVia: string): Prisma.LinkedInArchiveItemUpdateInput => ({
  status: 'DELETED',
  erasedVia,
  erasedAt: new Date(),
  failureReason: null,
});

const redacted = (erasedVia: string): Prisma.LinkedInArchiveItemUpdateInput => ({
  status: 'ERASED',
  erasedVia,
  erasedAt: new Date(),
  urn: null,
  targetUrn: null,
  commentId: null,
  url: null,
  text: null,
  data: Prisma.DbNull,
  occurredAt: null,
  failureReason: null,
  sphere: null,
  relevance: null,
  harmScore: null,
  harmReason: null,
  themes: [],
  assessedBy: null,
  assessedAt: null,
  originalText: null,
  import: { disconnect: true },
});

function commentPath(targetUrn: string, commentId: string): string {
  return `/rest/socialActions/${encodeURIComponent(targetUrn)}/comments/${encodeURIComponent(commentId)}`;
}

/** Deletes one item on LinkedIn. Throws when the API cannot do it, so the caller can queue it for the member. */
async function deleteOnLinkedIn(connectionId: string, item: LinkedInArchiveItem): Promise<void> {
  if (item.kind === 'POST' && isApiDeletablePost(item.urn)) {
    const { token } = await session(connectionId);
    await linkedInWrite(token, 'DELETE', `/rest/posts/${encodeURIComponent(item.urn!)}`, undefined, 'DELETE');
    return;
  }
  if (item.kind === 'COMMENT' && item.targetUrn && item.commentId) {
    const { token, personUrn } = await session(connectionId);
    await linkedInWrite(token, 'DELETE', `${commentPath(item.targetUrn, item.commentId)}?actor=${encodeURIComponent(personUrn)}`);
    return;
  }
  throw new AppError(422, 'LinkedIn offers no way to remove this kind of item automatically');
}

export class LinkedInArchiveService {
  async importArchive(profileId: string, fileName: string, zip: Buffer, incremental = false) {
    const parsed = parseArchive(zip);
    const known = await prisma.linkedInArchiveItem.findMany({ where: { profileId }, select: { fingerprint: true, status: true } });
    const byPrint = new Map(known.map(k => [k.fingerprint, k.status]));

    const fresh = parsed.items.filter(i => !byPrint.has(i.fingerprint));
    const skippedErased = parsed.items.filter(i => byPrint.get(i.fingerprint) === 'ERASED').length;
    const alreadyKnown = parsed.items.length - fresh.length - skippedErased;

    const counts: Record<string, number> = {};
    for (const item of fresh) counts[item.kind] = (counts[item.kind] ?? 0) + 1;

    if (incremental && !fresh.length) {
      return { importId: '', added: counts, gone: {}, stillThere: {}, alreadyKnown, skippedErased, files: parsed.files, warnings: parsed.warnings };
    }
    const seenAt = new Date();
    const record = await prisma.$transaction(async tx => {
      const created = await tx.linkedInArchiveImport.create({
        data: { profileId, fileName: fileName.slice(0, 200), counts: { ...counts, alreadyKnown, skippedErased }, kinds: incremental ? [] : parsed.covered },
      });
      await tx.linkedInArchiveItem.createMany({
        data: fresh.map(i => ({
          profileId,
          importId: created.id,
          firstImportId: created.id,
          lastSeenImportId: created.id,
          lastSeenAt: seenAt,
          kind: i.kind,
          fingerprint: i.fingerprint,
          urn: i.urn,
          targetUrn: i.targetUrn,
          commentId: i.commentId,
          url: i.url,
          text: i.text,
          data: i.data ?? Prisma.DbNull,
          occurredAt: i.occurredAt,
        })),
      });
      if (incremental) return created;
      const seen = parsed.items.filter(i => byPrint.has(i.fingerprint)).map(i => i.fingerprint);
      for (let n = 0; n < seen.length; n += SEEN_CHUNK) {
        await tx.linkedInArchiveItem.updateMany({
          where: { profileId, fingerprint: { in: seen.slice(n, n + SEEN_CHUNK) } },
          data: { lastSeenImportId: created.id, lastSeenAt: seenAt },
        });
      }
      return created;
    }, { timeout: 60_000 });
    const diff = await this.differences(profileId);
    return { importId: record.id, added: counts, gone: diff.missing, stillThere: diff.stillThere, alreadyKnown, skippedErased, files: parsed.files, warnings: parsed.warnings };
  }

  /** For each kind, the newest archive that had a file for it. What that archive lists is LinkedIn's state for the kind at that moment. */
  private async snapshots(profileId: string) {
    const imports = await prisma.linkedInArchiveImport.findMany({ where: { profileId }, orderBy: { createdAt: 'desc' }, select: { id: true, fileName: true, createdAt: true, kinds: true } });
    const byKind = new Map<LinkedInArchiveKind, { id: string; fileName: string; createdAt: Date }>();
    for (const imp of imports) for (const k of imp.kinds) if (!byKind.has(k)) byKind.set(k, imp);
    return { byKind, first: imports[imports.length - 1] ?? null };
  }

  private notInSnapshot(profileId: string, kind: LinkedInArchiveKind, importId: string): Prisma.LinkedInArchiveItemWhereInput {
    return { profileId, kind, status: { in: LIVE }, OR: [{ lastSeenImportId: null }, { lastSeenImportId: { not: importId } }] };
  }

  private async differences(profileId: string) {
    const { byKind } = await this.snapshots(profileId);
    const missing: Record<string, number> = {};
    const stillThere: Record<string, number> = {};
    for (const [kind, snap] of byKind) {
      if (!GOVERNED.includes(kind)) continue;
      const [gone, back] = await Promise.all([
        prisma.linkedInArchiveItem.count({ where: this.notInSnapshot(profileId, kind, snap.id) }),
        prisma.linkedInArchiveItem.count({ where: { profileId, kind, status: 'DELETED', lastSeenImportId: snap.id, erasedAt: { lt: snap.createdAt } } }),
      ]);
      if (gone) missing[kind] = gone;
      if (back) stillThere[kind] = back;
    }
    return { missing, stillThere };
  }

  /** Marks what the newest export no longer lists as removed. The member confirms this, since an older export would look the same. */
  async reconcile(profileId: string) {
    const { byKind } = await this.snapshots(profileId);
    let marked = 0;
    for (const [kind, snap] of byKind) {
      if (!GOVERNED.includes(kind)) continue;
      const items = await prisma.linkedInArchiveItem.findMany({ where: this.notInSnapshot(profileId, kind, snap.id), select: { id: true } });
      if (items.length === 0) continue;
      const done = await prisma.linkedInArchiveItem.updateMany({
        where: { id: { in: items.map(i => i.id) } },
        data: deleted('MANUAL_CONFIRMED') as Prisma.LinkedInArchiveItemUncheckedUpdateManyInput,
      });
      await prisma.linkedInArchiveEvent.createMany({ data: items.map(i => ({ profileId, itemId: i.id, kind, type: 'GONE_FROM_EXPORT', importId: snap.id })) });
      marked += done.count;
    }
    return { deleted: marked };
  }

  /** LinkedIn as the newest export shows it, against what lixedin lists, with every change made since the original load. */
  async compare(profileId: string) {
    const [{ byKind, first }, grouped, events] = await Promise.all([
      this.snapshots(profileId),
      prisma.linkedInArchiveItem.groupBy({ by: ['kind', 'status', 'erasedVia'], where: { profileId, kind: { in: GOVERNED } }, _count: true }),
      prisma.linkedInArchiveEvent.findMany({ where: { profileId }, orderBy: { createdAt: 'desc' }, take: 40, select: { type: true, kind: true, createdAt: true } }),
    ]);
    const kinds: Record<string, Record<string, unknown>> = {};
    for (const kind of GOVERNED) {
      const rows = grouped.filter(g => g.kind === kind);
      const n = (f: (g: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((sum, g) => sum + g._count, 0);
      const loaded = n(() => true);
      if (loaded === 0) continue;
      const snap = byKind.get(kind) ?? null;
      let linkedin: number | null = null;
      let missing = 0;
      let stillThere = 0;
      if (snap) {
        const [inSnap, removedSince, gone, back] = await Promise.all([
          prisma.linkedInArchiveItem.count({ where: { profileId, kind, lastSeenImportId: snap.id } }),
          prisma.linkedInArchiveItem.count({ where: { profileId, kind, status: 'DELETED', lastSeenImportId: snap.id, erasedAt: { gte: snap.createdAt } } }),
          prisma.linkedInArchiveItem.count({ where: this.notInSnapshot(profileId, kind, snap.id) }),
          prisma.linkedInArchiveItem.count({ where: { profileId, kind, status: 'DELETED', lastSeenImportId: snap.id, erasedAt: { lt: snap.createdAt } } }),
        ]);
        linkedin = inSnap - removedSince;
        missing = gone;
        stillThere = back;
      }
      kinds[kind] = {
        loaded,
        linkedin,
        lixedin: n(g => g.status === 'ACTIVE' || g.status === 'FAILED'),
        forgottenHere: n(g => g.status === 'ERASED'),
        removedViaLinkedIn: n(g => g.status === 'DELETED' && g.erasedVia === 'LINKEDIN_API'),
        removedByHand: n(g => g.status === 'DELETED' && g.erasedVia === 'MANUAL_CONFIRMED'),
        missing,
        stillThere,
        snapshot: snap ? { fileName: snap.fileName, at: snap.createdAt } : null,
      };
    }
    const rows = Object.values(kinds);
    return {
      kinds,
      original: first ? { fileName: first.fileName, at: first.createdAt } : null,
      inSync: rows.length > 0 && rows.every(r => r.missing === 0 && r.stillThere === 0 && r.snapshot !== null),
      differences: rows.reduce((sum, r) => sum + Number(r.missing) + Number(r.stillThere), 0),
      recent: events,
    };
  }

  async summary(profileId: string) {
    const [rows, lastImport, link] = await Promise.all([
      prisma.linkedInArchiveItem.groupBy({ by: ['kind', 'status'], where: { profileId }, _count: true }),
      prisma.linkedInArchiveImport.findFirst({ where: { profileId }, orderBy: { createdAt: 'desc' }, select: { fileName: true, createdAt: true } }),
      linkedInService.status(memberConnectionId(profileId)),
    ]);
    const kinds: Record<string, Record<string, number>> = {};
    for (const row of rows) (kinds[row.kind] ??= {})[row.status] = row._count;
    return { kinds, lastImport, linkedIn: link };
  }

  private where(profileId: string, q: ItemFilter): Prisma.LinkedInArchiveItemWhereInput {
    const field = (key: string, equals: string): Prisma.LinkedInArchiveItemWhereInput => ({ data: { path: [key], equals } });
    const yesNo = (v: boolean) => (v ? 'yes' : 'no');
    const canDelete: Prisma.LinkedInArchiveItemWhereInput = {
      OR: [
        { kind: 'POST', OR: [{ urn: { startsWith: 'urn:li:share:' } }, { urn: { startsWith: 'urn:li:ugcPost:' } }] },
        { kind: 'COMMENT', targetUrn: { not: null }, commentId: { not: null } },
      ],
    };
    return {
      profileId,
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.erasedVia ? { erasedVia: q.erasedVia } : {}),
      ...(q.onPost ? { targetUrn: q.onPost } : {}),
      ...(q.sphere ? { sphere: q.sphere } : {}),
      ...(q.relevance ? { relevance: q.relevance } : {}),
      ...(q.minHarm !== undefined || q.maxHarm !== undefined ? { harmScore: { ...(q.minHarm !== undefined ? { gte: q.minHarm } : {}), ...(q.maxHarm !== undefined ? { lte: q.maxHarm } : {}) } } : {}),
      ...(q.assessed === undefined ? {} : { assessedAt: q.assessed ? { not: null } : null }),
      ...(q.search ? { text: { contains: q.search, mode: 'insensitive' } } : {}),
      ...(q.from || q.to ? { occurredAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
      AND: [
        ...(q.visibility ? [field('visibility', q.visibility)] : []),
        ...(q.reactionType ? [field('type', q.reactionType)] : []),
        ...(q.hasLink !== undefined ? [field('hasLink', yesNo(q.hasLink))] : []),
        ...(q.hasMedia !== undefined ? [field('hasMedia', yesNo(q.hasMedia))] : []),
        ...(q.autoDeletable === undefined ? [] : [q.autoDeletable ? canDelete : { NOT: canDelete }]),
        ...(q.theme === 'none' ? [{ themes: { isEmpty: true } }, { assessedAt: { not: null } }] : q.theme ? [{ themes: { has: q.theme } }] : []),
      ],
    };
  }

  /** The values that actually occur in the member's data, so the filters only offer real choices. */
  async facets(profileId: string, kind: LinkedInArchiveKind, status?: LinkedInArchiveStatus) {
    const rows = await prisma.linkedInArchiveItem.findMany({
      where: { profileId, kind, ...(status ? { status } : {}) },
      select: { status: true, data: true, targetUrn: true, occurredAt: true, erasedVia: true, urn: true, commentId: true, harmScore: true, sphere: true, relevance: true, themes: true, assessedAt: true },
    });
    const live = rows.filter(r => LIVE.includes(r.status));
    const scored = live.filter(r => r.harmScore !== null);
    const tally = (values: (string | null | undefined)[]) => {
      const counts = new Map<string, number>();
      for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
      return [...counts].map(([value, count]) => ({ value, count })).sort((x, y) => y.count - x.count);
    };
    const field = (key: string) => rows.map(r => (r.data as Record<string, string> | null)?.[key]);
    const years = tally(rows.map(r => r.occurredAt?.getUTCFullYear().toString()))
      .sort((x, y) => Number(y.value) - Number(x.value));
    return {
      total: rows.length,
      years,
      visibility: tally(field('visibility')),
      reactionTypes: tally(field('type')),
      withLink: rows.filter(r => (r.data as Record<string, string> | null)?.hasLink === 'yes').length,
      withMedia: rows.filter(r => (r.data as Record<string, string> | null)?.hasMedia === 'yes').length,
      posts: tally(rows.map(r => r.targetUrn)).slice(0, 50),
      autoDeletable: rows.filter(r => LIVE.includes(r.status) && (kind === 'POST' ? isApiDeletablePost(r.urn) : kind === 'COMMENT' && r.targetUrn && r.commentId)).length,
      erasedVia: tally(rows.map(r => r.erasedVia)),
      undated: rows.filter(r => !r.occurredAt).length,
      themes: THEMES.map(t => ({ value: t.key, label: t.label, count: rows.filter(r => r.themes.includes(t.key)).length })).filter(t => t.count > 0).sort((x, y) => y.count - x.count),
      unclassified: rows.filter(r => r.assessedAt && r.themes.length === 0).length,
      assessment: {
        assessed: scored.length,
        high: scored.filter(r => r.harmScore! >= 60).length,
        medium: scored.filter(r => r.harmScore! >= 30 && r.harmScore! < 60).length,
        low: scored.filter(r => r.harmScore! < 30).length,
        outsideProfessional: live.filter(r => r.sphere === 'OUTSIDE_PROFESSIONAL').length,
        notRelevant: live.filter(r => r.relevance === 'NOT_RELEVANT').length,
      },
    };
  }

  /** A media upload carries no link to its post. The post made at the same minute is its post: by caption when several, else when only one exists. */
  private async mediaPostUrls(profileId: string, media: { id: string; occurredAt: Date | null; text: string | null }[]): Promise<Map<string, string>> {
    const dated = media.filter(m => m.occurredAt);
    const out = new Map<string, string>();
    if (!dated.length) return out;
    const times = dated.map(m => m.occurredAt!.getTime());
    const posts = await prisma.linkedInArchiveItem.findMany({
      where: { profileId, kind: 'POST', url: { not: null }, occurredAt: { gte: new Date(Math.min(...times) - 120_000), lte: new Date(Math.max(...times) + 120_000) } },
      select: { occurredAt: true, text: true, url: true },
    });
    const norm = (t: string | null) => (t ?? '').replace(/["\s]+/g, ' ').trim().toLowerCase();
    for (const m of dated) {
      const t = m.occurredAt!.getTime();
      const near = posts.filter(p => Math.abs(p.occurredAt!.getTime() - t) <= 90_000);
      const caption = norm(m.text).slice(0, 40);
      const hit = (caption && near.find(p => norm(p.text).startsWith(caption))) || (near.length === 1 ? near[0] : null);
      if (hit?.url) out.set(m.id, hit.url);
    }
    return out;
  }

  async list(profileId: string, q: ItemFilter & { page: number; limit: number; sort: 'asc' | 'desc'; by?: 'date' | 'harm' }) {
    const where = this.where(profileId, q);
    const [items, total] = await Promise.all([
      prisma.linkedInArchiveItem.findMany({
        where,
        orderBy: q.by === 'harm'
          ? [{ harmScore: { sort: q.sort, nulls: 'last' } }, { occurredAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }]
          : [{ occurredAt: { sort: q.sort, nulls: 'last' } }, { createdAt: 'desc' }, { id: 'asc' }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        select: { id: true, kind: true, status: true, erasedVia: true, url: true, urn: true, targetUrn: true, commentId: true, text: true, data: true, occurredAt: true, failureReason: true, erasedAt: true, sphere: true, relevance: true, themes: true, harmScore: true, harmReason: true, assessedBy: true },
      }),
      prisma.linkedInArchiveItem.count({ where }),
    ]);
    const postUrls = await this.mediaPostUrls(profileId, items.filter(i => i.kind === 'MEDIA'));
    return {
      items: items.map(({ urn, targetUrn, commentId, themes, ...item }) => ({
        ...item,
        postUrl: postUrls.get(item.id) ?? null,
        themes: themeLabels(themes),
        canEdit: LIVE.includes(item.status) && item.kind === 'POST' && isApiDeletablePost(urn),
        canDeleteOnLinkedIn: LIVE.includes(item.status) && ((item.kind === 'POST' && isApiDeletablePost(urn)) || (item.kind === 'COMMENT' && !!targetUrn && !!commentId)),
      })),
      total,
      page: q.page,
      limit: q.limit,
    };
  }

  /** Every item that is still there and matches the filter, so a bulk selection can span pages. */
  async selectableIds(profileId: string, q: ItemFilter): Promise<{ ids: string[]; truncated: boolean }> {
    const rows = await prisma.linkedInArchiveItem.findMany({
      where: { ...this.where(profileId, q), status: { not: 'ERASED' } },
      select: { id: true },
      take: MAX_BULK + 1,
    });
    return { ids: rows.slice(0, MAX_BULK).map(r => r.id), truncated: rows.length > MAX_BULK };
  }

  /**
   * LOCAL wipes lixedin's copy only. LINKEDIN deletes on LinkedIn through the API and keeps the
   * entry as Deleted; whatever the API cannot do stays on LinkedIn with the reason, never reported as done.
   */
  async erase(profileId: string, ids: string[], mode: EraseMode) {
    const items = await prisma.linkedInArchiveItem.findMany({ where: { profileId, id: { in: ids }, status: mode === 'LOCAL' ? { not: 'ERASED' } : { in: LIVE } } });
    const connectionId = memberConnectionId(profileId);
    const connected = mode === 'LINKEDIN' && (await linkedInService.status(connectionId)).connected;
    const results: { id: string; outcome: EraseOutcome; note?: string }[] = [];

    for (const item of items) {
      if (mode === 'LOCAL' || !GOVERNED.includes(item.kind)) {
        await this.finish(profileId, item, 'LOCAL_ONLY');
        results.push({ id: item.id, outcome: 'ERASED' });
        continue;
      }
      let note = connected ? undefined : 'LinkedIn is not connected: delete it on LinkedIn, then mark it deleted here';
      if (connected) {
        try {
          await deleteOnLinkedIn(connectionId, item);
          await this.finish(profileId, item, 'LINKEDIN_API');
          results.push({ id: item.id, outcome: 'DELETED' });
          continue;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          note = err instanceof LinkedInUnconfirmedError ? message : `LinkedIn could not remove it automatically: ${message}`;
        }
      }
      await prisma.linkedInArchiveItem.update({ where: { id: item.id }, data: { failureReason: note } });
      results.push({ id: item.id, outcome: 'FAILED', note });
    }
    return { results, notFound: ids.length - items.length };
  }

  /** Changes the wording of a published post on LinkedIn, then keeps lixedin's copy in step. */
  async editPost(profileId: string, id: string, text: string) {
    const item = await prisma.linkedInArchiveItem.findFirst({ where: { id, profileId, status: { in: LIVE } } });
    if (!item) throw new AppError(404, 'Item not found');
    if (item.kind !== 'POST' || !isApiDeletablePost(item.urn)) {
      throw new AppError(422, 'LinkedIn only lets lixedin edit your own posts: open this one on LinkedIn to change it');
    }
    const { token } = await session(memberConnectionId(profileId));
    await linkedInWrite(
      token, 'POST', `/rest/posts/${encodeURIComponent(item.urn!)}`,
      { patch: { $set: { commentary: escapeCommentary(text) } } },
      'PARTIAL_UPDATE',
    );
    await prisma.linkedInArchiveItem.update({ where: { id }, data: { text, originalText: item.originalText ?? item.text, editedAt: new Date() } });
    await prisma.linkedInArchiveEvent.create({ data: { profileId, itemId: id, kind: item.kind, type: 'EDITED' } });
    return { id, text };
  }

  /** The member deleted these on LinkedIn themselves. They stay listed as Deleted, with their link, so the member can open one and check. */
  async markDeleted(profileId: string, ids: string[]) {
    const items = await prisma.linkedInArchiveItem.findMany({
      where: { profileId, id: { in: ids }, status: { in: LIVE }, kind: { in: GOVERNED } },
      select: { id: true, kind: true },
    });
    if (items.length === 0) return { deleted: 0 };
    await prisma.linkedInArchiveItem.updateMany({
      where: { id: { in: items.map(i => i.id) } },
      data: deleted('MANUAL_CONFIRMED') as Prisma.LinkedInArchiveItemUncheckedUpdateManyInput,
    });
    await prisma.linkedInArchiveEvent.createMany({ data: items.map(i => ({ profileId, itemId: i.id, kind: i.kind, type: 'REMOVED_BY_HAND' })) });
    return { deleted: items.length };
  }

  /** Puts items marked Deleted by mistake back among what is still on LinkedIn. */
  async markNotDeleted(profileId: string, ids: string[]) {
    const done = await prisma.linkedInArchiveItem.updateMany({
      where: { profileId, id: { in: ids }, status: 'DELETED' },
      data: { status: 'ACTIVE', erasedVia: null, erasedAt: null },
    });
    return { restored: done.count };
  }

  /** Erases everything lixedin holds from the archive, including what was copied onto the public profile. */
  async forgetAll(profileId: string, options: { clearProfileText: boolean; disconnect: boolean }) {
    const clearedFields = options.clearProfileText ? await clearAppliedText(profileId) : [];
    const removedEntries = await removeSyncedEntries(profileId);
    const wiped = await prisma.linkedInArchiveItem.updateMany({
      where: { profileId, status: { not: 'ERASED' } },
      data: {
        status: 'ERASED', erasedVia: 'FORGET_ALL', erasedAt: new Date(),
        urn: null, targetUrn: null, commentId: null, url: null, text: null, data: Prisma.DbNull,
        occurredAt: null, failureReason: null, importId: null,
        sphere: null, relevance: null, harmScore: null, harmReason: null, themes: [], assessedBy: null, assessedAt: null, originalText: null,
      },
    });
    await prisma.linkedInArchiveEvent.deleteMany({ where: { profileId } });
    await clearCareer(profileId);
    await prisma.linkedInArchiveImport.deleteMany({ where: { profileId } });
    await prisma.audienceSetting.updateMany({ where: { profileId }, data: { network: Prisma.DbNull } });
    await prisma.linkedInResponse.deleteMany({ where: { profileId, externalId: { startsWith: 'export:' } } });
    invalidateDirectory(profileId);
    if (options.disconnect) {
      await disconnectAnalytics(profileId);
      await linkedInService.disconnect(memberConnectionId(profileId));
    }
    return { itemsErased: wiped.count, portalEntriesRemoved: removedEntries, profileFieldsCleared: clearedFields };
  }

  private async finish(profileId: string, item: LinkedInArchiveItem, via: string) {
    if (PORTAL_KINDS.includes(item.kind)) await removeSyncedEntries(profileId, [item.fingerprint]);
    await prisma.linkedInArchiveItem.update({ where: { id: item.id }, data: via === 'LOCAL_ONLY' ? redacted(via) : deleted(via) });
    if (EVENT_FOR[via]) await prisma.linkedInArchiveEvent.create({ data: { profileId, itemId: item.id, kind: item.kind, type: EVENT_FOR[via]! } });
  }
}

export const linkedInArchiveService = new LinkedInArchiveService();
