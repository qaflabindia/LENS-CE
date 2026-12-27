/* A small WebGL renderer for the career sky: a baked galaxy, turning stars, the career bodies with
   their orbits and trails, the links between them and the time plane. No libraries. World units are
   pixels at the camera's focal depth. */

import { FOCAL, PRECISION, SHADERS } from './skyShaders';

export { FOCAL };
export type Vec = [number, number, number];
export type Rgb = [number, number, number];
export type Camera = { yaw: number; pitch: number; dist: number; target: Vec };
export const enum Shape { Planet, Sun, Star, Moon, Minor, Comet, Rock, Gem }
export type Body = { at: Vec; radius: number; color: Rgb; alpha: number; glow: number; seed: number; shape: Shape; light: Vec };
export type Ribbon = { a: Vec; b: Vec; color: Rgb; alpha: number; width: number; grow: number; dashed: boolean; pulse: boolean };
/* A path in the world; a fading one is brightest at its last point. */
export type Line = { points: Vec[]; color: Rgb; alpha: number; width: number; fade: boolean };
/* A see-through wall across the time line, centred on the chosen moment. */
export type Plane = { centre: Vec; across: Vec; half: Vec; alpha: number };
export const themes = {
  milkyway: 'Milky Way',
  orion: 'Orion Nebula',
  carina: 'Carina',
  andromeda: 'Andromeda',
};
export type Theme = keyof typeof themes;
export type Frame = {
  camera: Camera;
  theme: Theme;
  time: number;
  travel: number;
  warp: number;
  bodies: Body[];
  ribbons: Ribbon[];
  lines: Line[];
  plane: Plane | null;
};

export function project(p: Vec, camera: Camera, width: number, height: number) {
  const cy = Math.cos(camera.yaw),
    sy = Math.sin(camera.yaw),
    cp = Math.cos(camera.pitch),
    sp = Math.sin(camera.pitch);
  const x = p[0] - camera.target[0],
    y = p[1] - camera.target[1],
    z = p[2] - camera.target[2];
  const x1 = cy * x + sy * z,
    z1 = -sy * x + cy * z;
  const y2 = cp * y - sp * z1,
    z2 = sp * y + cp * z1;
  const w = camera.dist - z2;
  const scale = FOCAL / Math.max(w, 1);
  return { x: width / 2 + x1 * scale, y: height / 2 - y2 * scale, scale, depth: w };
}

/* Pole of the galactic band, its bright centre, colours and how much gas, dust and disc each sky has. */
const SKIES: Record<Theme, { pole: Vec; core: Vec; band: Rgb; heart: Rgb; gas: [Rgb, Rgb, Rgb]; amount: [number, number, number] }> = {
  milkyway: { pole: [-0.42, 0.88, 0.2], core: [0.45, 0.1, -1], band: [0.46, 0.46, 0.56], heart: [0.8, 0.55, 0.32], gas: [[0.45, 0.12, 0.28], [0.08, 0.2, 0.42], [0.1, 0.32, 0.36]], amount: [0, 0.85, 1.15] },
  orion: { pole: [-0.75, 0.6, 0.28], core: [-0.6, -0.3, -1], band: [0.2, 0.24, 0.38], heart: [0.3, 0.25, 0.3], gas: [[0.62, 0.16, 0.42], [0.12, 0.42, 0.55], [0.75, 0.42, 0.36]], amount: [0, 1.25, 0.7] },
  carina: { pole: [0.3, 0.92, 0.25], core: [-0.2, 0.1, -1], band: [0.3, 0.28, 0.34], heart: [0.7, 0.4, 0.2], gas: [[0.78, 0.34, 0.1], [0.09, 0.4, 0.45], [0.62, 0.18, 0.12]], amount: [0, 1.35, 0.85] },
  andromeda: { pole: [0.55, 0.8, -0.1], core: [1, -0.5, -0.4], band: [0.34, 0.36, 0.55], heart: [0.95, 0.72, 0.48], gas: [[0.16, 0.14, 0.42], [0.3, 0.12, 0.36], [0.1, 0.2, 0.4]], amount: [1, 0.45, 0.4] },
};

export function createSky(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) return null;
  const programs = Object.fromEntries(
    Object.entries(SHADERS).map(([name, [vertex, fragment]]) => {
      const program = gl.createProgram()!;
      for (const [type, source] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
      ] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, type === gl.FRAGMENT_SHADER ? PRECISION + source : source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost())
          console.error(name, gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      return [name, program];
    }),
  ) as Record<keyof typeof SHADERS, WebGLProgram>;

  let seed = 41;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const buffer = (data?: Float32Array) => {
    const b = gl.createBuffer()!;
    if (data) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    }
    return b;
  };
  const tints: Rgb[] = [
    [1, 1, 1],
    [0.66, 0.78, 1],
    [1, 0.9, 0.72],
    [1, 0.72, 0.55],
  ];
  /* Point stars on the celestial sphere, thicker along the galactic band. */
  const sphere = (pole: Vec) => {
    const STARS = 42000;
    const data = new Float32Array(STARS * 7);
    const length = Math.hypot(...pole);
    const n = pole.map((v) => v / length);
    seed = 41;
    for (let i = 0; i < STARS; i++) {
      const y = random() * 2 - 1,
        a = random() * Math.PI * 2,
        r = Math.sqrt(1 - y * y);
      let d = [r * Math.cos(a), y, r * Math.sin(a)];
      if (i % 5 < 3) {
        const off = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
        d = d.map((v, k) => v - n[k] * off * (0.72 + random() * 0.26));
        const l = Math.hypot(d[0], d[1], d[2]);
        d = d.map((v) => v / l);
      }
      const bright = i % 190 === 0;
      const k = bright ? 0.7 : 0.14 + random() ** 4 * 0.75;
      const size = bright ? 7 + random() ** 2 * 10 : 1 + random() ** 3 * 2;
      data.set([...d, ...tints[i % 11 < 6 ? 0 : i % 4].map((v) => v * k), size], i * 7);
    }
    return { data, count: STARS };
  };
  const BOX: Vec = [6000, 3800, 5200];
  const MOTES = 700;
  const motes = new Float32Array(MOTES * 7);
  for (let i = 0; i < MOTES; i++)
    motes.set([...BOX.map((s) => (random() - 0.5) * s), 0.5, 0.6, 0.8, 1 + random() ** 2 * 2], i * 7);
  const moteBuffer = buffer(motes),
    starBuffer = buffer();
  let starCount = 0;
  const quad = buffer(new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]));
  const bodyBuffer = buffer(),
    ribbonBuffer = buffer();
  const maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] as number;

  const SKY_W = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number),
    SKY_H = SKY_W / 2;
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SKY_W, SKY_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const atlas = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, atlas);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2048, 1024, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const surfaceBuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, surfaceBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, atlas, 0);
  gl.useProgram(programs.surfaces);
  const slotAt = gl.getUniformLocation(programs.surfaces, 'uSlot'),
    cornerAt = gl.getAttribLocation(programs.surfaces, 'aXY');
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(cornerAt);
  gl.vertexAttribPointer(cornerAt, 2, gl.FLOAT, false, 8, 0);
  for (let slot = 0; slot < 16; slot++) {
    gl.viewport((slot % 4) * 512, Math.floor(slot / 4) * 256, 512, 256);
    gl.uniform1f(slotAt, slot);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  gl.disableVertexAttribArray(cornerAt);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  let painted: Theme | undefined;

  function paint(theme: Theme) {
    painted = theme;
    const sky = SKIES[theme];
    const program = programs.bake;
    const u = (n: string) => gl!.getUniformLocation(program, n);
    gl!.useProgram(program);
    gl!.uniform3fv(u('uPole'), sky.pole);
    gl!.uniform3fv(u('uCore'), sky.core);
    gl!.uniform3fv(u('uBand'), sky.band);
    gl!.uniform3fv(u('uHeart'), sky.heart);
    sky.gas.forEach((c, i) => gl!.uniform3fv(u('uGas' + 'ABC'[i]), c));
    gl!.uniform1f(u('uDisc'), sky.amount[0]);
    gl!.uniform1f(u('uGas'), sky.amount[1]);
    gl!.uniform1f(u('uDust'), sky.amount[2]);
    gl!.uniform1f(u('uBang'), theme === 'milkyway' ? 1 : 0.3);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, framebuffer);
    gl!.viewport(0, 0, SKY_W, SKY_H);
    gl!.disable(gl!.BLEND);
    draw(program, quad, [['aXY', 2]], gl!.TRIANGLES, 6);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    const { data, count } = sphere(sky.pole);
    starCount = count;
    gl!.bindBuffer(gl!.ARRAY_BUFFER, starBuffer);
    gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.STATIC_DRAW);
  }

  let width = 1,
    height = 1,
    dpr = 1;

  function use(name: keyof typeof SHADERS, camera: Camera) {
    const program = programs[name];
    gl!.useProgram(program);
    const u = (n: string) => gl!.getUniformLocation(program, n);
    gl!.uniform3fv(u('uTarget'), camera.target);
    gl!.uniform1f(u('uYaw'), camera.yaw);
    gl!.uniform1f(u('uPitch'), camera.pitch);
    gl!.uniform1f(u('uDist'), camera.dist);
    gl!.uniform2f(u('uSize'), width, height);
    gl!.uniform1f(u('uDpr'), dpr);
    return { program, u };
  }
  function draw(program: WebGLProgram, data: WebGLBuffer, layout: [string, number][], mode: number, count: number) {
    gl!.bindBuffer(gl!.ARRAY_BUFFER, data);
    const stride = layout.reduce((s, [, n]) => s + n, 0) * 4;
    let offset = 0;
    const used = layout.map(([name, size]) => {
      const at = gl!.getAttribLocation(program, name);
      if (at >= 0) {
        gl!.enableVertexAttribArray(at);
        gl!.vertexAttribPointer(at, size, gl!.FLOAT, false, stride, offset);
      }
      offset += size * 4;
      return at;
    });
    gl!.drawArrays(mode, 0, count);
    used.forEach((at) => at >= 0 && gl!.disableVertexAttribArray(at));
  }

  function strip(out: number[], points: { x: number; y: number }[], color: Rgb, alpha: number, wide: number, dashed: boolean, fadeIn = false) {
    let run = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = (-(b.y - a.y) / length) * wide,
        ny = ((b.x - a.x) / length) * wide;
      const from = dashed ? run / 11 : -1,
        to = dashed ? (run + length) / 11 : -1;
      const k0 = fadeIn ? alpha * ((i - 1) / points.length) : alpha,
        k1 = fadeIn ? alpha * (i / points.length) : alpha;
      const corner = (p: { x: number; y: number }, side: number, v: number, k: number) =>
        out.push(p.x + nx * side, p.y + ny * side, ...color, k, side, v);
      corner(a, -1, from, k0);
      corner(a, 1, from, k0);
      corner(b, -1, to, k1);
      corner(b, -1, to, k1);
      corner(a, 1, from, k0);
      corner(b, 1, to, k1);
      run += length;
    }
  }

  function ribbons(frame: Frame) {
    const out: number[] = [];
    for (const line of frame.lines) {
      const points = line.points.map((p) => project(p, frame.camera, width, height));
      if (points.length < 2 || points.some((p) => p.depth < 60)) continue;
      strip(out, points, line.color, line.alpha, line.width, false, line.fade);
    }
    for (const r of frame.ribbons) {
      /* Straight from centre to centre, so a link always meets the two bodies it joins. */
      const along = (t: number) => [0, 1, 2].map((d) => r.a[d] + (r.b[d] - r.a[d]) * t * r.grow) as Vec;
      const points = Array.from({ length: 17 }, (_, i) => project(along(i / 16), frame.camera, width, height));
      if (points.some((p) => p.depth < 60)) continue;
      strip(out, points, r.color, r.alpha, r.width, r.dashed);
      if (r.pulse) {
        const head = (frame.time * 0.22 + Math.abs(r.a[0] + r.b[1]) * 0.0013) % 1;
        const tail = Array.from({ length: 6 }, (_, i) =>
          project(along(Math.max(0, head - (5 - i) * 0.018)), frame.camera, width, height),
        );
        strip(out, tail, [1, 1, 1], Math.min(0.8, r.alpha * 1.4), r.width * 1.5, false, true);
      }
    }
    return new Float32Array(out);
  }

  return {
    resize(w: number, h: number, ratio: number) {
      width = w;
      height = h;
      dpr = ratio;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    },
    render(frame: Frame) {
      const { camera, time } = frame;
      gl.disable(gl.DEPTH_TEST);
      if (painted !== frame.theme) paint(frame.theme);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.BLEND);
      const focal = Math.max(width, height) * 0.62;
      let shader = use('sky', camera);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(shader.u('uSky'), 0);
      gl.uniform1f(shader.u('uFocal'), focal);
      gl.uniform2f(shader.u('uDrift'), camera.target[0] / 40000, -camera.target[1] / 40000);
      draw(shader.program, quad, [['aXY', 2]], gl.TRIANGLES, 6);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      shader = use('stars', camera);
      gl.uniform1f(shader.u('uTime'), time);
      gl.uniform1f(shader.u('uFocal'), focal);
      draw(shader.program, starBuffer, [['aPos', 3], ['aCol', 4]], gl.POINTS, starCount);

      shader = use('field', camera);
      gl.uniform1f(shader.u('uTravel'), frame.travel);
      gl.uniform1f(shader.u('uWarp'), frame.warp);
      gl.uniform3fv(shader.u('uBox'), BOX);
      draw(shader.program, moteBuffer, [['aPos', 3], ['aCol', 4]], gl.POINTS, MOTES);

      const links = ribbons(frame);
      shader = use('ribbon', camera);
      gl.bindBuffer(gl.ARRAY_BUFFER, ribbonBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, links, gl.DYNAMIC_DRAW);
      draw(shader.program, ribbonBuffer, [['aXY', 2], ['aCol', 4], ['aUv', 2]], gl.TRIANGLES, links.length / 8);

      const bodies = (list: Body[]) => {
        if (!list.length) return;
        const data = new Float32Array(list.length * 14);
        list.forEach((b, i) => data.set([...b.at, ...b.color, b.alpha, b.radius, b.glow, b.seed, b.shape, ...b.light], i * 14));
        const s = use('body', camera);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, atlas);
        gl.uniform1i(s.u('uAtlas'), 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1f(s.u('uTime'), time);
        gl.uniform1f(s.u('uMax'), maxPoint);
        gl.bindBuffer(gl.ARRAY_BUFFER, bodyBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        draw(s.program, bodyBuffer, [['aPos', 3], ['aCol', 4], ['aMeta', 4], ['aLight', 3]], gl.POINTS, list.length);
      };
      const sorted = frame.bodies
        .map((b) => [b, project(b.at, camera, width, height).depth] as const)
        .sort((a, b) => b[1] - a[1]);
      const plane = frame.plane;
      if (!plane) return bodies(sorted.map(([b]) => b));
      /* The plane hides nothing: whatever stands behind it is drawn first and shows through. */
      const depth = project(plane.centre, camera, width, height).depth;
      bodies(sorted.filter(([, d]) => d > depth).map(([b]) => b));
      shader = use('plane', camera);
      gl.uniform3fv(shader.u('uCentre'), plane.centre);
      gl.uniform3fv(shader.u('uAcross'), plane.across);
      gl.uniform3fv(shader.u('uHalf'), plane.half);
      gl.uniform1f(shader.u('uAlpha'), plane.alpha);
      gl.uniform1f(shader.u('uTime'), time);
      draw(shader.program, quad, [['aXY', 2]], gl.TRIANGLES, 6);
      bodies(sorted.filter(([, d]) => d <= depth).map(([b]) => b));
    },
  };
}
export type Sky = NonNullable<ReturnType<typeof createSky>>;
