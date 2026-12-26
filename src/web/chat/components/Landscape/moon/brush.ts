import { clamp, lerp, random } from '../art/engine';

/** A vertical run of colours. */
export interface Fade {
  y: number;
  h: number;
  stops: string[];
}
export type Colour = string | Fade;
export type Point = [number, number];
export type Pixel = [r: number, g: number, b: number, a: number];

const known = new Map<string, Pixel>();
export function read(hex: string): Pixel {
  let c = known.get(hex);
  if (!c) {
    const at = (i: number): number => parseInt(hex.slice(i, i + 2), 16);
    c = [at(1), at(3), at(5), hex.length > 7 ? at(7) / 255 : 1];
    known.set(hex, c);
  }
  return c;
}
/** The colour a fade has at this row. */
export function along({ y, h, stops }: Fade, at: number, reader: (hex: string) => Pixel = read): Pixel {
  const t = clamp((at + 0.5 - y) / h) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  const a = reader(stops[i]),
    b = reader(stops[i + 1]);
  return a.map((v, k) => lerp(v, b[k], t - i)) as Pixel;
}

const channels = (hex: string): number => parseInt(hex.slice(1), 16);
export function blend(a: string, b: string, n: number): string {
  const l = channels(a),
    r = channels(b);
  const at = (bit: number) => Math.round(lerp((l >> bit) & 255, (r >> bit) & 255, clamp(n)));
  return '#' + ((at(16) << 16) | (at(8) << 8) | at(0)).toString(16).padStart(6, '0');
}

/** How a glow thins towards its edge. */
export const falloff = (d: number): number => (d >= 1 ? 0 : d < 0.4 ? lerp(1, 0.384, d / 0.4) : lerp(0.384, 0, (d - 0.4) / 0.6));

/** Chance, in a sequence that always comes out the same. */
export class Dice {
  rand = random(426);
  int(low: number, high: number): number {
    return low + Math.floor(this.rand() * (high - low + 1));
  }
  pick<T>(values: readonly T[]): T {
    return values[this.int(0, values.length - 1)];
  }
}

/** Keep the silhouettes and tiny details on the same grid, even on the curved roofs. */
export abstract class Brush extends Dice {
  /** How far the surface being drawn faces the right, from -1 to 1. */
  side = 0;
  /** The row where whatever is being drawn stands. Someone standing higher up the picture passes behind it. */
  foot = 0;
  private origin = [0, 0];
  private readonly origins: number[][] = [];

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    super();
  }

  abstract rect(c: Colour, x: number, y: number, w?: number, h?: number): void;
  /** Something with a light behind it: what it looks like switched off, and on. */
  abstract glowing(off: string, on: Colour, x: number, y: number, w?: number, h?: number): void;
  /** Lamplight in the air and on whatever is near. */
  abstract glow(c: string, x: number, y: number, r: number, power?: number, flatten?: number): void;

  /** Moves the origin until the matching pop. */
  push(x: number, y: number): void {
    this.origins.push(this.origin);
    this.origin = [this.origin[0] + x, this.origin[1] + y];
  }
  pop(): void {
    this.origin = this.origins.pop()!;
  }
  protected placed(x: number, y: number): Point {
    return [x + this.origin[0], y + this.origin[1]];
  }
  /** Every pixel of a box, with its row before the origin moved. */
  protected each(x: number, y: number, w: number, h: number, put: (i: number, row: number) => void): void {
    const [ox, oy] = this.origin;
    let l = Math.round(x) + ox,
      r = l + Math.round(w);
    const top = Math.round(y);
    if (r < l) [l, r] = [r, l];
    for (let v = Math.max(0, top + oy); v < Math.min(this.height, top + oy + Math.round(h)); v++)
      for (let u = Math.max(0, l); u < Math.min(this.width, r); u++) put(v * this.width + u, v - oy);
  }

  grad(y: number, h: number, ...stops: string[]): Fade {
    return { y, h, stops };
  }
  line(c: Colour, x: number, y: number, u: number, v: number, w = 1, h = 1): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(u - x), Math.abs(v - y))));
    for (let i = 0; i <= n; i++) this.rect(c, lerp(x, u, i / n), lerp(y, v, i / n), w, h);
  }
  stroke(c: Colour, pts: Point[], w = 1, h = 1): void {
    for (let i = 1; i < pts.length; i++) this.line(c, ...pts[i - 1], ...pts[i], w, h);
  }
  poly(c: Colour, ...pts: Point[]): void {
    const ys = pts.map(([, y]) => y);
    const bottom = Math.ceil(Math.max(...ys));
    for (let y = Math.floor(Math.min(...ys)); y < bottom; y++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i],
          [x2, y2] = pts[(i + 1) % pts.length];
        if (y1 <= y !== y2 <= y) xs.push(Math.round(lerp(x1, x2, (y - y1) / (y2 - y1))));
      }
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i += 2) this.rect(c, xs[i - 1], y, xs[i] - xs[i - 1]);
    }
  }
  oval(c: Colour, x: number, y: number, a: number, b = a): void {
    for (let v = -Math.floor(b); v <= b; v++) {
      const dx = Math.round(a * Math.sqrt(1 - (v / (b + 0.2)) ** 2));
      this.rect(c, x - dx, y + v, dx * 2 + 1);
    }
  }
  /** A picture written out: each letter is a colour, and anything the palette leaves out is clear. */
  sprite(rows: readonly string[], palette: Readonly<Record<string, string>>, x: number, y: number, flip = false): void {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = palette[row[flip ? row.length - 1 - i : i]];
        if (c) this.rect(c, x + i, y + j);
      }
    });
  }
  lamp(x: number, y: number, r = 6, cool = false): void {
    this.glow(cool ? '#29babe' : '#ff6719', x, y, r, 0.72);
    this.glowing(cool ? '#5d8797' : '#a98773', cool ? '#b6ffff' : '#fff4bc', x, y);
  }
  wire(a: Point, b: Point, sag: number, lit = 0): void {
    const steps = Math.max(b[0] - a[0], 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = lerp(a[1], b[1], t) + 4 * sag * t * (1 - t);
      this.rect('#181638', a[0] + i, y);
      if (lit && i % lit === 3) this.lamp(a[0] + i, y + 1, 5, i % (3 * lit) === 3);
    }
  }
}
