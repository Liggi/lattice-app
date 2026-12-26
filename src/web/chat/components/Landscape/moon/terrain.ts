import { clamp, lattice, lerp, noise, random } from '../art/engine';
import type { Brush, Point } from './brush';
import { black, crag, navy, purple, rose, violet } from './rock';
import { SHORE, WATER, type Surface } from './surface';

/** Lights and roofs too far off to tell apart. */
function city(b: Brush, x0: number, x1: number, y: number, h: number, colour: string): void {
  for (let x = x0; x < x1; x += b.int(3, 7)) {
    const roof = y - b.int(4, Math.round(h * (0.27 + noise(x / 18, y))));
    const w = b.int(3, 10);
    b.rect(colour, x, roof, w, y - roof);
    b.rect('#ffb48e8c', x, roof, w);
    b.rect('#12154373', x, roof + 1, 2, y - roof - 1);
    if (b.rand() < 0.2) {
      b.rect(colour, x + 2, roof - 7, 1, 7);
      b.rect('#ffb19a', x + 2, roof - 7);
    }
    for (let k = 0; k < 3; k++)
      b.glowing('#585479', b.pick(['#ffcea4', '#ff7d76', '#e1a4a9', '#87c2d4']), x + b.int(0, w - 2), b.int(roof + 2, y - 1), b.int(1, 2));
  }
}

export function horizon(b: Surface): void {
  // The cliffs keep the skyline that was chosen for them, whatever the sky draws first.
  b.rand = random(1678426456);
  crag(
    b,
    rose,
    235,
    [
      [-5, 140], [35, 155], [67, 134], [72, 135], [75, 124], [81, 125], [87, 144], [106, 157], [126, 147], [143, 168], [175, 147], [191, 146],
      [194, 132], [204, 141], [219, 169], [246, 180], [259, 174], [269, 166], [280, 159], [281, 146], [298, 144], [300, 135], [307, 143], [309, 158],
      [332, 165], [335, 134], [354, 129], [380, 163], [396, 173], [401, 158], [409, 155], [416, 183], [430, 194], [447, 189], [465, 170], [513, 157],
      [545, 131], [554, 124], [566, 128], [579, 160], [589, 156], [600, 141],
    ],
    { grain: [1, 3], rough: 4, shelves: [0.3, 0.55], mist: 0.8, reach: 0.75 },
  );
  crag(
    b,
    violet,
    238,
    [
      [0, 152], [29, 161], [42, 146], [60, 164], [69, 178], [87, 172], [103, 181], [143, 162], [153, 161], [162, 189], [173, 183], [198, 192],
      [209, 181], [235, 198], [266, 183], [279, 185], [289, 167], [296, 170], [300, 184], [332, 173], [376, 177], [392, 183], [406, 195], [415, 202],
      [441, 213], [462, 197], [477, 193], [481, 177], [486, 174], [490, 156], [503, 153], [509, 177], [525, 183], [565, 152], [583, 148], [600, 132],
    ],
    { grain: [2, 3], rough: 4, shelves: [0.32, 0.62], mist: 0.72, reach: 0.7 },
  );
  city(b, 168, 326, 235, 18, '#563975');
  city(b, 378, 486, 231, 13, '#6a4477');
  crag(
    b,
    purple,
    249,
    [
      [-5, 115], [8, 128], [15, 136], [23, 165], [43, 162], [48, 142], [55, 144], [65, 180], [85, 188], [89, 202], [156, 215], [171, 208],
      [182, 185], [188, 185], [191, 173], [199, 176], [201, 195], [207, 198], [209, 211], [233, 221], [268, 232], [284, 251],
    ],
    { grain: [2, 5], rough: 4, shelves: [0.3, 0.52, 0.76], scree: 9, mist: 0.6 },
  );
  b.reflect();
  for (let i = SHORE * b.width; i < b.ground.length; i++) b.water(i);
  island(b);
  crag(
    b,
    navy,
    282,
    [[452, 281], [465, 264], [477, 245], [498, 237], [529, 213], [549, 197], [568, 185], [573, 158], [586, 148], [602, 152]],
    { grain: [3, 6], shelves: [0.3, 0.55, 0.78], scree: 10, mist: 0.4, reach: 0.5, foot: (x) => 280 + noise(x / 9, 5) * 4 },
  );
  crag(
    b,
    navy,
    292,
    [
      [-5, 190], [36, 165], [52, 204], [110, 219], [164, 214], [185, 211], [203, 222], [226, 211], [234, 208], [242, 234], [248, 241], [258, 264], [277, 288],
    ],
    { grain: [3, 7], shelves: [0.26, 0.5, 0.74], scree: 12, mist: 0.4, reach: 0.5, foot: (x) => 286 + noise(x / 9, 8) * 5 },
  );
}

/** The stack the observatory stands on: a neck of rock over a hanging garden, and a broad foot in the lake. */
function island(b: Surface): void {
  const water = (x: number): number => 255 + Math.round(noise(x / 7, 31) * 4 - Math.abs(x - 346) / 40);
  crag(
    b,
    purple,
    258,
    [
      [274, 256], [282, 247], [290, 240], [297, 226], [304, 217], [312, 208], [320, 205], [396, 205], [401, 212], [406, 226], [411, 231], [415, 243], [424, 250], [431, 256],
    ],
    { grain: [3, 6], rough: 4, shelves: [0.42, 0.74], scree: 13, mist: 0.3, reach: 0.4, foot: water },
  );
  crag(
    b,
    purple,
    212,
    [
      [317, 209], [321, 198], [325, 190], [327, 178], [331, 172], [333, 160], [337, 157], [385, 157], [388, 167], [391, 171], [393, 184], [398, 193], [403, 209],
    ],
    { grain: [3, 5], rough: 3, shelves: [0.34, 0.68], scree: 5 },
  );
}

/** Level ground. The further back it lies the more light it has. */
function ground(b: Surface, top: number, base: number, near: boolean, outline: Point[]): void {
  const back = near ? '#5d4b70' : '#725c80',
    front = near ? '#322c52' : '#40375e';
  b.level = 1;
  b.poly(b.grad(top, base - top, back, front), ...outline);
  b.level = 0;
  const [l, r] = [Math.min(...outline.map(([x]) => x)), Math.max(...outline.map(([x]) => x))];
  const on = (x: number, y: number): boolean => x >= 0 && x < b.width && b.floor[y * b.width + x] > 0 && b.foot === 0;
  // Dust, drifted in long low patches, and pebbles.
  for (let y = top; y < base; y++)
    for (let x = Math.max(0, l); x < Math.min(b.width, r); x++) {
      if (!on(x, y)) continue;
      const n = noise(x / 15, y / 3.4 + 60) * 0.62 + noise(x / 5, y / 1.6 + 9) * 0.38;
      const c = n > 0.7 ? '#ad7f8f66' : n > 0.6 ? '#ad7f8f36' : n < 0.3 ? '#1a1a3f66' : n < 0.38 ? '#1a1a3f36' : null;
      b.level = 1;
      if (c) b.rect(c, x, y);
      if (lattice(x, y * 3) > 0.991) {
        b.rect('#d9a292', x, y);
        b.rect('#1a1a3f', x, y + 1, 2);
      }
      b.level = 0;
    }
}

interface Shelf {
  /** The far edge of the level ground. */
  top: number;
  /** The near edge, from left to right. */
  outline: Point[];
  /** Where the near cliff meets the water. */
  foot: number;
  near?: boolean;
  /** The side that turns away from us into the lake: its far corner, and how far out into the water it runs there and here. */
  side?: { at: Point; far: Point; near: Point };
}

/** A terrace of rock standing in the lake. */
export function shelf(b: Surface, { top, outline, foot, near = false, side }: Shelf): void {
  const layer = near ? black : navy;
  const water = (x: number): number => foot + Math.round(noise(x / 8, foot) * 6 - 3);
  if (side) {
    const corner = side.at[0] > outline[0][0] + 40 ? outline[outline.length - 1] : outline[0];
    const [from, to] = side.far[0] < side.near[0] ? [side.far, side.near] : [side.near, side.far];
    const reach = (x: number): number => lerp(from[1], to[1], clamp((x - from[0]) / (to[0] - from[0]))) + noise(x / 4, 77) * 5 - 2;
    // It breaks up into stumps where it runs out into the water.
    const out = Math.sign(side.near[0] - side.at[0]);
    const ends: Point[] = [side.at, corner, [side.near[0], corner[1] + 13], [side.near[0] + out * 5, side.near[1] - 11], [side.near[0] + out * 11, side.near[1] - 2]];
    ends.sort((a, c) => a[0] - c[0]);
    crag(b, layer, foot, ends, { grain: [3, 5], shelves: [0.4, 0.7], scree: 6, foot: reach });
  }
  // The front runs out as far as the side does.
  const front = side ? [...outline, [side.near[0], (side.near[0] < outline[0][0] ? outline[0] : outline[outline.length - 1])[1] + 13] as Point].sort((a, c) => a[0] - c[0]) : outline;
  crag(b, layer, foot, front, { grain: [3, 7], rough: 3, shelves: [0.32, 0.62], scree: 9, foot: water });
  const [first] = outline,
    last = outline[outline.length - 1];
  const back: Point[] = side && side.at[0] > first[0] + 40 ? [side.at, [first[0] + 25, top]] : side ? [[last[0], top], side.at] : [[last[0] - 18, top], [first[0] + 25, top]];
  ground(b, top, Math.max(...outline.map(([, y]) => y)) + 1, near, [...outline, ...back]);
  // The lip: worn blocks, with grit and moss between them.
  for (let i = 1; i < outline.length; i++) {
    const [a, c] = [outline[i - 1], outline[i]];
    for (let x = a[0]; x < c[0]; ) {
      const w = b.int(2, 7),
        y = Math.round(lerp(a[1], c[1], (x - a[0]) / (c[0] - a[0]))) + b.int(-1, 1);
      if (b.rand() < 0.86) {
        b.foot = y;
        b.rect(near ? '#2a2548' : '#362e58', x, y, w, 3);
        b.rect(near ? '#6d4a68' : '#96697f', x, y - 1, w - 1, 1);
        b.rect(near ? '#a8697a' : '#cf917f', x, y - 1, b.int(1, 2), 1);
        b.foot = 0;
      }
      x += w;
    }
  }
}

/** Finds where the banks meet the water, for the lake to mirror them. */
export function meet(b: Surface): void {
  const { width, height, ground: kind, paint, bank } = b;
  for (let x = 0; x < width; x++) {
    let last = 0;
    for (let y = SHORE + 1; y < height; y++) {
      const i = y * width + x;
      if (kind[i] === WATER && paint[4 * i + 3] < 128) bank[i] = last;
      else last = y;
    }
  }
}

export function grass(b: Brush, x: number, y: number, w: number, scale: number, colour = 0): void {
  const palette = [
    ['#101b38', '#103453', '#135569', '#32817c', '#83b889'],
    ['#241637', '#48204c', '#823255', '#bc475d', '#ff8765'],
    ['#0b1029', '#161838', '#242449', '#403462', '#815076'],
  ][colour];
  const { foot } = b;
  b.foot = y + scale;
  for (let i = 0; i < (w / scale) * 1.9; i++) {
    const xx = x + b.int(0, w),
      s = b.int(scale, scale * 3),
      yy = y + b.int(-scale, scale);
    b.oval(palette[0], xx, yy, s, scale);
    for (let j = 0; j < 9; j++) {
      const a = xx + b.int(-s, s),
        v = yy - (s - Math.abs(a - xx)) * 0.65 - b.int(0, scale);
      b.oval(palette[1], a, v, scale, scale);
      b.oval(palette[2], a + 1, v - 0.5 * scale, scale * 0.9, scale * 0.77);
      if (j % 2) b.rect(palette[b.int(3, 4)], a, v - scale, scale, 1);
    }
  }
  b.foot = foot;
}

export function coralTree(b: Surface, x: number, y: number, size: number, teal = false): void {
  const c = teal
    ? ['#141c3f', '#124058', '#13626d', '#328e89', '#6fcea2', '#c0e4aa']
    : ['#251742', '#591e4a', '#9b3155', '#d4515a', '#fb805e', '#ffc37d'];
  const w = size * 0.43;
  b.foot = y;
  b.cast(x, y, w * 0.9, size, 0.1);
  b.line(c[0], x, y, x + 1, y - size * 0.86, 2, 1);
  b.line(c[3], x + 2, y, x + 2, y - size * 0.8);
  for (let i = 0; i < 14; i++) {
    const t = b.rand() * 0.81;
    const u = x + (b.rand() - 0.5) * w * (1.8 - t),
      v = y - size * (0.34 + t);
    b.line(c[0], x, y - size * 0.27, u, v);
    const r = size * (0.09 + b.rand() * 0.13);
    b.oval(c[0], u, v, r + 1, r * 0.82 + 1);
    b.oval(c[1], u, v, r, r * 0.82);
    b.oval(c[2], u + 1, v - 1, r * 0.9, r * 0.69);
    b.oval(c[3], u + r * 0.2, v - r * 0.39, r * 0.78, r * 0.45);
    for (let j = 0; j < 9; j++) b.rect(c[b.int(3, 5)], u + b.int(0, r), v - b.int(1, r * 0.83), b.int(1, 2));
  }
  b.foot = 0;
}
