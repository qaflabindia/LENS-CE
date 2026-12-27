/* GLSL for the career sky renderer in skyEngine.ts. */

import { BODY, SURFACES } from './worldShaders';
import { CLOUD, NOISE } from './noiseShaders';

export const FOCAL = 1400;

const VIEW = `
  uniform vec3 uTarget; uniform float uYaw, uPitch, uDist; uniform vec2 uSize;
  vec4 project(vec3 p) {
    p -= uTarget;
    float cy = cos(uYaw), sy = sin(uYaw), cp = cos(uPitch), sp = sin(uPitch);
    p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
    p = vec3(p.x, cp * p.y - sp * p.z, sp * p.y + cp * p.z);
    float w = uDist - p.z;
    return vec4(p.x * ${FOCAL}.0 * 2.0 / uSize.x, p.y * ${FOCAL}.0 * 2.0 / uSize.y, 0.0, w);
  }`;
const TURN = `
  uniform float uYaw, uPitch;
  vec3 toView(vec3 p) {
    float cy = cos(uYaw), sy = sin(uYaw), cp = cos(uPitch), sp = sin(uPitch);
    p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
    return vec3(p.x, cp * p.y - sp * p.z, sp * p.y + cp * p.z);
  }
  vec3 toWorld(vec3 p) {
    float cy = cos(uYaw), sy = sin(uYaw), cp = cos(uPitch), sp = sin(uPitch);
    p = vec3(p.x, cp * p.y + sp * p.z, -sp * p.y + cp * p.z);
    return vec3(cy * p.x - sy * p.z, p.y, sy * p.x + cy * p.z);
  }`;
const SCREEN = `attribute vec2 aXY; varying vec2 vUv; void main() { vUv = aXY * 0.5 + 0.5; gl_Position = vec4(aXY, 0.0, 1.0); }`;

export const SHADERS = {
  /* Painted once per theme into an equirectangular texture. */
  bake: [
    SCREEN,
    `varying vec2 vUv; uniform vec3 uPole, uCore, uBand, uHeart, uGasA, uGasB, uGasC; uniform float uDisc, uGas, uDust, uBang; ${CLOUD}
    float patch(vec3 d, vec3 at, float size) { return exp(-pow(length(d - normalize(at)) / size, 2.0)); }
    /* The direction d as seen on a flat card facing "at". */
    vec2 card(vec3 d, vec3 at) {
      vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), at)), rise = cross(at, side);
      return dot(d, at) > 0.3 ? vec2(dot(d, side), dot(d, rise)) : vec2(9.0);
    }
    vec3 galaxy(vec3 d, vec3 at, float size, float turn, float grain) {
      vec2 q = card(d, normalize(at)) / size;
      float c = cos(turn), s = sin(turn);
      vec2 e = vec2(c * q.x + s * q.y, (c * q.y - s * q.x) * 2.4);
      float r = length(e);
      if (r > 3.0) return vec3(0.0);
      float arm = pow(0.5 + 0.5 * sin(atan(e.y, e.x) * 2.0 - log(r + 0.05) * 7.0 + grain * 2.0), 2.0);
      return vec3(1.0, 0.86, 0.66) * exp(-r * 6.0) * 1.4 + vec3(0.45, 0.58, 1.0) * exp(-r * 1.9) * arm * (0.25 + grain) * 0.9;
    }
    vec3 sun(vec3 d, vec3 at, vec3 tint, float size) {
      vec2 q = card(d, normalize(at)) / size;
      float r = length(q);
      float spikes = exp(-abs(q.x) * 9.0 - abs(q.y) * 0.7) + exp(-abs(q.y) * 9.0 - abs(q.x) * 0.7);
      return vec3(1.0) * exp(-r * r * 5.0) + tint * (exp(-r * 1.3) * 0.7 + spikes * 0.55);
    }
    void main() {
      float lon = (vUv.x - 0.5) * 6.2831853, lat = (vUv.y - 0.5) * 3.1415927;
      vec3 d = vec3(sin(lon) * cos(lat), sin(lat), -cos(lon) * cos(lat));
      vec3 n = normalize(uPole), core = normalize(uCore - n * dot(uCore, n));
      float high = dot(d, n), towards = max(0.0, dot(d, core));
      vec3 wisp = vec3(cloud(d * 3.0 + 7.0), cloud(d * 3.0 + 19.0), cloud(d * 3.0 + 31.0)) - 0.5;
      float clumps = cloud(d * 7.0 + wisp * 3.0);
      float band = exp(-pow((high + wisp.x * 0.12) / (0.13 + 0.11 * pow(towards, 6.0)), 2.0));
      float glow = band * (0.25 + 1.5 * pow(clumps, 3.0)) * (0.35 + pow(towards, 3.0));
      float lane = exp(-pow((high + wisp.y * 0.22) / 0.055, 2.0)) * smoothstep(0.36, 0.66, cloud(d * 11.0 + wisp * 5.0));
      float grain = pow(noise3(d * 420.0), 9.0) * 3.0 + pow(noise3(d * 230.0), 12.0) * 4.0;
      vec3 c = vec3(0.012, 0.016, 0.04) + uBand * glow + uHeart * pow(towards, 14.0) * band * (0.5 + clumps);
      c += uBand * grain * (0.05 + band * 0.8);
      /* The disc of a neighbouring spiral galaxy, seen at a steep angle. */
      vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(vec3(-0.32, 0.2, -1.0))));
      vec3 rise = cross(normalize(vec3(-0.32, 0.2, -1.0)), side), away = d - normalize(vec3(-0.32, 0.2, -1.0));
      vec2 e = vec2(dot(away, side) * 0.92 + dot(away, rise) * 0.4, (dot(away, rise) * 0.92 - dot(away, side) * 0.4) * 3.1);
      float r = length(e), arm = 0.55 + 0.45 * sin(atan(e.y, e.x) * 2.0 - log(r + 0.03) * 9.0 + clumps * 3.0);
      float disc = uDisc * step(0.3, dot(d, normalize(vec3(-0.32, 0.2, -1.0))));
      c += disc * (uHeart * exp(-r * 22.0) * 1.3 + uBand * exp(-r * 5.0) * (0.35 + arm * clumps * 1.8));
      float a = patch(d, vec3(-0.55, 0.3, -0.8), 0.34), b = patch(d, vec3(0.62, -0.28, -0.74), 0.4), k = patch(d, vec3(0.3, 0.45, -0.84), 0.25);
      float gasA = pow(cloud(d * 4.5 + wisp * 4.0), 2.6) * 3.2, gasB = pow(cloud(d * 6.0 - wisp * 4.0 + 3.0), 2.6) * 3.2;
      float filament = pow(1.0 - abs(cloud(d * 9.0 + wisp * 6.0) * 2.0 - 1.0), 7.0);
      c += uGas * (uGasA * a * (gasA + filament * 0.5) + uGasB * b * (gasB + filament * 0.4) + uGasC * k * (gasA * gasB * 0.8 + filament * 0.25));
      float dark = lane * band * uDust + uGas * 0.55 * smoothstep(0.5, 0.72, cloud(d * 8.0 + wisp * 4.0 + 40.0)) * max(a, b);
      c *= 1.0 - min(0.82, dark);
      /* Brown dust in front of the band: it reddens and hides what is behind it. */
      float soot = smoothstep(0.44, 0.7, cloud(d * 5.5 + wisp * 6.0 + 55.0)) * exp(-pow((high + wisp.z * 0.3) / 0.3, 2.0));
      c = mix(c, vec3(0.085, 0.045, 0.03) * (0.4 + clumps), soot * 0.8 * uDust);
      c += vec3(0.6, 0.42, 0.3) * band * pow(cloud(d * 24.0 + wisp * 9.0), 4.0) * 1.5 * uDust;
      /* The bang: a bright centre and a broken shock shell. */
      vec2 q = card(d, core);
      float out_ = length(q), turn = atan(q.y, q.x);
      vec3 ring = vec3(cos(turn), sin(turn), 0.0);
      float shell = exp(-pow((out_ - 0.42 - wisp.x * 0.16) / 0.07, 2.0)) * pow(clumps, 2.0);
      c += uBang * (vec3(1.0, 0.95, 0.85) * exp(-out_ * 24.0) * 1.6 + mix(vec3(1.0, 0.4, 0.2), vec3(0.35, 0.5, 1.0), smoothstep(0.3, 0.6, out_)) * shell * 1.6);
      c += galaxy(d, vec3(-0.62, 0.34, -0.72), 0.085, 0.5, clumps) + galaxy(d, vec3(0.68, -0.36, -0.64), 0.06, -0.9, clumps)
        + galaxy(d, vec3(-0.2, -0.46, -0.87), 0.035, 1.9, clumps) + galaxy(d, vec3(0.15, 0.5, -0.85), 0.028, -0.3, clumps)
        + galaxy(d, vec3(0.9, 0.2, 0.4), 0.09, 1.2, clumps) + galaxy(d, vec3(-0.7, -0.1, 0.7), 0.07, -1.4, clumps);
      c += sun(d, vec3(-0.78, -0.22, -0.58), vec3(1.0, 0.62, 0.25), 0.026) + sun(d, vec3(0.74, 0.42, -0.52), vec3(0.45, 0.65, 1.0), 0.018)
        + sun(d, vec3(0.4, -0.55, -0.73), vec3(1.0, 0.8, 0.5), 0.012) + sun(d, vec3(-0.35, 0.6, 0.72), vec3(0.6, 0.75, 1.0), 0.02);
      gl_FragColor = vec4(c / (1.0 + c * 0.6), 1.0);
    }`,
  ],
  surfaces: [SCREEN, SURFACES],
  sky: [
    SCREEN,
    `varying vec2 vUv; uniform sampler2D uSky; uniform vec2 uSize, uDrift; uniform float uFocal; ${TURN}
    void main() {
      vec3 d = toWorld(normalize(vec3((vUv - 0.5) * uSize / uFocal, -1.0)));
      vec2 uv = vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5) + uDrift;
      float vignette = 1.0 - 0.45 * dot(vUv - 0.5, vUv - 0.5) * 2.0;
      gl_FragColor = vec4(texture2D(uSky, uv).rgb * 0.74 * vignette, 1.0);
    }`,
  ],
  stars: [
    `attribute vec3 aPos; attribute vec4 aCol; uniform float uTime, uDpr, uFocal; uniform vec2 uSize; varying vec3 vColor; varying float vBig; ${TURN}
    void main() {
      vec3 v = toView(aPos);
      gl_Position = v.z < -0.2 ? vec4(v.x * uFocal * 2.0 / uSize.x, v.y * uFocal * 2.0 / uSize.y, 0.0, -v.z) : vec4(2.0, 2.0, 2.0, 1.0);
      vBig = step(5.0, aCol.a);
      gl_PointSize = aCol.a * uDpr;
      vColor = aCol.rgb * (0.82 + 0.18 * sin(uTime * (1.0 + fract(aPos.x * 91.0) * 2.0) + aPos.y * 213.0));
    }`,
    `varying vec3 vColor; varying float vBig;
    void main() {
      vec2 c = (gl_PointCoord - 0.5) * 2.0;
      float d = length(c);
      float dot_ = mix(smoothstep(1.0, 0.1, d), exp(-d * 7.0) + exp(-d * 2.6) * 0.22, vBig);
      float cross_ = vBig * (exp(-abs(c.x) * 16.0 - abs(c.y) * 2.6) + exp(-abs(c.y) * 16.0 - abs(c.x) * 2.6)) * 0.55;
      gl_FragColor = vec4(vColor * (dot_ + cross_) * max(0.0, 1.0 - d * d * 0.5), 0.0);
    }`,
  ],
  /* Near motes repeat inside a box around the camera target, so flying never runs out of depth. */
  field: [
    `attribute vec3 aPos; attribute vec4 aCol; uniform float uTravel, uDpr, uWarp; uniform vec3 uBox;
    varying vec3 vColor; varying float vStretch; ${VIEW}
    void main() {
      vec3 p = aPos;
      p.x -= uTravel;
      p = mod(p - uTarget + uBox * 0.5, uBox) - uBox * 0.5 + uTarget;
      vec4 q = project(p); gl_Position = q;
      vStretch = 1.0 + uWarp * clamp(900.0 / q.w, 0.0, 3.0);
      gl_PointSize = clamp(aCol.a * uDpr * ${FOCAL}.0 / q.w, 1.0, 9.0 * uDpr) * vStretch;
      vColor = aCol.rgb * step(60.0, q.w) * smoothstep(60.0, 420.0, q.w) * (1.0 - smoothstep(3400.0, 5200.0, q.w) * 0.6);
    }`,
    `varying vec3 vColor; varying float vStretch;
    void main() {
      vec2 c = (gl_PointCoord - 0.5) * 2.0; c.y *= vStretch;
      float d = length(c); if (d > 1.0) discard;
      gl_FragColor = vec4(vColor * smoothstep(1.0, 0.0, d) * 0.4, 0.0);
    }`,
  ],
  /* Every career object and asteroid: one point sprite, drawn according to what it is. */
  body: [
    `attribute vec3 aPos; attribute vec4 aCol; attribute vec4 aMeta; attribute vec3 aLight; uniform float uDpr, uMax;
    varying vec4 vColor; varying vec3 vMeta, vLight; varying float vExtent; ${VIEW}
    void main() {
      vec4 q = project(aPos); gl_Position = q;
      float shape = aMeta.w;
      vExtent = shape < 0.5 ? 2.45 : shape < 2.5 ? 4.2 : shape < 4.5 ? 1.45 : shape < 5.5 ? 3.4 : shape < 6.5 ? 1.25 : 2.6;
      gl_PointSize = q.w > 40.0 ? min(aMeta.x * 2.0 * vExtent * uDpr * ${FOCAL}.0 / q.w, uMax) : 0.0;
      float cy = cos(uYaw), sy = sin(uYaw), cp = cos(uPitch), sp = sin(uPitch);
      vec3 l = vec3(cy * aLight.x + sy * aLight.z, aLight.y, -sy * aLight.x + cy * aLight.z);
      vLight = normalize(normalize(vec3(l.x, cp * l.y - sp * l.z, sp * l.y + cp * l.z)) * 0.45 + vec3(-0.6, 0.45, 0.55));
      vColor = aCol; vMeta = vec3(aMeta.y, aMeta.z, shape);
    }`,
    BODY,
  ],
  ribbon: [
    `attribute vec2 aXY; attribute vec4 aCol; attribute vec2 aUv; uniform vec2 uSize; varying vec4 vColor; varying vec2 vUv;
    void main() { vColor = aCol; vUv = aUv; gl_Position = vec4(aXY.x / uSize.x * 2.0 - 1.0, 1.0 - aXY.y / uSize.y * 2.0, 0.0, 1.0); }`,
    `varying vec4 vColor; varying vec2 vUv;
    void main() {
      float edge = pow(max(0.0, 1.0 - abs(vUv.x)), 1.6);
      float dash = vUv.y < 0.0 ? 1.0 : step(0.45, fract(vUv.y));
      gl_FragColor = vec4(vColor.rgb * vColor.a * edge * dash, 0.0);
    }`,
  ],
  /* The time plane: a see-through survey grid standing across the time axis. */
  plane: [
    `attribute vec2 aXY; uniform vec3 uCentre, uAcross, uHalf; varying vec2 vUv; ${VIEW}
    void main() { vUv = aXY; gl_Position = project(uCentre + uAcross * aXY.y * uHalf.y + vec3(0.0, 0.0, aXY.x * uHalf.z)); }`,
    `varying vec2 vUv; uniform float uAlpha, uTime;
    float grid(float v, float n, float w) { float f = abs(fract(v * n) - 0.5) * 2.0; return smoothstep(1.0 - w, 1.0, f); }
    void main() {
      float frame = max(smoothstep(0.988, 1.0, abs(vUv.x)), smoothstep(0.993, 1.0, abs(vUv.y)));
      float lines = max(grid(vUv.x * 0.5 + 0.5, 8.0, 0.02), grid(vUv.y * 0.5 + 0.5, 14.0, 0.02));
      float sheen = exp(-pow((vUv.x * 0.6 + vUv.y - 0.55 - 0.15 * sin(uTime * 0.4)) * 4.0, 2.0));
      float fade = 1.0 - smoothstep(0.6, 1.15, length(vUv) * 0.8);
      float a = (0.028 + lines * 0.24 * fade + frame * 0.42 + sheen * 0.035) * uAlpha;
      vec3 c = mix(vec3(0.55, 0.74, 1.0), vec3(0.88, 0.95, 1.0), frame + sheen);
      gl_FragColor = vec4(c * a, a * 0.12);
    }`,
  ],
};

export const PRECISION = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
