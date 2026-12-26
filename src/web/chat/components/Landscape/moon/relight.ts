import { W, clamp, lattice, lerp, mix, ramp } from '../art/engine';
import type { RGB } from '../art/types';
import { falloff, type Pixel } from './brush';
import { three, type Light } from './day';
import type { Heavens } from './sky';
import { EAST, HIGH, SHORE, SKY, TOP, WATER, WEST, type Cast, type Surface, type View } from './surface';

const luma = (r: number, g: number, b: number): number => r * 0.3 + g * 0.5 + b * 0.2;
/** How much of a dusk colour was sunlight rather than shade. */
const sunny = (bright: number): number => clamp((bright - 50) / 160);
/** Outlines stay dark in any light. */
const inky = (bright: number): number => 0.62 * clamp((52 - bright) / 28);
const sun8 = Float32Array.from({ length: 256 }, (_, i) => sunny(i));
const TONES = 6;

/** The land at one moment: every surface under the light that falls on it then. */
export class Daylight {
  /** Everything but the water, which moves. */
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  /** The view across the lake as nothing in front of it was there, for the lake to mirror. */
  readonly far = new Uint8ClampedArray(W * SHORE * 4);
  /** The rock's colours: five ranges, by its tone. */
  private readonly ranges = new Float32Array(5 * 64 * 3);
  /** How bright each painted pixel was at dusk, and what this hour does to each brightness. */
  private readonly bright: Uint8Array;
  private readonly farBright: Uint8Array;
  /** Where the far view is anything but open sky. */
  private readonly solid: Uint8Array;
  private readonly shades = new Float32Array(3 * 256);
  /** Level ground out of the sun, in thirds. */
  private readonly shadow: Uint8Array;
  private l!: Light;

  constructor(
    private readonly land: Surface,
    private readonly sky: Heavens,
  ) {
    this.pixels = new Uint8ClampedArray(land.width * land.height * 4);
    this.shadow = new Uint8Array(land.width * land.height);
    [this.bright, this.farBright] = [land.paint, land.view!.paint].map((paint) =>
      Uint8Array.from({ length: paint.length / 4 }, (_, i) => luma(paint[4 * i], paint[4 * i + 1], paint[4 * i + 2])),
    );
    const { ground, paint, lit, halo, air } = land.view!;
    this.solid = ground.map((kind, i) => Number(kind !== SKY || paint[4 * i + 3] > 0 || lit[4 * i + 3] > 0 || air[i] > 0 || halo[3 * i] + halo[3 * i + 1] + halo[3 * i + 2] > 0));
  }

  paint(l: Light): void {
    this.l = l;
    this.sky.paint(l);
    this.strata(l);
    for (let b = 0; b < 256; b++) for (let c = 0; c < 3; c++) this.shades[3 * b + c] = lerp(lerp(l.gain[c], l.gain[c + 3], sunny(b)), 1, inky(b));
    const { land, far, pixels } = this;
    far.set(this.sky.pixels.subarray(0, far.length));
    this.lay(land.view!, far, SHORE, this.solid);
    this.haze(far);
    // Whatever nothing stands in front of is already right.
    pixels.set(far);
    this.throwShadows(land.casts);
    this.lay(land, pixels, land.height, land.later);
  }

  /** The rock's colours for each pair of tones, now that the sun is where it is. */
  private strata({ rock, west, height, weather, fog, mist, direct }: Light): void {
    const air = three(mist, 1),
      depth = [1, 0.75, 0.48, 0.2, 0.06];
    // Halfway between east and west, at noon and through the night, both sides have the same light.
    const morning = clamp(0.5 - 0.5 * west * ramp(-0.3, 0.05, height));
    for (let layer = 0; layer < 5; layer++) {
      const tones = Array.from({ length: TONES }, (_, n) => (n < 5 ? three(rock, layer * 5 + n) : three(rock, layer * 5).map((v) => v * 0.74)));
      const lost = fog * depth[layer] * (1 - 0.3 * direct);
      for (let early = 0; early < TONES; early++)
        for (let late = 0; late < TONES; late++) {
          let c = mix(tones[late], tones[early], morning);
          if (weather === 'snow') {
            const bright = luma(c[0], c[1], c[2]) * 1.5;
            const lying = late > 2 && late < 5 && early > 2 && early < 5;
            c = mix(c, [bright + 40, bright + 46, bright + 60], lying ? 0.72 : 0.12);
          }
          this.ranges.set(lost ? mix(c, air, lost) : c, 3 * (64 * layer + 8 * early + late));
        }
    }
  }

  /** A colour chosen at dusk as this hour would have it, for whatever moves. */
  readonly wash = ([r, g, b, a]: Pixel): Pixel => {
    const { shades } = this,
      q = 3 * Math.floor(luma(r, g, b));
    return [Math.min(255, r * shades[q]), Math.min(255, g * shades[q + 1]), Math.min(255, b * shades[q + 2]), a];
  };

  /** The sun is always beyond the lake, so shadows come towards us and away from it, and are longest when it is low. */
  private throwShadows(casts: Cast[]): void {
    const { shadow, land, l } = this;
    shadow.fill(0);
    if (l.direct < 0.05 || l.height < 0.02) return;
    const reach = clamp((0.55 * Math.sqrt(1 - Math.min(1, l.height) ** 2)) / Math.max(0.12, l.height), 0.24, 2.1);
    for (const { x, y, r, h, taper } of casts) {
      const long = h * reach,
        aside = -l.west * long * 0.86,
        down = long * 0.4;
      const steps = Math.ceil(Math.max(Math.abs(aside), down, 1));
      for (let n = 0; n <= steps; n++) {
        const t = n / steps;
        const half = r * (1 - taper * t),
          flat = Math.max(1, half * 0.24);
        const u = x + aside * t,
          v = y + down * t;
        for (let j = Math.ceil(v - flat); j <= v + flat; j++) {
          if (j < 0 || j >= land.height) continue;
          const wide = half * Math.sqrt(Math.max(0, 1 - ((j - v) / (flat + 0.4)) ** 2));
          for (let i = Math.max(0, Math.round(u - wide)); i <= Math.min(W - 1, Math.round(u + wide)); i++) {
            const rim = Math.abs(i - u) > wide - 1.2 || t > 0.93;
            const at = j * W + i;
            if (land.floor[at] && land.floor[at] < HIGH) shadow[at] = Math.max(shadow[at], rim ? 1 : 2);
          }
        }
      }
    }
  }

  private lay(it: View, out: Uint8ClampedArray, rows: number, here: Uint8Array): void {
    const { l, ranges, sky, shades, shadow } = this;
    const { rounds, lamps, sun, height, glare, west, direct } = l;
    const { ground, tone, paint, facing, lit, round, halo, air, edge, floor } = it;
    const ours = it === this.land,
      bright = ours ? this.bright : this.farBright;
    const turn = (0.34 / 127) * (west * ramp(-0.12, 0.06, height) - 1);
    // The low sun warms the cliffs beside it.
    const low = ramp(0.42, 0.08, Math.abs(height)) * (1 - l.eclipse) * (l.weather === 'clear' ? 1 : 0.25);
    const warm = mix(three(glare, 1), [255, 100, 54], 0.5);
    // It comes up behind the ridge, so its light arrives over the top.
    const shine = lerp(sun.y, Math.min(sun.y, 150), clamp(-west));
    // The far shore is half lost in the air by day.
    const near = ours ? 1 : 1 - Math.min(0.62, l.amount[1] * 0.9);
    const veil = three(l.mist, 1).map((v) => v * (1 - near));
    const pool = three(l.mist, 0).map((v, c) => lerp(v, l.mist[3 + c], 0.35)),
      thick = l.vapour / 255;
    // Light from behind catches every edge that faces it: the sun's by day, and the giant's by night.
    const sunlit = mix(three(glare, 0), three(glare, 1), 0.35),
      pale: RGB = [126, 158, 232];
    const night = l.amount[0] * (1 - l.eclipse * 0.4) * (l.weather === 'clear' ? 1 : 0.3);
    const snowy = l.weather === 'snow',
      shaded = 0.36 * Math.max(ramp(0.1, 0.6, height), ramp(0, -0.3, height), l.eclipse);
    const strong = direct * lerp(0.34, 0.78, low);
    /** For each way an outline can face: how much it catches, and the colour. */
    const catches = new Float32Array(4 * 8);
    for (let e = 1; e < 8; e++) {
      const day = strong * Math.max(e & TOP ? 0.8 : 0, e & WEST ? clamp(-west) : 0, e & EAST ? clamp(west) : 0);
      const dark = night * (1 - clamp(direct * 1.5)) * Math.max(e & TOP ? 0.3 : 0, e & WEST ? 0.12 : 0);
      catches.set([near * Math.max(day, dark), ...mix(pale, sunlit, day / Math.max(0.001, day + dark))], 4 * e);
    }
    // A low sun rakes across level ground, and whatever stands there keeps it off.
    const rake = 34 * low * direct,
      dusky = 0.16 * direct * ramp(0.02, 0.16, height);
    const heaven = sky.pixels,
      [v0, v1, v2] = veil,
      [p0, p1, p2] = pool,
      [w0, w1, w2] = warm.map((v) => v * 0.63 * low);
    for (let y = 0, i = 0; y < rows; y++) {
      const up = ((y - shine) / 0.77) ** 2;
      for (let x = 0; x < W; x++, i++) {
        if (!here[i]) continue;
        const p = 4 * i,
          kind = ground[i],
          cover = paint[p + 3];
        if (kind === WATER && cover < 128) continue;
        let r = 0,
          g = 0,
          b = 0;
        if (cover < 255) {
          if (kind === SKY) {
            r = heaven[p];
            g = heaven[p + 1];
            b = heaven[p + 2];
          } else if (kind !== WATER) {
            const q = 3 * (64 * (kind - 1) + tone[i]);
            r = ranges[q];
            g = ranges[q + 1];
            b = ranges[q + 2];
            if (low && kind < 3) {
              const away = (x - sun.x) * (x - sun.x) + up;
              if (away < 92 * 92) {
                const k = falloff(Math.sqrt(away) / 92);
                r += w0 * k;
                g += w1 * k;
                b += w2 * k;
              }
            }
          }
        }
        if (cover) {
          const over = cover / 255,
            shone = bright[i],
            q = 3 * shone,
            flat = floor[i];
          let k = near * (1 + facing[i] * turn * sun8[shone]);
          let raked = 0;
          if (flat) {
            const dark = ours ? shadow[i] : 0;
            k *= 1 - dusky * dark;
            raked = dark || flat === HIGH ? 0 : rake;
          }
          r += (paint[p] * shades[q] * k + v0 + raked - r) * over;
          g += (paint[p + 1] * shades[q + 1] * k + v1 + raked * 0.52 - g) * over;
          b += (paint[p + 2] * shades[q + 2] * k + v2 + raked * 0.16 - b) * over;
          const side = edge[i];
          // Our own bank is in shade whatever the hour, so that it frames the town and doesn't compete with it.
          if (flat === HIGH) {
            r *= 1 - shaded;
            g *= 1 - shaded * 0.92;
            b *= 1 - shaded * 0.6;
          }
          if (snowy && ours && (flat || side & TOP) && lattice(x >> 1, y) > 0.2) {
            const white = luma(r, g, b) * 1.15;
            r += (white + 34 - r) * 0.62;
            g += (white + 40 - g) * 0.62;
            b += (white + 54 - b) * 0.62;
          }
          if (side) {
            const m = catches[4 * side];
            r += (catches[4 * side + 1] - r) * m;
            g += (catches[4 * side + 2] - g) * m;
            b += (catches[4 * side + 3] - b) * m;
          }
        }
        const mist = air[i];
        if (mist) {
          const k = mist * thick;
          r += (p0 - r) * k;
          g += (p1 - g) * k;
          b += (p2 - b) * k;
        }
        if (lamps) {
          if (lit[p + 3]) {
            const on = (lit[p + 3] / 255) * rounds[round[i]];
            r += (lit[p] - r) * on;
            g += (lit[p + 1] - g) * on;
            b += (lit[p + 2] - b) * on;
          }
          const h = p - i;
          r += halo[h] * lamps;
          g += halo[h + 1] * lamps;
          b += halo[h + 2] * lamps;
        }
        out[p] = r;
        out[p + 1] = g;
        out[p + 2] = b;
        out[p + 3] = 255;
      }
    }
  }

  /** The air over the far shore. */
  private haze(out: Uint8ClampedArray): void {
    const { mist, fog } = this.l;
    for (let y = 195; y < SHORE; y++) {
      const a = ((y + 0.5 - 196) / 44) * 0.23 + fog * 0.3 * ramp(195, SHORE, y);
      if (a <= 0) continue;
      for (let p = y * W * 4; p < (y + 1) * W * 4; p += 4) for (let k = 0; k < 3; k++) out[p + k] += (mist[k] - out[p + k]) * a;
    }
  }
}
