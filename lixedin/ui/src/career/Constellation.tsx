import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Minus, Plus, RotateCcw, Search, Pause, Play, Table2 } from 'lucide-react';
import { describe, type Item } from './source';
import { kinds, category, title, date, type Kind } from './connections';
import { layout, tenure, ACROSS } from './starLayout';
import { createSky, project, themes, type Camera, type Sky, type Theme, type Vec } from './skyEngine';
import { createBelt } from './asteroids';
import { bonds, grouped, build, positions, reached, current, type Chart, type Moment } from './scene';
import HierarchyTable from './HierarchyTable';
import LookAhead from './LookAhead';
import { extend } from './forecast';
import './constellation.css';

type Props = {
  judge?: ReactNode;
  sky: Chart;
  group: Kind | 'All';
  item?: Item;
  choose: (i: Item) => void;
  hover?: Item;
  inspect: (i?: Item) => void;
};
const HOME = { yaw: 0, pitch: 0.1, zoom: 1, x: 0, y: 0, z: 0 };
const clamp = (t: number, low = 0, high = 1) => Math.max(low, Math.min(high, t));
const meanings: [string, string, string][] = [
  ['POSITION', 'Planet: role', 'hsl(28 60% 62%)'],
  ['EDUCATION', 'Sun: qualification', 'hsl(38 100% 70%)'],
  ['CERTIFICATION', 'Moon: certification', 'hsl(210 14% 76%)'],
  ['PROJECT', 'Small world: project', 'hsl(22 55% 60%)'],
  ['SKILL', 'Star: skill', 'hsl(202 100% 80%)'],
  ['PUBLICATION', 'Comet: publication', 'hsl(332 100% 78%)'],
  ['GEM', 'Gem: other study', 'hsl(150 70% 60%)'],
];
const THEME = 'lixedin.sky';
const savedTheme = (): Theme => {
  const saved = localStorage.getItem(THEME);
  return saved && saved in themes ? (saved as Theme) : 'milkyway';
};

export function formatTime(t: number) {
  const month = Math.round((t - Math.floor(t)) * 12);
  return (
    (month ? 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[month % 12] + ' ' : '') + Math.floor(t)
  );
}

export default function Constellation(props: Props) {
  const { group, item, choose, hover, inspect } = props;
  const [ahead, look] = useState(0);
  const sky = useMemo(() => (ahead ? extend(props.sky, ahead) : props.sky), [props.sky, ahead]);
  const [query, search] = useState('');
  const [playing, play] = useState(false);
  const [motion, animate] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [unsupported, fail] = useState(false);
  const [theme, paint] = useState(savedTheme);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const lift = useRef<HTMLInputElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const labels = useRef(new Map<string, HTMLSpanElement>());
  const placed = useMemo(() => layout(sky), [sky]);
  const active = hover || item;
  const ties = useMemo(() => bonds(sky, active), [sky, active]);
  /* Words on the lines themselves only between bodies; a role's many skills are listed in the card. */
  const tagged = ties.filter((t) => t.other.kind !== 'SKILL').slice(0, 9);
  const tags = useRef(new Map<number, HTMLSpanElement>());
  const tagWires = useRef(tagged);
  tagWires.current = tagged;
  const { stars, orbits, line } = placed;
  const [tabled, table] = useState(false);
  const start = sky.first - 0.6,
    end = sky.now + 0.2;
  const ticks = useRef(new Map<number, HTMLSpanElement>());
  const today = useRef<HTMLSpanElement>(null);
  const years = useMemo(() => {
    const step = Math.max(1, Math.ceil((sky.now - sky.first) / 9));
    const list: number[] = [];
    for (let y = Math.ceil(sky.first); y <= sky.now; y += step) list.push(y);
    return list;
  }, [sky]);
  /* The time plane follows the pointer only while it is over the sky and not dragging. */
  const byPointer = useRef(false);
  const view = useRef({ ...HOME, follow: 0, focus: 0 });
  /* Where playback was paused or ended; the plane and camera stay there until the reader moves on. */
  const held = useRef<number>();
  const wasPlaying = useRef(false);
  const eye = useRef<Camera>();
  const pointer = useRef<{ x: number; y: number; inside: boolean; drag?: { x: number; y: number; moved: boolean; button: number } }>({
    x: 0,
    y: 0,
    inside: false,
  });
  const cursor = useRef(end);
  /* Predictions have no record to open. */
  const select = (n: Item) => {
    if (!sky.predicted.has(n)) choose(n);
  };
  const matches = (n: Item) =>
    query ? describe(n).toLowerCase().includes(query.toLowerCase()) : group === category(n);
  const results = query ? sky.nodes.filter(matches) : [];
  const live = useRef({ ...props, query, playing, motion, theme, matches });
  live.current = { ...props, query, playing, motion, theme, matches };

  useEffect(() => {
    /* A new selection recentres, but keeps the angle the reader turned to. */
    Object.assign(view.current, { zoom: 1, x: 0, y: 0, z: 0 });
    search('');
  }, [group, item]);

  useLayoutEffect(() => {
    const box = frame.current!;
    const win = box.ownerDocument.defaultView!;
    const scene: Sky | null = createSky(canvas.current!);
    if (!scene) {
      fail(true);
      return;
    }
    let width = 1000,
      height = 600,
      id = 0,
      last = win.performance.now(),
      clock = 0,
      travel = 0,
      warp = 0,
      planeAlpha = 0,
      turning = 0;
    const belt = createBelt(18);
    const observer = new win.ResizeObserver(([entry]) => {
      if (!entry.contentRect.width || !entry.contentRect.height) return;
      ({ width, height } = entry.contentRect);
      scene.resize(width, height, Math.min(win.devicePixelRatio || 1, 1.75));
    });
    observer.observe(box);
    width = box.clientWidth || width;
    height = box.clientHeight || height;
    scene.resize(width, height, Math.min(win.devicePixelRatio || 1, 1.75));

    /* Everything that does not move, so the camera can frame it. */
    const still = Array.from(stars.values(), (s) => s.at);
    /* The margin leaves room for the year marks above the line and names below the bodies. */
    const low = [0, 1].map((k) => Math.min(...still.map((p) => p[k])) - [90, 130][k]);
    const high = [0, 1].map((k) => Math.max(...still.map((p) => p[k])) + [90, 200][k]);
    const middle: Vec = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, 0];

    /* The year whose plane passes under the pointer. */
    function yearAt(px: number, py: number, camera: Camera) {
      const a = project(line.at(start), camera, width, height),
        b = project(line.at(end), camera, width, height);
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const along = ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1);
      const u = (from: number) => (line.at(from)[0] - line.at(sky.first)[0]) / (line.at(sky.now)[0] - line.at(sky.first)[0]);
      /* Seen end on, the line is too short to read a year from. */
      if (Math.hypot(dx, dy) < 160) return cursor.current;
      return line.year(u(start) + along * (u(end) - u(start)));
    }

    function tick(now: number) {
      id = win.requestAnimationFrame(tick);
      const elapsed = (now - last) / 1000;
      const dt = Math.min(0.05, elapsed);
      last = now;
      const state = live.current;
      if (state.motion) clock += dt;
      /* Orbits hold still while one body is being pointed at, so it can be clicked. */
      if (state.motion && !state.hover) turning += dt;
      const v = view.current,
        p = pointer.current;

      if (wasPlaying.current && !state.playing) held.current = cursor.current;
      wasPlaying.current = state.playing;
      if (state.playing) {
        held.current = undefined;
        cursor.current = Math.min(end, Math.max(start, cursor.current) + (Math.min(0.25, elapsed) * (end - start)) / 40);
        if (cursor.current >= end) play(false);
      } else {
        let wanted = held.current ?? end,
          rate = 6;
        if (byPointer.current && eye.current && p.inside && !p.drag) {
          wanted = yearAt(p.x, p.y, eye.current) + 0.4;
          /* What is pointed at must not vanish behind the plane. */
          if (state.hover) wanted = Math.max(wanted, sky.reveal.get(state.hover)!);
          rate = 14;
        }
        wanted = clamp(wanted, start, end);
        cursor.current += (wanted - cursor.current) * Math.min(1, dt * rate);
        if (Math.abs(wanted - cursor.current) < 0.03) cursor.current = wanted;
      }
      const year = cursor.current;
      const all = year >= end - 0.05;

      const stopped = held.current !== undefined;
      /* Stopped, the camera stays exactly where playback left it. */
      if (!stopped) v.follow += ((state.playing ? 1 : 0) - v.follow) * Math.min(1, dt * 1.6);
      if (state.playing) v.focus += (year - v.focus) * Math.min(1, dt * 3);
      warp += ((state.playing && state.motion ? 1 : 0) - warp) * Math.min(1, dt * 2);
      travel += warp * dt * 260;

      /* Fit the whole line; while playing, fly in and travel with the plane. */
      const fit = Math.min(width / (high[0] - low[0]), height / (high[1] - low[1]));
      const home = 1400 / Math.max(0.12, fit);
      const close = Math.min(home, 1900);
      const dist = (home + (close - home) * v.follow) / v.zoom;
      const chased = line.at(clamp(v.focus || end, start, end));
      const sway = state.motion ? 1 : 0;
      const wanted: Camera = {
        yaw: v.yaw + Math.sin(clock * 0.09) * 0.02 * sway,
        pitch: v.pitch + Math.sin(clock * 0.07) * 0.012 * sway,
        dist,
        target: [
          middle[0] + (chased[0] - middle[0]) * v.follow + v.x,
          middle[1] + (chased[1] - middle[1]) * v.follow + v.y,
          v.z,
        ],
      };
      const from = eye.current || wanted;
      const k = eye.current ? Math.min(1, dt * 6) : 1;
      const camera: Camera = {
        yaw: from.yaw + (wanted.yaw - from.yaw) * k,
        pitch: from.pitch + (wanted.pitch - from.pitch) * k,
        dist: from.dist + (wanted.dist - from.dist) * k,
        target: [0, 1, 2].map((i) => from.target[i] + (wanted.target[i] - from.target[i]) * k) as Vec,
      };
      eye.current = camera;

      const active = state.hover || state.item;
      const related = new Set(active ? sky.neighbours.get(active)?.map((l) => l.other) : []);
      const moment: Moment = {
        clock,
        turning,
        sway: state.motion ? 1 : 0,
        year,
        all,
        active,
        related,
        focus: !!active || !!state.query || state.group !== 'All',
        lit: (n) => n === active || related.has(n) || state.matches(n),
        pulse: state.motion,
      };
      /* Wherever the plane stands, what was current then lights up. */
      if (!all && !active && !moment.focus && (state.playing || byPointer.current)) {
        const then = current(sky, year);
        if (then.size) {
          moment.focus = true;
          moment.lit = (n) => then.has(n);
        }
      }
      const places = positions(sky, placed, moment);
      const frame3d = build(sky, placed, moment, places, belt.rocks);
      if (state.motion && dt > 0) belt.step(dt, frame3d.masses, frame3d.reach);

      planeAlpha += ((all ? 0 : 1) - planeAlpha) * Math.min(1, dt * 8);
      const half: Vec = [0, 540, 320];
      scene!.render({
        camera,
        theme: state.theme,
        time: clock,
        travel,
        warp,
        bodies: frame3d.bodies,
        ribbons: frame3d.ribbons,
        lines: frame3d.lines,
        plane: planeAlpha > 0.02 ? { centre: line.at(year), across: ACROSS, half, alpha: planeAlpha } : null,
      });

      place(state, camera, places, moment, half);
      if (slider.current) slider.current.value = String(Math.round(slid()));
      if (lift.current) lift.current.value = String(Math.round(raised()));
    }

    function place(
      state: typeof live.current,
      camera: Camera,
      places: Map<Item, Vec>,
      moment: Moment,
      half: Vec,
    ) {
      const { year, all, related } = moment;
      const at = new Map<Item, { x: number; y: number; r: number; depth: number }>();
      for (const n of sky.nodes) {
        const s = project(places.get(n)!, camera, width, height);
        const here = reached(sky, moment, n);
        const visible = s.depth > 80 && s.x > -20 && s.x < width + 20 && s.y > -20 && s.y < height + 20;
        const r = stars.get(n)!.radius * s.scale;
        const button = buttons.current.get(n.id);
        if (button) {
          const size = Math.max(18, r * 2.2);
          button.style.visibility = visible && (here || n.kind !== 'SKILL') ? '' : 'hidden';
          button.style.transform = `translate(${s.x - size / 2}px, ${s.y - size / 2}px)`;
          button.style.width = button.style.height = size + 'px';
          button.style.zIndex = String(Math.round(9000 - s.depth));
        }
        if (visible && here) at.set(n, { x: s.x, y: s.y, r, depth: s.depth });
      }

      const score = (n: Item) =>
        n === state.hover
          ? 100
          : n === state.item
            ? 90
            : state.matches(n)
              ? 50
              : related.has(n)
                ? 30
                : n.kind === 'POSITION'
                  ? 25
                  : sky.outliers.has(n)
                    ? 20
                    : n.kind !== 'SKILL'
                      ? 6 + (sky.predicted.has(n) ? 0 : 1)
                      : state.playing && year - sky.reveal.get(n)! < 1.2
                        ? 12
                        : 1 + stars.get(n)!.radius / 10;
      const taken: { x: number; y: number; w: number }[] = [];
      let count = 0;
      const limit = Math.max(10, (width * height) / 20000);
      const order = Array.from(at.keys()).sort((a, b) => score(b) - score(a) || at.get(a)!.depth - at.get(b)!.depth);
      const named = new Set<string>();
      for (const n of order) {
        const span = labels.current.get(n.id);
        if (!span || count >= limit) continue;
        const p = at.get(n)!;
        const w = span.textContent!.length * 7 + 14;
        const x = clamp(p.x, w / 2 + 4, width - w / 2 - 4),
          y = p.y + p.r + 13;
        if (y > height - 8 || taken.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 && Math.abs(b.y - y) < 17)) continue;
        taken.push({ x, y, w });
        span.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
        span.style.opacity = '1';
        named.add(n.id);
        count++;
      }
      for (const [key, span] of labels.current) if (!named.has(key)) span.style.opacity = '0';

      for (const [y, span] of ticks.current) {
        const s = project(line.at(y, -34), camera, width, height);
        span.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px) translate(-50%, -50%)`;
        span.style.opacity = s.depth > 80 ? '1' : '0';
      }
      if (today.current) {
        const s = project(line.at(sky.today, 40), camera, width, height);
        today.current.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px) translate(-50%, -50%)`;
      }

      const label = all ? 'All years' : formatTime(Math.max(sky.first, year));
      for (const [i, span] of tags.current) {
        const tie = tagWires.current[i];
        const a = tie && at.get(tie.a),
          b = tie && at.get(tie.b);
        span.style.opacity = a && b ? '1' : '0';
        if (a && b) span.style.transform = `translate(${Math.round((a.x + b.x) / 2)}px, ${Math.round((a.y + b.y) / 2)}px) translate(-50%, -50%)`;
      }
      if (track.current) {
        track.current.style.setProperty('--progress', String(clamp((year - start) / (end - start))));
        track.current.lastElementChild!.textContent = label;
      }
      if (tooltip.current && state.hover) {
        const s = project(places.get(state.hover)!, camera, width, height);
        const above = s.y > height / 2;
        tooltip.current.style.transform = `translate(${Math.round(clamp(s.x, 126, width - 126))}px, ${Math.round(s.y + (above ? -26 : 26))}px) translate(-50%, ${above ? '-100%' : '0'})`;
      }
    }

    const wheel = (e: WheelEvent) => {
      const v = view.current;
      /* Scrolling slides the sky; pinch or Ctrl zooms. Outside full screen, up and down scrolls the page. */
      if (!e.ctrlKey && !e.metaKey) {
        const whole = !!box.closest('.map-frame.expanded, .map-frame:fullscreen');
        if ((e.target as Element).closest('.hierarchy') || (!whole && Math.abs(e.deltaX) <= Math.abs(e.deltaY))) return;
        e.preventDefault();
        const unit = eye.current!.dist / 1400;
        pan(e.deltaX * unit, whole ? -e.deltaY * unit : 0);
        return;
      }
      const zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.01), 0.7, 6);
      if (zoom === v.zoom) return;
      e.preventDefault();
      const rect = box.getBoundingClientRect();
      const camera = eye.current!;
      const shift = (1 - v.zoom / zoom) * (camera.dist / 1400);
      pan((e.clientX - rect.left - width / 2) * shift, -(e.clientY - rect.top - height / 2) * shift);
      if (zoom <= 1) v.x = v.y = v.z = 0;
      v.zoom = zoom;
    };
    box.addEventListener('wheel', wheel, { passive: false });
    id = win.requestAnimationFrame(tick);
    return () => {
      win.cancelAnimationFrame(id);
      observer.disconnect();
      box.removeEventListener('wheel', wheel);
    };
  }, [sky, placed, stars, line, start, end]);

  /* Moves the view by screen distances, whichever way the sky is turned. */
  function pan(right: number, up: number) {
    const v = view.current;
    const { yaw, pitch } = eye.current!;
    v.x += Math.cos(yaw) * right + Math.sin(pitch) * Math.sin(yaw) * up;
    v.y += Math.cos(pitch) * up;
    v.z += Math.sin(yaw) * right - Math.sin(pitch) * Math.cos(yaw) * up;
  }
  /* How far the view has been slid along the screen's left-to-right direction. */
  const slid = () => {
    const yaw = eye.current?.yaw ?? 0;
    return view.current.x * Math.cos(yaw) + view.current.z * Math.sin(yaw);
  };
  /* The same, along the screen's bottom-to-top direction. */
  const raised = () => {
    const { yaw = 0, pitch = 0 } = eye.current ?? {};
    const v = view.current;
    return Math.sin(pitch) * (v.x * Math.sin(yaw) - v.z * Math.cos(yaw)) + Math.cos(pitch) * v.y;
  };
  function toggle() {
    if (!playing && cursor.current >= end - 0.1) cursor.current = start;
    Object.assign(view.current, { zoom: 1, x: 0, y: 0, z: 0 });
    play(!playing);
  }
  function zoomBy(factor: number) {
    view.current.zoom = clamp(view.current.zoom * factor, 0.7, 6);
  }
  function reset() {
    Object.assign(view.current, HOME);
    cursor.current = end;
    held.current = undefined;
    wasPlaying.current = false;
    view.current.follow = 0;
    play(false);
    search('');
  }
  const note = (n: Item) => {
    const when = date(n) ? formatTime(date(n)) : 'Undated';
    if (sky.predicted.has(n))
      return n.fields.url ? 'Recommended course · click to open qli.org.in' : 'Predicted, not part of your record';
    const home = sky.table.parent.get(n);
    if (n.kind === 'SKILL') {
      const roles = sky.table.repeats.get(n)?.roles.length;
      if (!home) return sky.table.repeats.get(n)?.reason ?? '';
      const reason = sky.table.repeats.get(n)?.reason;
      return roles ? [`Used in ${roles} ${roles === 1 ? 'role' : 'roles'}`, reason].filter(Boolean).join(' · ') : '';
    }
    return home ? when + ' · Under ' + title(home.item) : when;
  };

  return (
    <div className="atlas">
      <div className="stage">
      <div
        ref={frame}
        className="firmament"
        data-pointing={!playing}
        onPointerEnter={() => (pointer.current.inside = true)}
        onPointerLeave={() => (pointer.current.inside = false)}
        onPointerDown={(e) => {
          if ((e.target as Element).closest('button, input, .hierarchy')) return;
          const r = e.currentTarget.getBoundingClientRect();
          pointer.current = {
            x: e.clientX - r.left,
            y: e.clientY - r.top,
            inside: true,
            drag: e.pointerType === 'touch' ? undefined : { x: e.clientX, y: e.clientY, moved: false, button: e.shiftKey ? 2 : e.button },
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const p = pointer.current;
          const r = e.currentTarget.getBoundingClientRect();
          p.x = e.clientX - r.left;
          p.y = e.clientY - r.top;
          p.inside = true;
          /* Turning the sky must not also carry the time plane. */
          byPointer.current = !p.drag && !(e.target as Element).closest('.hierarchy');
          if (!p.drag) return;
          const dx = e.clientX - p.drag.x,
            dy = e.clientY - p.drag.y;
          p.drag.x = e.clientX;
          p.drag.y = e.clientY;
          const v = view.current;
          /* A drag slides the sky; right-drag or Shift-drag turns it. */
          if (p.drag.button !== 2) {
            const unit = eye.current!.dist / 1400;
            pan(-dx * unit, dy * unit);
          } else {
            /* Upside down, a sideways drag must still move the near side with the hand. */
            v.yaw += dx * 0.005 * (Math.cos(v.pitch) < 0 ? -1 : 1);
            v.pitch += dy * 0.005;
          }
        }}
        onLostPointerCapture={() => (pointer.current.drag = undefined)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvas} aria-hidden="true" />
        <input
          ref={lift}
          className="sky-lift"
          type="range"
          aria-label="Scroll the sky up and down"
          min={-1600}
          max={1600}
          defaultValue={0}
          onChange={(e) => pan(0, +e.target.value - raised())}
        />
        {unsupported && (
          <p className="sky-fallback" role="alert">
            This browser cannot draw the 3D sky. Use search or the category tabs to open a record.
          </p>
        )}
        {sky.nodes.map((n) => (
          <button
            key={n.id}
            ref={(el) => (el ? buttons.current.set(n.id, el) : buttons.current.delete(n.id))}
            className="nova"
            aria-label={kinds[category(n)].label + ' · ' + describe(n)}
            aria-pressed={item === n}
            onMouseEnter={() => inspect(n)}
            onMouseLeave={() => inspect()}
            onFocus={() => inspect(n)}
            onBlur={() => inspect()}
            onClick={() => {
              if (!sky.predicted.has(n)) choose(n);
              else if (n.fields.url) window.open(n.fields.url, '_blank', 'noopener,noreferrer');
            }}
          />
        ))}
        {sky.nodes.map((n) => {
          const name = (n.kind === 'POSITION' && n.fields.company) || title(n);
          return (
            <span
              key={n.id}
              ref={(el) => (el ? labels.current.set(n.id, el) : labels.current.delete(n.id))}
              className="sky-label"
              data-kind={category(n)}
              data-predicted={sky.predicted.has(n)}
            >
              {name.length > 28 ? name.slice(0, 26) + '…' : name}
            </span>
          );
        })}
        {tagged.map((t, i) => (
          <span key={t.other.id + t.relation} ref={(el) => (el ? tags.current.set(i, el) : tags.current.delete(i))} className="edge-tag">
            {t.relation}
          </span>
        ))}
        {years.map((y) => (
          <span key={y} ref={(el) => (el ? ticks.current.set(y, el) : ticks.current.delete(y))} className="year-tick">
            {y}
          </span>
        ))}
        {!!ahead && (
          <span ref={today} className="year-tick">
            Today
          </span>
        )}
        {tabled && (
          <HierarchyTable
            sky={sky}
            judge={props.judge}
            choose={(n) => {
              table(false);
              select(n);
            }}
          />
        )}
        {hover && (
          <div ref={tooltip} className="sky-tooltip">
            <span style={{ color: kinds[category(hover)].color }}>{kinds[category(hover)].label}</span>
            {describe(hover)}
            <small>{note(hover)}</small>
            {grouped(ties).map(([relation, list]) => (
              <small key={relation}>
                <b>{relation}:</b> {list.slice(0, 4).map((t) => title(t.other)).join(', ')}
                {list.length > 4 && ` +${list.length - 4}`}
              </small>
            ))}
          </div>
        )}
        {playing && (
          <div ref={track} className="flight-track" role="status" aria-label="Playback progress">
            <i />
            <span />
          </div>
        )}
      </div>
      <div className="atlas-base">
        <input
          ref={slider}
          className="sky-scroll"
          type="range"
          aria-label="Scroll the sky left and right"
          min={-2400}
          max={2400}
          defaultValue={0}
          onChange={(e) => pan(+e.target.value - slid(), 0)}
        />
        <LookAhead
          sky={props.sky}
          ahead={ahead}
          look={(years) => {
            cursor.current = years ? props.sky.now + years + 0.2 : props.sky.now + 0.2;
            look(years);
          }}
        />
        <div className="atlas-play">
          {!!sky.table.entries.length && (
            <button onClick={toggle} aria-label={playing ? 'Pause timeline' : 'Play timeline'}>
              {playing ? <Pause size={17} /> : <Play size={17} />}
              {playing ? 'Pause' : 'Play career'}
            </button>
          )}
          <div className="star-search">
            <Search size={16} />
            <input
              aria-label="Find a milestone"
              placeholder="Find a star"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') search('');
                if (e.key === 'Enter' && results.length) {
                  select(results[0]);
                  search('');
                }
              }}
            />
            {query && (
              <div className="star-results">
                {results.length
                  ? results.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          select(n);
                          search('');
                        }}
                      >
                        {describe(n)}
                      </button>
                    ))
                  : 'No matches'}
              </div>
            )}
          </div>
        </div>
        <div className="map-key">
          {meanings
            .filter(([key]) => (key === 'GEM' ? sky.outliers.size : sky.nodes.some((n) => category(n) === key)))
            .map(([key, text, color]) => (
              <span key={key} data-body={key} style={{ color }}>
                <b>{text}</b>
              </span>
            ))}
          <span data-line="role">Role time line</span>
          <span data-line="study">Study</span>
          <span data-line="text">Named in the record</span>
          <span data-line="related">Same subject</span>
          <span data-line="ai">AI suggestion</span>
          <span>Distance along the line = time · size = tenure · drag to move, shift-drag to rotate</span>
        </div>
        <div className="atlas-tools">
          <button aria-pressed={tabled} onClick={() => table(!tabled)}>
            <Table2 /> Table
          </button>
          <select
            aria-label="Sky theme"
            value={theme}
            onChange={(e) => {
              localStorage.setItem(THEME, e.target.value);
              paint(e.target.value as Theme);
            }}
          >
            {Object.entries(themes).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
          <button aria-label={motion ? 'Pause motion' : 'Play motion'} onClick={() => animate(!motion)}>
            {motion ? 'Still' : 'Animate'}
          </button>
          <button aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)}>
            <Minus />
          </button>
          <button aria-label="Zoom in" onClick={() => zoomBy(1.4)}>
            <Plus />
          </button>
          <button aria-label="Reset view" onClick={reset}>
            <RotateCcw />
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}

/* Camera distance at which one world unit covers `fit` screen pixels. */
const FOCAL_FIT = (fit: number) => 1400 / Math.max(0.12, fit);
