import { TALL, W, clamp, lattice, lerp, mix, ramp, smooth } from '../art/engine';
import type { RGB } from '../art/types';
import { falloff } from './brush';
import { GIANT, three, type Light } from './day';
import type { Daylight } from './relight';
import { SHORE, WATER, type Surface } from './surface';

/** One stretch of ripples, 256 by 256, that meets itself on every side. Each height from 0 to 255 is as common as any other. */
const SIZE = 256;
function swell(seed: number): Uint8Array {
  const at = (u: number, v: number, cells: number, key: number): number => {
    const [x, y] = [(u / SIZE) * cells, (v / SIZE) * cells];
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const corner = (a: number, b: number): number => lattice((((i + a) % cells) + cells) % cells + key * 97, (((j + b) % cells) + cells) % cells);
    const [s, t] = [smooth(x - i), smooth(y - j)];
    return lerp(lerp(corner(0, 0), corner(1, 0), s), lerp(corner(0, 1), corner(1, 1), s), t);
  };
  const raw = Float32Array.from({ length: SIZE * SIZE }, (_, n) => at(n % SIZE, n >> 8, 20, seed) * 0.66 + at(n % SIZE, n >> 8, 47, seed + 1) * 0.34);
  const sorted = raw.slice().sort();
  const steps = Float32Array.from({ length: 256 }, (_, n) => sorted[n * 256]);
  const map = Uint8Array.from(raw, (v) => {
    let step = 0;
    for (let half = 128; half; half >>= 1) if (steps[step + half] <= v) step += half;
    return step;
  });
  return map;
}

/** From here down the lake is too near to see across: what it mirrors is mostly overhead. */
const FLOOR = 476;

/** The most pixels either side of a reflection's edge that it takes to give way to the next. */
const WIDEST = 18;

/** The water, which never stops. It mirrors whatever stands on its banks, then the far shore and the sky above
 * that, broken up by ripples that are fine and close far away, and long and slow by the time they reach us. */
export class Lake {
  /** Every pixel of open water, row by row, and what it mirrors: something on this side, or a pixel of the far view if below zero. */
  private readonly at: Int32Array;
  private readonly source: Int32Array;
  private readonly clear: Uint8Array;
  /** How near the bank is, in pixels: 1 where the water meets it. */
  private readonly coast: Uint8Array;
  /** What the water looks like with nothing in it at this hour, lamplight and all. */
  private readonly body: Uint8ClampedArray;
  /** How much of the sun's light, and of the giant's, is thrown back at us here. */
  private readonly path: Uint8Array;
  private readonly one = swell(3);
  private readonly two = swell(11);
  private crest: RGB = [0, 0, 0];
  private glint: RGB = [0, 0, 0];
  private foam: RGB = [0, 0, 0];

  constructor(private readonly land: Surface) {
    const { ground, paint, bank } = land;
    const wet = (i: number): boolean => ground[i] === WATER && paint[4 * i + 3] < 128;
    /** How many rows of wall rise straight from the water here. */
    const faces = new Map<number, number>();
    const face = (foot: number): number => {
      let tall = faces.get(foot);
      if (tall === undefined) {
        tall = 0;
        for (let i = foot; i > 0 && !land.floor[i] && (ground[i] % WATER > 0 || paint[4 * i + 3] > 127); i -= W) tall++;
        faces.set(foot, tall);
      }
      return tall;
    };
    const at: number[] = [];
    for (let i = SHORE * W; i < TALL * W; i++) if (wet(i)) at.push(i);
    this.at = Int32Array.from(at);
    this.source = new Int32Array(at.length);
    this.clear = new Uint8Array(at.length);
    this.coast = new Uint8Array(at.length);
    this.body = new Uint8ClampedArray(3 * at.length);
    this.path = new Uint8Array(at.length);
    at.forEach((i, n) => {
      const x = i % W,
        y = (i - x) / W,
        depth = y - SHORE;
      // The far view, mirrored in the far shore.
      this.source[n] = ~(Math.max(0, SHORE - 1 - depth) * W + x);
      this.clear[n] = 255 * lerp(0.66, 0.34, ramp(0, 190, depth));
      if (bank[i]) {
        // The face of the bank is mirrored. What stands back from its edge is hidden behind it from down here.
        const over = (2 * bank[i] + 1 - y) * W + x;
        if (y - bank[i] <= face(bank[i] * W + x)) {
          this.source[n] = over;
          // Nearer to us we look further down into it, and see less of what is over it.
          this.clear[n] = 255 * lerp(0.74, 0.44, ramp(2, 60, y - bank[i])) * lerp(1, 0.56, ramp(330, 396, y));
        }
      }
      // An arch overhead is not a shore.
      const shore = (j: number): boolean => !wet(j) && !(paint[4 * j + 3] > 127 && land.feet[j] > Math.floor(j / W) + 6);
      let near = 0;
      for (let d = 1; d < 5 && !near; d++) if ((y - d > SHORE && shore(i - d * W)) || (d < 4 && x >= d && shore(i - d)) || (d < 4 && x + d < W && shore(i + d))) near = d;
      this.coast[n] = near;
    });
    // Moving water never shows a clean upright edge, so where one reflection ends beside another both give way to
    // the water, over a stretch that widens the further down they reach.
    const { source, clear } = this;
    for (let n = 0; n < at.length; n++) {
      const from = source[n],
        wide = from < 0 ? WIDEST : Math.min(WIDEST, 5 + Math.floor((at[n] - from) / W / 5));
      let same = 0;
      for (let d = 2; d <= wide; d += 2) for (const m of [n - d, n + d]) if (Math.abs((at[m] ?? 0) - at[n]) !== d || source[m] < 0 === from < 0) same++;
      clear[n] *= lerp(0.1, 1, same / (2 * Math.floor(wide / 2)));
    }
  }

  /** The hour changed. */
  relight(l: Light): void {
    const { at, body, path, land } = this;
    const { water, sun, height, glare, lamps } = l;
    const low = ramp(0.42, 0.08, Math.abs(height)) * (1 - l.eclipse) * (l.weather === 'clear' ? 1 : 0.25);
    const warm = mix(three(glare, 1), [255, 100, 54], 0.5);
    const clear = l.weather === 'clear' ? 1 : l.weather === 'cloud' ? 0.35 : 0;
    const day = clear * l.direct * lerp(0.62, 0.92, ramp(0.5, 0.05, Math.abs(height))),
      moonlit = clear * ramp(-0.12, -0.5, height) * 0.62;
    const [x0, wide, bright] = day > moonlit ? [sun.x, 1, day] : [GIANT.x + 12, 2.4, moonlit];
    let row = -1,
      middle = 0,
      wider = 1;
    const deep = [0, 0, 0];
    for (let n = 0; n < at.length; n++) {
      const i = at[n],
        x = i % W,
        y = (i - x) / W;
      if (y !== row) {
        row = y;
        const t = clamp((y + 0.5 - SHORE) / 234) * 4,
          k = Math.min(3, Math.floor(t));
        for (let c = 0; c < 3; c++) deep[c] = lerp(water[3 * k + c], water[3 * k + 3 + c], t - k);
        // The light's road runs from under it towards whoever is looking.
        const depth = y - SHORE;
        middle = x0 + (300 - x0) * depth * 0.00263;
        wider = wide * (7 + depth * 0.13);
      }
      let glow = 0;
      if (low) {
        const away = (x - sun.x + 7) ** 2 + ((y - 241) / 1.5) ** 2;
        if (away < 45 * 45) glow = falloff(Math.sqrt(away) / 45) * 0.61 * low * l.direct;
      }
      for (let c = 0; c < 3; c++) body[3 * n + c] = deep[c] + warm[c] * glow + land.halo[3 * i + c] * lamps;
      const aside = (x - middle) / wider;
      path[n] = bright > 0.02 && aside * aside < 6 ? 255 * bright * Math.exp(-aside * aside) : 0;
    }
    this.crest = mix(three(l.sky, 5), three(l.sky, 6), 0.4);
    this.glint = day > moonlit ? mix(three(glare, 0), three(l.sky, 6), 0.3) : [206, 224, 255];
    this.foam = mix(three(l.cloud, 2), three(l.mist, 0), 0.4);
  }

  /** Writes the water over the land's picture, as it is at this moment. `f` counts tenths of a second. */
  flow({ pixels, far }: Daylight, f: number): void {
    const { at, source, clear, coast, body, path, one, two, crest, glint, foam } = this;
    const quiet = far.length / 4;
    let row = -1,
      ku = 0,
      u1 = 0,
      u2 = 0,
      v1 = 0,
      v2 = 0,
      reach = 0,
      sparkle = 0;
    for (let n = 0; n < at.length; n++) {
      const i = at[n],
        x = i % W,
        y = (i - x) / W;
      if (y !== row) {
        row = y;
        const depth = clamp((y - SHORE) / (FLOOR - SHORE));
        // The ripples of a row, by how far off it is: how long they look, and how fast they pass.
        ku = lerp(1.5, 0.6, depth ** 0.6);
        const down = SIZE * 0.31 * Math.log(1 + (y - SHORE) * 0.42) + (y - SHORE) * 2.2;
        v1 = (((down + f * 0.32) & 255) >>> 0) << 8;
        v2 = (((down * 1.31 - f * 0.21) & 255) >>> 0) << 8;
        u1 = f * lerp(0.55, 0.3, depth);
        u2 = -f * lerp(0.42, 0.24, depth);
        reach = lerp(1.1, 5, depth ** 0.8);
        sparkle = lerp(0.86, 0.94, depth);
      }
      const h = (one[v1 | ((x * ku + u1 + SIZE) & 255)] + two[v2 | ((x * ku * 0.73 + u2 + 65536) & 255)]) / 510;
      const from = source[n];
      const lean = Math.round((h - 0.5) * 2 * reach),
        sink = Math.round((h - 0.5) * reach * 1.7);
      let s: number,
        look = pixels;
      if (from < 0) {
        s = ~from + lean - sink * W;
        if (s < 0) s = ~from;
        if (s >= quiet) s = quiet - 1;
        look = far;
      } else s = from + lean - sink * W;
      s *= 4;
      let c = (clear[n] / 255) * (0.72 + 0.5 * h);
      const q = 3 * n,
        p = 4 * i;
      let r = look[s],
        g = look[s + 1],
        b = look[s + 2];
      if (from >= 0) {
        // A bank close by has more in it than water can hold, so it runs together sideways.
        r = (r + look[s - 12] + look[s + 12]) / 3;
        g = (g + look[s - 11] + look[s + 13]) / 3;
        b = (b + look[s - 10] + look[s + 14]) / 3;
      }
      r = body[q] + (r - body[q]) * c;
      g = body[q + 1] + (g - body[q + 1]) * c;
      b = body[q + 2] + (b - body[q + 2]) * c;
      // Only the tops and the troughs show, so that the water between them stays quiet.
      if (h > 0.8) {
        c = h > 0.88 ? 0.2 : 0.1;
        r += (crest[0] - r) * c;
        g += (crest[1] - g) * c;
        b += (crest[2] - b) * c;
      } else if (h < 0.24) {
        c = h < 0.15 ? 0.84 : 0.91;
        r *= c;
        g *= c;
        b *= c;
      }
      const lit = path[n] / 255;
      const over = h - sparkle + lit * 0.42;
      if (lit > 0.03 && over > 0) {
        c = Math.min(1, 0.3 + lit * 0.75) * (over > 0.16 ? 1 : over > 0.07 ? 0.7 : 0.4);
        r += (glint[0] - r) * c;
        g += (glint[1] - g) * c;
        b += (glint[2] - b) * c;
      }
      const near = coast[n];
      if (near && (near === 1 ? h > 0.36 : near < 4 && h > 0.6 + near * 0.05)) {
        c = near === 1 ? 0.5 : 0.24;
        r += (foam[0] - r) * c;
        g += (foam[1] - g) * c;
        b += (foam[2] - b) * c;
      }
      pixels[p] = r;
      pixels[p + 1] = g;
      pixels[p + 2] = b;
      pixels[p + 3] = 255;
    }
  }
}
