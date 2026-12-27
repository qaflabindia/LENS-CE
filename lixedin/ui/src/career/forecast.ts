/* A look ahead: rule-based next steps drawn from the record, with QAF Lab India courses
   (https://qli.org.in, read 20 Dec 2026). Nothing here is part of the member's archive. */
import { type Link } from './connections';
import { span } from './hierarchy';
import type { Chart } from './scene';
import type { Wire } from './starLayout';
import type { Item } from './source';

type Course = { code: string; name: string; level: string; url: string; skills: string[] };
const course = (code: string, name: string, level: string, path: string, skills: string[]): Course => ({
  code,
  name,
  level,
  url: `https://qli.org.in/${path}/`,
  skills,
});
const COURSES = {
  preceta: course('Pre-CETA', 'Pre-Certified Enterprise Transformation Analyst', 'Level 1', 'pre-ceta', [
    'Enterprise systems',
    'Data-driven decision making',
    'Digital transformation',
  ]),
  ceta: course('CETA', 'Certified Enterprise Transformation Analyst', 'Level 2', 'ceta', [
    'Retrieval-augmented generation',
    'Agentic AI patterns',
    'Parameter-efficient fine-tuning',
    'GenAI Ops',
  ]),
  cetl: course('CETL', 'Certified Enterprise Transformation Leadership', 'Level 3', 'cetl', [
    'Enterprise ontology',
    'Autonomy boundary design',
    'Transformation synthesis',
    'Enterprise modelling',
  ]),
  cfde: course('CFDE', 'Certified Forward Deployment Engineer', 'Level 4', 'cfde', [
    'Business context diagnosis',
    'Deployable workflow design',
  ]),
  casa: course('CASA', 'Certified Agentic System Architect', 'Level 5', 'casa', [
    'Memory and context engineering',
    'Multi-agent systems',
    'Agent governance and control',
    'AgentOps',
    'Agent evaluation',
  ]),
  caba: course('CABA', 'Certified Algorithmic Bias Auditor', 'Level 6', 'caba', [
    'Algorithmic bias auditing',
    'Fairness metrics',
    'Explainable AI',
    'EU AI Act and NIST AI RMF',
  ]),
  gaif: course('GAIF', 'Gen AI for Finance', '100 hours', 'gaif', [
    'Gen AI for finance',
    'AI risk and regulation in finance',
    'AI operating model and ROI',
  ]),
};

export function recommend(sky: Chart): Course[] {
  const roles = sky.table.entries.filter((e) => e.item.kind === 'POSITION');
  const worked = roles.reduce((sum, e) => sum + e.to - e.from, 0);
  const text = sky.nodes.map((n) => Object.values(n.fields).join(' ')).join(' ');
  const tech = /\b(AI|software|data|engineer\w*|machine learning)\b/i.test(text);
  const finance = /\b(financ\w*|account\w*|audit\w*|bank\w*|commerce)\b/i.test(text);
  const { preceta, ceta, cetl, cfde, casa, caba, gaif } = COURSES;
  const path = worked >= 8 ? (tech ? [casa, caba, cetl] : [ceta, cetl]) : tech ? [ceta, cfde, casa] : [preceta, ceta];
  return (finance ? [...path, gaif] : path).filter((c) => !text.toLowerCase().includes(c.name.toLowerCase()));
}

function ladder(current: string, text: string) {
  const field = /\b(AI|quantum|machine learning)\b/i.test(text)
    ? 'AI'
    : /\b(data|analytic\w*)\b/i.test(text)
      ? 'Data'
      : /\bfinanc/i.test(text)
        ? 'Finance'
        : 'Operating';
  if (/\b(chief|founder|president|c[aedfiot]o)\b/i.test(current))
    return [`Chief ${field} Officer`, `Board Advisor, ${field} Governance`, `Founding Partner, ${field} Advisory`];
  if (/\b(head|director|vp|vice)\b/i.test(current))
    return [`Director of ${field}`, `Chief ${field} Officer`, `Board Advisor, ${field}`];
  return [`Head of ${field}`, `Director of ${field}`, `Chief ${field} Officer`];
}
const STAGE_SKILLS = [
  ['Portfolio strategy', 'Organisation design'],
  ['Board communication', 'Policy and assurance'],
  ['Venture building', 'Mentoring leaders'],
];

const month = (t: number) => `${Math.floor(t)}-${String(Math.floor((t % 1) * 12) + 1).padStart(2, '0')}`;
const made = (id: string, kind: string, fields: Record<string, string>): Item => ({ id: 'forecast:' + id, kind, fields });

export function extend(sky: Chart, ahead: number): Chart {
  const horizon = sky.today + ahead;
  const nodes = [...sky.nodes],
    entries = [...sky.table.entries],
    wires: Wire[] = [...sky.wires],
    reveal = new Map(sky.reveal),
    parent = new Map(sky.table.parent),
    predicted = new Set<Item>();
  const add = (item: Item, at: number) => {
    nodes.push(item);
    reveal.set(item, at);
    predicted.add(item);
    return item;
  };
  const held = new Set(sky.nodes.filter((n) => n.kind === 'SKILL').map((n) => (n.fields.name || '').toLowerCase()));
  const stand = (item: Item, from: number, to: number, skills: string[]) => {
    const entry = { item, from, to, records: [] as Item[], skills: [] as Chart['table']['entries'][number]['skills'] };
    entries.push(entry);
    add(item, from);
    skills
      .filter((s) => !held.has(s.toLowerCase()))
      .forEach((name, i) => {
        held.add(name.toLowerCase());
        const skill = add(made('skill:' + name, 'SKILL', { name }), from + 0.1 * (i + 1));
        entry.skills.push({ item: skill, basis: 'named', score: 1 });
        parent.set(skill, entry);
        wires.push({ a: item, b: skill, type: 'named' });
      });
    return item;
  };

  const roles = sky.table.entries.filter((e) => e.item.kind === 'POSITION');
  const latest = roles[roles.length - 1];
  const text = sky.nodes.map((n) => Object.values(n.fields).join(' ')).join(' ');
  let previous = latest?.item;
  const steps: Item[] = [];
  if (latest)
    ladder(latest.item.fields.title || '', text).forEach((name, i) => {
      const from = sky.today + 1 + i * 3;
      if (from > horizon) return;
      const to = Math.min(horizon, from + 3);
      const role = stand(made('role:' + i, 'POSITION', { title: name, company: name, startDate: month(from), endDate: month(to) }), from, to, STAGE_SKILLS[i]);
      wires.push({ a: previous!, b: role, type: 'timeline' });
      previous = role;
      steps.push(role);
    });

  const studies = sky.table.entries.filter((e) => e.item.kind !== 'POSITION');
  let lead = studies[studies.length - 1]?.item;
  recommend(sky).forEach((c, i) => {
    const from = sky.today + 0.35 + i * 0.9;
    if (from > horizon) return;
    const study = stand(
      made('course:' + c.code, 'EDUCATION', { name: `${c.code}: ${c.name}`, school: 'QAF Lab India', startDate: month(from), url: c.url }),
      from,
      from + 0.25,
      c.skills.slice(0, 4),
    );
    if (lead) wires.push({ a: lead, b: study, type: 'study' });
    lead = study;
    const next = steps.find((r) => (span(r, horizon)?.[0] ?? 0) >= from);
    if (next) wires.push({ a: study, b: next, type: 'study' });
  });

  const neighbours = new Map<Item, Link[]>(nodes.map((n) => [n, sky.neighbours.get(n)?.slice() || []]));
  for (const { a, b } of wires.slice(sky.wires.length)) {
    neighbours.get(a)!.push({ other: b, reason: 'Predicted' });
    neighbours.get(b)!.push({ other: a, reason: 'Predicted' });
  }
  entries.sort((a, b) => a.from - b.from);
  return { ...sky, nodes, neighbours, wires, reveal, predicted, now: horizon, table: { ...sky.table, entries, parent } };
}
