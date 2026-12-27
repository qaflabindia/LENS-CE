/* The worlds: surfaces painted once into an atlas, then lit and turned as spheres. */
import { CLOUD, NOISE } from './noiseShaders';

/* A 4 x 4 atlas of equirectangular maps: 0-11 planets, 12-15 moons. Alpha is glow. */
export const SURFACES = `varying vec2 vUv; uniform float uSlot; ${CLOUD}
    float cells(vec3 p) { vec3 i = floor(p), f = fract(p); float best = 8.0;
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
        vec3 g = vec3(x, y, z); vec3 o = vec3(hash3(i + g), hash3(i + g + 17.3), hash3(i + g + 41.7)); best = min(best, length(g + o - f)); }
      return best; }
    float crater(vec3 d, float size, float keep) { vec3 p = d * size; float c = cells(p), on = step(keep, noise3(p * 0.6 + 9.0));
      return on * (smoothstep(0.42, 0.34, c) * -0.22 + smoothstep(0.34, 0.42, c) * smoothstep(0.56, 0.42, c) * 0.3); }
    vec3 mix3(float t, vec3 a, vec3 b, vec3 c) { return t < 0.5 ? mix(a, b, smoothstep(0.0, 0.5, t)) : mix(b, c, smoothstep(0.5, 1.0, t)); }
    void main() {
      float lon = vUv.x * 6.2831853, lat = (vUv.y - 0.5) * 3.1415927;
      vec3 d = vec3(sin(lon) * cos(lat), sin(lat), cos(lon) * cos(lat));
      int k = int(uSlot + 0.5);
      vec3 warp = vec3(cloud(d * 2.4 + 3.0), cloud(d * 2.4 + 11.0), cloud(d * 2.4 + 23.0)) - 0.5;
      float land = cloud(d * 2.2 + warp * 2.2 + uSlot * 7.0), fine = cloud(d * 9.0 + warp * 2.0 + uSlot), dust = noise3(d * 90.0);
      vec3 c; float glow = 0.0;
      if (k == 0) {
        float y = d.y + warp.x * 0.16 + (fine - 0.5) * 0.09;
        float band = cloud(vec3(y * 9.0, 1.0, 2.0)), thin = noise3(vec3(y * 34.0, 5.0, 3.0));
        c = mix3(smoothstep(0.32, 0.68, band), vec3(0.52, 0.34, 0.24), vec3(0.93, 0.85, 0.71), vec3(0.74, 0.53, 0.34)) * (0.82 + thin * 0.3 + (fine - 0.5) * 0.35);
        vec2 eye = vec2((mod(lon - 2.2 + 3.14159, 6.28318) - 3.14159) * 0.62, lat + 0.36) * vec2(1.0, 1.9);
        float storm = smoothstep(0.34, 0.14, length(eye) + warp.y * 0.12);
        c = mix(c, vec3(0.73, 0.29, 0.18) * (0.8 + 0.4 * sin(length(eye) * 60.0 + fine * 8.0)), storm);
      } else if (k == 1) {
        float y = d.y + warp.x * 0.05;
        c = mix3(cloud(vec3(y * 7.0, 3.0, 8.0)) * 1.6 - 0.3, vec3(0.72, 0.6, 0.4), vec3(0.93, 0.84, 0.62), vec3(0.83, 0.72, 0.55)) * (0.92 + noise3(vec3(y * 40.0, 1.0, 1.0)) * 0.16);
      } else if (k == 2) {
        float sea = smoothstep(0.5, 0.52, land), high = smoothstep(0.56, 0.72, land + (fine - 0.5) * 0.3);
        vec3 ground = mix(mix(vec3(0.16, 0.34, 0.13), vec3(0.55, 0.46, 0.27), smoothstep(0.35, 0.65, fine)), vec3(0.42, 0.34, 0.27), high);
        c = mix(mix(vec3(0.02, 0.09, 0.27), vec3(0.06, 0.3, 0.45), smoothstep(0.42, 0.5, land)), ground, sea);
        c = mix(c, vec3(0.93, 0.96, 1.0), smoothstep(0.78, 0.86, abs(d.y) + (fine - 0.5) * 0.2));
        c = mix(c, vec3(0.96), smoothstep(0.5, 0.72, cloud(d * 3.6 + warp * 5.0 + 31.0)) * 0.85);
      } else if (k == 3) {
        c = mix3(land * 2.2 - 0.6, vec3(0.36, 0.13, 0.07), vec3(0.72, 0.34, 0.16), vec3(0.86, 0.58, 0.36)) * (0.75 + fine * 0.5) + crater(d, 7.0, 0.5) * 0.5 + crater(d, 16.0, 0.45) * 0.3;
        float canyon = smoothstep(0.045, 0.0, abs(d.y + 0.06 + warp.y * 0.3)) * smoothstep(0.45, 0.6, cloud(d * 2.0));
        c = mix(c * (1.0 - canyon * 0.55), vec3(0.95, 0.93, 0.9), smoothstep(0.84, 0.9, abs(d.y) + (fine - 0.5) * 0.15));
      } else if (k == 4) {
        float y = d.y + warp.x * 0.22;
        c = mix(vec3(0.07, 0.2, 0.62), vec3(0.22, 0.46, 0.86), cloud(vec3(y * 6.0, 2.0, 7.0)));
        c = mix(c, vec3(0.82, 0.9, 1.0), smoothstep(0.62, 0.78, cloud(vec3(d.x * 3.0, y * 16.0, d.z * 3.0))));
        c *= 1.0 - 0.45 * smoothstep(0.3, 0.1, length(d - normalize(vec3(0.5, -0.35, 0.8))) + warp.z * 0.2);
      } else if (k == 5) {
        c = vec3(0.55, 0.82, 0.83) * (0.9 + cloud(vec3(d.y * 8.0 + warp.x, 4.0, 4.0)) * 0.2);
        c = mix(c, vec3(0.86, 0.96, 0.95), smoothstep(0.55, 0.95, d.y + warp.y * 0.3));
      } else if (k == 6) {
        float seam = pow(1.0 - abs(cloud(d * 3.2 + warp * 3.0) * 2.0 - 1.0), 9.0), vein = pow(1.0 - abs(cloud(d * 7.0 + warp * 4.0 + 5.0) * 2.0 - 1.0), 12.0);
        c = vec3(0.1, 0.07, 0.07) * (0.6 + fine) + crater(d, 9.0, 0.55) * 0.25;
        glow = clamp(seam + vein * 0.6 + smoothstep(0.66, 0.74, land), 0.0, 1.0);
        c = mix(c, vec3(1.0, 0.38, 0.06), glow);
      } else if (k == 7) {
        float y = d.y + warp.x * 0.7;
        c = mix3(cloud(vec3(y * 4.0, d.x * 1.2 + warp.z * 3.0, d.z * 1.2)) * 1.8 - 0.4, vec3(0.72, 0.5, 0.2), vec3(0.95, 0.79, 0.45), vec3(0.99, 0.93, 0.74));
      } else if (k == 8) {
        c = mix(vec3(0.66, 0.75, 0.84), vec3(0.95, 0.97, 1.0), smoothstep(0.35, 0.65, land));
        float crack = pow(1.0 - abs(cloud(d * 4.0 + warp * 2.5) * 2.0 - 1.0), 16.0);
        c = mix(c, vec3(0.45, 0.34, 0.3), crack * 0.85) * (0.9 + fine * 0.2) + crater(d, 8.0, 0.65) * 0.3;
      } else if (k == 9) {
        float dune = sin(d.y * 60.0 + warp.x * 30.0 + warp.z * 18.0);
        c = mix3(land * 2.4 - 0.7, vec3(0.6, 0.4, 0.2), vec3(0.86, 0.66, 0.37), vec3(0.94, 0.82, 0.57)) * (0.92 + dune * 0.07 + (fine - 0.5) * 0.3);
        c = mix(c, vec3(0.38, 0.22, 0.13), smoothstep(0.62, 0.7, fine + (land - 0.5))) + crater(d, 11.0, 0.62) * 0.3;
      } else if (k == 10) {
        float sea = smoothstep(0.62, 0.6, land);
        c = mix(mix(vec3(0.04, 0.17, 0.07), vec3(0.19, 0.38, 0.15), smoothstep(0.35, 0.65, fine)), vec3(0.05, 0.18, 0.25), 1.0 - sea);
        c = mix(c, vec3(0.9, 0.94, 0.95), smoothstep(0.55, 0.75, cloud(d * 4.2 + warp * 4.5 + 13.0)) * 0.75);
      } else if (k == 11) {
        float streets = max(smoothstep(0.12, 0.02, cells(d * 14.0) - 0.25), pow(noise3(d * 70.0), 6.0) * 2.0);
        c = mix(vec3(0.16, 0.17, 0.2), vec3(0.48, 0.47, 0.49), smoothstep(0.4, 0.62, land)) * (0.7 + dust * 0.6);
        glow = clamp(streets * smoothstep(0.42, 0.6, fine) * 1.4, 0.0, 1.0);
        c = mix(c, vec3(1.0, 0.78, 0.4), glow * 0.55);
      } else {
        vec3 base = k == 13 ? vec3(0.62, 0.55, 0.46) : k == 14 ? vec3(0.68, 0.7, 0.74) : k == 15 ? vec3(0.45, 0.43, 0.42) : vec3(0.66, 0.65, 0.63);
        c = base * (1.0 - smoothstep(0.52, 0.62, land) * 0.36) * (0.82 + fine * 0.36 + (dust - 0.5) * 0.18);
        c += crater(d, 3.0 + uSlot - 12.0, 0.45) + crater(d, 8.0, 0.4) * 0.8 + crater(d, 19.0, 0.35) * 0.55;
      }
      gl_FragColor = vec4(c, glow);
    }`;

/* Every career object and asteroid. Shapes follow the order of the Shape enum. */
export const BODY = `varying vec4 vColor; varying vec3 vMeta, vLight; varying float vExtent; uniform float uTime; uniform sampler2D uAtlas; ${NOISE}
    vec3 atmosphere(float k) {
      return k < 0.5 ? vec3(0.95, 0.78, 0.55) : k < 1.5 ? vec3(0.95, 0.85, 0.6) : k < 2.5 ? vec3(0.35, 0.62, 1.0) : k < 3.5 ? vec3(0.95, 0.5, 0.32)
        : k < 4.5 ? vec3(0.3, 0.52, 1.0) : k < 5.5 ? vec3(0.6, 0.92, 0.95) : k < 6.5 ? vec3(1.0, 0.35, 0.1) : k < 7.5 ? vec3(1.0, 0.82, 0.45)
        : k < 8.5 ? vec3(0.75, 0.88, 1.0) : k < 9.5 ? vec3(0.95, 0.72, 0.45) : k < 10.5 ? vec3(0.45, 0.75, 0.9) : vec3(0.55, 0.65, 0.95);
    }
    vec4 surfaceAt(vec3 n, float slot, float tilt, float speed) {
      float k = cos(tilt), t = sin(tilt);
      vec3 p = vec3(k * n.x - t * n.y, t * n.x + k * n.y, n.z);
      p = vec3(p.x, 0.94 * p.y - 0.34 * p.z, 0.34 * p.y + 0.94 * p.z);
      vec2 uv = vec2(fract(atan(p.x, p.z) / 6.2831853 + uTime * speed), asin(clamp(p.y, -1.0, 1.0)) / 3.1415927 + 0.5);
      uv = clamp(uv, vec2(0.002, 0.004), vec2(0.998, 0.996));
      return texture2D(uAtlas, (vec2(mod(slot, 4.0), floor(slot / 4.0)) + uv) * 0.25);
    }
    void main() {
      vec2 c = (gl_PointCoord - 0.5) * 2.0; c.y = -c.y;
      float glow = vMeta.x, seed = vMeta.y, shape = vMeta.z;
      float d = length(c) * vExtent, angle = atan(c.y, c.x);
      vec2 s = c * vExtent;
      float z = sqrt(max(0.0, 1.0 - d * d)), edge = smoothstep(1.035, 0.965, d);
      float out_ = max(0.0, d - 1.0), fade = max(0.0, 1.0 - length(c));
      vec3 light = vec3(0.0), surface = vec3(0.0);
      float cover = edge;
      if (shape > 6.5) {
        /* A cut gem: an outlier, not part of the line. */
        float turn = uTime * 0.25 + seed * 6.28;
        float girdle = max(abs(s.x) * 1.05 + abs(s.y) * 0.62, abs(s.y) * 0.82);
        cover = smoothstep(1.04, 0.96, girdle);
        float facet = floor((atan(s.y, s.x) + 3.14159) / 0.7854) + (girdle > 0.55 ? 8.0 : 0.0) + (s.y > 0.28 ? 16.0 : 0.0);
        float spark = pow(0.5 + 0.5 * sin(facet * 2.4 + turn * 2.0), 3.0);
        surface = vColor.rgb * (0.3 + 0.55 * fract(facet * 0.618) + spark * 0.5) + vec3(spark * spark * 0.55);
        surface += vec3(smoothstep(0.035, 0.0, abs(girdle - 0.55)) * 0.45 + smoothstep(0.03, 0.0, abs(s.y - 0.28)) * cover * 0.3);
        float twinkle = pow(max(0.0, sin(turn * 3.0)), 8.0);
        float star = exp(-abs(s.x + 0.25) * 9.0 - abs(s.y - 0.35) * 1.6) + exp(-abs(s.y - 0.35) * 9.0 - abs(s.x + 0.25) * 1.6);
        light = vColor.rgb * exp(-max(0.0, girdle - 1.0) * 3.2) * 0.4 * glow * step(1.0, girdle) + vec3(star * twinkle * 0.7 * fade);
        surface += vec3(star * twinkle * 0.6);
      } else if (shape > 5.5) {
        float turn = uTime * (seed - 0.5) * 2.2;
        float lumps = 0.62 + 0.55 * noise(vec2(cos(angle + turn), sin(angle + turn)) * 1.9 + seed * 37.0);
        float body = d / lumps; cover = smoothstep(1.04, 0.9, body);
        vec2 r = vec2(cos(turn) * s.x - sin(turn) * s.y, sin(turn) * s.x + cos(turn) * s.y);
        vec3 normal = normalize(vec3(s / lumps + (vec2(fbm(r * 3.0 + seed * 9.0), fbm(r * 3.0 - seed * 5.0)) - 0.5) * 1.2, sqrt(max(0.0, 1.0 - body * body)) + 0.15));
        surface = mix(vec3(0.24, 0.2, 0.18), vec3(0.55, 0.47, 0.4), fbm(r * 4.0 + seed * 3.0)) * (0.22 + max(0.0, dot(normal, vLight)) * 1.1);
      } else if (shape < 0.5 || shape > 2.5 && shape < 4.5) {
        float slot = floor(seed), turn = fract(seed);
        vec3 n = vec3(s, z);
        vec4 tex = surfaceAt(n, slot, (turn - 0.5) * 0.8, shape > 2.5 && shape < 3.5 ? 0.004 : 0.012);
        float facing = dot(n, vLight), day = smoothstep(-0.18, 0.55, facing);
        surface = tex.rgb * (0.05 + day * (0.72 + 0.42 * max(0.0, facing))) * (0.72 + 0.28 * z);
        surface += tex.rgb * tex.a * (slot > 10.5 ? (1.0 - day) * 1.3 : 0.75);
        if (slot < 11.5) {
          vec3 sky = atmosphere(slot);
          surface = mix(surface, sky, pow(1.0 - z, 2.4) * (0.12 + 0.75 * day));
          float away = max(0.0, dot(normalize(c + 0.0001), normalize(vLight.xy + 0.0001)));
          light = sky * exp(-out_ * 11.0) * (0.12 + 0.55 * away) * glow * step(1.0, d);
        }
        /* Only some giants wear rings. */
        float ringed = slot > 0.5 && slot < 1.5 ? 1.0 : slot > 4.5 && slot < 5.5 ? 0.35 : 0.0;
        if (ringed > 0.0 && shape < 0.5) {
          float lean = (turn - 0.5) * 0.7 + 0.25, k = cos(lean), t = sin(lean);
          vec2 q = vec2(k * s.x - t * s.y, t * s.x + k * s.y);
          float ring = length(vec2(q.x, q.y / 0.32));
          float lanes = smoothstep(1.28, 1.36, ring) * smoothstep(2.35, 2.24, ring) * (0.3 + 0.7 * noise(vec2(ring * 22.0, 7.0))) * (1.0 - 0.85 * exp(-pow((ring - 1.93) * 30.0, 2.0))) * ringed;
          float front = step(q.y, 0.0);
          float shown = lanes * max(front, 1.0 - edge) * 0.92;
          float shaded = 1.0 - 0.75 * (1.0 - front) * smoothstep(1.3, 0.8, abs(q.x + vLight.x * 0.9));
          vec3 dust = mix(vec3(0.62, 0.52, 0.4), vec3(0.95, 0.88, 0.72), noise(vec2(ring * 9.0, 2.0))) * shaded;
          surface *= 1.0 - 0.4 * smoothstep(0.12, 0.02, abs(q.y - 0.2)) * edge * ringed;
          surface = mix(surface, dust, shown);
          light = mix(light, dust, shown);
          cover = max(edge, shown);
          if (edge < 0.5) surface = light;
        }
      } else if (shape < 1.5) {
        float boil = fbm(vec2(atan(s.x, z) * 3.0 + uTime * 0.06, s.y * 4.0) + vec2(seed * 20.0, -uTime * 0.04));
        float grain = fbm(s * 9.0 + uTime * 0.1 + seed * 7.0);
        vec3 hot = mix(vColor.rgb * vec3(0.95, 0.72, 0.5), mix(vColor.rgb, vec3(1.0), 0.7), smoothstep(0.3, 0.72, boil * 0.6 + grain * 0.4));
        surface = hot * (0.55 + z * 0.65);
        float flame = fbm(vec2(angle * 4.0 + seed * 9.0, d * 2.2 - uTime * 0.4));
        float corona = exp(-out_ * (3.6 - flame * 2.6)) * (0.3 + flame) + pow(fade, 2.0) * 0.3;
        light = mix(vColor.rgb, vec3(1.0), 0.2 * exp(-out_ * 6.0)) * corona * glow * 0.85 * step(1.0, d);
      } else if (shape < 2.5) {
        float pulse = 0.78 + 0.22 * sin(uTime * (1.3 + seed * 2.0) + seed * 60.0);
        float core = exp(-d * d * 3.2), halo = exp(-d * 1.5) * 0.45;
        float spikes = (exp(-abs(s.x) * 7.0 - abs(s.y) * 0.75) + exp(-abs(s.y) * 7.0 - abs(s.x) * 0.75)) * 0.85;
        vec2 x = vec2(s.x + s.y, s.x - s.y) * 0.707;
        float glint = (exp(-abs(x.x) * 9.0 - abs(x.y) * 1.6) + exp(-abs(x.y) * 9.0 - abs(x.x) * 1.6)) * 0.55 * pow(0.5 + 0.5 * sin(uTime * 2.3 + seed * 90.0), 3.0);
        light = (vec3(core) + mix(vColor.rgb, vec3(1.0), 0.15) * (halo + spikes + glint)) * pulse * glow * smoothstep(1.0, 0.6, length(c));
        cover = 0.0;
      } else {
        float core = exp(-d * d * 2.4);
        light = (vec3(core) + vColor.rgb * exp(-d * 1.3) * 0.8) * glow * smoothstep(1.0, 0.6, length(c));
        cover = 0.0;
      }
      vec3 colour = mix(light, surface, clamp(cover, 0.0, 1.0));
      gl_FragColor = vec4(colour * vColor.a, cover * vColor.a);
    }`;
