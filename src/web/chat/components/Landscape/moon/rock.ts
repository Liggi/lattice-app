import { clamp, lattice, lerp, noise, ramp } from '../art/engine';
import type { Point } from './brush';
import { crack, dim, grey, light, rim, shade, type Surface } from './surface';

/** The ranges, from the far cliffs to the shore. */
export const rose = 1,
  violet = 2,
  purple = 3,
  navy = 4,
  black = 5;

interface Crag {
  /** How wide the columns are, from and to. */
  grain?: [number, number];
  /** How rough the skyline is. */
  rough?: number;
  /** Where the shelves run, as shares of the height. */
  shelves?: number[];
  /** How high the fallen rock lies against the foot. */
  scree?: number;
  /** How much mist there is at the foot, up to 1, and how far up it reaches. */
  mist?: number;
  reach?: number;
  /** The last row above the foot at each point across, where that isn't level. */
  foot?: (x: number) => number;
  /** Where the sun stands behind it in the evening and in the morning, across. */
  suns?: [evening: number, morning: number];
}

/** How far the face stands out here. Whole buttresses first, then the ribs on them. */
const relief = (x: number, seed: number, wide: number): number => noise(x / (wide * 6), seed) * 0.72 + noise(x / (wide * 2.1), seed + 7) * 0.28;

const height = (points: Point[], x: number): number => {
  const i = Math.max(1, points.findIndex(([u]) => u >= x));
  const [a, b] = [points[i - 1], points[i] ?? points[points.length - 1]];
  return b[0] === a[0] ? b[1] : lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0])));
};

/** Basalt: columns in clumps, broken off at different heights, on shelves where the weather has got in. It is
 * lit twice, once with the sun in the gap to the east where it rises and once where it sets, so each face
 * belongs to the morning or to the evening. */
export function crag(b: Surface, layer: number, bottom: number, points: Point[], how: Crag = {}): void {
  const { grain = [2, 4], rough = 5, shelves = [0.34, 0.66], scree = 0, mist = 0, reach = 0.6, foot = () => bottom, suns = [435, 106] } = how;
  const seed = b.int(1, 300);
  const from = points[0][0],
    to = points[points.length - 1][0];
  const wide = (grain[0] + grain[1]) / 2;
  b.foot = bottom;
  for (let x = from, n = 0; x < to; n++) {
    const w = Math.min(to - x, b.int(...grain));
    const mid = x + w / 2;
    const base = Math.round(foot(mid));
    const out = relief(mid, seed, wide);
    // Which way the clump turns here, and how much more this column does than the ones beside it.
    const turn = clamp((relief(mid - wide, seed, wide) - relief(mid + wide, seed, wide)) * 5 + (lattice(n, seed) - 0.5) * 0.9, -1, 1);
    const own = (lattice(n, seed + 3) - 0.5) * 0.24;
    const top = Math.round(height(points, mid) + (0.5 - out) * rough * 1.6 + (lattice(n, seed + 5) - 0.5) * rough * 0.7);
    const tall = base - top;
    if (tall < 1) {
      x += w;
      continue;
    }
    // The shelves dip a little to one side, and break off where the rock is sound.
    const steps = shelves
      .map((share, k) => (noise(mid / (wide * 8), seed + 40 * (k + 1)) > 0.5 ? Math.round(top + tall * (share + (noise(mid / (wide * 9), seed + k) - 0.5) * 0.3) + (lattice(n >> 1, seed + k) - 0.5) * 5) : -1))
      .filter((y) => y > top + 5 && y < base - 3);
    const pile = scree && noise(mid / 13, seed + 90) > 0.4 ? Math.round(scree * ramp(0.4, 0.95, noise(mid / 13, seed + 90)) + lattice(x, seed) * 2) : 0;
    // Most columns run unbroken from top to bottom. A few have cracked across.
    const joint = lattice(n, seed + 9) > 0.74 && w > 2 ? 9 + Math.floor(lattice(n, seed + 11) * 14) : Infinity;
    for (let y = top; y < base; y++) {
      const down = (y - top) / tall;
      // How far below the last edge it is: columns are palest where they break off.
      const edge = steps.reduce((last, s) => (y >= s ? s : last), top);
      const fresh = y - edge,
        next = steps.find((s) => s > y) ?? base;
      const rubble = y >= base - pile;
      for (let u = 0; u < w; u++) {
        const side = w < 3 ? 0 : u === 0 ? -1 : u === w - 1 ? 1 : 0;
        const tone = (sun: number): number => {
          const facing = turn * sun * 0.42 + side * sun * 0.2;
          let v = 0.44 + (out - 0.5) * 1.05 + own + facing + ramp(18, 0, fresh) * 0.2 - down * 0.26;
          if (rubble) v = 0.4 + (noise((x + u) / 2.6, y / 1.8 + seed) - 0.42) * 1.5 + facing;
          // Where one shelf hangs over the next.
          if (next - y < 3 && next < base) v -= 0.3;
          if (!rubble && fresh > 5 && (fresh + 3) % joint === 0) v -= 0.2;
          if (!fresh && v > 0.3) return edge === top || v > 0.5 ? rim : light;
          if (fresh === 1 && v > 0.56) return light;
          return v < 0.06 ? crack : v < 0.3 ? shade : v < 0.5 ? dim : v < 0.74 ? grey : light;
        };
        b.rock(layer, tone(1), tone(-1), x + u, y);
      }
      if (mist) {
        const k = clamp((down - 1 + reach) / reach + (noise(x / 26, y / 7 + seed) - 0.5) * 0.24) ** 1.5;
        if (k > 0) b.mist(Math.round(255 * mist * k), x, y, w);
      }
    }
    // The ridge right beside the sun has it from both sides.
    for (const [at, late] of [[suns[0], true], [suns[1], false]] as const)
      if (Math.abs(mid - at) < 60) b.relief(late ? rim : null, late ? null : rim, x, top, w, 1);
    x += w;
  }
  b.foot = 0;
}
