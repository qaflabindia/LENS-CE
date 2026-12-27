import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { LLM_BATCH, llmSettings, reviewBatch, type ReviewContext } from './linkedin-assess.llm.js';
import { assessByRules, profileTerms, type Assessment } from './linkedin-assess.rules.js';
import { themesOf } from './linkedin-assess.themes.js';

/** Kinds whose text can be judged. Reactions, reposts and votes carry no words of their own. */
const TEXT_KINDS = ['POST', 'ARTICLE', 'MEDIA', 'COMMENT'] as const;
const WRITE_CHUNK = 300;
export const MAX_LLM_IDS = 45;

const live = { status: { in: ['ACTIVE' as const, 'FAILED' as const] }, kind: { in: [...TEXT_KINDS] }, text: { not: null } };

async function context(profileId: string, corpus: string[] = []): Promise<{ review: ReviewContext; terms: Set<string> }> {
  const rows = await prisma.linkedInArchiveItem.findMany({
    where: { profileId, kind: { in: ['PROFILE', 'POSITION', 'SKILL', 'EDUCATION'] }, status: { not: 'ERASED' } },
    select: { kind: true, data: true, text: true },
  });
  const field = (data: unknown, key: string): string => String((data as Record<string, string> | null)?.[key] ?? '');
  const headline = rows.filter(r => r.kind === 'PROFILE').map(r => field(r.data, 'headline')).find(Boolean) ?? '';
  const roles = rows.filter(r => r.kind === 'POSITION').map(r => `${field(r.data, 'title')} at ${field(r.data, 'company')}`);
  const skills = rows.filter(r => r.kind === 'SKILL').map(r => field(r.data, 'name')).filter(Boolean);
  const terms = profileTerms([headline, ...roles, ...skills, ...rows.filter(r => r.kind !== 'SKILL').map(r => r.text ?? '')], corpus);
  return { review: { headline, roles, skills }, terms };
}

async function save(updates: { id: string; assessment: Assessment }[], by: 'RULES' | 'LLM'): Promise<void> {
  const at = new Date();
  for (let i = 0; i < updates.length; i += WRITE_CHUNK) {
    await prisma.$transaction(updates.slice(i, i + WRITE_CHUNK).map(({ id, assessment }) =>
      prisma.linkedInArchiveItem.update({ where: { id }, data: { ...assessment, assessedBy: by, assessedAt: at } })));
  }
}

export const linkedInAssessService = {
  /** What the member can run, and what stays on this machine. The key is never exposed. */
  options() {
    const s = llmSettings();
    return { ai: s ? { provider: s.provider, model: s.model, local: s.local } : null };
  },

  async health(profileId: string) {
    const [assessable, unscored, rows] = await Promise.all([
      prisma.linkedInArchiveItem.count({ where: { profileId, ...live } }),
      prisma.linkedInArchiveItem.groupBy({ by: ['kind'], where: { profileId, ...live, harmScore: null }, _count: true }),
      prisma.linkedInArchiveItem.findMany({
        where: { profileId, ...live, harmScore: { not: null } },
        select: { kind: true, harmScore: true, sphere: true, relevance: true, assessedBy: true },
      }),
    ]);
    const byKind: Record<string, { high: number; medium: number; low: number; outside: number; notRelevant: number; unchecked: number }> = {};
    const slot = (kind: string) => (byKind[kind] ??= { high: 0, medium: 0, low: 0, outside: 0, notRelevant: 0, unchecked: 0 });
    for (const u of unscored) slot(u.kind).unchecked = u._count;
    for (const r of rows) {
      const k = slot(r.kind);
      if (r.sphere === 'OUTSIDE_PROFESSIONAL') k.outside++;
      if (r.relevance === 'NOT_RELEVANT') k.notRelevant++;
      if (r.harmScore! >= 60) k.high++; else if (r.harmScore! >= 30) k.medium++; else k.low++;
    }
    return {
      byKind,
      assessable,
      assessed: rows.length,
      checkedByAi: rows.filter(r => r.assessedBy === 'LLM').length,
      high: rows.filter(r => r.harmScore! >= 60).length,
      medium: rows.filter(r => r.harmScore! >= 30 && r.harmScore! < 60).length,
      low: rows.filter(r => r.harmScore! < 30).length,
      outsideProfessional: rows.filter(r => r.sphere === 'OUTSIDE_PROFESSIONAL').length,
      notRelevant: rows.filter(r => r.relevance === 'NOT_RELEVANT').length,
      ...this.options(),
    };
  },

  /** The private quick pass. It never replaces an AI review or a decision the member made. */
  async runRules(profileId: string, importId?: string) {
    const items = await prisma.linkedInArchiveItem.findMany({
      where: importId
        ? { profileId, ...live, firstImportId: importId, assessedBy: null }
        : { profileId, ...live, OR: [{ assessedBy: null }, { assessedBy: 'RULES' }] },
      select: { id: true, text: true, data: true },
    });
    if (!items.length) return { assessed: 0 };
    const { terms } = await context(profileId, items.map(i => i.text ?? ''));
    const updates = items.flatMap(item => {
      const assessment = assessByRules({ text: item.text, visibility: (item.data as Record<string, string> | null)?.visibility }, terms);
      return assessment ? [{ id: item.id, assessment }] : [];
    });
    const judged = new Set(updates.map(u => u.id));
    await prisma.linkedInArchiveItem.updateMany({
      where: { id: { in: items.filter(i => !judged.has(i.id)).map(i => i.id) }, assessedBy: 'RULES' },
      data: { sphere: null, relevance: null, harmScore: null, harmReason: null, themes: [], assessedBy: null, assessedAt: null },
    });
    await save(updates, 'RULES');
    const reviewed = await prisma.linkedInArchiveItem.findMany({
      where: { profileId, ...live, assessedBy: 'LLM', themes: { isEmpty: true } },
      select: { id: true, text: true },
    });
    for (let i = 0; i < reviewed.length; i += WRITE_CHUNK) {
      await prisma.$transaction(reviewed.slice(i, i + WRITE_CHUNK).map(r =>
        prisma.linkedInArchiveItem.update({ where: { id: r.id }, data: { themes: themesOf(r.text) } })));
    }
    return { assessed: updates.length };
  },

  /**
   * Sends the chosen items to the configured AI provider. The caller must name the provider it was shown,
   * so a member only ever approves the provider that is actually used. The run is logged without the text.
   */
  async runAi(profileId: string, ids: string[], provider: string, runId?: string) {
    const settings = llmSettings();
    if (!settings) throw new AppError(503, 'AI review is not set up on this server', 'LLM_NOT_CONFIGURED');
    if (provider !== settings.provider) throw new AppError(409, 'The AI provider changed: reload the page and confirm again', 'LLM_PROVIDER_CHANGED');
    if (ids.length > MAX_LLM_IDS) throw new AppError(400, `Send at most ${MAX_LLM_IDS} items per request`);

    const items = await prisma.linkedInArchiveItem.findMany({
      where: { profileId, id: { in: ids }, ...live },
      select: { id: true, text: true, data: true },
    });
    const run = runId
      ? await prisma.linkedInAssessmentRun.findFirst({ where: { id: runId, profileId } })
      : await prisma.linkedInAssessmentRun.create({ data: { profileId, provider: settings.provider, model: settings.model, items: 0 } });
    if (!run) throw new AppError(404, 'Review run not found');

    const { review } = await context(profileId);
    const updates: { id: string; assessment: Assessment }[] = [];
    for (let i = 0; i < items.length; i += LLM_BATCH) {
      const batch = items.slice(i, i + LLM_BATCH);
      const answers = await reviewBatch(settings, review, batch.map(b => ({
        id: b.id, text: b.text!, visibility: (b.data as Record<string, string> | null)?.visibility,
      })));
      for (const [id, assessment] of answers) updates.push({ id, assessment });
    }
    await save(updates, 'LLM');
    await prisma.linkedInAssessmentRun.update({ where: { id: run.id }, data: { items: { increment: items.length } } });
    return { runId: run.id, sent: items.length, assessed: updates.length, skipped: items.length - updates.length };
  },
};
