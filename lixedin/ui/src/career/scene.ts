/* One frame of the sky, built from the hierarchy table and the placed bodies. */
import { category, type Kind } from './connections';
import { ACROSS, orbitAt, type chart, type layout, type Vec3 } from './starLayout';
import { Shape, type Body, type Line, type Ribbon, type Rgb } from './skyEngine';
import type { Asteroid, Mass } from './asteroids';
import type { Item } from './source';

export type Chart = ReturnType<typeof chart>;
export type Placed = ReturnType<typeof layout>;
export type Moment = {
  clock: number;
  turning: number;
  sway: number;
  /* The year the time plane stands at; `all` once it has passed everything. */
  year: number;
  all: boolean;
  active?: Item;
  related: Set<Item>;
  focus: boolean;
  lit: (n: Item) => boolean;
  pulse: boolean;
};

const clamp = (t: number) => Math.max(0, Math.min(1, t));
const ease = (t: number) => 1 - (1 - clamp(t)) ** 3;
export const reached = (sky: Chart, m: { year: number; all: boolean }, n: Item) => m.all || m.year >= sky.reveal.get(n)!;

const SUNS: Rgb[] = [
  [1, 0.82, 0.48],
  [1, 0.6, 0.29],
  [0.74, 0.84, 1],
  [1, 0.44, 0.32],
];
const GEMS: Rgb[] = [
  [0.25, 0.92, 0.6],
  [0.42, 0.62, 1],
  [1, 0.36, 0.5],
  [0.78, 0.5, 1],
];
const STAR: Rgb = [0.55, 0.78, 1];

export function shapeOf(sky: Chart, n: Item): Shape {
  if (sky.outliers.has(n)) return Shape.Gem;
  const shapes: Record<Kind, Shape> = {
    POSITION: Shape.Planet,
    EDUCATION: Shape.Sun,
    CERTIFICATION: Shape.Moon,
    PROJECT: Shape.Minor,
    PUBLICATION: Shape.Comet,
    SKILL: Shape.Star,
  };
  return shapes[category(n)];
}

export function positions(sky: Chart, { stars, orbits }: Placed, m: Moment) {
  const places = new Map<Item, Vec3>();
  sky.nodes.forEach((n, i) => {
    if (orbits.has(n)) return;
    const star = stars.get(n)!;
    const home = n.kind === 'SKILL' ? sky.table.parent.get(n)?.item : undefined;
    const from = home ? stars.get(home)!.at : star.at;
    const t = home && !m.all ? ease((m.year - sky.reveal.get(n)!) / 0.8) : 1;
    const at = [0, 1, 2].map((d) => from[d] + (star.at[d] - from[d]) * t) as Vec3;
    if (n.kind === 'SKILL') at[1] += Math.sin(m.clock * 0.5 + i) * 2.5 * m.sway;
    places.set(n, at);
  });
  for (const [n, orbit] of orbits) places.set(n, orbitAt(orbit, places.get(orbit.parent)!, m.turning));
  return places;
}

export function build(sky: Chart, placed: Placed, m: Moment, places: Map<Item, Vec3>, rocks: Asteroid[]) {
  const { stars, orbits, line } = placed;
  const suns = sky.table.entries.filter((e) => e.item.kind !== 'POSITION').map((e) => places.get(e.item)!);
  const lightAt = (at: Vec3): Vec3 => {
    let best: Vec3 = [-700, 500, 600],
      near = Infinity;
    for (const s of suns) {
      const d: Vec3 = [s[0] - at[0], s[1] - at[1], s[2] - at[2]];
      const length = Math.hypot(...d);
      if (length > 1 && length < near) [best, near] = [d, length];
    }
    return best;
  };
  const bodies: Body[] = [];
  const lines: Line[] = [
    { points: [line.at(sky.first - 0.6), line.at(sky.now + 0.4)], color: [0.5, 0.66, 1], alpha: 0.22, width: 1.2, fade: false },
  ];
  for (let y = Math.ceil(sky.first); y <= sky.now; y++)
    lines.push({ points: [line.at(y, -9), line.at(y, 9)], color: [0.6, 0.74, 1], alpha: y % 5 ? 0.18 : 0.45, width: 1, fade: false });

  sky.nodes.forEach((n, i) => {
    const star = stars.get(n)!;
    const shape = shapeOf(sky, n);
    const here = reached(sky, m, n);
    if (!here && shape === Shape.Star) return;
    const t = m.all ? 1 : ease((m.year - sky.reveal.get(n)!) / 0.8);
    const at = places.get(n)!;
    const bright = m.lit(n);
    const alpha = (!here ? 0.12 : m.focus && !bright ? 0.34 : 1) * (sky.predicted.has(n) ? 0.66 : 1);
    const radius = star.radius * (n === m.active ? 1.2 : 1) * (shape === Shape.Star ? Math.max(0.2, t) : 0.65 + 0.35 * t);
    const textured = shape === Shape.Planet || shape === Shape.Moon || shape === Shape.Minor;
    bodies.push({
      at,
      radius,
      color: shape === Shape.Sun ? SUNS[star.slot] : shape === Shape.Gem ? GEMS[i % 4] : shape === Shape.Star ? STAR : [0.9, 0.55, 0.75],
      alpha,
      glow: !here ? 0.15 : bright ? 1.3 : shape === Shape.Star ? 0.85 : 1,
      /* Textured worlds carry their atlas slot in the whole part and their tilt in the fraction. */
      seed: textured ? star.slot + 0.01 + ((i * 0.618) % 1) * 0.98 : (i * 0.618) % 1,
      shape,
      light: lightAt(at),
    });
    if (shape === Shape.Comet && here) {
      const away = lightAt(at).map((v) => -v);
      const length = Math.hypot(...away) || 1;
      lines.push({
        points: [1, 0.66, 0.33, 0].map((f) => at.map((v, k) => v + (away[k] / length) * f * radius * 11) as Vec3),
        color: [1, 0.6, 0.78],
        alpha: alpha * 0.55,
        width: radius * 0.22,
        fade: true,
      });
    }
  });

  for (const [n, orbit] of orbits) {
    if (!reached(sky, m, n)) continue;
    const centre = places.get(orbit.parent)!;
    lines.push({
      points: Array.from({ length: 49 }, (_, i) => orbitAt({ ...orbit, phase: (i / 48) * Math.PI * 2, speed: 0 }, centre, 0)),
      color: [0.72, 0.76, 0.86],
      alpha: m.active === n || m.active === orbit.parent ? 0.6 : m.focus ? 0.05 : 0.16,
      width: 0.9,
      fade: false,
    });
  }
  for (const rock of rocks) {
    bodies.push({ at: rock.at, radius: rock.radius, color: [0.6, 0.5, 0.42], alpha: 1, glow: 0, seed: rock.seed, shape: Shape.Rock, light: lightAt(rock.at) });
    lines.push({ points: [...rock.trail, rock.at], color: [1, 0.66, 0.38], alpha: 0.35, width: rock.radius * 0.4, fade: true });
  }

  const styles = {
    timeline: { color: [0.66, 0.8, 1] as Rgb, alpha: 0.8, width: 2.6 },
    study: { color: [1, 0.76, 0.42] as Rgb, alpha: 0.6, width: 2 },
    belongs: { color: [0.72, 0.82, 0.95] as Rgb, alpha: 0.55, width: 1.8 },
    named: { color: [0.45, 0.85, 0.95] as Rgb, alpha: 0.46, width: 1.2 },
    related: { color: [0.5, 0.62, 0.9] as Rgb, alpha: 0.28, width: 1 },
    across: { color: [0.5, 0.62, 0.9] as Rgb, alpha: 0, width: 1 },
    ai: { color: [0.93, 0.66, 1] as Rgb, alpha: 0.4, width: 1 },
  };
  const ribbons: Ribbon[] = [];
  for (const { a, b, type } of sky.wires) {
    /* A line draws itself out from the earlier body once both ends exist. */
    const since = Math.max(sky.reveal.get(a)!, sky.reveal.get(b)!);
    const grow = m.all ? 1 : clamp((m.year - since) / 0.5);
    if (!grow) continue;
    const lit = m.active === a || m.active === b;
    if (type === 'across' && !lit) continue;
    const found = !m.active && m.focus && (m.lit(a) || m.lit(b));
    const style = styles[type];
    /* Lines between bodies carry the story and are heavier; a skill's line is a hair until pointed at. */
    const fine = a.kind === 'SKILL' || b.kind === 'SKILL';
    ribbons.push({
      a: places.get(a)!,
      b: places.get(b)!,
      color: style.color,
      alpha: lit ? (fine ? 0.55 : 0.95) : found ? 0.45 : m.focus ? 0.03 : fine ? style.alpha * 0.55 : style.alpha,
      width: fine ? (lit ? 0.9 : 0.45) : lit ? 3.4 : style.width,
      grow,
      dashed: type === 'ai' || sky.predicted.has(b),
      pulse: m.pulse && !fine && (lit || type === 'timeline'),
    });
  }
  const masses: Mass[] = sky.table.entries.map((e) => ({ at: places.get(e.item)!, radius: stars.get(e.item)!.radius }));
  const reach = { low: line.at(sky.first)[0], high: line.at(sky.now)[0] };
  return { bodies, ribbons, lines, masses, reach, across: ACROSS };
}

/* What was current in a given year: the role held, study under way and what had gathered. */
export function current(sky: Chart, year: number) {
  const { entries, outliers } = sky.table;
  const role = [...entries].reverse().find((e) => e.item.kind === 'POSITION' && e.from <= year);
  const held = role && year <= role.to + 0.1 ? role : undefined;
  const study = [...entries, ...outliers].filter((e) => e.item.kind !== 'POSITION' && e.from <= year && year <= e.to + 0.1);
  const open = [...(held ? [held] : []), ...study];
  const under = open.flatMap((e) => [...e.records, ...e.skills.map((s) => s.item)]).filter((i) => sky.reveal.get(i)! <= year);
  return new Set<Item>([...open.map((e) => e.item), ...under]);
}

/* How one body is tied to the others, said from its own side. */
export function bonds(sky: Chart, of?: Item) {
  if (!of) return [];
  return sky.wires
    .filter((w) => w.a === of || w.b === of)
    .map(({ a, b, type }) => {
      const other = a === of ? b : a;
      const relation =
        type === 'timeline'
          ? a === of
            ? 'Next role'
            : 'Previous role'
          : { study: 'Path of study', belongs: 'Held at the time', named: 'Named in the record', related: 'Same subject', across: 'Also used in', ai: 'AI suggestion' }[type];
      return { a, b, other, relation };
    });
}

export function grouped(ties: ReturnType<typeof bonds>) {
  const groups = new Map<string, ReturnType<typeof bonds>>();
  for (const t of ties) groups.set(t.relation, [...(groups.get(t.relation) || []), t]);
  return [...groups];
}
