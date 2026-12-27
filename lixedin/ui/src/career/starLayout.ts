/* Places the hierarchy table in space. The time line runs from top left to bottom right; distance along it
   is real time, so nothing ever moves along it to make room. */
import { category, connections, date, network, type Edge, type Link } from './connections';
import { hierarchy, span } from './hierarchy';
import type { Item, Relevance } from './source';

export type Wire = { a: Item; b: Item; type: 'timeline' | 'study' | 'belongs' | 'named' | 'related' | 'across' | 'ai' };
export function chart(graph: ReturnType<typeof network>, suggestions: Edge[], judged?: Relevance | null) {
  const { nodes } = graph;
  const now = new Date().getFullYear() + new Date().getMonth() / 12;
  const table = hierarchy(nodes, now, judged);
  const wires: Wire[] = [];
  const roles = table.entries.filter((e) => e.item.kind === 'POSITION').map((e) => e.item);
  const study = table.entries.filter((e) => e.item.kind !== 'POSITION');
  roles.slice(1).forEach((b, i) => wires.push({ a: roles[i], b, type: 'timeline' }));
  study.slice(1).forEach((e, i) => wires.push({ a: study[i].item, b: e.item, type: 'study' }));
  /* Each stretch of study leads into the role held then, or the next one taken. */
  if (study.length && roles.length) {
    const lead = new Map<Item, Item>();
    for (const s of study) {
      const role = table.entries.find((e) => e.item.kind === 'POSITION' && e.to >= s.from);
      if (role) lead.set(role.item, s.item);
    }
    for (const [b, a] of lead) wires.push({ a, b, type: 'study' });
  }
  for (const e of table.entries) for (const item of e.records) wires.push({ a: e.item, b: item, type: 'belongs' });
  for (const { skill, record, basis } of table.ties) wires.push({ a: record, b: skill, type: basis });
  /* The other roles a skill maps to: drawn only while one end is pointed at. */
  for (const [skill, { roles }] of table.repeats)
    for (const role of roles)
      if (!table.ties.some((t) => t.skill === skill && t.record === role)) wires.push({ a: role, b: skill, type: 'across' });
  for (const edge of suggestions) {
    const a = nodes.find((n) => n.id === edge.from),
      b = nodes.find((n) => n.id === edge.to);
    if (a && b) wires.push({ a, b, type: 'ai' });
  }
  /* The details list shows exactly what the sky draws, plus shared-skill matches between milestones. */
  const neighbours = new Map<Item, Link[]>(nodes.map((n) => [n, connections(n, graph, suggestions)]));
  for (const { a, b, type } of wires)
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const links = neighbours.get(from)!;
      if (links.some((l) => l.other === to)) continue;
      links.unshift({
        other: to,
        reason:
          type === 'named'
            ? 'Named in the record'
            : type === 'related' || type === 'across'
              ? 'Same subject'
              : type === 'belongs'
                ? 'Held at the time'
                : 'Next on the time line',
      });
    }
  const reveal = new Map<Item, number>();
  const first = table.entries[0]?.from ?? now - 1;
  for (const n of nodes) reveal.set(n, date(n) ? Math.min(date(n), now) : (table.parent.get(n)?.from ?? now));
  for (const e of [...table.entries, ...table.outliers])
    e.skills.forEach(({ item }, i) => reveal.set(item, e.from + (0.9 * (i + 1)) / (e.skills.length + 1)));
  const outliers = new Set(table.outliers.map((e) => e.item));
  return { nodes, neighbours, wires, table, outliers, predicted: new Set<Item>(), reveal, now, today: now, first };
}

export type Vec3 = [number, number, number];
export type Star = { at: Vec3; radius: number; years: number; slot: number };
const WIDTH = 3000,
  HEIGHT = 1900,
  LENGTH = Math.hypot(WIDTH, HEIGHT);
export const ALONG: Vec3 = [WIDTH / LENGTH, -HEIGHT / LENGTH, 0];
export const ACROSS: Vec3 = [HEIGHT / LENGTH, WIDTH / LENGTH, 0];
/* The years before the first role hold only study, so they are drawn shorter; the year marks show it. */
const EARLY = 0.4;
export const timeline = (first: number, work: number, now: number) => {
  const warp = (t: number) => (t < work ? (t - work) * EARLY : t - work);
  const begin = warp(first),
    length = warp(now) - begin || 1;
  return {
    at(t: number, across = 0, depth = 0): Vec3 {
      const u = (warp(t) - begin) / length - 0.5;
      return [u * WIDTH + ACROSS[0] * across, -u * HEIGHT + ACROSS[1] * across, depth];
    },
    year(u: number) {
      const t = begin + u * length;
      return work + (t < 0 ? t / EARLY : t);
    },
  };
};

export function tenure(years: number) {
  const months = Math.round(years * 12);
  if (!months) return '';
  const y = Math.floor(months / 12),
    m = months % 12;
  return [y && y + (y === 1 ? ' yr' : ' yrs'), m && m + (m === 1 ? ' mo' : ' mos')].filter(Boolean).join(' ');
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export type Orbit = { parent: Item; radius: number; phase: number; speed: number; u: Vec3; v: Vec3 };
export function orbitAt({ radius, phase, speed, u, v }: Orbit, centre: Vec3, time: number) {
  const a = phase + speed * time,
    c = Math.cos(a) * radius,
    s = Math.sin(a) * radius;
  return [0, 1, 2].map((k) => centre[k] + u[k] * c + v[k] * s) as Vec3;
}

export function layout({ nodes, table, first, now }: ReturnType<typeof chart>) {
  const work = table.entries.find((e) => e.item.kind === 'POSITION')?.from ?? first;
  const line = timeline(first, work, now);
  const stars = new Map<Item, Star>();
  const orbits = new Map<Item, Orbit>();
  let seed = 612;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const years = (item: Item) => {
    const s = span(item, now);
    return s ? s[1] - s[0] : 0;
  };
  /* Planet textures are dealt in turn, so no two roles look alike. */
  const looks = [0, 4, 3, 2, 1, 7, 9, 6, 5, 10, 8, 11];
  let roles = 0,
    study = 0,
    minor = 0,
    moons = 0;
  for (const e of table.entries) {
    const y = years(e.item);
    const role = e.item.kind === 'POSITION';
    const radius = role ? Math.min(92, 24 + 19 * y) : Math.min(40, 17 + 7 * y);
    const side = role ? (roles % 2 ? -1 : 1) : -1;
    const across = role ? side * (80 + (roles % 4 > 1 ? 50 : 0)) : -(280 + (study % 3) * 95);
    const at = line.at((e.from + e.to) / 2, across, role ? (roles % 3 - 1) * 70 : (study % 2) * 90 - 45);
    stars.set(e.item, { at, radius, years: y, slot: role ? looks[roles % looks.length] : study % 4 });
    role ? roles++ : study++;
  }
  for (const e of table.entries) {
    const planet = stars.get(e.item)!;
    e.records.forEach((item, index) => {
      const kind = category(item);
      const radius = kind === 'CERTIFICATION' ? Math.min(24, 15 + 6 * years(item)) : kind === 'PROJECT' ? Math.min(28, 14 + 4 * years(item)) : 11;
      const orbit = planet.radius * 2.35 + 16 + index * 30;
      const lean = 0.35 + 0.5 * random(),
        turn = random() * Math.PI * 2;
      const path: Orbit = {
        parent: e.item,
        radius: orbit,
        phase: index * GOLDEN * 2,
        speed: 300 / orbit ** 1.5,
        u: [Math.cos(turn), Math.sin(turn) * 0.3, Math.sin(turn)],
        v: [-Math.sin(turn) * Math.cos(lean), Math.sin(lean), Math.cos(turn) * Math.cos(lean)],
      };
      orbits.set(item, path);
      const slot = kind === 'CERTIFICATION' ? 12 + (moons++ % 4) : [9, 3, 8, 11, 5, 6][minor++ % 6];
      stars.set(item, { at: orbitAt(path, planet.at, 0), radius, years: years(item), slot });
    });
    /* Skills fan out from their record, away from the time line, the strongest tie nearest. */
    const side = (planet.at[0] * ACROSS[0] + planet.at[1] * ACROSS[1] > line.at((e.from + e.to) / 2)[0] * ACROSS[0] + line.at((e.from + e.to) / 2)[1] * ACROSS[1]) ? 1 : -1;
    const reach = planet.radius * (e.records.length ? 2.6 : 2) + 40 + e.records.length * 24;
    e.skills.forEach(({ item }, i) => {
      const angle = ((i * 0.618034) % 1 - 0.5) * 1.9;
      const far = reach + 30 * Math.sqrt(i) + (i % 3) * 16;
      const along = Math.sin(angle) * far * 0.8,
        across = Math.cos(angle) * far * side;
      const at: Vec3 = [0, 1, 2].map((k) => planet.at[k] + ALONG[k] * along + ACROSS[k] * across) as Vec3;
      at[2] += Math.sin(i * GOLDEN) * 130;
      stars.set(item, { at, radius: Math.min(15, 6 + 1.6 * Math.sqrt(years(e.item))), years: years(e.item), slot: 0 });
    });
  }
  /* Unused study sits below the line at its own date, each a gem with whatever only it explains. */
  table.outliers.forEach((e, i) => {
    const at = line.at(Math.max(first, e.from), -(560 + (i % 3) * 130), (i % 2) * 80 - 40);
    stars.set(e.item, { at, radius: 20, years: years(e.item), slot: 0 });
    e.skills.forEach(({ item }, k) => {
      const angle = k * GOLDEN,
        far = 62 + 20 * Math.sqrt(k);
      stars.set(item, { at: [at[0] + Math.cos(angle) * far, at[1] + Math.sin(angle) * far * 0.7, at[2]], radius: 7, years: 0, slot: 0 });
    });
  });
  /* What has no tie to the record stands well off the line, level with its own year; undated, with today. */
  table.unlinked.forEach((item, i) => {
    const away = line.at(date(item) ? Math.min(date(item), now) : now, -620);
    const r = 24 * Math.sqrt(i),
      a = i * GOLDEN;
    stars.set(item, { at: [away[0] + Math.cos(a) * r, away[1] + Math.sin(a) * r * 0.6, Math.sin(i) * 60], radius: 6, years: 0, slot: 0 });
  });
  /* A star grows with the number of roles its skill maps to; being named in the record adds a little. */
  for (const [skill, { roles, named }] of table.repeats) stars.get(skill)!.radius = Math.min(25, 4 + 3.4 * (roles.length + 0.5 * named));
  /* Separate crowded bodies sideways only: moving along the line would change their date. */
  const list = nodes.filter((n) => !orbits.has(n)).map((n) => ({ star: stars.get(n)!, fixed: [...table.entries, ...table.outliers].some((e) => e.item === n) }));
  for (let round = 0; round < 70; round++)
    for (let i = 0; i < list.length; i++)
      for (let j = 0; j < i; j++) {
        const p = list[i],
          q = list[j];
        const d = [0, 1, 2].map((k) => p.star.at[k] - q.star.at[k]);
        const length = Math.hypot(d[0], d[1]) || 0.001;
        const space = p.star.radius + q.star.radius + (p.fixed || q.fixed ? 46 : 30);
        if (length >= space) continue;
        const away = d[0] * ACROSS[0] + d[1] * ACROSS[1] >= 0 ? 1 : -1;
        const move = (space - length) * 0.35 * away;
        const share = p.fixed === q.fixed ? 0.5 : p.fixed ? 0 : 1;
        for (const k of [0, 1]) {
          p.star.at[k] += ACROSS[k] * move * share;
          q.star.at[k] -= ACROSS[k] * move * (1 - share);
        }
      }
  return { stars, orbits, line };
}
