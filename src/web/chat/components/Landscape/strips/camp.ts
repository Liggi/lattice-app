import type { Ctx, Ground, Light, Point, Range, Sheet } from '../art/types';
import type { Scene } from '../scene';
import { EMIT, FRONT, ID, RIGHT, UP, bend, canvasOf, clamp, lattice, lerp, mix, noise, random, sheet, smooth } from '../art/engine';
import { brushes } from '../art/brushes';
import { carpentry } from '../art/buildings';
import { mountains } from '../art/mountains';
import { skyColour } from '../art/sky';
import { flora } from '../art/trees';
import { type Still, TALL, WIDE, brushOf, strip } from './strip';

/* ---- New Session: a camp on a point of the lake ----
   The point runs in from the left. Past its end the water opens to the far shore, and the sun goes down there.
   Rows are counted from the top of the strip; T turns them into Home's. */
const T = 250;

const RANGES: Range[] = [
  {
    name: 'head',
    base: T + 38,
    tilt: 0.05,
    z: [0, 70],
    far: [134, 156],
    list: [
      {
        p: [
          [150, 40, 20], [164, 40, 17], [174, 38, 21], [184, 40, 15], [196, 40, 10], [208, 40, 7], [220, 40, 4], [232, 40, 5],
          [244, 40, 9], [254, 38, 14], [266, 40, 18], [330, 40, 26],
        ],
        s: [1.1, 1.1],
        k: 22,
        g: 7,
      },
      { p: [[174, 38, 21], [177, 24, 13], [172, 10, 5]], s: [1.1, 1.1], k: 14, g: 7 },
    ],
  },
  {
    name: 'dome',
    base: T + 108,
    tilt: 0.09,
    z: [0, 120],
    far: [58, 90],
    list: [
      {
        p: [
          [-26, 100, 91], [-2, 102, 85], [12, 102, 78], [26, 102, 74], [38, 101, 79], [49, 100, 77], [60, 99, 79], [70, 98, 85],
          [78, 97, 91], [84, 96, 95], [91, 95, 90], [100, 94, 82], [109, 94, 78], [117, 94, 81], [126, 92, 75], [137, 90, 67],
          [149, 88, 59], [161, 84, 49], [174, 78, 36],
        ],
        s: [1.65, 1.8],
        k: 17,
        g: 6,
      },
      { p: [[84, 96, 95], [80, 82, 82], [88, 68, 69], [82, 52, 56], [90, 36, 44]], s: [1.7, 1.8], k: 15, g: 6 },
      { p: [[117, 94, 81], [124, 78, 68], [119, 60, 56], [126, 42, 44]], s: [1.6, 1.7], k: 14, g: 6 },
      { p: [[38, 101, 79], [45, 84, 67], [39, 62, 54]], s: [1.6, 1.6], k: 14, g: 6 },
      { p: [[70, 98, 85], [61, 80, 71], [67, 60, 57]], s: [1.6, 1.6], k: 13, g: 7 },
      {
        p: [
          [372, 84, 112], [352, 86, 103], [338, 88, 96], [327, 88, 87], [316, 88, 89], [307, 88, 79], [297, 86, 68], [287, 84, 65],
          [276, 82, 52], [264, 78, 38],
        ],
        s: [1.75, 1.7],
        k: 16,
        g: 6,
      },
      { p: [[316, 88, 89], [308, 68, 73], [314, 48, 58]], s: [1.7, 1.7], k: 14, g: 6 },
    ],
  },
];

const FAR_SHORE = 39,
  GAP = 222,
  FIRE = [136, 61],
  ISLET = [282, 51];
/* where the point meets the water, toward us and behind */
const front = bend([
    [0, 69], [18, 72], [40, 73], [58, 69], [72, 66], [86, 68], [104, 71], [122, 70], [142, 67], [164, 65], [182, 62], [196, 57], [206, 52],
    [210, 47],
  ]),
  back = bend([[0, 37], [120, 38], [160, 41], [186, 44], [202, 45], [210, 47]]);
const TENTS: [x: number, row: number, flip: number, cloth: string][] = [
  [104, 58, 1, 'ochre'], [122, 53, 1, 'teal'], [168, 58, 0, 'rust'], [156, 52, 0, 'cream'],
];
const SPRUCES = [
    [2, 50, 31], [9, 47, 22], [15, 52, 17], [44, 48, 25], [50, 46, 18], [55, 52, 32], [62, 49, 20], [36, 46, 14], [90, 46, 16], [96, 49, 25],
    [131, 46, 15], [137, 47, 22], [143, 46, 13], [176, 47, 20], [182, 49, 27], [189, 48, 16], [194, 49, 12], [24, 63, 27], [32, 65, 16],
  ],
  LARCHES = [[48, 56, 17], [103, 48, 18], [170, 46, 14], [18, 62, 14]],
  BUSHES = [[8, 64, 3], [56, 63, 3], [68, 61, 2], [88, 62, 2], [196, 53, 2], [184, 54, 3], [41, 68, 3], [80, 55, 2], [74, 47, 2]];

/* water everywhere to begin with, and the far shore wooded down to it, thinning to nothing where the sun sets */
function lake({ at, put }: Sheet, sprig: ReturnType<typeof flora>['sprig'], R: () => number) {
  for (let r = FAR_SHORE; r < TALL; r++)
    for (let x = 0; x < WIDE; x++) {
      at(r + T);
      put(x, r + T, ID.water, UP);
    }
  const wood: Point[] = [];
  for (let k = 0; k < 1000; k++) {
    const x = R() * WIDE,
      open = smooth(1 - Math.abs(x - GAP) / 52),
      r = FAR_SHORE - R() * lerp(3 + 10 * noise(x / 21, 4), 1.2, open),
      h = lerp(7.4, 3.6, open) * (0.62 + R() * 0.7);
    if (R() < open * 0.5 || (r < 32 && noise(x / 13, r / 6) < 0.42)) continue;
    wood.push([x, r, h, open]);
  }
  wood.sort((a, b) => a[1] - b[1]);
  for (const [x, r, h, open] of wood) {
    at(r + T, Math.round(lerp(72 - (r - 26) * 1.1, 112, open)));
    sprig(x, r + T, h, noise(x / 13, r / 8 + 40) > 0.72 ? ID.larch : ID.spruce, (noise(x / 18, r / 6) - 0.5) * 0.8);
  }
  at(FAR_SHORE + T, 60);
  for (let x = 0; x < WIDE; x++) put(x, FAR_SHORE + T, noise(x / 9, 3) > 0.7 ? ID.rock : ID.wet, FRONT, -1.3);
}

/* the point: turf over a dark wet lip, trodden ground round the fire and a little shingle in front of it */
function point({ at, put }: Sheet) {
  for (let x = 0; x < 212; x++) {
    const edge = front(x) + (noise(x / 6, 2) - 0.5) * 2.4,
      beach = x > 120 && x < 186;
    for (let r = Math.floor(back(x)); r <= edge; r++) {
      const left = edge - r,
        patch = noise(x / 22 + 3, r / 6),
        camp = Math.hypot((x - FIRE[0]) / 54, (r - FIRE[1] + 4) / 12),
        hearth = Math.hypot((x - FIRE[0]) / 22, (r - FIRE[1]) / 5);
      let m = ID.grass,
        face = [clamp((x - 150) / 160, -0.3, 0.45), 0.86],
        t = patch > 0.62 ? 0.5 : patch < 0.36 ? -0.5 : 0;
      if (camp < 1 + (noise(x / 7, r / 4) - 0.5) * 0.4) {
        m = ID.meadow;
        t *= 0.7;
      }
      if (hearth < 0.85 + noise(x / 5, r / 3) * 0.35) {
        m = ID.earth;
        t = -0.2;
      }
      if (left < 1) {
        m = ID.wet;
        face = FRONT;
        t = -0.6;
      } else if (beach && left < 3.6) {
        m = ID.shingle;
        face = UP;
        t = -0.1;
      } else if (left < 2) {
        m = noise(x / 5, r) > 0.55 ? ID.rock : ID.wet;
        face = FRONT;
        t = -0.5;
      } else if (left < 3) t = 0.7;
      if (m === ID.grass && lattice(x >> 1, r) > 0.94) t += noise(x, 9) > 0.5 ? 0.9 : -0.8;
      at(r + T, Math.round(clamp((56 - r) / 18) * 22));
      put(x, r + T, m, face, t);
    }
  }
}

/* a scrap of rock with a few trees on it, out past the point */
function islet({ at, put }: Sheet) {
  const [cx, row] = ISLET;
  at(row + T, 10);
  for (let x = cx - 14; x <= cx + 15; x++) {
    const q = (x - cx) / 15,
      h = Math.round(5.4 * (1 - q * q) ** 0.6 * (0.55 + noise(x / 3.4, 6) * 0.8));
    for (let j = 0; j <= h; j++) {
      const turf = j > h - 1.4 && h > 2;
      put(
        x,
        row + T - j,
        j === 0 ? ID.wet : turf ? ID.grass : ID.rock,
        turf ? [q * 0.5, 0.8] : [clamp(q * 1.6 + (noise(x / 3, 2) - 0.5), -0.8, 0.8), 0.3],
        j === 0 ? -1 : turf ? -0.3 : (noise(x / 2.4, j / 2) - 0.5) * 2.2,
      );
    }
  }
}

/** For each pixel of water: the pixel it mirrors, how far away that is, and how close the nearest shore is. */
type Camp = Ground & { shore: Uint8Array };
function build(): Camp {
  const s = sheet(WIDE, TALL, 0, T),
    R = random(3117),
    { put, at, box, shade } = s,
    { sprig, spruce, bush } = flora(s, R),
    { tent } = carpentry(s, R),
    casts: Point[] = [];
  mountains(s, RANGES);
  lake(s, sprig, R);
  point(s);
  islet(s);

  /* everything that stands on the ground, from the back forward */
  const queue: [row: number, raise: (y: number) => void][] = [],
    stand = (row: number, raise: (y: number) => void) => queue.push([row, raise]);
  const conifer = ([x, r, h]: Point, look = {}) => {
    casts.push([x, r + T, h * 0.2, h]);
    stand(r, (y) => {
      shade(x - 1, y + 1, h * 0.2, Math.max(1.4, h * 0.05), 1);
      spruce(x, y, h, look);
    });
  };
  for (const tree of SPRUCES) conifer(tree);
  for (const tree of LARCHES) conifer(tree, { m: ID.larch, wide: 1.15 });
  for (const [x, r, size] of BUSHES) stand(r, (y) => bush(x, y, size));
  for (const [x, r, flip, cloth] of TENTS) {
    casts.push([x, r + T, 7, 9]);
    stand(r, (y) => tent(x, y, flip, cloth));
  }
  /* a ring of stones and a log on either side */
  stand(FIRE[1], (y) => {
    const [x] = FIRE;
    s.hearth(x, y + 1, 46, 0.85);
    s.hearth(x, y - 8, 90, 0.3);
    shade(x, y + 1, 9, 2.4, 0.8);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2,
        X = x + Math.cos(a) * 4.6,
        Y = y + Math.sin(a) * 1.8;
      put(X, Y, ID.stone, [Math.cos(a) * 0.7, 0.6], 0.4);
      put(X, Y + 1, ID.stone, FRONT, -1);
    }
    for (const [dx, w] of [[-18, 7], [11, 8]]) {
      box(x + dx, y + 3, w, 1, ID.timber, UP, 0.8);
      box(x + dx, y + 4, w, 1, ID.oldwood, FRONT, -0.8);
      put(x + dx + w, y + 4, ID.hay, RIGHT);
    }
  });
  /* a canoe, tied up just off the shingle */
  stand(66, (y) => {
    const x = 186,
      n = 21;
    for (let i = 0; i < n; i++) {
      const end = Math.min(i, n - 1 - i),
        lift = end < 1 ? 3 : end < 2 ? 2 : end < 4 ? 1 : 0,
        deep = end < 1 ? 1 : end < 3 ? 2 : 3;
      put(x + i, y - 1 - lift, ID.cream, UP, -0.2);
      for (let j = 0; j < deep; j++) put(x + i, y - lift + j, ID.red, FRONT, j ? -0.9 : 0);
    }
    for (const seat of [6, 13]) box(x + seat, y - 2, 2, 1, ID.timber, UP, 0.2);
  });
  for (const [dx, h] of [[-8, 9], [-2, 19], [4, 14], [12, 7]])
    stand(ISLET[1] - 3, (y) => {
      at(y, 10);
      spruce(ISLET[0] + dx, y, h);
    });
  queue.sort((a, b) => a[0] - b[0]);
  for (const [row, raise] of queue) {
    at(row + T);
    raise(row + T);
  }
  return { ...s, casts, snowy: 0, shore: mirrors(s) };
}

/* what each piece of water gives back: a near bank and whatever stands on it, or else the far shore and the sky */
function mirrors({ M, Z, SRC, RD }: Sheet) {
  const dry = (i: number) => M[i] !== undefined && M[i] !== ID.water,
    shore = new Uint8Array(WIDE * TALL).fill(99);
  for (let x = 0; x < WIDE; x++) {
    let bank = FAR_SHORE + 1,
      afloat = true;
    for (let r = FAR_SHORE + 1; r < TALL; r++) {
      const i = r * WIDE + x,
        water = M[i] === ID.water;
      if (water && !afloat) bank = r;
      afloat = water;
      if (!water) continue;
      let far = r - bank,
        q = (bank - 1 - far) * WIDE + x;
      if (bank > FAR_SHORE + 1 && (q < 0 || !dry(q) || Z[q] < Math.max(bank - 22, 42) + T)) {
        far = r - FAR_SHORE - 1;
        q = Math.max(0, FAR_SHORE - far) * WIDE + x;
      }
      SRC[i] = Math.max(x, q);
      RD[i] = far;
      for (let k = 1; k < 9; k++)
        if (dry(i - k) || dry(i + k) || dry(i - k * WIDE) || dry(i + k * WIDE)) {
          shore[i] = k - 1;
          break;
        }
    }
  }
  return shore;
}

/* Home's lake at this size: the mirror first, then shallows, ripples, the sun's road, and firelight near the camp */
function water(g: Ctx, F: number, { lit, mirror, orb }: Still, { M, G, UP: height, SRC, RD, shore }: Camp) {
  if (!mirror) return;
  const im = new ImageData(WIDE, TALL),
    calm = { clear: 1, cloud: 0.75, snow: 0.8, rain: 0.45 }[lit.weather],
    rough = lit.weather === 'rain' ? 1.8 : 0.45,
    sky = skyColour(lit, 120),
    glint = lit.moon ? [214, 214, 236] : lit.dir.map((v) => clamp(v * 225, 0, 255)),
    low = lit.moon ? 0.7 : clamp(1.15 - Math.abs(lit.e) / 2.6),
    road = !lit.wet && (lit.isDay || lit.moon) && low > 0.05;
  for (let y = FAR_SHORE; y < TALL; y++) {
    const depth = (y - FAR_SHORE) / 70,
      amp = 0.5 + depth * 3,
      slide = Math.round(
        Math.sin(y * 0.62 + F * 0.04) * amp * 0.42 + Math.sin(y * 0.23 - F * 0.022) * amp * 0.35 + (lattice(y, 3) - 0.5) * amp * rough,
      ),
      veil = lerp(0.88, 0.52, clamp(depth * 1.3)) * calm;
    for (let x = 0; x < WIDE; x++) {
      const i = y * WIDE + x;
      if (M[i] !== ID.water) continue;
      const row = SRC[i] - (SRC[i] % WIDE),
        sx = clamp((SRC[i] % WIDE) + slide, 0, WIDE - 1),
        open = height[row + sx] === 0 && M[row + sx] <= 1,
        disc = !lit.wet && lit.isDay && low > 0.2 && open && Math.hypot(sx - orb.x, row / WIDE - orb.y) < orb.r + 1.5,
        q = row + (disc ? clamp(orb.x + (sx < orb.x ? -1 : 1) * (orb.r + 3), 0, WIDE - 1) : sx),
        o = q * 4,
        n = shore[i];
      let c = mix(lit.shoal, lit.deep, smooth((n + 1) / 9) * 0.7 + depth * 0.4);
      c = mix(c, [mirror[o] * 0.9, mirror[o + 1] * 0.91, mirror[o + 2] * 0.96], veil * (1 - clamp(RD[i] / 110) * 0.3));
      /* a lit tent keeps its colour in the water, drawn down into a broken thread */
      if (lit.lamps > 0.4) {
        const lamp = EMIT.has(M[q]),
          trail = EMIT.has(M[q - WIDE * 3] || 0) || EMIT.has(M[q + WIDE * 3] || 0);
        if ((lamp || trail) && lattice(((x + slide) / 3) | 0, y * 3 + (F >> 4)) > (lamp ? 0.3 : 0.6))
          c = mix(c, [255, 176, 92], (lamp ? 0.6 : 0.36) * lit.lamps * calm);
      }
      /* wind lanes, where the mirror breaks */
      const lane = noise(x / 46 + F * 0.004, y / 4.4) > 0.64,
        ripple = lattice(Math.floor(x / (3 + depth * 6) + lattice(y, 9) * 50), y);
      if (lane) c = mix(c, mix(lit.deep, sky, 0.55), 0.32 * (1 - calm * 0.3));
      if (y % 2 === 0 && ripple > (lane ? 0.865 : 0.955)) c = mix(c, sky, 0.42);
      else if (ripple < 0.02) c = mix(c, lit.deep, 0.4);
      /* the sun's own image breaks into strokes with evening sky between them */
      if (disc) {
        const stroke = lattice(((x + slide + Math.floor(lattice(y, 8) * 7)) / 4) | 0, y * 5 + (F >> 4) * 3);
        if (stroke > (y % 2 ? 0.8 : 0.4) + Math.abs(x - orb.x) / 24) c = mix(c, [255, 196, 120], 0.75);
      }
      if (road) {
        const off = Math.abs(x - orb.x + slide * 0.6) / (3 + (y - FAR_SHORE) * 0.17),
          glitter = lattice(
            ((x + Math.floor(lattice(y, 5) * 9)) / (2 + depth * 4)) | 0,
            y + Math.floor(F / 14 + lattice(y, 4) * 3) * 7,
          );
        if (off < 2.2 && glitter > 0.36 + off * 0.34 + depth * 0.4 + (y % 2) * 0.18) c = mix(c, glint, (0.85 - off * 0.22) * low);
      }
      const warm = Math.max(0, 1 - Math.hypot((x - FIRE[0] + slide) / 20, (y - FIRE[1] - 8) / 11)) * lit.lamps;
      if (warm > 0.04 && lattice(((x + slide) / 3) | 0, y + (F >> 3) * 5) > 0.62 - warm * 0.4) c = mix(c, [255, 150, 72], warm * 0.85 * calm);
      if (n === 0) c = mix(c, lit.deep, 0.35);
      else if (n === 1 && noise(x / 7, y / 3 + F * 0.015) > 0.5) c = mix(c, sky, 0.35);
      const glow = Math.min(1, G[i]) * lit.lamps * (ripple > 0.35 ? 1 : 0.35);
      im.data.set([c[0] + 120 * glow, c[1] + 66 * glow, c[2] + 20 * glow, 255], i * 4);
    }
  }
  const el = canvasOf(WIDE, TALL);
  brushOf(el).putImageData(im, 0, 0);
  g.drawImage(el, 0, 0);
}

function life(g: Ctx, F: number, lit: Light, map: Camp) {
  const { fire, smoke, sitter } = brushes(g, F, lit, map),
    [x, row] = FIRE,
    y = row + T;
  smoke(x, y - 7, 0.42, 2, 0.42, y + 20);
  fire(x, y);
  sitter(x - 14, y + 4, 'violet', 'violet', 1, y + 9);
  sitter(x + 14, y + 4, 'teal', 'teal', -1, y + 9);
}

export const camp: Scene = strip({
  top: T,
  horizon: 38,
  gap: GAP,
  focus: 152,
  mist: 34,
  bars: [[60, 7, 90, 1, 3], [176, 12, 100, 3, 3], [262, 6, 80, 5, 3], [226, 20, 80, 7, 2], [146, 22, 50, 9, 2]],
  heaps: [[150, 17, 40, 8, 3], [246, 12, 56, 11, 5], [200, 24, 30, 6, 8]],
  build,
  water,
  life,
});
