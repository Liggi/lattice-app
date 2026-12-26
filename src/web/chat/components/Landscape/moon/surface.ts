import { lattice } from '../art/engine';
import { along, falloff, read, Brush, type Colour, type Pixel } from './brush';

/** What shows where nothing has been built. Rock is 1 to 5, from the far range to the shore. */
export const SKY = 0,
  WATER = 9;
/** The first row of the lake. What stands above it is mirrored below. */
export const SHORE = 231;

/** The light on a rock face, darkest first. A crack is darker than any shade. */
export const [shade, dim, grey, light, rim, crack] = [0, 1, 2, 3, 4, 5];

/** What a pixel needs to be lit. */
export type View = Pick<Surface, 'ground' | 'tone' | 'paint' | 'facing' | 'lit' | 'round' | 'halo' | 'air' | 'edge' | 'floor'>;

/** A level top, as `level` has it. */
export const HIGH = 3;

/** Something that throws a shadow over level ground: the middle of its foot, half its width, its height, and how much it narrows. */
export interface Cast {
  x: number;
  y: number;
  r: number;
  h: number;
  taper: number;
}

/** Which way the outline of something faces, for the light that catches it from behind. */
export const TOP = 1,
  WEST = 2,
  EAST = 4;

/** A picture drawn once, and lit afterwards. The brushes above it work in the
 * colours of dusk. This keeps the rock, the water, the buildings and the lamps
 * apart, so any hour can light them without drawing the town again. */
export class Surface extends Brush {
  readonly ground: Uint8Array;
  /** Six steps of light on the rock with the sun in the west, plus eight for each step with it in the east. */
  readonly tone: Uint8Array;
  /** Everything built, planted or shaded, over the ground. */
  readonly paint: Uint8ClampedArray;
  readonly facing: Int8Array;
  /** Lit windows and bulbs, and which of three rounds of the evening switches each on. */
  readonly lit: Uint8ClampedArray;
  readonly round: Uint8Array;
  /** Lamplight in the air and on whatever is near. */
  readonly halo: Float32Array;
  readonly owner: Uint8Array;
  /** How much of the low mist lies in front of it. */
  readonly air: Uint8Array;
  /** Outlines that light from behind can catch. */
  readonly edge: Uint8Array;
  /** Level ground, which takes shadows. */
  readonly floor: Uint8Array;
  /** The row where whatever is here stands, or 0 for the ground itself. */
  readonly feet: Uint16Array;
  /** Water only: the rock or wall that meets the water above here, by its last row. 0 is the far shore. */
  readonly bank: Uint16Array;
  /** Drawn since the lake took its reflection. */
  readonly later: Uint8Array;
  readonly casts: Cast[] = [];
  /** The view the lake reflects, before anything stood in front of it. */
  view: View | null = null;
  /** Whose artwork is being drawn, by its number in the pointer's map. */
  place = 0;
  /** Not 0 while what is being drawn is level ground. `HIGH` is the flat top of something: snow lies on it, but it has an outline like anything else. */
  level = 0;

  constructor(width: number, height: number) {
    super(width, height);
    const n = width * height;
    this.ground = new Uint8Array(n);
    this.tone = new Uint8Array(n);
    this.paint = new Uint8ClampedArray(4 * n);
    this.facing = new Int8Array(n);
    this.lit = new Uint8ClampedArray(4 * n);
    this.round = new Uint8Array(n);
    this.halo = new Float32Array(3 * n);
    this.owner = new Uint8Array(n);
    this.air = new Uint8Array(n);
    this.edge = new Uint8Array(n);
    this.floor = new Uint8Array(n);
    this.feet = new Uint16Array(n);
    this.bank = new Uint16Array(n);
    this.later = new Uint8Array(n);
  }

  override rect(c: Colour, x: number, y: number, w = 1, h = 1): void {
    const { paint, lit, halo } = this;
    const fade = typeof c === 'string' ? null : c;
    let pixel: Pixel | null = fade ? null : read(c as string),
      row = NaN;
    this.each(x, y, w, h, (i, v) => {
      if (fade && v !== row) {
        pixel = along(fade, v);
        row = v;
      }
      const [r, g, b, a] = pixel!;
      const k = 4 * i,
        under = (paint[k + 3] / 255) * (1 - a),
        all = a + under;
      if (!all) return;
      paint[k] = (r * a + paint[k] * under) / all;
      paint[k + 1] = (g * a + paint[k + 1] * under) / all;
      paint[k + 2] = (b * a + paint[k + 2] * under) / all;
      paint[k + 3] = all * 255;
      lit[k + 3] *= 1 - a;
      for (let j = 3 * i; j < 3 * i + 3; j++) halo[j] *= 1 - a;
      if (a > 0.5) {
        this.facing[i] = this.side * 127;
        this.feet[i] = this.foot;
        this.floor[i] = this.level;
      }
      if (a > 0.74) this.owner[i] = this.place;
      this.later[i] = 1;
    });
  }

  /** The fresh ground is opaque: whatever stood here is behind it now. */
  rock(layer: number, evening: number, morning: number, x: number, y: number, w = 1, h = 1): void {
    this.each(x, y, w, h, (i) => {
      this.bare(i, layer);
      this.tone[i] = evening + 8 * morning;
      this.feet[i] = this.foot;
    });
  }
  /** The light side of the rock differs between morning and evening; everything else about it is shared. */
  relief(evening: number | null, morning: number | null, x: number, y: number, w: number, h: number): void {
    this.each(x, y, w, h, (i) => {
      const was = this.tone[i];
      this.tone[i] = (evening ?? was & 7) + 8 * (morning ?? was >> 3);
    });
  }
  /** Mist lying in front of a run of pixels, up to 255. */
  mist(amount: number, x: number, y: number, w = 1, h = 1): void {
    this.each(x, y, w, h, (i) => (this.air[i] = amount));
  }
  reflect(): void {
    this.outline(SHORE);
    const n = SHORE * this.width;
    this.view = {
      ground: this.ground.slice(0, n),
      tone: this.tone.slice(0, n),
      paint: this.paint.slice(0, 4 * n),
      facing: this.facing.slice(0, n),
      lit: this.lit.slice(0, 4 * n),
      round: this.round.slice(0, n),
      halo: this.halo.slice(0, 3 * n),
      air: this.air.slice(0, n),
      edge: this.edge.slice(0, n),
      floor: this.floor.slice(0, n),
    };
    this.later.fill(0);
  }
  /** Finds every outline of something built or planted that stands well in front of what is behind it. */
  outline(rows = this.height): void {
    const { width, feet, paint, edge, floor } = this;
    const near = (i: number): number => (paint[4 * i + 3] > 127 && (!floor[i] || floor[i] === HIGH) ? feet[i] : 0);
    for (let y = 1; y < rows; y++)
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        // Stones laid side by side on our own bank are only a step apart, and each would catch its own bright line.
        const own = near(i) - (feet[i] > 409 ? 16 : 6);
        const [west, east] = [near(i - 1) < own, near(i + 1) < own];
        // A strand no wider than a pixel has no outline to catch the light: it would only turn into a bright wire.
        edge[i] = own < 0 || (west && east) ? 0 : (near(i - width) < own ? TOP : 0) + (west ? WEST : 0) + (east ? EAST : 0);
      }
  }
  water(i: number): void {
    this.bare(i, WATER);
    this.feet[i] = 0;
  }
  private bare(i: number, ground: number): void {
    this.ground[i] = ground;
    this.paint[4 * i + 3] = 0;
    this.lit[4 * i + 3] = 0;
    this.halo.fill(0, 3 * i, 3 * i + 3);
    this.owner[i] = 0;
    this.air[i] = 0;
    this.floor[i] = 0;
    this.later[i] = 1;
  }
  cast(x: number, y: number, r: number, h: number, taper = 0): void {
    const [u, v] = this.placed(x, y);
    this.casts.push({ x: u, y: v, r, h, taper });
  }

  override glowing(off: string, on: Colour, x: number, y: number, w = 1, h = 1): void {
    this.rect(off, x, y, w, h);
    const round = Math.floor(lattice(...this.placed(Math.round(x), Math.round(y))) * 3);
    this.each(x, y, w, h, (i, row) => {
      this.lit.set(typeof on === 'string' ? read(on) : along(on, row), 4 * i);
      this.lit[4 * i + 3] = 255;
      this.round[i] = round;
    });
  }

  override glow(c: string, x: number, y: number, r: number, power = 0.55, flatten = 1): void {
    const [red, green, blue] = read(c);
    const [u, v] = this.placed(x, y);
    for (let j = Math.max(0, Math.floor(v - r * flatten)); j < Math.min(this.height, v + r * flatten); j++)
      for (let i = Math.max(0, Math.floor(u - r)); i < Math.min(this.width, u + r); i++) {
        const k = falloff(Math.hypot(i + 0.5 - u, (j + 0.5 - v) / flatten) / r) * power;
        if (!k) continue;
        const at = 3 * (j * this.width + i);
        this.halo[at] += red * k;
        this.halo[at + 1] += green * k;
        this.halo[at + 2] += blue * k;
      }
  }

  /** Draws one place's artwork with a sequence of its own, so its neighbours never change its shape. */
  as(place: number, rand: () => number, paint: (b: Surface) => void): void {
    const { rand: shared } = this;
    this.place = place;
    this.rand = rand;
    paint(this);
    this.rand = shared;
    this.place = 0;
  }
}
