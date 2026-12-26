import type { Face, Point, Put, Random, Sheet } from './types';
import { FRONT, ID, UP, clamp, lattice } from './engine';
import { rail, scale, works } from './land';

interface Carpentry {
  house: (x: number, y: number, flip: number | boolean, n: number) => Point;
  cottage: (x: number, y: number, i: number) => void;
  church: (x: number, y: number) => void;
  tent: (x: number, y: number, flip: number | boolean, paint: string) => void;
  pitch: (x: number, y: number) => void;
  factory: (n: number) => void;
  lighthouse: () => void;
  jetty: () => void;
  halt: () => void;
}

/* ---- buildings ----
   All drawn from the same corner view: one face to the lower left, one to the lower right, so they turn with the sun. */
export function carpentry(s: Sheet, R: Random): Carpentry {
  const { put, at, box, line, shade, lamp } = s;
  const A = [-0.62, 0.2],
    B = [0.7, 0.2];
  /* lit windows glow whatever the hour; their light on the ground is kept in G */
  function pane(P: Put, x: number, y: number, w: number, h: number, X: number, glow = 1, low = 0) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) P(x + i, y + j, j < h * 0.5 ? ID.hot : ID.glow, FRONT, 0);
    if (glow) {
      lamp(X, y + 1, 7, 0.35 * glow);
      if (low) lamp(X, low + 2, 9, 0.4 * glow);
    }
  }
  /* a chalet: stone foot, plaster or timber above, wide roof with deep eaves */
  const KIND = [
    { roof: 'terra', low: 'plaster', up: 'timber' },
    { roof: 'slate', low: 'plaster', up: 'plaster' },
    { roof: 'umber', low: 'plaster', up: 'oldwood' },
    { roof: 'terra', low: 'plaster', up: 'plaster' },
    { roof: 'slate', low: 'stone', up: 'timber' },
    { roof: 'umber', low: 'timber', up: 'timber' },
  ];
  function house(x: number, y: number, flip: number | boolean, n: number) {
    const sc = scale(y),
      k = KIND[[0, 1, 2, 3, 4, 0, 2, 1, 3, 5, 0, 2, 1, 3, 0, 4][n % 16]],
      r = (i: number) => lattice(n, i * 7 + 1);
    const gw = Math.round((12 + r(1) * 3) * sc),
      sw = Math.round((13 + r(2) * 7) * sc),
      floors = r(3) > 0.55 ? 2 : 1,
      wh = Math.round((floors === 2 ? 14 : 10) * sc),
      rh = Math.max(4, Math.round((7 + r(4) * 1.5) * sc)),
      foot = Math.max(1, Math.round(1.6 * sc)),
      mid = Math.round(wh * (floors === 2 ? 0.45 : 0.55));
    const tot = gw + sw,
      x0 = Math.round(x - tot / 2),
      P = (i: number, Y: number, m: number, f: Face, t = 0) => put(flip ? x0 + tot - 1 - i : x0 + i, Y, m, flip ? [-f[0], f[1]] : f, t),
      X = (i: number) => (flip ? x0 + tot - 1 - i : x0 + i);
    at(y);
    shade(x, y + 1, tot * 0.56, 3 * sc, 1);
    const apex = gw / 2,
      ridge = y - wh - rh;
    /* the long wall, dark under the eaves */
    for (let i = gw; i < tot; i++)
      for (let j = 0; j < wh; j++)
        P(
          i,
          y - j,
          ID[j < foot ? 'stone' : j < mid ? k.low : k.up],
          B,
          (j >= wh - 2 ? -1.7 : 0) +
            (j === mid && k.low !== k.up ? -0.8 : 0) +
            (k.up === 'timber' && j > mid && j % 2 ? -0.35 : 0) +
            (i === tot - 1 ? 0.5 : 0),
        );
    /* the gable */
    for (let i = 0; i < gw; i++) {
      const top = wh + Math.max(0, Math.round(rh * (1 - Math.abs(i + 0.5 - apex) / (apex + 1))) + 1);
      for (let j = 0; j < top; j++)
        P(
          i,
          y - j,
          ID[j < foot ? 'stone' : j < mid ? k.low : k.up],
          A,
          (j === mid && k.low !== k.up ? -0.9 : 0) +
            (k.up !== 'plaster' && j > mid && i % 2 ? -0.35 : 0) +
            (top - j < 3 ? -1 : 0) +
            (i === gw - 1 ? -0.3 : 0),
        );
    }
    /* roof: the plane we see, courses of shingle, a bright ridge, a ragged eave */
    for (let j = -1; j <= rh + 1; j++) {
      const f = j / rh,
        l = Math.round(apex + f * (apex + 1)),
        e = l + sw + (j > rh - 1 ? 0 : 0);
      for (let i = l; i <= e; i++)
        P(
          i,
          ridge + j,
          ID[k.roof],
          j === rh + 1 || i === e ? [0.55, 0.5] : [0.55, 0.76],
          (j === -1 ? 1 : j % 3 === 2 ? -0.7 : 0) +
            (lattice(i + n * 9, (j / 3) | 0) - 0.5) * 0.9 +
            (i === e ? 0.6 : 0) +
            (j === rh + 1 ? -0.6 : 0),
        );
    }
    for (let j = -1; j <= rh + 1; j++) {
      const w = (j / rh) * (apex + 1);
      P(Math.round(apex - w) - (j > 0 ? 1 : 0), ridge + j, ID[k.roof], [-0.5, 0.78], 0.3);
      P(Math.round(apex - w), ridge + j, ID[k.roof], [-0.4, 0.3], -1.2);
    }
    /* chimney */
    const cx = Math.round(gw * 0.5 + sw * 0.62),
      ch = Math.max(3, Math.round(4.5 * sc)),
      cw = Math.max(2, Math.round(2.4 * sc));
    for (let j = 0; j < ch; j++)
      for (let i = 0; i < cw; i++) P(cx + i, ridge - ch + 3 + j, j === 0 ? ID.umber : ID.stone, i < cw / 2 ? A : B, j === 0 ? -0.4 : 0.2);
    const ww = sc > 0.62 ? 2 : 1,
      hh = sc > 0.62 ? 3 : 2;
    const win = (i: number, Y: number, w: number, h: number, f: Face) => {
      pane(P, i, Y, w, h, X(i), 1, y);
      if (sc > 0.7) {
        for (let j = 0; j < h; j++) {
          P(i - 1, Y + j, ID.oldwood, f, 0.2);
          P(i + w, Y + j, ID.oldwood, f, 0.2);
        }
        for (let q = -1; q <= w; q++) P(q + i, Y + h, n % 3 ? ID.bloom : ID.leaf, f, 0.6);
      } else P(i, Y + h, ID.oldwood, f, 0.3);
    };
    const step = Math.max(4, Math.round(6 * sc));
    for (let i = gw + Math.round(2.5 * sc); i <= tot - ww - 1; i += step) {
      win(i, y - Math.round(7.2 * sc), ww, hh, B);
      if (floors === 2) win(i, y - wh + Math.round(2.6 * sc), ww, Math.max(2, hh - 1), B);
    }
    /* door, balcony, gable light */
    const dw = Math.max(2, Math.round(2.6 * sc)),
      dh = Math.max(3, Math.round(5.6 * sc)),
      dx = Math.round(gw * 0.32);
    for (let j = 0; j < dh; j++) for (let i = 0; i < dw; i++) P(dx + i, y - 1 - j, ID.oldwood, A, j === dh - 1 ? 0.6 : -1);
    if (sc > 0.6) {
      const by = y - Math.round(wh * 0.62);
      for (let i = 1; i < gw - 1; i++) {
        P(i, by, ID.oldwood, A, 0.9);
        if (i % 2) P(i, by - 1, n % 2 ? ID.bloom : ID.oldwood, A, 0.5);
      }
    }
    pane(P, Math.round(apex) - 1, y - wh - Math.round(rh * 0.18) - 1, 2, 2, X(apex), 0.5);
    for (let i = -1; i < tot + 1; i++) if (R() < 0.5) put(x0 + i, y + (R() < 0.3 ? 1 : 0), ID.grass, [0, 0.7], R() < 0.4 ? 0.6 : -0.9);
    /* a lived-in house warms its own walls, the ground at its door and, more faintly, its neighbours */
    s.hearth(X(gw + sw * 0.45), y + 1, Math.round(19 * sc), 0.8);
    s.hearth(X(tot * 0.5), y - wh * 0.5, Math.round(20 * sc), 0.7);
    s.hearth(X(tot * 0.5), y, Math.round(66 * sc), 0.46);
    return [X(cx) + (flip ? -1 : 1), ridge - ch + 2];
  }
  /* cottages in the woods */
  const cottage = (x: number, y: number, i: number) => {
    at(y);
    const roof = ID[['umber', 'terra', 'slate'][i % 3]];
    for (let j = 0; j < 4; j++)
      for (let q = -3; q <= 3; q++) put(x + q, y - j, j < 1 ? ID.stone : ID.timber, q < 0 ? A : B, j === 3 ? -1 : 0);
    for (let j = 0; j < 4; j++)
      for (let q = -1 - j; q <= 3 + j * 0.5; q++)
        put(x + q, y - 7 + j, roof, q < -j * 0.5 ? [-0.5, 0.78] : [0.55, 0.76], j === 0 ? 0.8 : 0);
    box(x + 1, y - 2, 2, 2, ID.hot, FRONT);
    lamp(x + 1, y - 1, 7, 0.5);
  };
  function church(x: number, y: number) {
    at(y);
    shade(x + 8, y + 1, 20, 3.4, 1.2);
    /* nave */
    for (let i = 4; i < 27; i++) for (let j = 0; j < 10; j++) put(x + i, y - j, j < 2 ? ID.stone : ID.plaster, B, j > 7 ? -1.6 : 0);
    for (let j = -1; j <= 9; j++)
      for (let i = 4; i <= 25 + j * 0.35; i++)
        put(x + i, y - 18 + j, ID.umber, [0.5, 0.8], (j === -1 ? 1 : j % 3 === 2 ? -0.7 : 0) + (lattice(i, (j / 3) | 0) - 0.5) * 0.8);
    for (const i of [9, 15, 21]) {
      box(x + i, y - 7, 2, 4, ID.glow, FRONT);
      put(x + i, y - 8, ID.glow, FRONT);
      lamp(x + i, y - 4, 7, 0.35);
      lamp(x + i, y + 2, 8, 0.3);
    }
    /* tower */
    for (let j = 0; j < 31; j++)
      for (let i = -4; i <= 4; i++)
        put(
          x + i,
          y - j,
          j < 3 ? ID.stone : ID.plaster,
          i <= -1 ? A : B,
          (j === 22 || j === 12 ? -0.8 : 0) + (i === 4 ? 0.4 : 0) + (j > 28 ? -0.8 : 0),
        );
    for (const i of [-3, 1]) {
      box(x + i, y - 28, 2, 4, ID.ink, FRONT, -1);
      put(x + i, y - 24, ID.ochre, FRONT, 0.5);
    }
    box(x - 3, y - 19, 3, 3, ID.cream, A, 1);
    put(x - 2, y - 18, ID.ink, FRONT);
    box(x + 1, y - 17, 1, 3, ID.ink, FRONT, -1);
    box(x - 3, y - 5, 2, 5, ID.oldwood, A, -0.6);
    for (let i = -5; i <= 5; i++) put(x + i, y - 31, ID.copper, i < 0 ? A : B, 0.2);
    for (let j = 0; j < 25; j++) {
      const w = j < 5 ? 4.4 - j * 0.62 : 1.7 * (1 - (j - 5) / 20) + 0.1;
      for (let i = -Math.round(w); i <= Math.round(w); i++)
        put(x + i, y - 32 - j, ID.copper, i < 0 ? [-0.7, 0.4] : [0.7, 0.4], (j % 5 === 4 ? -0.5 : 0) + (i === Math.round(w) ? 0.6 : 0));
    }
    line(x, y - 57, x, y - 61, ID.ochre, [0.5, 0.5], 1);
    put(x - 1, y - 60, ID.ochre, [0.5, 0.5], 1);
    put(x + 1, y - 60, ID.ochre, [0.5, 0.5], 1);
  }
  /* a low ridge tent, about as high as someone sitting up: half a cottage wide and half as tall. The lantern is inside,
    so the canvas glows more than the mouth does and it never reads as a house with its door lit. */
  function tent(x: number, y: number, flip: number | boolean, paint: string) {
    const sc = scale(y) * 1.24,
      h = Math.round(8.4 * sc),
      half = Math.max(3, Math.round(4.1 * sc)),
      len = Math.round(7 * sc),
      m = ID[paint],
      P = (i: number, Y: number, c: number, f: Face, t = 0) => put(flip ? x - i : x + i, Y, c, flip ? [-f[0], f[1]] : f, t);
    at(y);
    shade(x + (flip ? -len * 0.5 : len * 0.5), y + 1, half + len * 0.6, 2 * sc, 1.2);
    for (let j = 0; j <= h; j++) {
      const f = 1 - j / h,
        w = Math.round(half * f);
      for (let i = w; i <= w + len; i++)
        P(i, y - j, m, [0.6, 0.66], (i === w + len ? 0.7 : 0) + (j === 0 ? -0.8 : 0) + (j === h ? 1.1 : 0));
      for (let i = -w; i <= w; i++) P(i, y - j, m, [-0.6, 0.3], i === -w ? 0.7 : i === w ? -1 : -0.3);
      const mouth = Math.round((f - 0.42) * half * 0.95);
      if (mouth >= 0 && f > 0.42) for (let i = -mouth; i <= mouth; i++) P(i, y - j, j < h * 0.22 ? ID.glow : ID.ember, FRONT);
    }
    P(0, y - h - 1, ID.trunk, FRONT, 1);
    P(-half - 2, y, ID.cream, FRONT, -0.6);
    P(-half - 1, y - 1, ID.cream, FRONT, -1);
    P(half + len + 2, y, ID.cream, FRONT, -0.6);
    for (let j = 0; j <= h; j++)
      for (let i = -half; i <= half + len; i++) {
        const X = (flip ? x - i : x + i) - s.left,
          q = (y - j - s.top) * s.w + X;
        if (X >= 0 && X < s.w && s.M[q] === m) s.G[q] += 1.15 * (1 - (j / h) * 0.5) * clamp(1.15 - Math.abs(i - len * 0.3) / (half + len));
      }
    s.hearth(x, y + 2, Math.round(13 * sc), 0.5);
    lamp(x, y + 1, Math.round(5 * sc), 0.45);
  }
  const pitch = (x: number, y: number) => {
    at(y);
    for (let i = -6; i <= 6; i++)
      for (let j = -1; j <= 1; j++) if (Math.hypot(i / 6, j / 1.6) < 1 && (i + j * 3) % 4) put(x + i, y + j, ID.hay, UP, -0.4);
    for (const [i, j] of [
      [-7, 0], [7, 0], [-5, -2], [6, -2],
    ])
      put(x + i, y + j, ID.trunk, FRONT, 1);
  };
  function factory(n: number) {
    const w = works(n),
      base = 292;
    at(base);
    shade(516, base + 1, 52, 3, 1);
    const wall = (x: number, y: number, ww: number, h: number, f: Face, t = 0) => {
      for (let j = 0; j < h; j++)
        for (let i = 0; i < ww; i++)
          put(
            x + i,
            y - j,
            j < 3 ? ID.stone : ID.brick,
            f,
            t + ((y - j) % 3 === 0 ? -0.3 : 0) + (lattice(((x + i) / 3) | 0, ((y - j) / 3) | 0) - 0.5) * 0.9 + (j === 3 ? -0.6 : 0),
          );
    };
    for (const [cx, top, r] of [
      [489, 230, 3], [516, 220, 3], [543, 234, 3],
    ]) {
      for (let y = top; y < 270; y++) {
        const q = r - 0.6 + ((y - top) / 50) * 1.5;
        for (let i = -Math.floor(q); i <= q; i++)
          put(cx + i, y, ID.brick, [(i / q) * 0.95, 0.1], (y % 4 === 0 ? -0.35 : 0) + (y > top + 5 && y < top + 8 ? -1 : 0));
      }
      for (let i = -r - 1; i <= r + 1; i++) {
        put(cx + i, top - 1, ID.stone, [(i / r) * 0.8, 0.5], 0.6);
        put(cx + i, top, ID.stone, [(i / r) * 0.8, 0.1], -0.3);
      }
    }
    for (let k = 0; k < 3; k++) {
      const x = 476 + k * 25,
        h = 23,
        on = k < w.bays,
        eave = base - h;
      wall(x, base, 25, h, [0.3, 0.2]);
      for (let i = -1; i < 26; i++) {
        const rise = Math.round((i + 1) * 0.44);
        for (let j = 0; j <= rise; j++) {
          const glass = i > 20;
          put(
            x + i,
            eave - j,
            glass ? (on ? ID.glow : ID.pane) : ID.slate,
            glass ? B : [-0.5, 0.8],
            j === rise ? 1 : glass ? (i === 25 ? -0.6 : 0) : j % 3 === 0 ? -0.5 : 0,
          );
        }
      }
      for (let i = -1; i < 26; i++) put(x + i, eave + 1, ID.stone, FRONT, 0.5);
      for (let q = 0; q < 3; q++) {
        const wx = x + 3 + q * 7,
          wy = eave + 5;
        for (let j = 0; j < 10; j++)
          for (let i = 0; i < 5; i++) {
            if (j === 0 && (i === 0 || i === 4)) continue;
            const bar = i === 2 || j === 4;
            put(wx + i, wy + j, bar ? ID.iron : on ? (j < 5 ? ID.hot : ID.glow) : ID.pane, FRONT, bar ? -0.4 : i + j < 4 ? 1.2 : 0);
          }
        for (let i = -1; i < 6; i++) put(wx + i, wy + 10, ID.stone, [0, 0.7], 0.8);
        if (on) {
          lamp(wx + 2, wy + 4, 12, 0.3);
          lamp(wx + 2, base + 5, 12, 0.36);
        }
      }
    }
    {
      const x = 551,
        h = 33,
        ww = 17;
      wall(x, base, ww, h, B, 0.1);
      for (let j = 0; j < 10; j++) {
        const a = Math.round(j * 0.9);
        for (let i = a; i < ww - a; i++) put(x + i, base - h - j, ID.brick, B, j % 3 === 0 ? -0.3 : 0);
        for (const [i, f, t] of [
          [a - 1, [-0.5, 0.8], 0.6],
          [a - 2, [-0.5, 0.8], 0.2],
          [ww - a, [0.6, 0.75], 1],
          [ww - a + 1, [0.6, 0.75], 0.4],
        ] as [number, Face, number][])
          put(x + i, base - h - j, ID.slate, f, t);
      }
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++)
          if (Math.hypot(i, j) < 3.4)
            put(x + 8 + i, base - h + j + 1, i === 0 || j === 0 ? ID.iron : w.engine ? ID.hot : ID.pane, FRONT, 0.4);
      for (let j = 0; j < 13; j++)
        for (let i = 0; i < 9; i++)
          put(
            x + 4 + i,
            base - j,
            i === 0 || i === 8 || j === 12 ? ID.stone : w.engine ? (j < 6 ? ID.glow : ID.ember) : ID.oldwood,
            B,
            i % 3 === 1 ? -0.4 : 0,
          );
      if (w.engine) {
        lamp(x + 8, base - 5, 22, 0.8);
        lamp(x + 8, base + 5, 24, 0.7);
      }
    }
    for (let x = 479; x < 549; x++) {
      const y = base - 10;
      put(x, y, ID.slate, [0, 0.9], 0.6);
      put(x, y + 1, ID.slate, FRONT, -0.9);
      if (x % 17 === 4) for (let j = 2; j < 10; j++) put(x, y + j, ID.iron, FRONT, 0);
    }
    box(478, base, 74, 1, ID.stone, UP, 0.6);
    box(478, base + 1, 74, 2, ID.stone, FRONT, -0.4);
    for (const [x, ww, h] of [
      [484, 5, 4], [490, 4, 6], [508, 6, 4], [511, 4, 3], [533, 5, 5],
    ])
      for (let j = 0; j < h; j++)
        for (let i = 0; i < ww; i++) put(x + i, base - 1 - j, ID.timber, i < ww / 2 ? A : B, j === h - 1 ? 0.9 : 0);
    {
      const x = 581,
        y = 290;
      at(y);
      shade(x, y + 1, 9, 2.4, 1);
      for (const q of [-5, 0, 5]) for (let j = 0; j < 16; j++) put(x + q, y - j, ID.oldwood, q > 0 ? B : A, 0.2);
      line(x - 5, y - 2, x + 5, y - 14, ID.oldwood, FRONT, -0.3);
      for (let j = 0; j < 10; j++)
        for (let i = -7; i <= 7; i++)
          put(x + i, y - 16 - j, ID.timber, [(i / 7) * 0.95, 0.15], (i % 3 === 0 ? -0.4 : 0) + (j === 3 || j === 7 ? -0.8 : 0));
      for (let j = 0; j < 5; j++)
        for (let i = -8 + j * 1.7; i <= 8 - j * 1.7; i++) put(x + i, y - 26 - j, ID.slate, [i / 8, 0.7], j === 4 ? 0.6 : 0);
      line(x - 7, y - 17, x - 12, y - 14, ID.iron, FRONT, 0);
    }
    if (w.yard)
      for (const x of [560, 575]) {
        at(297);
        for (let j = 0; j < 13; j++) put(x, 297 - j, ID.iron, FRONT, 0);
        box(x - 1, 283, 3, 2, ID.hot, FRONT);
        lamp(x, 285, 20, 0.8);
      }
  }
  function lighthouse() {
    const x = 541,
      y = 214;
    at(y, 26);
    shade(x + 4, y + 1, 18, 3, 0.9);
    for (let i = 0; i < 17; i++)
      for (let j = 0; j < 8; j++) put(x + 8 + i, y - j, j < 2 ? ID.stone : ID.white, i < 6 ? A : B, j > 5 ? -1.4 : 0);
    for (let j = 0; j < 7; j++)
      for (let i = Math.round(j < 0 ? 0 : 3 - j * 0.6); i <= 17 + j * 0.2; i++)
        put(
          x + 8 + i,
          y - 14 + j,
          ID.terra,
          i < 4 - j * 0.6 + 1 ? [-0.5, 0.78] : [0.55, 0.76],
          (j % 3 === 2 ? -0.6 : 0) + (j === 0 ? 0.9 : 0),
        );
    for (const i of [16, 21]) {
      box(x + i, y - 5, 2, 3, ID.glow, FRONT);
      lamp(x + i, y - 3, 8, 0.45);
    }
    for (let j = 0; j < 38; j++) {
      const r = 5 - j * 0.055;
      for (let i = -Math.round(r); i <= Math.round(r); i++)
        put(x + i, y - j, (j > 12 && j < 20) || (j > 27 && j < 34) ? ID.red : ID.white, [(i / (r + 0.4)) * 0.96, 0.12], j > 35 ? -0.9 : 0);
    }
    box(x - 1, y - 9, 2, 3, ID.ink, FRONT);
    box(x - 1, y - 25, 2, 3, ID.ink, FRONT);
    box(x - 1, y - 4, 3, 5, ID.oldwood, FRONT, -0.4);
    for (let i = -6; i <= 6; i++) {
      put(x + i, y - 38, ID.iron, [i / 7, 0.7], 1);
      put(x + i, y - 37, ID.iron, FRONT, -0.8);
      if (i % 2 === 0) put(x + i, y - 40, ID.iron, FRONT, 0.8);
      put(x + i, y - 41, ID.iron, [0, 0.8], 0.7);
    }
    box(x - 3, y - 46, 7, 8, ID.ink, FRONT);
    box(x - 2, y - 46, 5, 7, ID.hot, FRONT);
    put(x, y - 43, ID.white, FRONT, 2);
    for (let j = 0; j < 5; j++)
      for (let i = -4 + j * 0.9; i <= 4 - j * 0.9; i++) put(x + i, y - 47 - j, ID.red, [i / 5, 0.6], j === 0 ? -0.5 : 0.2);
    line(x, y - 52, x, y - 55, ID.iron, FRONT, 0.6);
    lamp(x, y - 42, 26, 0.6);
  }
  /* a landing stage on dark piles, with its own lamp */
  function jetty() {
    at(232, 30);
    for (let x = 459; x < 514; x++) {
      const y = 232 - Math.round((x - 459) * 0.05);
      put(x, y, ID.timber, UP, 0.8);
      put(x, y + 1, ID.timber, FRONT, x % 5 === 0 ? -1.2 : -0.4);
      if (x % 8 === 1) for (let j = 2; j < 7; j++) put(x, y + j, ID.oldwood, FRONT, -0.6);
    }
    for (let j = 0; j < 11; j++) put(461, 231 - j, ID.oldwood, FRONT, 0.2);
    box(460, 218, 3, 3, ID.hot, FRONT);
    put(461, 217, ID.ink, FRONT);
    lamp(461, 220, 15, 0.8);
    for (const [x, w] of [
      [492, 5], [499, 4],
    ]) {
      box(x, 227, w, 3, ID.timber, B, -0.1);
      box(x, 226, w, 1, ID.timber, UP, 1);
    }
  }
  function halt() {
    at(302);
    for (let x = 218; x < 286; x++) {
      const y = rail(x) - 3;
      put(x, y, ID.stone, UP, 0.7);
      put(x, y + 1, ID.stone, FRONT, x % 6 === 0 ? -0.9 : -0.1);
      put(x, y + 2, ID.stone, FRONT, -0.9);
    }
    /* an open shelter: posts, a bench, a lamp under the roof, the name of the stop */
    const x0 = 238,
      y = rail(240) - 4;
    for (let j = 0; j < 10; j++)
      for (let i = 0; i < 21; i++) {
        const post = i === 0 || i === 10 || i === 20;
        put(
          x0 + i,
          y - j,
          post ? ID.timber : j < 3 || j > 8 ? ID.timber : ID.oldwood,
          post ? [0.5, 0.3] : FRONT,
          post ? 0.5 : j < 3 ? -0.5 : -1.3,
        );
      }
    box(x0 + 2, y - 3, 7, 1, ID.timber, UP, 0.8);
    box(x0 + 12, y - 3, 7, 1, ID.timber, UP, 0.8);
    box(x0 + 4, y - 7, 4, 2, ID.white, FRONT, 0.3);
    put(x0 + 15, y - 8, ID.hot, FRONT);
    lamp(x0 + 15, y - 6, 9, 0.8);
    for (let j = 0; j < 5; j++)
      for (let i = -3 + j * 0; i < 24; i++) {
        const l = 2 - j,
          r = 21 - (4 - j) * 0.0;
        if (i < l - 3 || i > r + 1) continue;
        put(
          x0 + i,
          y - 14 + j,
          ID.terra,
          [0.25, 0.85],
          (j % 2 ? -0.5 : 0) + (j === 0 ? 0.9 : 0) + (j === 4 ? -0.8 : 0) + (lattice(i, j) - 0.5) * 0.6,
        );
      }
    for (const x of [226, 277]) {
      at(302);
      for (let j = 0; j < 15; j++) put(x, rail(x) - 4 - j, ID.iron, FRONT, 0.2);
      box(x - 1, rail(x) - 21, 3, 4, ID.hot, FRONT);
      put(x, rail(x) - 22, ID.ink, FRONT);
      lamp(x, rail(x) - 18, 16, 0.7);
      lamp(x, rail(x) - 2, 17, 0.7);
    }
  }
  return { house, cottage, church, tent, pitch, factory, lighthouse, jetty, halt };
}
