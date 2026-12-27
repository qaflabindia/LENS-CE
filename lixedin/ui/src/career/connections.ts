import { Award, BookOpen, Briefcase, GraduationCap, Boxes, BrainCircuit } from 'lucide-react';
import { describe, time, type Item } from './source';
export const kinds = {
  POSITION: { name: 'Roles', label: 'Role', icon: Briefcase, color: 'hsl(174 90% 70%)' },
  EDUCATION: {
    name: 'Qualifications',
    label: 'Qualification',
    icon: GraduationCap,
    color: 'hsl(38 100% 70%)',
  },
  CERTIFICATION: { name: 'Certifications', label: 'Certification', icon: Award, color: 'hsl(210 14% 78%)' },
  PROJECT: { name: 'Projects', label: 'Project', icon: Boxes, color: 'hsl(22 70% 70%)' },
  PUBLICATION: { name: 'Publications', label: 'Publication', icon: BookOpen, color: 'hsl(332 100% 75%)' },
  SKILL: { name: 'Skills', label: 'Skill', icon: BrainCircuit, color: 'hsl(202 100% 74%)' },
};
export type Kind = keyof typeof kinds;
const normalize = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
export function category(i: Item) {
  if (i.kind === 'EDUCATION' && /\b(certificat(e|ion)|certified|credential)\b/i.test(i.fields.degree || ''))
    return 'CERTIFICATION';
  return i.kind as Kind;
}
export const title = ({ fields: f }: Item) =>
  f.title || f.degree || f.name || f.school || f.company || 'Untitled';
export function date(i: Item) {
  const raw = i.fields.startDate || i.fields.publishedAt || i.fields.endDate;
  const iso = raw?.match(/^(19\d{2}|20\d{2})-(0[1-9]|1[0-2])(?:-|$)/);
  return iso ? Number(iso[1]) + (Number(iso[2]) - 1) / 12 : time(raw);
}
export function network(items: Item[]) {
  const seen = new Set<string>();
  const nodes = items
    .filter((i) => {
      if (!Object.hasOwnProperty.call(kinds, i.kind)) return false;
      const id = i.id;
      if (seen.has(id) || !describe(i)) return false;
      seen.add(id);
      return true;
    })
    .sort((a, b) => date(b) - date(a));
  const skills = Array.from(new Set(nodes.filter((i) => i.kind === 'SKILL').map(title)));
  const patterns = skills.map(
    (s) =>
      new RegExp(
        '(?:^|[^\\p{L}\\p{N}_])' +
          normalize(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
          '(?![\\p{L}\\p{N}_])',
        'iu',
      ),
  );
  const matches = new Map(
    nodes.map((i) => {
      const text = normalize(
        [i.fields.title, i.fields.degree, i.fields.name, i.description].filter(Boolean).join(' '),
      );
      return [i, i.kind === 'SKILL' ? [title(i)] : skills.filter((_, k) => patterns[k].test(text))] as const;
    }),
  );
  const relevance = new Map<string, number>();
  for (const [i, terms] of matches)
    if (i.kind !== 'SKILL') for (const t of terms) relevance.set(t, (relevance.get(t) || 0) + 1);
  const ordered = nodes.sort((a, b) =>
    a.kind === 'SKILL' && b.kind === 'SKILL'
      ? (relevance.get(title(b)) || 0) - (relevance.get(title(a)) || 0)
      : Number(a.kind === 'SKILL') - Number(b.kind === 'SKILL'),
  );
  return { nodes: ordered, matches };
}
export type Edge = { from: string; to: string; quote: string; source: string; reason: string };
export type Link = { other: Item; reason: string; ai?: Edge; named?: boolean };
export function connections(item: Item, graph: ReturnType<typeof network>, edges: Edge[]) {
  const links: Link[] = [];
  const terms = new Set(graph.matches.get(item));
  for (const other of graph.nodes) {
    if (other === item || category(item) === category(other)) continue;
    const ai = edges.find(
      (e) => (e.from === item.id && e.to === other.id) || (e.to === item.id && e.from === other.id),
    );
    const shared = graph.matches.get(other)?.filter((t) => terms.has(t)) || [];
    const hasSkill = item.kind === 'SKILL' || other.kind === 'SKILL';

    const named =
      !hasSkill &&
      [item, other].some((i) => {
        const name = normalize(title(i === item ? other : item));
        return name.length >= 5 && name !== 'untitled' && normalize(i.description || '').includes(name);
      });
    if (shared.length || named || ai)
      links.push({
        other,
        ai,
        named,
        reason: named
          ? 'Named in the description'
          : shared.length
            ? (hasSkill ? 'Skill match · ' : 'Shared skill · ') + shared.slice(0, 2).join(', ')
            : ai!.reason,
      });
  }
  const groups = new Map<Kind, Link[]>();
  for (const link of links.sort((a, b) => Number(!!b.ai) - Number(!!a.ai))) {
    const kind = category(link.other);
    const group = groups.get(kind) || [];
    group.push(link);
    groups.set(kind, group);
  }
  return Array.from({ length: links.length }, (_, i) =>
    Array.from(groups.values()).flatMap((g) => (g[i] ? [g[i]] : [])),
  ).flat();
}
