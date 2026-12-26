import type { Range, Sheet } from './types';
import { ID, OF, W, clamp, lattice, lerp, noise } from './engine';

/* ---- the mountains ----
   Each ridge below is placed by hand: across, back, up. The rock falls away from them on both sides and
   is cut by gullies. Because it is real relief, the light on it is worked out rather than painted. */
const SHORE = 190;
const RIDGES = {
  /* the Horn (Today): a leaning tooth, with a crooked spine running down toward us */
  massif: {
    base: SHORE,
    tilt: 0.15,
    z: [0, 190],
    far: [38, 78],
    list: [
      {
        p: [
          [276, 120, 121], [281, 118, 117], [285, 115, 103], [294, 112, 98], [300, 111, 91], [305, 110, 78], [313, 112, 72],
          [322, 113, 68],
        ],
        s: [2.0, 1.7],
        k: 18,
        g: 8,
      },
      {
        p: [
          [264, 100, 97], [271, 86, 72], [280, 70, 54], [283, 54, 38], [293, 36, 22], [295, 18, 6],
        ],
        s: [2, 1.9],
        k: 14,
        g: 6,
      },
      {
        p: [
          [276, 120, 121], [273, 108, 107], [264, 100, 97], [261, 86, 80], [249, 76, 68], [247, 60, 50], [234, 48, 36], [233, 30, 20],
          [226, 16, 6],
        ],
        s: [1.7, 1.75],
        k: 20,
        g: 7,
      },
      {
        p: [
          [287, 114, 101], [292, 103, 84], [301, 92, 70], [305, 76, 54], [318, 60, 38], [321, 44, 24], [332, 28, 8],
        ],
        s: [1.9, 1.8],
        k: 14,
        g: 6,
      },
      {
        p: [
          [276, 120, 121], [269, 121, 112], [262, 124, 99], [254, 122, 95], [246, 120, 82], [236, 122, 74], [226, 124, 66],
          [216, 122, 70],
        ],
        s: [1.6, 1.8],
        k: 18,
        g: 9,
      },
      /* the Sisters: two needles on one stalk */
      {
        p: [
          [216, 122, 70], [208, 120, 76], [202, 118, 93], [199, 118, 84], [195, 119, 88], [188, 120, 74], [178, 122, 62], [166, 120, 60],
        ],
        s: [2.1, 2.1],
        k: 14,
        g: 6,
      },
      {
        p: [
          [202, 118, 93], [205, 100, 68], [198, 84, 54], [206, 64, 40], [200, 40, 20], [208, 18, 6],
        ],
        s: [1.6, 1.6],
        k: 14,
        g: 8,
      },
      /* the Saddle, broad and low, with the village under it */
      {
        p: [
          [166, 120, 60], [152, 118, 68], [140, 118, 80], [131, 119, 84], [121, 121, 80], [110, 122, 68], [96, 124, 60], [80, 124, 52],
          [58, 122, 44], [30, 120, 30],
        ],
        s: [1.4, 1.5],
        k: 18,
        g: 10,
      },
      {
        p: [
          [131, 119, 84], [127, 98, 64], [134, 78, 50], [126, 56, 32], [133, 30, 14],
        ],
        s: [1.4, 1.4],
        k: 18,
        g: 9,
      },
      {
        p: [
          [152, 118, 68], [160, 94, 50], [156, 70, 36], [166, 42, 18], [162, 18, 4],
        ],
        s: [1.3, 1.4],
        k: 16,
        g: 9,
      },
      {
        p: [
          [96, 124, 60], [92, 98, 44], [98, 70, 28], [88, 40, 12],
        ],
        s: [1.3, 1.3],
        k: 16,
        g: 9,
      },
      /* the Dome, on the far side of the ice */
      {
        p: [
          [322, 113, 68], [334, 120, 66], [346, 128, 74], [358, 131, 86], [370, 132, 93], [381, 131, 94], [392, 129, 89], [402, 126, 79],
          [413, 121, 70], [424, 112, 60], [434, 104, 48], [446, 92, 36], [456, 78, 22], [466, 62, 6],
        ],
        s: [1.3, 1.5],
        k: 20,
        g: 10,
      },
      {
        p: [
          [392, 129, 89], [398, 112, 74], [408, 98, 62], [414, 84, 50], [425, 70, 38], [430, 54, 24], [442, 38, 8],
        ],
        s: [1.5, 1.5],
        k: 18,
        g: 8,
      },
      {
        p: [
          [370, 132, 93], [364, 116, 80], [356, 104, 70],
        ],
        s: [1.3, 1.3],
        k: 18,
        g: 8,
      },
      /* the banks that hold the ice, and the buttresses under them */
      {
        p: [
          [305, 110, 78], [313, 100, 62], [320, 88, 50], [331, 76, 42], [345, 66, 37], [359, 58, 35], [371, 48, 30], [379, 38, 22],
          [383, 26, 12],
        ],
        s: [1.5, 1.5],
        k: 18,
        g: 7,
      },
      {
        p: [
          [331, 76, 42], [330, 58, 32], [337, 44, 23], [333, 30, 12], [338, 16, 3],
        ],
        s: [1.5, 1.5],
        k: 16,
        g: 7,
      },
      /* one tooth of rock stands up through the ice where it turns */
      {
        p: [
          [363, 84, 56], [369, 78, 58], [374, 71, 51],
        ],
        s: [2.4, 2.4],
        k: 12,
        g: 5,
      },
      {
        p: [
          [359, 58, 35], [357, 42, 25], [364, 28, 16], [360, 14, 6],
        ],
        s: [1.6, 1.5],
        k: 16,
        g: 7,
      },
      {
        p: [
          [420, 72, 42], [411, 58, 37], [405, 46, 31], [403, 34, 22], [407, 20, 8],
        ],
        s: [1.7, 1.7],
        k: 14,
        g: 6,
      },
    ],
  },
  /* the wall above the lake's far side */
  wall: {
    base: SHORE,
    tilt: 0.12,
    z: [0, 150],
    far: [40, 70],
    list: [
      {
        p: [
          [660, 84, 150], [634, 82, 134], [618, 80, 116], [606, 82, 112], [596, 80, 98], [584, 78, 92], [573, 80, 76], [560, 78, 70],
          [549, 80, 54], [537, 78, 46], [524, 80, 26], [512, 78, 14], [500, 76, 2],
        ],
        s: [1.6, 1.6],
        k: 20,
        g: 9,
      },
      {
        p: [
          [618, 80, 116], [604, 68, 94], [598, 54, 74], [583, 44, 56], [578, 30, 38], [564, 20, 20], [560, 8, 6],
        ],
        s: [1.6, 1.6],
        k: 18,
        g: 7,
      },
      {
        p: [
          [584, 78, 92], [572, 66, 72], [566, 54, 56], [552, 44, 38], [546, 32, 24], [534, 22, 10],
        ],
        s: [1.5, 1.6],
        k: 18,
        g: 7,
      },
      {
        p: [
          [549, 80, 54], [545, 62, 38], [551, 44, 24], [541, 22, 8],
        ],
        s: [1.4, 1.5],
        k: 16,
        g: 8,
      },
    ],
  },
  /* the next headland back, and the snow at the head of the lake */
  beyond: {
    base: SHORE - 1,
    tilt: 0.08,
    z: [0, 120],
    far: [112, 132],
    list: [
      {
        p: [
          [650, 60, 96], [604, 62, 92], [580, 60, 84], [560, 62, 74], [545, 60, 62], [528, 62, 56], [514, 60, 40], [502, 60, 34],
          [490, 58, 18], [478, 56, 6],
        ],
        s: [1.3, 1.3],
        k: 18,
        g: 10,
      },
      {
        p: [
          [545, 60, 62], [540, 40, 40], [546, 22, 18],
        ],
        s: [1.3, 1.3],
        k: 16,
        g: 9,
      },
      {
        p: [
          [514, 60, 40], [508, 40, 24], [512, 20, 6],
        ],
        s: [1.3, 1.3],
        k: 16,
        g: 9,
      },
    ],
  },
  head: {
    base: SHORE - 3,
    tilt: 0.05,
    z: [0, 110],
    far: [168, 184],
    list: [
      {
        p: [
          [380, 60, 30], [402, 58, 38], [414, 60, 46], [426, 58, 57], [433, 60, 63], [441, 58, 54], [452, 60, 47], [462, 58, 38],
          [474, 60, 31], [486, 58, 37], [498, 60, 48], [506, 58, 55], [516, 60, 49], [530, 58, 58], [546, 60, 62], [570, 58, 50],
          [600, 60, 56],
        ],
        s: [1.1, 1.1],
        k: 22,
        g: 9,
      },
      {
        p: [
          [433, 60, 63], [429, 40, 40], [434, 20, 18],
        ],
        s: [1.1, 1.1],
        k: 18,
        g: 9,
      },
      {
        p: [
          [506, 58, 55], [502, 38, 34], [508, 18, 14],
        ],
        s: [1.1, 1.1],
        k: 18,
        g: 9,
      },
    ],
  },
  /* the Table: a long pale wall away to the west */
  table: {
    base: SHORE,
    tilt: 0.05,
    z: [0, 120],
    far: [136, 150],
    list: [
      {
        p: [
          [-60, 60, 86], [-10, 60, 88], [8, 60, 86], [14, 60, 78], [24, 60, 80], [40, 60, 82], [47, 60, 74], [54, 60, 77], [66, 60, 74],
          [74, 60, 62], [84, 60, 64], [96, 60, 58], [112, 60, 48], [140, 60, 40], [170, 60, 42], [200, 60, 46], [226, 60, 44],
          [250, 60, 40],
        ],
        s: [2.6, 2.6],
        k: 20,
        g: 7,
      },
    ],
  },
};
/* the ice: spills over the col, eases round the shoulder of the Dome, then breaks and narrows down to its snout.
   across, back, up, half-width */
const ICE = [
  [323, 121, 70, 8], [329, 112, 64, 10], [333, 101, 56, 11], [341, 92, 51, 12], [354, 85, 48, 13], [368, 78, 46, 12], [380, 69, 42, 10],
  [388, 59, 36, 8], [392, 50, 29, 6], [394, 43, 24, 3.5],
];
function icy(x: number, z: number) {
  let best = 9,
    at: number[] = [],
    run = 0;
  for (let i = 1; i < ICE.length; i++) {
    const [ax, az, ah, aw] = ICE[i - 1],
      [bx, bz, bh, bw] = ICE[i],
      dx = bx - ax,
      dz = bz - az,
      l = Math.hypot(dx, dz),
      t = clamp(((x - ax) * dx + (z - az) * dz) / (l * l)),
      w = aw + (bw - aw) * t,
      off = ((x - ax) * dz - (z - az) * dx) / l,
      back = z - az - dz * t,
      d = Math.hypot(x - ax - dx * t, back) / w;
    if (d < best) {
      best = d;
      at = [ah + (bh - ah) * t + back * 0.36 * clamp((dx / l) * 1.3), off / w, run + t * l];
    }
    run += l;
  }
  return best < 1.3 ? [best, ...at] : null;
}
const HOME_RANGES: Range[] = (['table', 'head', 'beyond', 'massif', 'wall'] as const).map((name) => ({
  ...RIDGES[name],
  name,
  ice: name === 'massif',
  today: name === 'massif',
  pale: name === 'table',
}));
/* one straight piece of a crest: where it starts, which way it runs, and the most it could cover */
interface Segment {
  ax: number;
  az: number;
  ah: number;
  dx: number;
  dz: number;
  dh: number;
  l: number;
  u: number;
  r: Range['list'][number];
  n: number;
  lo: number;
  hi: number;
  max: number;
  min: number;
}
function relief(R: Range, w = W) {
  const x0 = -6,
    x1 = w + 6,
    nx = x1 - x0,
    [z0, z1] = R.z,
    nz = z1 - z0,
    n = nx * nz,
    HT = new Float32Array(n),
    GU = new Float32Array(n),
    U = new Float32Array(n),
    D = new Float32Array(n),
    BROAD = new Float32Array(n),
    IC = new Float32Array(n).fill(9),
    ICU = new Float32Array(n);
  const segs: Segment[] = [];
  R.list.forEach((r, n) => {
    let u = n * 97.3;
    for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1],
        b = r.p[i],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segs.push({
        ax: a[0],
        az: a[1],
        ah: a[2],
        dx: b[0] - a[0],
        dz: b[1] - a[1],
        dh: b[2] - a[2],
        l,
        u,
        r,
        n,
        lo: Math.min(a[0], b[0]),
        hi: Math.max(a[0], b[0]),
        max: Math.max(a[2], b[2]),
        min: Math.min(...r.s) * 0.6,
      });
      u += l;
    }
  });
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++) {
      const wx = x + x0 + (noise(x / 17, z / 17) - 0.5) * 6 + (R.ice ? 3 * Math.exp(-(((x + x0 - 277) / 34) ** 2)) : 0),
        wz = z + z0 + (noise(x / 17 + 40, z / 17) - 0.5) * 6,
        q = z * nx + x;
      let best = -1e9,
        gully = 0,
        bu = 0,
        bd = 0,
        broad = 0;
      for (const s of segs) {
        if (s.max - s.min * Math.max(0, s.lo - wx, wx - s.hi) < best) continue;
        const px = wx - s.ax,
          pz = wz - s.az,
          t = clamp((px * s.dx + pz * s.dz) / (s.l * s.l)),
          ex = px - s.dx * t,
          ez = pz - s.dz * t,
          d = Math.hypot(ex, ez),
          top = s.ah + s.dh * t;
        if (top < best) continue;
        const side = px * s.dz - pz * s.dx > 0 ? 1 : 0,
          k = s.r.k,
          sl = s.r.s[side],
          along = s.u + t * s.l;
        /* ribs run straight down from the crest; each is as wide and as deep as it likes */
        const slant = clamp(s.dh / s.l / sl, -0.9, 0.9),
          over = (px * s.dx + pz * s.dz) / s.l - t * s.l,
          lie = along + Math.min(d, 14) * slant + (over ? Math.atan2(over, Math.abs(px * s.dz - pz * s.dx) / s.l) * 26 : 0),
          u = lie / s.r.g + (noise(d / 16, s.n * 7 + side * 3) - 0.5) * 0.9,
          c = Math.floor(u),
          v = u - c,
          mid = 0.3 + 0.4 * lattice(c, s.n * 3 + side),
          rib = v < mid ? v / mid : (1 - v) / (1 - mid);
        const deep = Math.min(d * 0.55, 8) * (0.35 + 0.75 * lattice(c, s.n + side * 5)),
          plain = top - sl * Math.min(d, k) - sl * 0.6 * Math.max(0, d - k),
          h = plain - deep * (1 - rib);
        if (h > best) {
          best = h;
          gully = (1 - rib) * clamp(deep / 4.5);
          bu = lie + side * 400;
          bd = d;
          broad = plain;
        }
      }
      let h = best + (noise(x / 2.4, z / 2.4) - 0.5) * 0.9;
      if (R.ice) {
        const c = icy(x + x0, z + z0);
        if (c) {
          const [d, ih, off, run] = c,
            steep = run < 26 || run > 74,
            bed = ih + (1 - d * d) * 2 + (steep ? (noise(run / 3.2, off * 2.4 + 7) - 0.5) * 3.4 : 0),
            edge = 1 + (noise((x + x0) / 7, (z + z0) / 8 + 3) - 0.5) * 0.42 + (noise((x + x0) / 2.6, 4) - 0.5) * 0.16;
          /* the edge is torn, and rock that stands clear of the ice is left alone */
          if (d < edge && h < bed + 3 + (1 - d) * 5) {
            h = bed;
            IC[q] = Math.min(d, 0.99);
            ICU[q] = run + off * off * 6;
            GU[q] = off;
          } else if (d < 1.3 && h > bed + 6 && d < 1) h = lerp(h, bed + 5, 0.5 * (1 - d));
        }
      }
      HT[q] = Math.max(h, -2);
      U[q] = bu;
      D[q] = bd;
      BROAD[q] = broad;
      if (IC[q] > 1) GU[q] = gully;
    }
  return { x0, nx, nz, HT, GU, U, D, BROAD, IC, ICU };
}
/* where the ice has cracked, drawn by hand: across the flow, close together where it steepens. from, to */
const CREVASSES = [
  [320, 106, 324, 104], [322, 110, 333, 106], [331, 111, 335, 110], [327, 118, 331, 116], [347, 133, 351, 129], [352, 135, 354, 132],
  [376, 142, 388, 137], [384, 147, 387, 146], [384, 153, 394, 148], [392, 155, 396, 154],
];
function crevasses(s: Sheet) {
  for (const [a, b, c, d] of CREVASSES) {
    const n = Math.max(Math.abs(c - a), Math.abs(d - b)),
      bow = Math.abs(c - a) > Math.abs(d - b);
    for (let k = 0; k <= n; k++) {
      const f = k / n,
        X = Math.round(a + (c - a) * f + (bow ? 0 : Math.sin(f * 3.14) * 1.2)),
        Y = Math.round(b + (d - b) * f + (bow ? Math.sin(f * 3.14) * 1.3 : 0)),
        i = Y * W + X;
      if (s.SN[i] !== 255 || (s.M[i] !== ID.ice && s.M[i] !== ID.snow)) continue;
      const far = s.A[i],
        up = s.UP[i];
      const mark = (x: number, y: number, m: number, t: number) => {
        const q = y * W + x;
        if (s.SN[q] !== 255 || (s.M[q] !== ID.ice && s.M[q] !== ID.snow)) return;
        s.z = 1;
        s.far = far;
        s.high = up;
        s.put(x, y, m, [-0.1, 0.8], t);
        s.SN[q] = 255;
        s.high = 0;
      };
      mark(X, Y, ID.ice, -3.1);
      if (f > 0.2 && f < 0.8 && bow) mark(X, Y + 1, ID.ice, -2.6);
      mark(bow ? X : X + 1, bow ? Y - 1 : Y, ID.snow, 0.9);
    }
  }
}
/* ranges are given back to front. x runs over the sheet's own width, from its left edge */
export function mountains(s: Sheet, ranges = HOME_RANGES): void {
  const W = s.w;
  for (const R of ranges) {
    const { x0, nx, nz, HT, GU, U, D, BROAD, IC, ICU } = relief(R, W),
      pale = R.pale;
    for (let x = 0; x < W; x++) {
      let roof = R.base + 2;
      const c = x - x0,
        X = x + s.left;
      for (let z = 0; z < nz; z++) {
        const q = z * nx + c,
          h = HT[q];
        if (h < 0) continue;
        const y = R.base - h - (z + R.z[0]) * R.tilt * clamp(h / 26);
        if (y >= roof) continue;
        const zz = clamp(z, 1, nz - 2),
          k = zz * nx + c,
          gx = (HT[k + 1] - HT[k - 1]) / 2,
          gz = (HT[k + nx] - HT[k - nx]) / 2,
          l = Math.hypot(gx, 1, gz),
          face = [-gx / l, 1 / l];
        const z3 = clamp(z, 3, nz - 4),
          b = z3 * nx + c,
          sx = (BROAD[b + 3] - BROAD[b - 3]) / 6,
          sz = (BROAD[b + nx * 3] - BROAD[b - nx * 3]) / 6,
          flat = 1 / Math.hypot(sx, 1, sz),
          g = GU[q],
          ice = IC[q] < 1,
          u = U[q],
          d = D[q];
        for (let Y = Math.max(s.top, Math.ceil(y)); Y < roof; Y++) {
          if (Y >= s.top + s.h) break;
          const up = R.base - Y,
            f = clamp(z / nz);
          s.z = 1;
          s.far = Math.round(lerp(R.far[0], R.far[1], f));
          s.owner = 0;
          /* snow keeps to the gullies and the gentler ground, in streaks that follow the fall of the rock */
          const streak = noise(u / 2.3, d / 9) - 0.5,
            dip = Y + x * (x < 215 ? -0.42 : x > 340 ? 0.5 : 0.38) + noise(x / 12, Y / 7) * 7,
            ledge = ((dip % 8) + 8) % 8;
          const vary = (noise(x / 15, R.name.length) - 0.5) * 30,
            hold = up + (flat - 0.5) * 46 + (g - 0.4) * 44 + streak * 34 + vary * 0.8;
          let m, t;
          /* the ice ends in a low broken cliff; below that it is rock again */
          const cliff = Y - y,
            thick = 1.5 + 5.5 * noise(x / 4.3, 31) + (lattice(x >> 1, 7) - 0.5) * 2.4,
            iced = ice && cliff <= Math.max(1, thick);
          if (iced) {
            // snow on the easy ground, blue only where the ice has opened
            const run = ICU[q],
              off = GU[q],
              fall = run < 27 ? clamp((27 - run) / 9) : clamp((run - 70) / 9);
            m = noise(run / 9 + 3, off * 2.6) > 0.34 + fall * 0.3 - Math.max(0, -off) * 0.25 ? ID.snow : ID.ice;
            t = m === ID.snow ? -0.1 : -0.2;

            if (cliff > 1.2) {
              m = ID.ice;
              t = cliff > thick - 1.3 ? -2.6 : lattice(x >> 1, 3) > 0.62 ? -1.9 : -0.5;
            } else if (off > 0.7 && noise(x / 2.4, z / 2) > 0.5) {
              m = ID.ice;
              t = noise(x / 2.4, z / 2) > 0.62 ? -1.6 : 0.5;
            } else if (off < -0.86 && noise(x / 3, Y / 2.6) > 0.5) {
              m = ID.scree;
              t = -0.6;
            } else if (Math.abs(off - 0.3 - noise(run / 16, 4) * 0.24) < 0.05 && noise(run / 6, 1) > 0.3) {
              m = ID.scree;
              t = -0.7;
            }
            s.put(X, Y, m, cliff > 1.2 ? [-0.15, 0.3] : [-0.1 + off * 0.25, 0.84], t);
            s.SN[(Y - s.top) * W + x] = 255;
          } else {
            m =
              hold > 84
                ? ID.snow
                : pale
                  ? ID.pale
                  : up < 30 + g * 18 + streak * 22 + vary * 0.7 && flat > 0.45
                    ? ID.grass
                    : flat > 0.62
                      ? ID.scree
                      : ID.rock;
            t = m === ID.snow ? -g * 0.5 : -g * 1.3 + (ledge < 1.1 && flat < 0.6 ? -1.1 : ledge < 2.2 && flat < 0.6 ? 0.7 : 0);
            /* a little snow left lying on the ledges */
            if (
              m !== ID.snow &&
              m !== ID.grass &&
              up > 58 &&
              ledge >= 1.1 &&
              ledge < 2.1 &&
              noise(x / 4, Y / 3 + 20) > 0.72 - (up - 58) / 200
            )
              m = ID.snow;
            if (ice) {
              m = ID.rock;
              t = cliff < thick + 2 ? -1.9 : -1.1 + streak * 2.4 + (noise(x / 3, Y / 5) - 0.5) * 1.6;
              s.put(X, Y, m, [0.25 - (noise(x / 6, 2) > 0.5 ? 0.75 : 0), 0.25], t);
              s.SN[(Y - s.top) * W + x] = 40;
            } else {
              s.put(X, Y, m, face, t);
              s.SN[(Y - s.top) * W + x] = clamp(Math.round((hold + 40) * 1.3), 1, 255);
            }
          }
          s.UP[(Y - s.top) * W + x] = clamp(up, 1, 255);
          if (R.today && !iced && x > 226 && x < 330 && up > 62) s.O[(Y - s.top) * W + x] = OF.today;
        }
        roof = Math.max(s.top, Math.ceil(y));
      }
    }
  }
  if (ranges === HOME_RANGES) crevasses(s);
}
