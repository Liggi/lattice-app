import type { Face, Place, Point, RGB, Random, Sheet } from './types';
/* The landscape on Home.
   Every surface is written once as a material, the way it faces, a hand-set tone and a distance.
   The hour and the weather then light it, so the sun really does cross the valley. */
/* The picture everyone sees is 600 by 394, rows 0 to 393. The land runs on to row 449 and the sky up to row -56,
   for a pane taller than the picture. Nothing you can point at is out there. */
export const W = 600,
  H = 450,
  N = W * H,
  FRAME = 394,
  ABOVE = 56,
  TALL = ABOVE + H;
export const clamp = (t: number, a = 0, b = 1): number => Math.min(b, Math.max(a, t)),
  smooth = (t: number): number => {
    t = clamp(t);
    return t * t * (3 - 2 * t);
  },
  ramp = (a: number, b: number, t: number): number => smooth((t - a) / (b - a)),
  lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const mix = (a: RGB, b: RGB, t: number): RGB => {
    t = clamp(t);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  },
  rgb = (p: RGB): string => 'rgb(' + p.map((v) => Math.round(clamp(v, 0, 255))).join(',') + ')';
export const lattice = (x: number, y: number): number => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const noise = (x: number, y: number): number => {
  const X = Math.floor(x),
    Y = Math.floor(y),
    u = smooth(x - X),
    v = smooth(y - Y);
  return (lattice(X, Y) * (1 - u) + lattice(X + 1, Y) * u) * (1 - v) + (lattice(X, Y + 1) * (1 - u) + lattice(X + 1, Y + 1) * u) * v;
};
export const random = (seed: number): Random => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 + 0.03);
/* a polyline read as height for a given x, rounded at the points */
export const bend = (pts: Point[]) => (x: number): number => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++)
    if (x <= pts[i][0]) {
      const [a, b] = pts[i - 1],
        [c, d] = pts[i],
        p = pts[i - 2] || pts[i - 1],
        q = pts[i + 1] || pts[i],
        t = (x - a) / (c - a),
        m0 = ((d - p[1]) / (c - p[0] || 1)) * (c - a),
        m1 = ((q[1] - b) / (q[0] - a || 1)) * (c - a),
        t2 = t * t,
        t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * d + (t3 - t2) * m1;
    }
  return pts[pts.length - 1][1];
};
export const inside = (pts: Point[], x: number, y: number): boolean => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = pts[i],
      [d, e] = pts[j];
    if (b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a) c = !c;
  }
  return c;
};

/* Surfaces as they look in white light */
export const PAINT: Record<string, RGB> = {
  water: [60, 120, 140],
  rock: [134, 124, 136],
  pale: [172, 160, 158],
  scree: [150, 140, 138],
  snow: [238, 242, 250],
  ice: [176, 216, 230],
  fall: [232, 240, 248],
  grass: [98, 124, 76],
  meadow: [130, 142, 82],
  hay: [176, 164, 98],
  earth: [164, 130, 98],
  shingle: [176, 162, 146],
  wet: [92, 84, 82],
  reed: [138, 140, 82],
  spruce: [46, 76, 66],
  larch: [128, 122, 62],
  leaf: [86, 116, 62],
  trunk: [96, 72, 62],
  stone: [156, 146, 146],
  plaster: [232, 216, 194],
  timber: [134, 90, 62],
  oldwood: [98, 70, 60],
  post: [132, 118, 100],
  hide: [156, 112, 78],
  brick: [150, 82, 70],
  terra: [176, 86, 66],
  slate: [92, 112, 132],
  umber: [128, 96, 82],
  copper: [92, 146, 132],
  iron: [70, 68, 84],
  ink: [34, 32, 46],
  pane: [66, 82, 112],
  white: [236, 226, 212],
  red: [200, 70, 56],
  cream: [236, 214, 168],
  ochre: [220, 156, 72],
  rust: [206, 104, 62],
  teal: [78, 148, 146],
  violet: [142, 112, 158],
  blue: [86, 124, 168],
  bloom: [226, 110, 120],
  glow: [255, 190, 98],
  hot: [255, 241, 176],
  ember: [255, 128, 52],
};
export const NAMES = ['none', ...Object.keys(PAINT)],
  ID: Record<string, number> = Object.fromEntries(NAMES.map((n, i) => [n, i]));
export const EMIT = new Set([ID.glow, ID.hot, ID.ember]),
  GROUND = new Set(['grass', 'meadow', 'hay', 'earth', 'shingle', 'scree', 'rock', 'pale', 'reed'].map((n) => ID[n])),
  TREES = new Set(['spruce', 'larch', 'leaf'].map((n) => ID[n])),
  ROOFS = new Set(['terra', 'slate', 'umber'].map((n) => ID[n]));

/* The ways a surface can face: how far to the right, and how far up. What is left over faces us. */
export const FRONT = [0, 0.25],
  RIGHT = [0.82, 0.2],
  LEFT = [-0.82, 0.2],
  UP = [0, 0.95],
  ROOFR = [0.62, 0.7],
  ROOFL = [-0.62, 0.7],
  UNDER = [0, -0.7];

export const PLACE: ('' | Place)[] = ['', 'projects', 'sessions', 'jobs', 'inbox', 'today'],
  OF: Record<string, number> = Object.fromEntries(PLACE.map((k, i) => [k, i]));

/* One picture's worth of surfaces, and the brushes that write to it. The brushes always speak Home's coordinates;
   left and top say which part of them a smaller sheet holds, so distance and size still follow from where a thing stands. */
export function sheet(w = W, h = H, left = 0, top = 0): Sheet {
  const N = w * h;
  const s = {
      w,
      h,
      left,
      top,
      M: new Uint8Array(N),
      NX: new Int8Array(N),
      NY: new Int8Array(N),
      T: new Int8Array(N),
      A: new Uint8Array(N),
      Z: new Uint16Array(N),
      UP: new Uint8Array(N),
      SN: new Uint8Array(N),
      O: new Uint8Array(N),
      G: new Float32Array(N),
      W: new Float32Array(N),
      SRC: new Int32Array(N).fill(-1),
      RD: new Uint8Array(N),
    z: 0,
    far: 0,
    owner: 0,
    high: 0,
  } as Sheet;
  /* tone is in steps of light: +1 is one step brighter than the surface would be */
  s.put = (x: number, y: number, m: number, face: Face, tone = 0) => {
    x = Math.floor(x) - left;
    y = Math.floor(y) - top;
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    s.M[i] = m;
    s.NX[i] = face[0] * 127;
    s.NY[i] = face[1] * 127;
    s.T[i] = clamp(Math.round(tone * 12), -127, 127);
    s.A[i] = s.far;
    s.Z[i] = s.z;
    s.O[i] = s.owner;
    s.UP[i] = s.high;
    s.SN[i] = 0;
    s.G[i] = 0;
  };
  s.at = (y: number, far = null) => {
    s.z = Math.round(y);
    s.far = far ?? Math.round(clamp((262 - y) / 80) * 74);
    s.high = 0;
  };
  s.box = (x: number, y: number, wide: number, tall: number, m: number, f: Face, t?: number) => {
    for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) s.put(x + i, y + j, m, f, t);
  };
  s.line = (x: number, y: number, X: number, Y: number, m: number, f: Face, t?: number) => {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(X - x), Math.abs(Y - y))));
    for (let i = 0; i <= n; i++) s.put(Math.round(x + ((X - x) * i) / n), Math.round(y + ((Y - y) * i) / n), m, f, t);
  };
  s.tone = (x: number, y: number, d: number) => {
    x = Math.floor(x) - left;
    y = Math.floor(y) - top;
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (s.M[i] > 1) s.T[i] = clamp(s.T[i] + Math.round(d * 12), -127, 127);
  };
  /* contact shade: soft in shape, stepped in tone */
  s.shade = (x: number, y: number, rx: number, ry: number, k: number) => {
    for (let j = -Math.ceil(ry); j <= ry; j++)
      for (let i = -Math.ceil(rx); i <= rx; i++) {
        const d = (i / rx) ** 2 + (j / ry) ** 2;
        if (d <= 1) s.tone(x + i, y + j, -k * (d < 0.45 ? 1 : 0.55));
      }
  };
  s.lamp = (x: number, y: number, r: number, k: number) => {
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) {
        const X = Math.round(x + i) - left,
          Y = Math.round(y + j) - top,
          d = Math.hypot(i, j * 1.3) / r;
        if (d >= 1 || X < 0 || X >= w || Y < 0 || Y >= h) continue;
        s.G[Y * w + X] += k * (1 - d) ** 1.6;
      }
  };
  /* the warmth of an occupied house. It is kept apart from lamps because it only shows when the sun has gone from the valley */
  s.hearth = (x: number, y: number, r: number, k: number) => {
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) {
        const X = Math.round(x + i) - left,
          Y = Math.round(y + j) - top,
          d = Math.hypot(i, j * 1.7) / r;
        if (d >= 1 || X < 0 || X >= w || Y < 0 || Y >= h) continue;
        s.W[Y * w + X] += k * (1 - d) ** 1.35;
      }
  };
  return s;
}
/* a scratch picture. The drawing runs in a worker, which has no page to make canvases from. It is kept in ordinary memory,
   as the picture it goes into is: from the graphics card it would be copied back each time it is drawn */
export function canvasOf(width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d', { willReadFrequently: true });
  return canvas;
}
