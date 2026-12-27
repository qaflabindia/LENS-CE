/* Asteroids fall through the career sky and bend around its planets and suns under Newtonian gravity. */
import type { Vec } from './skyEngine';

export type Mass = { at: Vec; radius: number };
export type Asteroid = { at: Vec; velocity: Vec; radius: number; seed: number; trail: Vec[]; age: number };
export type Reach = { low: number; high: number };

const PULL = 90;

function spawn({ low, high }: Reach, seed: number): Asteroid {
  const r = (k: number) => Math.abs(Math.sin(seed * k) * 43758.5453) % 1;
  return {
    at: [low - 300 + r(12.9) * (high - low + 600), 560 + r(78.2) * 260, (r(37.7) - 0.5) * 760],
    velocity: [(r(4.1) - 0.5) * 190, -(70 + r(9.3) * 110), (r(5.7) - 0.5) * 80],
    radius: 7 + r(23.1) ** 3 * 17,
    seed: r(61.7),
    trail: [],
    age: 0,
  };
}

export function createBelt(count = 30) {
  let serial = 1;
  const rocks: Asteroid[] = [];
  return {
    rocks,
    step(dt: number, masses: Mass[], reach: Reach) {
      /* The first batch starts already spread through the sky. */
      while (rocks.length < count) {
        const rock = spawn(reach, serial++);
        rock.at[1] -= (serial % 11) * 110;
        rocks.push(rock);
      }
      for (let i = 0; i < count; i++) {
        const rock = rocks[i];
        rock.age += dt;
        for (const m of masses) {
          const d = m.at.map((v, k) => v - rock.at[k]);
          const distance = Math.hypot(d[0], d[1], d[2]) || 1;
          const pull = (PULL * m.radius ** 3) / Math.max(distance, m.radius * 2) ** 3;
          for (const k of [0, 1, 2]) rock.velocity[k] += d[k] * pull * dt;
          /* A near miss skims off the surface instead of passing through it. */
          const surface = m.radius * 1.3 + rock.radius;
          if (distance >= surface) continue;
          const n = d.map((v) => -v / distance);
          const inward = rock.velocity[0] * n[0] + rock.velocity[1] * n[1] + rock.velocity[2] * n[2];
          for (const k of [0, 1, 2]) {
            if (inward < 0) rock.velocity[k] -= 1.7 * inward * n[k];
            rock.at[k] = m.at[k] + n[k] * surface;
          }
        }
        const speed = Math.hypot(...rock.velocity);
        if (speed > 420) for (const k of [0, 1, 2]) rock.velocity[k] *= 420 / speed;
        for (const k of [0, 1, 2]) rock.at[k] += rock.velocity[k] * dt;
        const last = rock.trail[rock.trail.length - 1];
        if (!last || Math.hypot(...rock.at.map((v, k) => v - last[k])) > 9) {
          rock.trail.push([...rock.at]);
          if (rock.trail.length > 12) rock.trail.shift();
        }
        const [x, y, z] = rock.at;
        if (y < -700 || y > 1000 || Math.abs(z) > 900 || x < reach.low - 700 || x > reach.high + 700 || rock.age > 30)
          rocks[i] = spawn(reach, serial++);
      }
    },
  };
}
