import { along, falloff, read, Brush, type Colour, type Pixel } from './brush';
import type { Surface } from './surface';

/** The falloff of each size of glow, worked out once. */
const discs = new Map<string, { w: number; h: number; k: Float32Array }>();
function disc(r: number, flatten: number): { w: number; h: number; k: Float32Array } {
  const name = `${r}/${flatten}`;
  let it = discs.get(name);
  if (!it) {
    const w = Math.ceil(r),
      h = Math.ceil(r * flatten);
    it = { w, h, k: new Float32Array((2 * w + 1) * (2 * h + 1)) };
    for (let j = -h, n = 0; j <= h; j++) for (let i = -w; i <= w; i++, n++) it.k[n] = falloff(Math.hypot(i, j / flatten) / r);
    discs.set(name, it);
  }
  return it;
}

/** Draws whatever moves, straight onto the picture of the moment. It speaks the colours of dusk, as the land does,
 * and `wash` relights them. Whatever stands nearer than `foot` stays in front. */
export class Stage extends Brush {
  pixels!: Uint8ClampedArray;
  /** How brightly the lamps burn. At 1 they are as they were drawn, at dusk. */
  power = 1;
  alpha = 1;
  /** Relights a colour chosen at dusk. Null while the colours are meant as they are. */
  private wash: ((c: Pixel) => Pixel) | null = null;
  private readonly washed = new Map<string, Pixel>();

  constructor(private readonly land: Surface) {
    super(land.width, land.height);
    this.foot = Infinity;
  }

  /** The hour changed, or the colours are to be taken as they are. */
  relight(wash: ((c: Pixel) => Pixel) | null): void {
    this.wash = wash;
    this.washed.clear();
  }
  /** Draws with the colours just as they are given. */
  plainly(paint: () => void): void {
    const { wash } = this;
    this.wash = null;
    paint();
    this.wash = wash;
  }

  private readonly tint = (hex: string): Pixel => {
    if (!this.wash) return read(hex);
    let c = this.washed.get(hex);
    if (!c) this.washed.set(hex, (c = this.wash(read(hex))));
    return c;
  };

  private put(c: Colour, reader: (hex: string) => Pixel, strength: number, x: number, y: number, w: number, h: number): void {
    const { pixels, foot } = this,
      feet = this.land.feet;
    const fade = typeof c === 'string' ? null : c;
    let pixel = fade ? null : reader(c as string),
      last = NaN;
    this.each(x, y, w, h, (i, row) => {
      if (feet[i] > foot) return;
      if (fade && row !== last) {
        pixel = along(fade, row, reader);
        last = row;
      }
      const a = pixel![3] * strength,
        p = 4 * i;
      pixels[p] += (pixel![0] - pixels[p]) * a;
      pixels[p + 1] += (pixel![1] - pixels[p + 1]) * a;
      pixels[p + 2] += (pixel![2] - pixels[p + 2]) * a;
    });
  }

  rect(c: Colour, x: number, y: number, w = 1, h = 1): void {
    this.put(c, this.tint, this.alpha, x, y, w, h);
  }
  glowing(off: string, on: Colour, x: number, y: number, w = 1, h = 1): void {
    if (this.power < 1) this.rect(off, x, y, w, h);
    if (this.power > 0) this.put(on, read, this.alpha * Math.min(1, this.power), x, y, w, h);
  }
  glow(c: string, x: number, y: number, r: number, power = 0.55, flatten = 1): void {
    const bright = power * this.power * this.alpha;
    if (bright < 0.01) return;
    const [red, green, blue] = read(c);
    const [u, v] = this.placed(Math.round(x), Math.round(y));
    const { w, h, k } = disc(r, flatten);
    const { pixels, foot, width, height } = this,
      feet = this.land.feet;
    for (let j = -h, n = 0; j <= h; j++)
      for (let i = -w; i <= w; i++, n++) {
        const s = u + i,
          t = v + j;
        if (!k[n] || s < 0 || t < 0 || s >= width || t >= height) continue;
        const at = t * width + s;
        // Lamplight spills a little over whatever is just in front of it, and no further.
        if (feet[at] > foot + 8) continue;
        pixels[4 * at] += red * k[n] * bright;
        pixels[4 * at + 1] += green * k[n] * bright;
        pixels[4 * at + 2] += blue * k[n] * bright;
      }
  }
}
