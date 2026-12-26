import type { Ground, Point, Range, Sheet } from '../art/types';
import type { Scene } from '../scene';
import { FRONT, ID, UP, bend, clamp, inside, lattice, noise, random, sheet } from '../art/engine';
import { brushes } from '../art/brushes';
import { carpentry } from '../art/buildings';
import { nearPath, scale } from '../art/land';
import { mountains } from '../art/mountains';
import { flora } from '../art/trees';
import { TALL, WIDE, strip } from './strip';

/* ---- New Project: the village, seen from the meadow below it ----
   Rows are counted from the top of the strip; T turns them into Home's. */
const T = 216;

const RANGES: Range[] = [
  {
    name: 'beyond',
    base: T + 114,
    tilt: 0.06,
    z: [0, 110],
    far: [128, 154],
    list: [
      {
        p: [
          [120, 60, 62], [150, 60, 72], [166, 60, 78], [178, 58, 86], [184, 60, 92], [192, 60, 84], [200, 58, 75], [208, 58, 71],
          [216, 60, 78], [224, 60, 86], [232, 58, 79], [244, 60, 72], [258, 60, 80], [280, 60, 74], [330, 60, 70],
        ],
        s: [1.3, 1.3],
        k: 20,
        g: 8,
      },
      { p: [[184, 60, 92], [189, 42, 72], [185, 22, 50]], s: [1.3, 1.3], k: 16, g: 8 },
      { p: [[224, 60, 86], [220, 40, 66], [226, 20, 48]], s: [1.3, 1.3], k: 16, g: 8 },
    ],
  },
  {
    name: 'massif',
    base: T + 114,
    tilt: 0.1,
    z: [0, 124],
    far: [54, 86],
    list: [
      /* the summit on the left, and the long shoulder that runs down behind the roofs */
      {
        p: [
          [-30, 104, 64], [-10, 106, 73], [4, 106, 82], [14, 105, 88], [21, 104, 84], [31, 104, 75], [42, 104, 71], [52, 104, 77],
          [62, 102, 86], [70, 101, 94], [77, 100, 99], [82, 99, 101], [88, 98, 92], [97, 98, 86], [106, 96, 84], [115, 95, 76],
          [126, 95, 69], [138, 95, 72], [146, 94, 74], [154, 92, 66], [166, 88, 56], [178, 82, 44],
        ],
        s: [1.75, 1.85],
        k: 17,
        g: 6,
      },
      { p: [[82, 99, 101], [79, 86, 88], [87, 74, 75], [81, 60, 64], [89, 44, 50], [86, 26, 36]], s: [1.75, 1.9], k: 15, g: 6 },
      { p: [[106, 96, 84], [114, 82, 69], [110, 66, 56], [118, 48, 42]], s: [1.6, 1.8], k: 13, g: 6 },
      { p: [[62, 102, 86], [55, 86, 73], [60, 68, 60], [52, 46, 46]], s: [1.8, 1.6], k: 13, g: 6 },
      { p: [[14, 105, 88], [22, 88, 73], [15, 66, 58], [24, 44, 44]], s: [1.6, 1.8], k: 14, g: 6 },
      { p: [[42, 104, 71], [37, 84, 60], [43, 62, 48]], s: [1.6, 1.6], k: 13, g: 7 },
      { p: [[146, 94, 74], [141, 74, 60], [147, 50, 46]], s: [1.6, 1.7], k: 13, g: 7 },
      /* the slope that closes the valley on the right */
      {
        p: [
          [366, 84, 110], [344, 86, 102], [332, 88, 92], [322, 90, 96], [312, 90, 87], [302, 88, 79], [290, 88, 76], [278, 86, 65],
          [266, 84, 55], [252, 80, 44],
        ],
        s: [1.7, 1.7],
        k: 16,
        g: 6,
      },
      { p: [[322, 90, 96], [314, 70, 78], [320, 50, 62], [312, 30, 46]], s: [1.6, 1.8], k: 14, g: 6 },
      { p: [[290, 88, 76], [284, 66, 62], [290, 40, 46]], s: [1.6, 1.7], k: 13, g: 7 },
    ],
  },
];

/* one lane climbs to the chapel; another runs along the valley and crosses it */
const LANE = [[184, 82], [177, 74], [166, 68], [160, 62], [168, 57], [184, 54], [196, 51]],
  WEST = [[164, 62], [138, 62], [108, 61], [78, 63], [40, 65], [-4, 63]],
  EAST = [[172, 71], [204, 68], [238, 65], [276, 66], [324, 62]];
const FIELDS = [
  [[6, 46], [44, 43], [56, 51], [12, 55]],
  [[60, 43], [96, 42], [100, 47], [64, 49]],
  [[268, 43], [308, 41], [316, 49], [274, 52]],
];
/* across, row, which way it faces, which of the house patterns, and whether its chimney is lit */
const HOUSES: [x: number, row: number, flip: number, pattern: number, smoking?: boolean][] = [
  [68, 54, 0, 1, true], [118, 53, 1, 2], [232, 54, 0, 0], [148, 51, 1, 14, true], [92, 59, 0, 3], [262, 58, 1, 5],
  [142, 61, 1, 0], [212, 63, 0, 4, true], [110, 72, 1, 13, true], [228, 75, 0, 8], [60, 70, 0, 7],
];
const CHAPEL = [196, 51],
  LAMPS = [[172, 66], [186, 57]],
  HAY = [[22, 50], [32, 48], [42, 51], [290, 47], [300, 46]];
const SPRUCES = [
    [180, 48, 17], [174, 50, 13], [222, 48, 19], [246, 50, 22], [252, 52, 16], [82, 49, 17], [104, 49, 15], [286, 56, 24], [294, 58, 18],
    [280, 58, 14], [24, 60, 22], [16, 62, 28], [34, 61, 15], [300, 72, 24], [310, 75, 32],
  ],
  LARCHES = [[130, 50, 16], [276, 54, 18], [44, 58, 17]],
  ORCHARD = [[84, 66, 4], [170, 53, 3], [182, 60, 4], [248, 66, 4], [262, 71, 5], [284, 73, 4], [132, 68, 3], [40, 73, 5], [196, 73, 3]],
  BUSHES = [
    [96, 62, 2], [128, 64, 2], [160, 54, 2], [190, 64, 2], [222, 66, 2], [74, 73, 3], [146, 76, 3], [24, 74, 3], [318, 68, 3], [270, 63, 2],
  ];

/* where the wood stops and the meadows begin */
const brow = bend([[0, 37], [50, 41], [110, 45], [180, 47], [240, 45], [290, 41], [320, 37]]);
/* the lie of the land, for its slope only: a knoll under the chapel and a gentle fall to either side */
const rise = (x: number, r: number) =>
  9 * Math.exp(-(((x - 196) / 40) ** 2 + ((r - 54) / 9) ** 2)) + (noise(x / 60 + 3, r / 16) - 0.5) * 12 - 0.05 * Math.abs(x - 170);
const lean = (x: number, r: number) => {
  const gx = (rise(x + 1.5, r) - rise(x - 1.5, r)) / 3,
    gy = (rise(x, r + 1.5) - rise(x, r - 1.5)) / 3,
    l = Math.hypot(gx * 1.6, 1, gy);
  return [(-gx * 1.6) / l, clamp((1 + Math.min(0, gy) * 0.3) / l, 0.2, 0.97)];
};

function meadows({ at, put }: Sheet) {
  for (let r = 30; r < TALL; r++)
    for (let x = 0; x < WIDE; x++) {
      const y = r + T,
        edge = brow(x) + (noise(x / 7, 2) - 0.5) * 3;
      if (r < edge) {
        /* dark between the trunks */
        if (r > edge - 8) {
          at(y, 46);
          put(x, y, ID.spruce, UP, -1.6);
        }
        continue;
      }
      at(y, Math.round((1 - clamp((r - 36) / 16)) * 34));
      const half = 1.5 + clamp((r - 34) / 44) * 2.6,
        patch = noise(x / 26 + 3, r / 7),
        lane = Math.min(nearPath(LANE, x, r), nearPath(WEST, x, r) * 1.2, nearPath(EAST, x, r) * 1.15);
      let m = ID.grass,
        face = lean(x, r),
        t = patch > 0.62 ? 0.5 : patch < 0.34 ? -0.5 : 0;
      if (lattice(x >> 1, r) > 0.95 && noise(x / 18, r / 7) > 0.45) t += noise(x, 9) > 0.5 ? 0.9 : -0.8;
      for (const field of FIELDS) {
        if (!inside(field, x + 0.5, r + 0.5)) continue;
        const [[a, b], [c, d]] = field,
          furrow = Math.floor((r - ((x - a) * (d - b)) / (c - a) - b) / 2),
          border = !inside(field, x + 0.5, r + 1.8) || !inside(field, x - 1.4, r + 0.5);
        m = border ? ID.grass : ID.meadow;
        t = border ? -0.8 : furrow % 2 ? 0.4 : -0.25;
      }
      if (lane < half + noise(x / 3, r / 2) * 1.3) {
        m = ID.earth;
        t = lane > half - 0.9 ? -0.7 : 0.35 + (lattice(x >> 1, r) > 0.92 ? -0.6 : 0);
        face = UP;
      } else if (lane < half + 2.2) t -= 0.5;
      put(x, y, m, face, t - Math.max(0, r - 73) * 0.17);
    }
}

/* Home's church, built smaller so that its spire stands clear of the roofs and still fits under the sky */
function chapel(s: Sheet, x: number, y: number) {
  const { put, at, box, line, shade, lamp } = s,
    A = [-0.62, 0.2],
    B = [0.7, 0.2];
  at(y);
  shade(x + 7, y + 1, 17, 2.6, 1.2);
  for (let i = 3; i < 21; i++) for (let j = 0; j < 8; j++) put(x + i, y - j, j < 2 ? ID.stone : ID.plaster, B, j > 5 ? -1.6 : 0);
  for (let j = -1; j <= 7; j++)
    for (let i = 3; i <= 19 + j * 0.35; i++)
      put(x + i, y - 14 + j, ID.umber, [0.5, 0.8], (j === -1 ? 1 : j % 3 === 2 ? -0.7 : 0) + (lattice(i, (j / 3) | 0) - 0.5) * 0.8);
  for (const i of [7, 12, 17]) {
    box(x + i, y - 6, 1, 4, ID.glow, FRONT);
    lamp(x + i, y - 4, 7, 0.35);
    lamp(x + i, y + 2, 8, 0.3);
  }
  for (let j = 0; j < 24; j++)
    for (let i = -3; i <= 3; i++)
      put(
        x + i,
        y - j,
        j < 3 ? ID.stone : ID.plaster,
        i <= -1 ? A : B,
        (j === 17 || j === 10 ? -0.8 : 0) + (i === 3 ? 0.4 : 0) + (j > 21 ? -0.8 : 0),
      );
  for (const i of [-2, 1]) box(x + i, y - 22, 1, 4, ID.ink, FRONT, -1);
  box(x - 2, y - 15, 2, 2, ID.cream, A, 1);
  box(x + 1, y - 14, 1, 3, ID.ink, FRONT, -1);
  box(x - 2, y - 4, 2, 4, ID.oldwood, A, -0.6);
  for (let i = -4; i <= 4; i++) put(x + i, y - 24, ID.copper, i < 0 ? A : B, 0.2);
  for (let j = 0; j < 18; j++) {
    const w = Math.round(j < 4 ? 3.4 - j * 0.55 : 1.35 * (1 - (j - 4) / 15) + 0.1);
    for (let i = -w; i <= w; i++)
      put(x + i, y - 25 - j, ID.copper, i < 0 ? [-0.7, 0.4] : [0.7, 0.4], (j % 5 === 4 ? -0.5 : 0) + (i === w ? 0.6 : 0));
  }
  line(x, y - 43, x, y - 46, ID.ochre, [0.5, 0.5], 1);
  put(x - 1, y - 45, ID.ochre, [0.5, 0.5], 1);
  put(x + 1, y - 45, ID.ochre, [0.5, 0.5], 1);
  s.hearth(x + 8, y, 40, 0.4);
}

type Village = Ground & { smokes: Point[] };
function build(): Village {
  const s = sheet(WIDE, TALL, 0, T),
    R = random(5209),
    { put, at, box, line, shade, lamp } = s,
    { sprig, spruce, round, bush } = flora(s, R),
    { house } = carpentry(s, R),
    casts: Point[] = [],
    smokes: Point[] = [];
  mountains(s, RANGES);
  meadows(s);

  /* the wood behind: thick in the hollows, with the meadows running up into it */
  const wood: Point[] = [];
  for (let k = 0; k < 760; k++) {
    const x = R() * WIDE,
      r = 31 + R() * 20,
      edge = brow(x),
      line = edge - 2 - 7 * noise(x / 21, 4) - 3 * noise(x / 8, 7),
      h = (7.5 + (r - 32) * 0.16) * (0.7 + R() * 0.6);
    if (
      r < line ||
      r > edge + 5 * noise(x / 12, 8) ||
      (r < line + 3 && noise(x / 13, r / 6) < 0.45) ||
      FIELDS.some((f) => inside(f, x, r)) ||
      (Math.abs(x - 198) < 15 && r > 43)
    )
      continue;
    wood.push([x, r, h]);
  }
  wood.sort((a, b) => a[1] - b[1]);
  for (const [x, r, h] of wood) {
    at(r + T, Math.round(68 - (r - 32) * 1.5));
    sprig(x, r + T, h, noise(x / 13, r / 8 + 40) > 0.7 ? ID.larch : ID.spruce, (noise(x / 18, r / 6) - 0.5) * 0.8);
  }

  /* everything that stands on the ground, from the back forward */
  const queue: [row: number, raise: (y: number) => void][] = [],
    stand = (row: number, raise: (y: number) => void) => queue.push([row, raise]);
  for (const [x, r, flip, pattern, smoking] of HOUSES) {
    const size = scale(r + T);
    casts.push([x, r + T, 12 * size, 17 * size]);
    stand(r, (y) => {
      const [cx, cy] = house(x, y, flip, pattern);
      if (smoking) smokes.push([cx, cy, size * 0.5, pattern]);
    });
  }
  casts.push([CHAPEL[0], CHAPEL[1] + T, 4, 46], [CHAPEL[0] + 12, CHAPEL[1] + T, 9, 14]);
  stand(CHAPEL[1], (y) => chapel(s, CHAPEL[0], y));
  const conifer = ([x, r, h]: Point, look = {}) => {
    casts.push([x, r + T, h * 0.2, h]);
    stand(r, (y) => {
      shade(x - 1, y + 1, h * 0.2, Math.max(1.4, h * 0.05), 1);
      spruce(x, y, h, look);
    });
  };
  for (const tree of SPRUCES) conifer(tree);
  for (const tree of LARCHES) conifer(tree, { m: ID.larch, wide: 1.15 });
  for (const [x, r, size] of ORCHARD) {
    casts.push([x, r + T, size * 1.1, size * 2.4]);
    stand(r, (y) => {
      shade(x, y + 1, size * 1.3, 1.8, 1);
      round(x, y, size);
    });
  }
  for (const [x, r, size] of BUSHES) stand(r, (y) => bush(x, y, size));
  for (const [x, r] of LAMPS)
    stand(r, (y) => {
      box(x, y - 8, 1, 9, ID.iron, FRONT, 0.2);
      box(x - 1, y - 11, 3, 3, ID.ink, FRONT);
      box(x, y - 11, 1, 2, ID.hot, FRONT);
      line(x - 1, y - 12, x + 1, y - 12, ID.iron, UP, 0.5);
      lamp(x, y - 8, 9, 0.6);
      lamp(x, y + 1, 11, 0.7);
    });
  for (const [x, r] of HAY)
    stand(r, (y) => {
      at(y, 12);
      for (let j = 0; j < 5; j++)
        for (let i = -2 + (j >> 1); i <= 2 - (j >> 1); i++) put(x + i, y - j, ID.hay, i < 0 ? [-0.5, 0.4] : [0.5, 0.5], j === 0 ? -1 : 0);
    });
  queue.sort((a, b) => a[0] - b[0]);
  for (const [row, raise] of queue) {
    at(row + T);
    raise(row + T);
  }

  /* a rail fence and a few flowers nearest us, open where the lane comes through */
  for (let x = 0; x < WIDE; x++) {
    if (x > 168 && x < 194) continue;
    const y = Math.round(76 - 2 * noise(x / 50, 3)) + T;
    at(y, 0);
    if (x % 11 === 3) for (let j = 0; j < 5; j++) put(x, y - j, ID.post, [0.4, 0.3], j === 4 ? 0.6 : -0.4);
    else {
      put(x, y - 3, ID.post, [0, 0.7], -0.4);
      put(x, y - 1, ID.post, [0, 0.4], -1);
    }
  }
  for (let k = 0; k < 90; k++) {
    const x = Math.round(R() * WIDE),
      r = 71 + Math.round(R() * 6);
    if (s.M[r * WIDE + x] !== ID.grass || noise(x / 9, r / 4) < 0.45) continue;
    at(r + T, 0);
    put(x, r + T, [ID.bloom, ID.white, ID.ochre, ID.violet][k % 4], UP, -0.2);
  }
  /* the houses stand closer than on Home, so each warms the street a little less */
  s.W.forEach((warmth, i) => (s.W[i] = warmth * 0.56));
  return { ...s, casts, smokes, snowy: 0 };
}

export const village: Scene = strip({
  top: T,
  horizon: 40,
  gap: 210,
  focus: 151,
  mist: 40,
  bars: [[70, 8, 90, 1, 3], [180, 14, 110, 3, 3], [262, 7, 80, 5, 3], [236, 24, 70, 7, 2], [150, 24, 50, 9, 2]],
  heaps: [[150, 20, 44, 9, 3], [258, 14, 54, 11, 5], [30, 12, 36, 8, 9]],
  build,
  life(g, F, lit, map) {
    const { smoke } = brushes(g, F, lit, map);
    for (const [x, y, size, seed] of map.smokes) smoke(x, y, size, seed, 0.85, y + 40);
  },
});
