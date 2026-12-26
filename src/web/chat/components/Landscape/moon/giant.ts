import { clamp, lattice, lerp, mix, noise, ramp } from '../art/engine';
import type { RGB } from '../art/types';
import type { Moon, Vector } from './day';

const dusk = [97, 77, 167],
  ocean = [53, 118, 197],
  ice = [132, 218, 241],
  lavender = [178, 143, 228];

/* The clouds of the whole planet, unrolled: 512 steps round it and 200 from pole to pole. */
const ROUND = 512,
  TALL = 200;
let clouds: Uint8ClampedArray | undefined;

/** Three channels of colour, and how pale the cloud is. `a` runs along the wind bands and `belt` across them. */
function weather(a: number, belt: number): [RGB, number] {
  // Turbulence around the long storm, and a smaller one that comes round half a day later.
  let swirl = 0,
    eye = 0;
  for (const [x, y, w, h] of [
    [0.45, -14, 0.25, 6.7],
    [2.3, 25, 0.16, 5],
  ]) {
    const storm = Math.hypot((a - x) / w, (belt - y) / h);
    swirl += Math.sin(storm * 5 + a * 6) * clamp(2 - storm) * 1.9;
    if (storm < 1.15) eye += Math.cos(storm * 9) * 0.2;
  }
  const v = Math.round(belt + 1.7 * noise(a * 10, belt / 5) + noise(a * 32, belt / 2) + swirl);
  const band = noise(a * 0.76, v * 0.098) * 0.52 + noise(a * 3, v * 0.31) * 0.33 + lattice(87, v) * 0.15;
  const cloud = clamp((band - 0.45) * 4 + eye);
  const lat = 0.5 + 0.5 * Math.sin(v * 0.116 + 0.4);
  return [mix(mix(ocean, dusk, lat), mix(ice, lavender, lat), 0.63 * cloud), cloud];
}

function unrolled(): Uint8ClampedArray {
  const map = new Uint8ClampedArray(ROUND * TALL * 4);
  for (let j = 0; j < TALL; j++) {
    const belt = ((j + 0.5) / TALL) * 184 - 92;
    const wide = Math.sqrt(Math.max(0, 1 - (belt / 80) ** 2));
    for (let i = 0; i < ROUND; i++) {
      const lon = (i / ROUND) * 2 * Math.PI;
      // As it was painted on the near side, and carried on round the far one.
      const far = lon > Math.PI / 2 && lon < 1.5 * Math.PI;
      const a = (far ? 2 - Math.sin(lon) : Math.sin(lon)) * wide;
      let [c, pale] = weather(a, belt);
      const join = far ? ramp(1.2 * Math.PI, 1.5 * Math.PI, lon) : 0;
      if (join) {
        const [d, other] = weather(a - 4 * wide, belt);
        c = mix(c, d, join);
        pale = lerp(pale, other, join);
      }
      map.set([c[0], c[1], c[2], pale * 255], (j * ROUND + i) * 4);
    }
  }
  return map;
}

/** Where a pixel falls on the globe and on the rings. Worked out once for each size. */
interface Lens {
  box: number;
  row: Int16Array;
  lon: Float32Array;
  ring: Float32Array;
}
const lenses = new Map<number, Lens>();
function lens(radius: number): Lens {
  const seen = lenses.get(radius);
  if (seen) return seen;
  const box = Math.ceil(radius * 2.04),
    n = 2 * box * (2 * radius + 1);
  const it = { box, row: new Int16Array(n).fill(-1), lon: new Float32Array(n), ring: new Float32Array(n) };
  for (let j = -radius, k = 0; j <= radius; j++)
    for (let i = -box; i < box; i++, k++) {
      const x = i / radius,
        y = j / radius;
      const a = x * 0.946 - y * 0.324,
        h = 0.324 * x + y * 0.946;
      it.ring[k] = Math.hypot(a, h / 0.137);
      const z2 = 1 - x * x - y * y;
      if (z2 < 0) continue;
      const belt = (h - 0.135 * Math.sqrt(z2)) * 80;
      it.row[k] = clamp(Math.floor(((belt + 92) / 184) * TALL), 0, TALL - 1);
      it.lon[k] = Math.asin(clamp(a / Math.sqrt(Math.max(0.0025, 1 - (belt / 80) ** 2)), -1, 1)) / (2 * Math.PI);
    }
  lenses.set(radius, it);
  return it;
}

export interface Lit {
  /** Where the sunlight comes from. */
  light: Vector;
  spin: number;
  /** How far the sun is hidden behind it. */
  eclipse: number;
  /** Its colours at this hour, as a Key lists them: sun on dark and on pale cloud, night side, thin edge. */
  giant: number[];
  /** The air low in front of it, and how much air there is higher up. */
  mist: number[];
  veil: number;
  /** How much cloud is in front of all of it. */
  cover: number;
  shepherd?: Moon;
}

const three = (list: number[], i: number): RGB => [list[3 * i], list[3 * i + 1], list[3 * i + 2]];
const gapped = (r: number): boolean => (r > 1.53 && r < 1.57) || (r > 1.76 && r < 1.83) || (r > 1.94 && r < 1.985);

/** Moves a colour towards another, or towards a point between two, where it is. This runs for every pixel of the
 * giant's face, and a new colour each time would cost more than the rest of the work. */
const pull = (c: RGB, to: RGB, t: number): void => pullBetween(c, to, to, 0, t);
function pullBetween(c: RGB, a: RGB, b: RGB, s: number, t: number): void {
  s = clamp(s);
  t = clamp(t);
  for (let k = 0; k < 3; k++) c[k] += (a[k] + (b[k] - a[k]) * s - c[k]) * t;
}

/** A wind band is a tilted circle on the planet. The nearer arc of the rings
 * passes in front of it and the far arc goes behind. Marks what it covers. */
export function giant(d: Uint8ClampedArray, width: number, height: number, cx: number, cy: number, radius: number, it: Lit, covered?: Uint8Array): void {
  clouds ??= unrolled();
  const { box, row, lon, ring } = lens(radius);
  const [sx, sy, sz] = it.light;
  const warm = three(it.giant, 0),
    cream = three(it.giant, 1),
    night = three(it.giant, 2),
    rim = three(it.giant, 3),
    low = three(it.mist, 1);
  const turned = it.spin / (2 * Math.PI);
  // Full, the whole face is in the sun, and it is the bands that should show rather than the light on them.
  const full = ramp(0.25, -0.7, sz);
  // The rings' plane, by the direction it faces.
  const plane = -0.3208 * sx - 0.9365 * sy - 0.137 * sz;
  const moon = it.shepherd?.near ? it.shepherd : null;
  const mx = moon ? (moon.x - cx) / radius : 0,
    my = moon ? (moon.y - cy) / radius : 0,
    mz = Math.sqrt(Math.max(0, 2.36 ** 2 - mx * mx - my * my));
  const c: RGB = [0, 0, 0],
    behind: RGB = [0, 0, 0],
    sunset: RGB = [255, 246, 214];
  for (let j = -radius, k = -1; j <= radius; j++)
    for (let i = -box; i < box; i++) {
      k++;
      const u = cx + i,
        v = cy + j;
      const r = ring[k];
      if ((row[k] < 0 && (r <= 1.24 || r >= 2.01)) || u < 0 || v < 0 || u >= width || v >= height) continue;
      const p = 4 * (v * width + u);
      const x = i / radius,
        y = j / radius;
      const z2 = 1 - x * x - y * y,
        h = 0.324 * x + y * 0.946;
      for (let n = 0; n < 3; n++) c[n] = behind[n] = d[p + n];
      let solid = 0;
      if (row[k] >= 0) {
        solid = 1;
        const z = Math.sqrt(Math.max(0, z2));
        const facing = x * sx + y * sy - z * sz;
        let day = clamp(0.46 + 0.64 * facing);
        const at = 4 * (row[k] * ROUND + (Math.floor((((lon[k] - turned) % 1) + 1) * ROUND) % ROUND));
        const pale = clouds[at + 3] / 255;
        // The rings throw their shadow over the clouds, and so does the moon that keeps them.
        if (plane && facing > 0) {
          const t = (0.3208 * x + 0.9365 * y - 0.137 * z) / plane;
          if (t > 0) {
            const q = Math.hypot(x + t * sx, y + t * sy, z - t * sz);
            if (q > 1.26 && q < 2 && !gapped(q)) day *= 1 - (q < 1.45 ? 0.18 : 0.38) * ramp(0, 0.4, facing);
          }
        }
        if (moon) {
          const [ax, ay, az] = [mx - x, my - y, mz - z];
          const along = ax * sx + ay * sy - az * sz;
          if (along > 0 && Math.hypot(ax - along * sx, ay - along * sy, az + along * sz) < 0.085) day *= 0.3;
        }
        for (let n = 0; n < 3; n++) c[n] = clouds[at + n];
        pull(c, night, 0.72 - ramp(0.05, 0.59, day) * 0.72);
        pullBetween(c, warm, cream, pale, ramp(0.53, 1, day) * lerp(0.96, 0.44, full));
        pull(c, low, ramp(0.25, 1.1, y) * 0.62);
        const edge = (1 - z) ** 3.5;
        pullBetween(c, rim, cream, ramp(0.35, 0.8, day), edge * 0.94);
        if (z2 < 0.026) pull(c, day > 0.47 ? cream : rim, 0.87 * (1 - it.eclipse));
        // With the sun behind it, its air carries a sunset the whole way round, brightest where the sun went in.
        if (it.eclipse) pullBetween(c, warm, sunset, ramp(-0.5, 1, x * sx * 3 - y), it.eclipse * ramp(0.12, 0.01, z2));
        pull(c, behind, Math.max(it.cover, it.veil * (1 - 0.9 * ramp(0.4, 0.8, day))));
      }
      if (r > 1.24 && r < 2.01 && (h > 0 || z2 < 0)) {
        const a = x * 0.946 - y * 0.324,
          m = h / 0.137;
        const stripe = Math.floor(r * 57);
        // The rings are lit from the sun's side, and from everywhere once it is behind us or behind them.
        let lit = 0.19 + 0.8 * ramp(-1.46, 0.72, lerp(a * Math.sign(sx), 0.7, Math.max(full, it.eclipse, 1 - ramp(0, 0.4, Math.abs(sx)))));
        // The giant's own shadow lies across them.
        const along = x * sx + y * sy - 0.99 * m * sz;
        if (along < 0) lit *= lerp(0.24, 1, ramp(0.92, 1.06, Math.hypot(x - along * sx, y - along * sy, 0.99 * m + along * sz)));
        const brightness = r < 1.45 ? ramp(1.24, 1.45, r) * 0.46 : r > 1.84 ? 0.52 : 0.88;
        const hue = mix([148, 138, 228], mix(mix(warm, cream, 0.25), cream, lattice(stripe, 41)), lit);
        const line = Math.abs(r - 1.84) < 0.018 || Math.abs(r - 1.58) < 0.039 || Math.abs(r - 1.98) < 0.018;
        const thick = gapped(r) ? 0.08 : line ? 0.62 + lit * 0.38 : brightness * (0.61 + lattice(stripe, 36) * 0.45);
        // Across the sun itself they can only be seen by the light they stop.
        const against = row[k] < 0 ? ramp(712, 744, c[0] + c[1] + c[2]) : 0;
        pullBetween(c, line ? mix([148, 138, 228], cream, clamp(lit * 1.3)) : hue, [250, 212, 158], against, thick * (1 - Math.max(it.cover, it.veil * 0.4 * (1 - against))));
        solid = Math.max(solid, thick);
      }
      if (!solid) continue;
      d[p] = c[0];
      d[p + 1] = c[1];
      d[p + 2] = c[2];
      if (covered && solid > 0.12) covered[v * width + u] = 1;
    }
}

/** A small round moon, lit from its own side of the sky. */
export function sphere(d: Uint8ClampedArray, width: number, height: number, m: Moon, colours: [dark: RGB, lit: RGB, bright: RGB], veil: number, covered?: Uint8Array): void {
  const cx = Math.round(m.x),
    cy = Math.round(m.y);
  // Close to the sun there is always a sliver left to see it by.
  const [sx, sy, beyond] = m.sun;
  const sz = Math.min(beyond, 0.66);
  for (let j = -m.r; j <= m.r; j++)
    for (let i = -m.r; i <= m.r; i++) {
      const x = i / (m.r + 0.3),
        y = j / (m.r + 0.3),
        z2 = 1 - x * x - y * y;
      const u = cx + i,
        v = cy + j;
      if (z2 < 0 || u < 0 || v < 0 || u >= width || v >= height) continue;
      const z = Math.sqrt(z2);
      const facing = x * sx + y * sy - z * sz + (noise(i / 2.7 + 40, j / 2.7) - 0.5) * 0.08 * z;
      // Old seas, on the larger one.
      const sea = m.r > 6 && noise(i / 4.2 + 7, j / 3.6 + 3) > 0.56 && z > 0.3;
      const p = 4 * (v * width + u);
      const c = facing < 0.09 ? mix(colours[0], colours[1], 0.62) : facing < 0.24 || sea ? mix(colours[1], colours[2], facing < 0.24 ? 0 : 0.45) : colours[2];
      const air: RGB = [d[p], d[p + 1], d[p + 2]];
      let seen = mix(c, air, veil);
      // The giant lights its night side a little. That is lost in cloud, and in the air until the sky is dark.
      if (facing < 0) seen = mix(air, [104, 120, 176], 0.4 * ramp(0.36, 0.12, veil) * ramp(230, 120, air[0] + air[1] + air[2]));
      d[p] = seen[0];
      d[p + 1] = seen[1];
      d[p + 2] = seen[2];
      if (covered) covered[v * width + u] = 1;
    }
}
