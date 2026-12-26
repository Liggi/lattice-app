import { TALL, clamp, lattice, lerp, noise, ramp } from '../art/engine';
import { blend, type Brush, type Point } from './brush';
import type { Light } from './day';
import type { Stage } from './stage';
import { black } from './rock';
import { HIGH, type Surface } from './surface';

const ink = '#11112c',
  gleam = '#ffd49a',
  glow = '#74f7e1';

/** How far down our own bank begins, across. It rises on both sides, so the lake lies in a bowl. */
const BRINK: Point[] = [
  [0, 374], [22, 392], [52, 396], [76, 411], [112, 419], [150, 430], [182, 432], [206, 424], [236, 436], [266, 436], [292, 430], [324, 429], [344, 434], [356, 448], [384, 461],
  [418, 464], [452, 452], [474, 428], [506, 421], [548, 403], [574, 394], [594, 374], [600, 372],
];
const brink = (x: number): number => {
  const i = Math.max(1, BRINK.findIndex(([u]) => u >= x));
  const [a, b] = [BRINK[i - 1], BRINK[i]];
  return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0])));
};
/** Where people have walked: from the bottom of the picture up to the rail, and along it. */
const trodden = (x: number, y: number): number => {
  const middle = lerp(309, 268, ramp(446, 506, y)) + Math.sin(y / 9) * 4,
    half = lerp(34, 22, ramp(440, 466, y)) + ramp(466, 506, y) * 16;
  return clamp(1.7 - Math.abs(x - middle) / half);
};
/** Everything on our own side stands nearer than the railway. */
const OURS = 410;

/* The bank is a causeway: the tops of basalt columns, six-sided and closely fitted, some broken off lower than
   others. It is laid out flat and seen in perspective, so a stone is as wide as it is near. */
/** The row the ground would vanish at, how fast it widens towards us, and how steeply we look down on it. */
const EYE = 285,
  SPREAD = 0.054,
  LENS = 372;
const away = (y: number): number => LENS / (SPREAD * (y - EYE));
const rowOf = (z: number): number => EYE + LENS / (SPREAD * z);
const ROOT3 = Math.sqrt(3);

function causeway(b: Surface): void {
  for (let x = 0; x < b.width; x++) {
    b.foot = OURS;
    b.rock(black, 5, 5, x, Math.round(brink(x)) + 3, 1, TALL);
  }
  const centre = (i: number, j: number): Point => [1.5 * i, ROOT3 * (j + (i & 1) / 2)];
  /** How high each column stands. Neighbours broke off together, so they come in terraces. */
  const heights = new Map<number, number>();
  const high = (i: number, j: number): number => {
    const key = i * 1000 + j;
    let h = heights.get(key);
    if (h === undefined) {
      const [u, z] = centre(i, j),
        y = rowOf(z),
        x = 300 + u * SPREAD * (y - EYE);
      const worn = trodden(x, y),
        shore = y - brink(x);
      const swell = noise(u / 8.5 + 40, z / 7 + 9) * 0.75 + noise(u / 3.1, z / 2.7 + 70) * 0.25;
      h = Math.max(0, Math.floor((swell - 0.3) * 8.4)) * 0.56 * (1 - ramp(0.25, 0.9, worn)) * ramp(-6, 22, shore) + (lattice(i, j + 300) > 0.8 ? 0.22 : 0) * (1 - worn);
      // A few stand on their own out in the water.
      if (shore < 0) h = shore > -17 && lattice(i, j + 500) > 0.86 && Math.abs(x - 310) > 50 ? 0.12 : NaN;
      heights.set(key, h);
    }
    return h;
  };
  const stones: [z: number, i: number, j: number][] = [];
  for (let j = Math.floor(away(TALL + 40) / ROOT3); j <= Math.ceil(away(368) / ROOT3); j++)
    for (let i = -66; i <= 66; i++) stones.push([centre(i, j)[1], i, j]);
  stones.sort((p, q) => q[0] - p[0] || p[1] - q[1]);
  for (const [, i, j] of stones) if (high(i, j) >= 0) stone(b, i, j, centre(i, j), high);
}

function stone(b: Surface, i: number, j: number, [u, z]: Point, high: (i: number, j: number) => number): void {
  const h = high(i, j);
  const at = (du: number, dz: number): Point => {
    const row = rowOf(z + dz),
      size = SPREAD * (row - EYE);
    return [300 + (u + du) * size, row - h * size];
  };
  const [w, nw, ne, e, se, sw] = [at(-1, 0), at(-0.5, ROOT3 / 2), at(0.5, ROOT3 / 2), at(1, 0), at(0.5, -ROOT3 / 2), at(-0.5, -ROOT3 / 2)];
  if (e[0] < 0 || w[0] > b.width) return;
  const [x, y] = at(0, 0);
  const size = SPREAD * (rowOf(z) - EYE);
  const near = ramp(385, 500, y + h * size),
    aside = ramp(150, 330, Math.abs(x - 300)),
    worn = trodden(x, y + h * size),
    chance = lattice(i * 3, j + 11);
  // The bank is in the shade of the light it looks at, and darkest at our feet and in the corners.
  const dusk = clamp((0.1 + near * 0.66 + aside * 0.36) * (1 - worn * 0.5));
  const top = blend(blend(blend('#4b3e63', '#6a5272', clamp(h / 1.8 + (chance - 0.5) * 0.36)), '#8b6679', worn * 0.8), '#1d1b3c', dusk);
  const shaded = (c: string): string => blend(c, '#0f0e2a', dusk * 0.8);
  b.foot = Math.max(OURS, Math.round(rowOf(z - 0.8)));
  // Behind us the upper three edges meet its neighbours, and the lower three face us.
  const row = i & 1;
  const back = [high(i - 1, j + row), high(i, j + 1), high(i + 1, j + row)],
    front = [high(i - 1, j + row - 1), high(i, j - 1), high(i + 1, j + row - 1)];
  const up = [w, nw, ne, e],
    down = [w, sw, se, e];
  const along = (line: Point[], x: number): [k: number, y: number] => {
    const k = x < line[1][0] ? 0 : x < line[2][0] ? 1 : 2;
    const [p, q] = [line[k], line[k + 1]];
    return [k, lerp(p[1], q[1], clamp((x - p[0]) / Math.max(0.01, q[0] - p[0])))];
  };
  const faces = [shaded('#1b1939'), shaded('#2c264b'), shaded('#3a3053')];
  for (let v = Math.round(w[0]); v < Math.round(e[0]); v++) {
    const [m, from] = along(up, v + 0.5),
      [k, to] = along(down, v + 0.5);
    const [r0, r1] = [Math.round(from), Math.round(to)];
    const drop = Math.round(((Number.isNaN(front[k]) ? h + 0.9 : h - front[k]) + 0.3) * size) + 1;
    b.side = k - 1;
    b.rect(faces[k], v, r1, 1, drop);
    b.side = 0;
    b.level = HIGH;
    b.rect(top, v, r0, 1, Math.max(1, r1 - r0));
    b.level = 0;
    // Only where it stands above what is behind it does light come over its edge.
    const step = Number.isNaN(back[m]) ? 1 : h - back[m];
    if (step > 0.15) b.rect(blend(top, '#ffb09c', (0.12 + 0.16 * near + 0.3 * clamp(step)) * (1 - dusk * 0.62)), v, r0);
    else b.rect(blend(top, '#15132f', 0.16 + 0.2 * near), v, r0);
    if (Number.isNaN(front[k]) || h - front[k] > 0.15) b.rect(blend(top, '#d8959a', 0.24 * (1 - dusk * 0.7)), v, r1 - 1);
  }
  const wide = (se[0] - sw[0]) / 2,
    deep = (sw[1] - nw[1]) / 2;
  if (chance > 0.93 && worn < 0.2 && deep > 1.6) {
    // Rain stands in the hollow ones.
    b.oval(blend('#174a6a', '#0f1a3c', dusk * 0.6), x, y, wide * 0.9, deep * 0.55);
    b.rect(blend('#6fc3d6', '#2a4a72', dusk * 0.7), x - wide * 0.6, y - deep * 0.55, wide, 1);
  } else if (chance < 0.11 && worn < 0.3) {
    const moss = ['#135569', '#2b7a78', '#83b889'].map((c) => blend(c, '#101a38', dusk * 0.75));
    for (let n = 0; n < wide * 3; n++) b.rect(b.pick(moss), x + b.int(-wide, wide * 0.8), y + b.int(-deep * 0.8, deep * 0.6), b.int(1, 3));
  } else if (chance > 0.5 && chance < 0.62) b.rect(blend(top, '#15132f', 0.3), x - wide * 0.5, y + 0.2, wide * (0.5 + chance), 1);
}

/** One stiff leaf, that narrows to a point and bends under its own weight. */
function leaf(b: Surface, x: number, y: number, angle: number, long: number, wide: number, dark: number): void {
  const [deep, body, bright] = [blend('#0d1c38', '#0a0b22', dark), blend('#155066', '#10183a', dark), blend('#46a091', '#1f4157', dark)];
  const steps = Math.ceil(long * 1.4);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  for (let n = 0; n <= steps; n++) {
    const t = n / steps;
    const u = x + cos * long * t,
      v = y - sin * long * t + long * 0.42 * Math.abs(cos) * t * t;
    const w = Math.max(0.5, wide * Math.sin(Math.PI * (0.2 + 0.8 * t)) ** 0.8);
    // The half that is turned to the sky is the paler.
    b.rect(deep, u - w, v, w * 2 + 1, 1);
    b.rect(body, cos > 0 ? u - w * 0.4 : u - w, v, w * 1.4 + 0.5, 1);
    if (t > 0.12) b.rect(bright, cos > 0 ? u - w * 0.5 : u + w * 0.5, v - 0.5);
  }
}

/** A rosette of them, the back ones first. */
function clump(b: Surface, x: number, y: number, n: number, dark = 0): void {
  b.foot = Math.max(OURS, y);
  const leaves = Math.round(6 + n * 0.45);
  for (let j = 0; j < leaves; j++) {
    const spread = ((j * 7) % leaves) / (leaves - 1);
    const upright = 1 - j / leaves;
    const angle = Math.PI * (0.5 + (spread - 0.5) * lerp(0.96, 0.5, upright)) + (b.rand() - 0.5) * 0.16;
    leaf(b, x + (0.5 - spread) * n * -0.36, y + (j / leaves) * 2, angle, n * lerp(0.95, 1.7, upright) * (0.82 + b.rand() * 0.3), n * 0.085 + 0.6, dark);
  }
  // Bells on thin stems, which open at dusk.
  for (let j = 0; j < 2 + n * 0.18; j++) {
    const u = x + b.int(-n * 0.8, n * 0.8),
      v = y - n * (1 + b.rand() * 0.75);
    b.line(blend('#1b5a64', '#142845', dark), u, v, x + (u - x) * 0.3, y);
    b.rect(blend('#e86a75', '#6d3558', dark * 0.8), u - 1, v - 1, 3, 2);
    b.glowing(blend('#f2a898', '#8a4560', dark * 0.8), gleam, u - 1, v + 1, 3, 1);
    b.rect(blend('#ff9a8c', '#8a4560', dark * 0.8), u, v - 2);
    b.glow('#ff8a5a', u, v + 1, 7, 0.3);
  }
}

const RAILS = [272, 293, 327, 349];
/** The rail, where the path ends. */
function handrail(b: Surface): void {
  b.foot = 437;
  for (let x = RAILS[0]; x <= RAILS[3]; x++) {
    const sag = Math.round(Math.abs(Math.sin(((x - 272) / 77) * 3 * Math.PI)) * 0.8);
    b.rect(ink, x, 420 + sag, 1, 2);
    b.rect('#9b7182', x, 419 + sag);
    b.rect(ink, x, 427 + sag, 1, 1);
  }
  for (const x of RAILS) {
    b.rect(ink, x - 1, 417, 4, 22);
    b.rect('#a87886', x, 418, 1, 20);
    b.rect(gleam, x, 417, 2, 1);
  }
  for (const x of [RAILS[0], RAILS[3]]) b.lamp(x, 416, 9, true);
}

export function overlook(b: Surface): void {
  causeway(b);
  for (const [x, y, n] of [[24, 407, 9], [74, 428, 12], [212, 447, 9], [368, 470, 9], [500, 442, 13], [571, 414, 11]]) clump(b, x, y, n);
  handrail(b);
  // The nearest leaves are only shapes, and frame the rest.
  for (const [x, y, n] of [[-2, 508, 36], [50, 516, 24], [604, 510, 38], [548, 518, 24], [409, 514, 13], [190, 512, 12]]) clump(b, x, y, n, 0.86);
  b.foot = 0;
}

/* ---- whoever is watching ---- */
/** The traveller, with their back to us, and the survey robot that goes with them. */
export function watchers(b: Stage, f: number, l: Light, arriving: boolean): void {
  const s = f / 10;
  b.foot = 443;
  traveller(b, s, arriving);
  robot(b, s, l);
}

function traveller(b: Stage, s: number, arriving: boolean): void {
  // Breathing lifts the shoulders by a pixel. The helmet follows a moment later.
  const breath = Math.sin(s * 1.25) > 0.2 ? -1 : 0,
    head = Math.sin(s * 1.25 - 0.5) > 0.2 ? -1 : 0;
  // They look along the lake, and now and then down at the robot or up at the sky.
  const mood = (s + 11) % 37;
  const down = mood > 24 && mood < 28.5 ? 1 : 0,
    up = mood > 12 && mood < 18 ? 1 : 0;
  b.oval('#100e24b8', 306, 444, 16, 3);
  b.rect(ink, 300, 432, 5, 12);
  b.rect(ink, 308, 431, 5, 13);
  b.rect('#3c3758', 301, 434, 2, 8);
  b.rect('#543a55', 310, 434, 2, 8);
  b.rect('#dac2a2', 310, 440, 3, 2);
  b.rect('#be8a77', 300, 440, 3, 2);
  b.push(0, breath);
  if (arriving) {
    // A wave, for whoever is on the train.
    const w = Math.round(Math.sin(s * 7) * 2);
    b.line(ink, 313, 423, 319 + w, 411, 5, 4);
    b.line('#ff7843', 314, 423, 319 + w, 412, 3, 3);
    b.oval(ink, 320 + w, 410, 2, 2);
    b.oval('#fff0cd', 320 + w, 410, 1, 1);
  }
  b.poly(ink, [296, 435], [298, 421], [301, 418], [311, 418], [315, 423], [316, 435]);
  b.poly('#b54435', [298, 434], [299, 422], [311, 420], [313, 424], [314, 433]);
  b.rect('#ff7843', 311, 422, 3, 9);
  b.rect('#ffa26a', 313, 423, 1, 8);
  b.rect('#d8a889', 299, 431, 14, 2);
  b.rect(ink, 300, 422, 11, 13);
  b.rect('#746681', 301, 423, 8, 10);
  b.rect('#8d7f98', 301, 423, 8, 1);
  b.rect('#bfb6be', 302, 424, 6, 3);
  b.rect('#393954', 302, 429, 6, 3);
  // The pack counts something out in lights.
  const lit = Math.floor(s * 1.6) % 4;
  for (let i = 0; i < 3; i++) b.rect(i < lit ? glow : '#2b6a72', 303 + i, 430);
  b.pop();
  b.push(down, head + down);
  b.oval(ink, 306, 414, 8, 8);
  b.oval('#d6825a', 306, 413, 7, 7);
  b.oval('#fff0cd', 308, 412, 6, 6);
  b.oval('#ff772a', 305, 413, 6, 6);
  b.oval('#db4b32', 303, 414, 5, 4);
  b.rect('#ffbd70', 302, 408, 5);
  b.rect('#fff0cd', 308, 410, 2, 8);
  b.rect(ink, 309, 412 - up, 4, 5);
  b.rect('#31a4b5', 310, 413 - up, 2, 3);
  b.rect('#a5f0ee', 311, 413 - up, 1, 1);
  b.pop();
  // The scarf has the wind in it.
  b.push(0, breath);
  b.line('#35bcb7', 300, 420, 312, 419, 1, 2);
  const gust = 0.6 + 0.55 * noise(s * 0.4, 5);
  let [px, py] = [300, 420];
  for (let i = 1; i <= 22; i++) {
    const x = 300 - i,
      y = 420 + i * 0.16 * (1.5 - gust) + Math.sin(s * 5.2 - i * 0.42) * i * 0.15 * gust;
    b.line('#1b847d', px, py + 1, x, y + 1, 1, i > 18 ? 1 : 2);
    b.rect(glow, x, y, 1, 1);
    [px, py] = [x, y];
  }
  b.pop();
}

function robot(b: Stage, s: number, l: Light): void {
  // It has a little hop, when it can't keep it in any longer.
  const t = (s + 5) % 19;
  const hop = t < 0.9 ? Math.abs(Math.sin((t / 0.45) * Math.PI)) * 4 : 0;
  const y = -Math.round(hop);
  const looks = Math.round(Math.sin(s * 0.37) * 1.3);
  const shut = (s * 10) % 43 < 1.4;
  b.alpha = 1 - hop * 0.12;
  b.oval('#100e24b8', 324, 442, 10 - hop, 2);
  b.alpha = 1;
  b.push(0, y);
  b.rect(ink, 320, 435, 3, 7);
  b.rect(ink, 327, 435, 3, 7);
  b.oval(ink, 325, 434, 6, 5);
  b.oval('#edbb91', 325, 433, 5, 4);
  b.rect('#ffe0b8', 323, 429, 5, 1);
  b.rect('#37264d', 321, 431, 9, 4);
  for (const x of [323, 327]) b.rect(shut ? '#2b6a72' : glow, x + looks, shut ? 433 : 432, 1, shut ? 1 : 2);
  b.rect('#817492', 322, 438, 6, 2);
  b.rect('#ff772a', 323, 438, 3);
  const lean = hop ? 1 : 0;
  b.rect(ink, 323 - lean, 424, 1, 5);
  const { power } = b;
  b.power = Math.max(power, 0.25) * (0.55 + 0.45 * Math.sin(s * 2.4));
  b.lamp(323 - lean, 424, 7);
  b.power = power;
  b.pop();
  b.glow('#ff8032', 314, 438, 9, 0.35 * ramp(0.2, -0.1, l.height));
}

/* A rabbit, since this is a moon. It has a hole somewhere on the right of the path. */
const SITS = ['.......oo.oo..', '......owwowwo.', '......opwopwo.', '......opwopwo.', '.......owwwwo.', '..oooo.owwwwwo', '.owwwwoowwkwwo', 'oswwwwwwwwwwpo', 'owswwwwwwwwwo.', 'oowswwwwswwo..', '.ooswwwowwwo..', '...ooooooooo..'];
const LISTENS = ['.......oo.....', '......owwo.oo.', '......opwoowwo', '......opwowpo.', '.......owwwwo.', '..oooo.owwwwwo', '.owwwwoowwkwwo', 'oswwwwwwwwwwpo', 'owswwwwwwwwwo.', 'oowswwwwswwo..', '.ooswwwowwwo..', '...ooooooooo..'];
const LEAPS = ['....ooo.......', '...owwwooo....', '....ooowwwooo.', '..oooowwwwwwwo', '.owwwwwwwwwkwo', 'oswwwwwwwwwwpo', 'owswwwwwwwwoo.', '.oowwwooswwo..', '..owwo..oowwo.', '..ooo.....oo..'];
export function rabbit(b: Stage, s: number): void {
  const t = (s + 22) % 83;
  const pale = { o: '#241f42', w: '#e6cfd2', s: '#a98fa8', p: '#e79a9c', k: '#241f42' };
  if (t > 46) return;
  // In four hops, a long sit, and off up the bank.
  const [x, y, hopping, left] = ((): [number, number, number, boolean] => {
    const hops = (n: number, from: Point, to: Point): [number, number, number] => {
      const h = n * 4,
        k = Math.floor(h),
        part = clamp((h - k) * 1.6);
      return [lerp(from[0], to[0], (k + part) / 4), lerp(from[1], to[1], (k + part) / 4), Math.sin(part * Math.PI)];
    };
    if (t < 6) return [...hops(t / 6, [447, 481], [394, 475]), true];
    if (t < 40) return [394, 475, 0, t < 27];
    return [...hops(Math.min(0.999, (t - 40) / 6), [394, 475], [447, 484]), false];
  })();
  b.foot = 482;
  b.alpha = ramp(0, 0.6, t) * ramp(46, 45.4, t) * 0.55;
  b.oval('#0c0b22', x, y + 1, 7, 1);
  b.alpha = ramp(0, 0.5, t) * ramp(46, 45.5, t);
  const rows = hopping > 0.1 ? LEAPS : noise(s * 1.4, 21) > 0.6 ? LISTENS : SITS;
  b.sprite(rows, pale, Math.round(x) - 7, Math.round(y - rows.length + 2 - hopping * 7), left);
  b.alpha = 1;
}

/** Long grass on the brink, that moves with the wind. Each blade is a strand of its own. */
const TUFTS: [x: number, y: number, n: number, tall: number][] = [[46, 412, 9, 15], [118, 432, 11, 14], [166, 440, 9, 13], [222, 445, 7, 12], [384, 470, 8, 12], [450, 462, 10, 15], [520, 430, 10, 16], [585, 399, 8, 17], [262, 497, 6, 15], [334, 501, 7, 17]];
export function reeds(b: Brush, s: number): void {
  const gust = noise(s * 0.33, 12);
  for (const [k, [x, y, n, tall]] of TUFTS.entries()) {
    b.foot = Math.max(OURS, y + 2);
    const dark = ramp(455, 500, y) * 0.7;
    const [deep, mid, tip] = ['#123a4c', '#1f6a6c', '#8fc79a'].map((c) => blend(c, '#141333', dark));
    for (let i = 0; i < n; i++) {
      const h = tall * (0.55 + 0.45 * lattice(i, k)),
        root = x + (i - n / 2) * 2.1;
      const bend = (lattice(i, k + 30) - 0.62) * 5 - (1.4 + 3.4 * gust) * (0.6 + 0.4 * Math.sin(s * 1.9 + i * 0.7 + k * 2));
      for (let v = 0; v <= h; v++) {
        const q = v / h;
        b.rect(q > 0.86 ? tip : q > 0.4 ? mid : deep, root + bend * q * q, y - v);
      }
      // Seed heads, on the tallest.
      if (h > tall * 0.86) b.rect(blend('#ffc9a0', '#4a3c62', dark), root + bend - 1, y - h - 1, 2, 2);
    }
  }
}
