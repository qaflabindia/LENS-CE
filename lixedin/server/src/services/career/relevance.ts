import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';
import { careerItems } from './source.js';
import { mask } from './model.js';

export const RELEVANCE_STAGE = 9;
export const CORRECTION_STAGE = 10;

const correctionsSchema = z.record(z.object({ roles: z.array(z.string()), reason: z.string() }));

const verdictsSchema = z.object({
  model: z.string(),
  verdicts: z.array(z.object({ name: z.string(), roles: z.array(z.number().int()), reason: z.string() })),
});
export type Relevance = { model: string; skills: Record<string, { roles: string[]; reason: string }> };

async function question(profileId: string) {
  const items = await careerItems(profileId);
  const of = (kind: string) =>
    items.filter((i) => i.kind === kind).map((i) => ({ ...i, fields: i.fields as Record<string, string> }));
  const roles = of('POSITION').slice(0, 40);
  const skills = of('SKILL')
    .map((s) => ({ id: s.id, name: mask(s.fields.name || s.fields.title || '').slice(0, 200) }))
    .filter((s) => s.name)
    .slice(0, 200);
  const body = {
    roles: roles.map((r) => ({
      title: mask(r.fields.title || '').slice(0, 200),
      company: mask(r.fields.company || '').slice(0, 200),
      description: mask(('description' in r && r.description) || '').slice(0, 2200),
    })),
    names: [...new Set(skills.map((s) => s.name))],
  };
  const digest = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  return { body, digest, roles, skills };
}

/* What the member says about a skill outranks the model. Keyed by skill name, so it survives a re-import. */
async function corrected(profileId: string, result: Relevance, skills: { id: string; name: string }[]) {
  const row = await prisma.careerReport.findFirst({ where: { profileId, stage: CORRECTION_STAGE } });
  if (!row) return result;
  const own = correctionsSchema.parse(JSON.parse(row.text));
  for (const s of skills) if (own[s.name]) result.skills[s.id] = own[s.name];
  return result;
}

export async function savedRelevance(profileId: string): Promise<Relevance | null> {
  const { digest, skills } = await question(profileId);
  const row = await prisma.careerReport.findUnique({
    where: { profileId_digest_stage: { profileId, digest, stage: RELEVANCE_STAGE } },
  });
  return row ? corrected(profileId, JSON.parse(row.text) as Relevance, skills) : null;
}

/* LENS makes the model call so that the provider key never leaves its vault. */
export async function judgeRelevance(profileId: string): Promise<Relevance> {
  const url = process.env.CAREER_RELEVANCE_URL;
  const secret = process.env.LIXEDIN_SYNC_SECRET;
  if (!url || !secret) throw new AppError(503, 'LENS is not connected for skill judging.');
  const { body, digest, roles, skills } = await question(profileId);
  if (!body.roles.length || !body.names.length) throw new AppError(409, 'Add roles and skills first.');
  const payload = JSON.stringify(body);
  const timestamp = new Date().toISOString();
  const signature = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-lixedin-sync-timestamp': timestamp,
      'x-lixedin-sync-signature': signature,
    },
    body: payload,
    signal: AbortSignal.timeout(280_000),
  }).catch(() => {
    throw new AppError(502, 'LENS could not be reached. Start the LENS server and retry.');
  });
  const answer = (await response.json().catch(() => ({}))) as { data?: unknown; error?: { message?: string } };
  if (!response.ok) throw new AppError(502, answer.error?.message || 'LENS could not judge the skills.');
  const { model, verdicts } = verdictsSchema.parse(answer.data);
  const byName = new Map(verdicts.map((v) => [v.name, v]));
  const result: Relevance = {
    model,
    skills: Object.fromEntries(
      skills.flatMap((s) => {
        const v = byName.get(s.name);
        return v ? [[s.id, { roles: v.roles.flatMap((i) => roles[i]?.id ?? []), reason: v.reason }]] : [];
      }),
    ),
  };
  const key = { profileId, digest, stage: RELEVANCE_STAGE };
  const text = JSON.stringify(result);
  await prisma.careerReport.upsert({
    where: { profileId_digest_stage: key },
    create: { ...key, text },
    update: { text },
  });
  return corrected(profileId, result, skills);
}
