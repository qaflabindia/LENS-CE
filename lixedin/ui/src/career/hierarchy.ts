/* The career as a table before it is a sky: every role and qualification on the time line, what belongs
   under each, and why. The sky is drawn from this table only. */
import { category, date, title } from './connections';
import { plain, prove, stem } from './evidence';
import { SPECIALIST, SUBJECTS, relevant, subjects, themes } from './relevance';
import type { Item, Relevance } from './source';

export type Basis = 'named' | 'related';
export type Child = { item: Item; basis: Basis; score: number };
export type Entry = { item: Item; from: number; to: number; records: Item[]; skills: Child[] };
export type Hierarchy = {
  entries: Entry[];
  /* Study that no role ever drew on: kept off the time line. */
  outliers: Entry[];
  /* For each skill: the roles it is relevant to, and how many records name it. */
  repeats: Map<Item, { roles: Item[]; named: number; reason?: string }>;
  unlinked: Item[];
  parent: Map<Item, Entry>;
  /* Every skill to each milestone whose own words name it, plus the one it is filed under. */
  ties: { skill: Item; record: Item; basis: Basis }[];
};

const FILLER = new Set(['and', 'the', 'for', 'with', 'between', 'based', 'management', 'business', 'analysis', 'design', 'general', 'new', 'language', 'programming', 'computer']);
const text = (i: Item) => plain([i.fields.title, i.fields.degree, i.fields.name, i.fields.school, i.description].filter(Boolean).join(' '));

const when = (raw?: string) => (raw ? date({ id: '', kind: '', fields: { startDate: raw } }) : 0);
export function span(item: Item, now: number): [number, number] | undefined {
  const from = date(item);
  if (!from) return;
  const end = when(item.fields.endDate || item.fields.finishedOn);
  const until = Math.min(now, end || (item.kind === 'POSITION' || item.kind === 'PROJECT' ? now : from + 0.25));
  return [Math.min(from, now), Math.max(until, Math.min(from, now) + 0.25)];
}

/* How close the subjects are: used only to place a skill that no record proves. */
function affinity(skill: Item, record: Item) {
  const body = text(record);
  const words = plain(title(skill).replace(/\(.*?\)/g, ''))
    .trim()
    .split(' ')
    .filter((w) => w.length > 2 && !FILLER.has(w));
  const found = words.filter((w) => body.includes(' ' + stem(w))).length;
  const shared = subjects(title(skill)).filter((s) => subjects(body).includes(s));
  const headline = shared.filter((s) => SUBJECTS[s].test(record.fields.title || record.fields.degree || '')).length;
  return { score: (words.length ? (5 * found) / words.length : 0) + 1.5 * shared.length + headline };
}

const STUDY = ['EDUCATION', 'CERTIFICATION'];
const GENERIC = new Set(['certified', 'certificate', 'degree', 'diploma', 'postgraduate', 'master', 'bachelor', 'adv', 'advanced', 'solution', 'architect', 'institute']);

/* Study is used when a role or the work done in it speaks of the same thing. */
function used(study: Item, work: Item[]) {
  const name = plain(title(study));
  const words = name.trim().split(' ').filter((w) => w.length > 3 && !FILLER.has(w) && !GENERIC.has(w));
  /* The institute tells the subject (chartered accountancy) but its name is no evidence of use. */
  const topics = subjects(name + plain(study.fields.school || ''));
  const main = work.filter((w) => w.kind === 'POSITION').map((w) => themes(w.fields.title || '', text(w)));
  const special = topics.filter((s) => SPECIALIST.includes(s));
  if (special.length) return special.some((s) => main.some((m) => m.includes(s)));
  return work.some((w) => {
    const body = text(w);
    return words.some((x) => body.includes(' ' + stem(x))) || subjects(body).some((s) => topics.includes(s));
  });
}

export function hierarchy(nodes: Item[], now: number, judged?: Relevance | null): Hierarchy {
  const work = nodes.filter((n) => ['POSITION', 'PROJECT', 'PUBLICATION'].includes(n.kind));
  const stray = new Set(
    work.some((w) => w.kind === 'POSITION') ? nodes.filter((n) => STUDY.includes(category(n)) && !used(n, work)) : [],
  );
  const entry = (item: Item): Entry => {
    const [from, to] = span(item, now) || [now - 0.25, now];
    return { item, from, to, records: [], skills: [] };
  };
  const entries = nodes
    .filter((n) => ['POSITION', 'EDUCATION'].includes(category(n)) && date(n) && !stray.has(n))
    .map(entry)
    .sort((a, b) => a.from - b.from);
  const outliers = [...stray].map(entry).sort((a, b) => a.from - b.from);
  const roles = entries.filter((e) => e.item.kind === 'POSITION');
  const trunk = roles.length ? roles : entries;
  const parent = new Map<Item, Entry>();
  const rest = nodes.filter((n) => !stray.has(n) && !entries.some((e) => e.item === n));
  /* Certifications, projects and publications belong to the role held at the time; undated ones to the
     role that is closest in subject. */
  for (const item of rest.filter((n) => n.kind !== 'SKILL')) {
    const at = date(item);
    let home: Entry | undefined;
    if (at) {
      const distance = (e: Entry) => Math.max(0, e.from - at, at - e.to);
      home = [...trunk].sort((a, b) => distance(a) - distance(b) || b.from - a.from)[0];
    } else {
      const fit = (e: Entry) => subjects(text(item)).filter((s) => subjects(text(e.item)).includes(s)).length;
      home = [...trunk].sort((a, b) => fit(b) - fit(a) || b.from - a.from)[0];
      if (home && !fit(home)) home = undefined;
    }
    if (!home) continue;
    home.records.push(item);
    parent.set(item, home);
  }
  const unlinked: Item[] = rest.filter((n) => n.kind !== 'SKILL' && !parent.has(n));
  const ties: Hierarchy['ties'] = [];
  const repeats: Hierarchy['repeats'] = new Map();
  const main = new Map(nodes.filter((n) => n.kind === 'POSITION').map((n) => [n, themes(n.fields.title || '', text(n))]));
  for (const skill of rest.filter((n) => n.kind === 'SKILL')) {
    const records = nodes.filter((n) => n.kind !== 'SKILL');
    const proofs = prove(title(skill), records.map(text));
    const proven = new Map(records.map((n, i) => [n, proofs[i]]));
    /* A model verdict, where there is one, replaces the word rules. */
    const verdict = judged?.skills[skill.id];
    repeats.set(skill, {
      roles: records.filter(
        (n) =>
          n.kind === 'POSITION' &&
          (verdict ? verdict.roles.includes(n.id) : relevant(title(skill), main.get(n)!, proven.get(n))),
      ),
      named: proofs.filter((p) => p === 'named').length,
      reason: verdict?.reason,
    });
    /* Relevant to no role: it stays off the career line. */
    const off = !!main.size && !repeats.get(skill)!.roles.length;
    let best: { entry: Entry; score: number; basis: Basis; rank: number } | undefined;
    for (const group of [off ? outliers : entries]) {
      for (const e of group) {
        for (const record of [e.item, ...e.records]) {
          const proof = proven.get(record);
          /* Proof decides the place; without it the closest subject does, and is shown as inferred. */
          const near = affinity(skill, record);
          const basis: Basis = proof === 'named' ? 'named' : 'related';
          const score = proof === 'named' ? 20 : proof === 'worded' ? 14 : proof === 'cued' ? 10 + near.score / 10 : near.score;
          const chosen = !!verdict?.roles.includes(e.item.id);
          if (score < 1.5 && !chosen) continue;
          if (basis === 'named') ties.push({ skill, record, basis });
          /* Roles outrank study of the same weight; a slight load penalty stops one record taking every skill. */
          const rank = (chosen ? 30 : 0) + score * (record === e.item ? 1 : 0.9) + (e.item.kind === 'POSITION' ? 0.6 : 0) - e.skills.length * 0.07;
          if (!best || rank > best.rank) best = { entry: e, score, basis, rank };
        }
      }
    }
    if (!best) {
      unlinked.push(skill);
      continue;
    }
    best.entry.skills.push({ item: skill, basis: best.basis, score: best.score });
    parent.set(skill, best.entry);
    if (!ties.some((t) => t.skill === skill && t.record === best!.entry.item))
      ties.push({ skill, record: best.entry.item, basis: best.basis });
  }
  for (const e of [...entries, ...outliers]) e.skills.sort((a, b) => b.score - a.score);
  return { entries, outliers, repeats, unlinked, parent, ties };
}
