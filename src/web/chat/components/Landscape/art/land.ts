import type { Point, Sheet } from './types';
import { FRONT, H, ID, N, UP, W, bend, clamp, inside, lattice, noise, smooth } from './engine';

/* ---- where things are ---- */
export const rail = (x: number): number => Math.round(300 + 7 * (1 - smooth(x / 215)));
export const QUAY = 313,
  PIERS = 342;
export const scale = (y: number): number => clamp(0.42 + ((y - 190) / 110) * 0.58, 0.3, 1.15);
export const LANE = [
  [262, 300], [236, 297], [206, 292], [164, 288], [118, 281], [76, 272], [50, 258], [56, 246], [84, 241], [124, 239], [158, 232],
  [182, 222], [170, 212], [134, 207],
];
export const TRAIL = [
  [262, 300], [277, 295], [285, 286], [291, 276], [301, 268], [313, 262], [321, 259],
];
const ROAD = [
  [588, 292], [592, 270], [586, 250], [574, 234], [560, 221], [549, 214],
];
export const FIRE = [331, 256];
export const HOUSES = [
  [144, 279, 0], [92, 251, 1], [199, 287, 1], [112, 274, 1], [172, 284, 0], [153, 252, 0], [84, 268, 0], [227, 291, 0], [62, 240, 1],
  [104, 299, 0], [166, 222, 1], [34, 264, 0], [140, 300, 1], [90, 234, 0], [142, 205, 1], [180, 262, 1],
];
/* tents gather round the fire with their mouths to it; the first few are the nearest. The number turns a tent to face right. */
export const TENTS: [x: number, y: number, flip: number, cloth: string][] = [
  [304, 260, 1, 'ochre'], [360, 259, 0, 'teal'], [312, 246, 1, 'cream'], [351, 245, 0, 'rust'], [287, 252, 1, 'violet'],
  [378, 250, 0, 'blue'], [331, 239, 0, 'teal'], [294, 241, 1, 'rust'], [369, 240, 0, 'cream'], [313, 234, 1, 'blue'],
  [350, 233, 0, 'ochre'], [276, 243, 1, 'cream'], [388, 241, 0, 'violet'],
];
/* the first boat lies in the open water between the camp and the pier, with nothing near it */
export const BOATS = [
  [442, 243], [425, 268], [473, 244], [450, 216], [400, 279], [434, 212], [455, 265], [468, 216], [482, 207],
];
export const FAR = {
  houses: [
    [24, 212], [58, 214], [88, 212], [206, 204], [222, 214], [40, 200], [70, 199], [192, 198], [232, 206], [104, 190], [134, 192],
    [164, 193], [12, 222], [216, 196], [118, 183], [52, 189],
  ],
  tents: [
    [331, 229], [297, 232], [366, 231], [280, 235], [383, 232], [316, 225], [347, 224], [399, 235],
  ],
  boats: [
    [474, 197], [492, 200], [508, 196], [526, 198], [458, 203], [498, 205], [482, 193], [516, 203], [545, 195], [562, 199], [580, 196],
    [534, 192],
  ],
};
export const LAMPS = {
  projects: [
    [232, 294], [186, 284], [128, 278], [70, 264], [70, 240], [148, 231],
  ],
  sessions: [
    [284, 281], [301, 275],
  ],
};
export const SIGNAL = [450, 299];
export const works = (n: number): { bays: number; stacks: number; engine: boolean; yard: boolean; speed: number } => ({
  bays: Math.min(3, n),
  stacks: Math.min(3, n),
  engine: n >= 4,
  yard: n >= 7,
  speed: n ? [0, 0.035, 0.05, 0.07, 0.09, 0.1, 0.11][Math.min(6, n)] : 0,
});
/* the shore, walked round by hand: the head of the lake, the bay behind the camp, the point, the landing */
const SHOREL = [
  [446, 189], [437, 191], [431, 195], [423, 198], [416, 202], [411, 207], [413, 213], [418, 219], [421, 226], [424, 234], [425, 241],
  [422, 248], [415, 254], [405, 259], [394, 262], [385, 266], [372, 268], [360, 271], [348, 270], [336, 274], [322, 275], [313, 279],
  [305, 281], [299, 286], [295, 292], [293, 300], [292, 394],
];
const headTop = bend([
  [497, 240], [500, 226], [508, 219], [520, 214], [534, 212], [552, 211], [575, 206], [600, 204],
]);
const headFoot = bend([
  [497, 226], [504, 229], [518, 230], [534, 233], [548, 232], [560, 238], [572, 250], [580, 266], [584, 300], [600, 300],
]);
const workTop = bend([
  [444, 304], [448, 297], [456, 293], [466, 287], [476, 266], [500, 262], [600, 260],
]);
export const shoreAt = bend([
  [284, 316], [292, 330], [302, 346], [318, 357], [342, 364], [372, 368], [404, 369], [440, 372], [480, 371], [520, 366], [556, 357],
  [584, 346], [600, 338],
]);
const LAKE = [...SHOREL, [600, 394], [600, 189]];
const FIELDS = [
  [
    [8, 234], [44, 228], [52, 240], [16, 250],
  ],
  [
    [186, 226], [218, 221], [232, 234], [198, 240],
  ],
  [
    [194, 243], [236, 237], [246, 250], [206, 257],
  ],
  [
    [24, 276], [58, 282], [52, 297], [8, 297],
  ],
  [
    [96, 213], [126, 210], [134, 220], [104, 225],
  ],
];
export const CLEARINGS = [
  [
    [34, 176], [66, 172], [112, 176], [150, 184], [172, 192], [176, 206], [100, 204], [6, 206], [4, 190],
  ],
  [
    [184, 186], [214, 184], [238, 194], [246, 210], [196, 210], [180, 198],
  ],
  [
    [299, 150], [306, 148], [312, 166], [322, 184], [334, 198], [306, 198], [302, 172],
  ],
];
export function along(path: Point[], t: number): Point {
  const legs = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  let d = clamp(t) * legs.reduce((a, b) => a + b);
  for (let i = 0; i < legs.length; i++) {
    if (d <= legs[i] || i === legs.length - 1) {
      const f = clamp(d / legs[i]);
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * f, path[i][1] + (path[i + 1][1] - path[i][1]) * f];
    }
    d -= legs[i];
  }
  return path[path.length - 1];
}
export function nearPath(path: Point[], x: number, y: number): number {
  let best = 1e9;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1],
      [bx, by] = path[i],
      dx = bx - ax,
      dy = (by - ay) * 2,
      t = clamp(((x - ax) * dx + (y - ay) * 2 * dy) / (dx * dx + dy * dy));
    best = Math.min(best, Math.hypot(x - ax - dx * t, (y - ay) * 2 - dy * t));
  }
  return best;
}

/* the lie of the land: banks, a knoll for the church, the point the camp stands on.
   only its slope matters, so it is kept as a height and never drawn */
const BANKS: [edge: (x: number) => number, tall: number, seed: number][] = [
  [
    bend([
      [0, 223], [40, 220], [90, 226], [140, 222], [190, 214], [240, 220],
    ]),
    5,
    7,
  ],
  [
    bend([
      [0, 254], [30, 250], [70, 252], [92, 257], [130, 262], [172, 266], [212, 262], [250, 258],
    ]),
    6,
    8,
  ],
  [
    bend([
      [0, 292], [40, 284], [80, 286], [130, 291], [190, 300], [250, 305],
    ]),
    4,
    6,
  ],
  [
    bend([
      [0, 206], [60, 207], [120, 201], [180, 205], [240, 204],
    ]),
    4,
    6,
  ],
];
function lie(x: number, y: number) {
  let h = 0;
  h += 11 * Math.exp(-(((x - 122) / 30) ** 2 + ((y - 250) / 11) ** 2)) + 9 * Math.exp(-(((x - 331) / 72) ** 2 + ((y - 234) / 22) ** 2));
  h += -0.16 * Math.max(0, x - 170) * smooth((262 - x) / 60) + (noise(x / 80 + 9, y / 30) - 0.5) * 12;
  return h;
}
const BANK = (x: number, y: number) => {
  for (const [e, h] of BANKS) {
    const d = y - Math.round(e(x) + (noise(x / 7, h) - 0.5) * 2),
      tall = Math.round(h * 0.7 * clamp((noise(x / 26 + h, 3) - 0.3) * 3.2));
    if (tall > 0 && d >= -1 && d <= tall && x < 250) return d === -1 ? 1 : d === tall ? -1.1 : -0.45 - 0.5 * (noise(x / 3, y / 2) > 0.55 ? 1 : 0);
  }
  return 0;
};
const slope = (x: number, y: number) => {
  const gx = (lie(x + 1.5, y) - lie(x - 1.5, y)) / 3,
    gy = (lie(x, y + 1.5) - lie(x, y - 1.5)) / 3,
    l = Math.hypot(gx * 1.5, 1, gy * 1.1);
  return [(-gx * 1.5) / l, clamp((1 + Math.min(0, gy) * 0.3) / l, 0.2, 0.97)];
};

export function ground(s: Sheet): void {
  const { put, at } = s,
    camp = (x: number, y: number) => Math.hypot((x - 333) / 80, (y - 240) / 26);
  for (let y = 164; y < H; y++)
    for (let x = 0; x < W; x++) {
      const lake = inside(LAKE, x + 0.5, y + 0.5),
        head = x >= 498 && y >= headTop(x) && y < headFoot(x),
        yard = x >= 446 && y >= workTop(x) && y < QUAY,
        near = x < 290 ? y >= rail(x) + 9 : y >= shoreAt(x);
      if (lake && !head && !yard && !near) {
        s.at(y);
        put(x, y, ID.water, UP, 0);
        continue;
      }
      if (near) continue;
      if (
        !lake &&
        y <
          bend([
            [0, 176], [80, 174], [160, 178], [240, 178], [300, 182], [400, 186], [446, 190],
          ])(x) +
            noise(x / 9, 2) * 5 &&
        x < 460
      )
        continue; // the mountain still
      if (x > 446 && !head && !yard) continue;
      at(y);
      let m = ID.grass,
        face = slope(x, y),
        t = 0;
      const sz = scale(y);
      const tuft = lattice(x >> 1, y) > 0.955 && noise(x / 18, y / 7) > 0.5,
        patch = noise(x / 30 + 3, y / 10);
      if (patch > 0.64) t += 0.5;
      else if (patch < 0.32) t -= 0.5;
      const bank = BANK(x, y);
      if (bank) {
        t = bank;
        if (bank < 0) face = [face[0], 0.35];
      }
      if (tuft) t += noise(x, 9) > 0.5 ? 0.9 : -0.8;
      for (const f of FIELDS)
        if (inside(f, x + 0.5, y + 0.5)) {
          const [a, b] = f[0],
            [c, d] = f[1],
            k = (d - b) / (c - a),
            row = y - (x - a) * k - b;
          m = ID.meadow;
          t = Math.floor(row / 2.4) % 2 ? 0.35 : -0.25;
          if (!inside(f, x + 0.5, y + 2.2) || !inside(f, x - 1.4, y + 0.5)) {
            m = ID.grass;
            t = -0.8;
          }
        }
      if (x < 440 && y > 200) {
        const c = camp(x, y);
        if (c < 1.02 + (noise(x / 8, y / 4) - 0.5) * 0.35) {
          m = ID.meadow;
          t *= 0.7;
          if (Math.hypot((x - 331) / 26, (y - 257) / 7.5) < 0.8 + noise(x / 5, y / 3) * 0.35) {
            m = ID.earth;
            t = -0.2 + (lattice(x >> 1, y) > 0.9 ? 0.7 : 0);
          }
        }
      }
      if (yard) {
        m = ID.earth;
        t = -0.9 + (lattice(x >> 1, y) > 0.93 ? 0.8 : 0) + (noise(x / 14, y / 5) > 0.6 ? 0.4 : 0);
        face = UP;
      }
      if (head) {
        face = [clamp((x - 534) / 60, -0.5, 0.4), 0.75];
      }
      const lane = Math.min(nearPath(LANE, x, y), nearPath(TRAIL, x, y) * 1.15, nearPath(ROAD, x, y)),
        half = 4.6 * sz;
      if (lane < half + noise(x / 3, y / 2) * 1.4) {
        m = ID.earth;
        t = lane > half - 1.1 ? -0.7 : 0.35 + (lattice(x >> 1, y) > 0.92 ? -0.6 : 0);
        face = [0, 0.95];
      } else if (lane < half + 2.6) t -= 0.55;
      put(x, y, m, face, t);
    }
  /* forest floor, so gaps between trees are dark rather than green */
  for (let y = 176; y < 214; y++)
    for (let x = 0; x < 446; x++) {
      const i = y * W + x;
      if (
        s.M[i] !== ID.grass ||
        CLEARINGS.some((c) => inside(c, x + noise(y / 4, 3) * 8 - 4, y)) ||
        y > 200 + noise(x / 10, 5) * 8 ||
        camp(x, y) < 1.2
      )
        continue;
      at(y);
      put(x, y, ID.spruce, UP, -1.6);
    }
}
/* where land meets water: turf hanging over a dark wet edge, and shingle only where a boat could land */
const BEACH = [
  [
    [330, 262], [404, 254], [400, 276], [334, 284],
  ],
  [
    [286, 276], [306, 276], [306, 300], [286, 300],
  ],
];
export function shoreline(s: Sheet): Uint8Array {
  const { M } = s,
    near = new Uint8Array(N).fill(99),
    soft = new Set([ID.grass, ID.meadow, ID.shingle, ID.earth, ID.spruce, ID.wet]),
    bank = [];
  for (let y = 186; y < H - 3; y++)
    for (let x = 280; x < W; x++) {
      const i = y * W + x,
        m = M[i];
      if (m === 1 || !soft.has(m) || (x > 444 && y > 262 && y < QUAY)) continue;
      let k = 0;
      if (M[i + W] === 1) k = 1;
      else if (M[i + 2 * W] === 1) k = 2;
      else if (M[i + 3 * W] === 1) k = 3;
      else if (M[i - 1] === 1 || (x < W - 1 && M[i + 1] === 1)) k = 4;
      else if (M[i - W] === 1) k = 5;
      if (k) bank.push([x, y, k]);
    }
  for (const [x, y, k] of bank) {
    s.at(y);
    const beach = BEACH.some((b) => inside(b, x, y)) && noise(x / 9, y / 6) > 0.3,
      n = noise(x / 6, y / 4);
    if (y < 193) {
      s.put(x, y, ID.spruce, FRONT, -1.4);
      continue;
    }
    if (k === 5) {
      if (y > 240) s.put(x, y, n > 0.5 ? ID.wet : ID.shingle, UP, n > 0.5 ? -0.6 : -0.4);
      continue;
    }
    if (beach) s.put(x, y, k === 1 ? ID.wet : ID.shingle, UP, k === 1 ? 0 : k === 2 ? -0.5 : 0.1);
    else if (k <= 2) s.put(x, y, n > 0.62 ? ID.rock : ID.wet, FRONT, k === 1 ? -1.2 : n > 0.62 ? 0.4 : -0.6);
    else if (k === 3) s.put(x, y, ID.grass, [0, 0.8], 0.7);
    else s.put(x, y, ID.grass, [0.3, 0.7], -0.4);
  }
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (M[i] === ID.water && (M[i - 1] !== 1 || M[i + 1] !== 1 || M[i - W] !== 1 || M[i + W] !== 1)) near[i] = 0;
    }
  for (let k = 0; k < 20; k++)
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (M[i] !== 1 || near[i] <= k) continue;
        if (near[i - 1] === k || near[i + 1] === k || near[i - W] === k || near[i + W] === k) near[i] = Math.min(near[i], k + 1);
      }
  return near;
}
