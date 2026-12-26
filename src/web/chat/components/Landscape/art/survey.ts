import type { Counts, Face, Point, Sheet, Survey } from './types';
import { FRONT, H, ID, LEFT, N, OF, RIGHT, UP, W, clamp, inside, lattice, lerp, noise, random, sheet } from './engine';
import { mountains } from './mountains';
import { flora } from './trees';
import { carpentry } from './buildings';
import { CLEARINGS, FAR, FIRE, HOUSES, PIERS, QUAY, TENTS, ground, nearPath, rail, scale, shoreAt, shoreline } from './land';

/* the fall: over the lip of the ice, down the step, and out through the boulders to the lake */
export const FALL = { x: 396, top: 161, foot: 184 },
  BECK = [
    [400, 186], [408, 188], [417, 189], [424, 192], [433, 194],
  ];
function water_from_the_ice(s: Sheet) {
  const { put, at } = s;
  for (let y = FALL.top - 2; y <= FALL.foot; y++) {
    const f = (y - FALL.top) / (FALL.foot - FALL.top),
      step = f > 0.38,
      w = step ? 1.6 + f * 1.2 : 1.1 + f * 0.8,
      cx = FALL.x + (step ? 1.4 : 0) + Math.sin(y * 0.24) * 0.7;
    s.z = 1;
    s.far = Math.round(lerp(44, 34, f));
    s.high = Math.max(1, 190 - y);
    for (let i = -4; i <= 5; i++) {
      const q = Math.abs(i - (cx - FALL.x));
      if (q <= w) put(FALL.x + i, y, ID.fall, [0, 0.6], q < 0.7 ? 1.1 : lattice(i, y >> 1) > 0.4 ? 0.1 : -1);
      else if (q < w + 1.6) put(FALL.x + i, y, ID.rock, i < 0 ? [0.5, 0.2] : [-0.5, 0.2], -1.7);
    }
  }
  /* spray where it lands */
  for (let j = -3; j <= 2; j++)
    for (let i = -7; i <= 7; i++)
      if (Math.hypot(i / 7, j / 3) < 0.6 + noise(i * 0.7, j) * 0.5) put(FALL.x + 1 + i, FALL.foot + j, ID.fall, [0, 0.7], -0.9 + j * -0.2);
  for (let i = 1; i < BECK.length; i++) {
    const [a, b] = BECK[i - 1],
      [c, d] = BECK[i];
    for (let k = 0; k <= 10; k++) {
      at(b, 34);
      put(a + ((c - a) * k) / 10, b + ((d - b) * k) / 10, ID.fall, [0, 0.8], -1);
    }
  }
  s.high = 0;
}
let mountainBase: Sheet | null = null;
export function survey(counts: Counts): Survey {
  if (!mountainBase) {
    mountainBase = sheet();
    mountains(mountainBase);
  }
  const s = sheet();
  for (const k of ['M', 'NX', 'NY', 'T', 'A', 'Z', 'UP', 'SN', 'O'] as const) s[k].set(mountainBase[k]);
  const R = random(7321),
    { put, at, box, shade, lamp } = s,
    { sprig, spruce, round, bush } = flora(s, R),
    { house, cottage, church, tent, pitch, factory, lighthouse, jetty, halt } = carpentry(s, R);
  const camp = (x: number, y: number) => Math.hypot((x - 333) / 84, (y - 240) / 28);
  ground(s);
  /* the near bank, in the shade of its own trees: a frame, darkest at the corners, open in the middle */
  for (let x = 0; x < W; x++) {
    const top = x < 292 ? rail(x) + 10 : shoreAt(x);
    for (let y = Math.max(0, Math.round(top)); y < H; y++) {
      at(y, 0);
      const d = y - top,
        k = noise(x / 30, y / 10),
        corner = Math.abs(x - 330) / 300,
        tuft = lattice(x >> 1, y) > 0.94 && noise(x / 16, y / 8) > 0.45;
      put(
        x,
        y,
        ID.grass,
        [clamp((x - 150) / 500, -0.2, 0.3), 0.8],
        -1.05 - corner * 0.9 - clamp(d / 50) * 0.8 + (k > 0.62 ? 0.5 : k < 0.35 ? -0.5 : 0) + (tuft ? (noise(x, 5) > 0.5 ? 0.8 : -0.6) : 0),
      );
    }
  }
  const near = shoreline(s);
  /* forest on the mountain's feet: thick in the hollows, thin on the ribs, broken by pastures and one slide path */
  const wood = [],
    gorge = (x: number, y: number) => (x > 388 && x < 414 && y < 189) || (x > 400 && x < 440 && y > 182 && y < 197);
  for (let k = 0; k < 2700; k++) {
    const x = R() * 452,
      y = 146 + R() * 66,
      line = 162 - 14 * noise(x / 21, 4) - 10 * noise(x / 8, 7) + (x > 300 && x < 430 ? (x - 300) * 0.09 : 0),
      thick = noise(x / 15, y / 9),
      r1 = R(),
      r2 = R();
    if (
      y < line ||
      y > 203 + noise(x / 10, 5) * 11 ||
      CLEARINGS.some((c) => inside(c, x + noise(y / 4, 3) * 8 - 4, y)) ||
      (y < line + 13 && thick < 0.52) ||
      camp(x, y) < 1.12 ||
      gorge(x, y)
    )
      continue;
    if (x > 404 && x > 404 + (206 - y) * 1.6 + 6) continue;
    wood.push([x, y, (8.5 + (y - 146) * 0.14) * (0.72 + r1 * 0.62), r2]);
  }
  for (let k = 0; k < 1250; k++) {
    const x = 420 + R() * 180,
      y = 134 + R() * 55,
      left = x < 482,
      line = left ? 141 + (x - 420) * 0.72 + noise(x / 8, 6) * 8 : 182 - (x - 492) * 0.62 + noise(x / 9, 6) * 13,
      r1 = R();
    if ((x > 482 && x < 492) || y < line || gorge(x, y) || (y < line + 12 && noise(x / 9, y / 8) < 0.5)) continue;
    wood.push([x, y, (8 + (y - 140) * 0.06) * (0.7 + r1 * 0.6), 1]);
  }
  wood.sort((a, b) => a[1] - b[1]);
  for (const [x, y, h] of wood) {
    at(y, Math.round(70 - (y - 146) * 0.5));
    s.high = y > 189 ? 0 : Math.max(1, Math.round(190 - y));
    const larch = noise(x / 13, y / 8 + 40) > (y < 175 ? 0.82 : 0.76);
    sprig(x, y, h, larch ? ID.larch : ID.spruce, (noise(x / 18, y / 6) - 0.5) * 0.8);
  }
  s.high = 0;
  water_from_the_ice(s);

  /* everything that stands on the ground, from the back forward */
  const queue: [y: number, draw: () => void, owner: number][] = [],
    casts: Point[] = [],
    stand = (y: number, f: () => void, who = '') => queue.push([y, f, OF[who]]),
    smokes: Point[] = [],
    tree = (x: number, y: number, h: number, o?: { m?: number; lift?: number; wide?: number }) => {
      casts.push([x, y, h * 0.2, h]);
      stand(y, () => {
        at(y);
        shade(x - 1, y + 1, h * 0.2, Math.max(1.4, h * 0.05), 1);
        spruce(x, y, h, o);
      });
    },
    leafy = (x: number, y: number, r: number, m?: number) => {
      casts.push([x, y, r * 1.1, r * 2.4]);
      stand(y, () => {
        at(y);
        shade(x, y + 1, r * 1.3, 1.8, 1);
        round(x, y, r, m);
      });
    };
  /* spruces in stands, not rows. The dark wedge between village and camp holds the middle of the picture */
  for (const [x, y, h] of [
    [254, 234, 25], [247, 239, 31], [262, 240, 22], [240, 246, 27], [253, 250, 38], [263, 256, 30], [245, 259, 33], [258, 268, 41],
    [268, 266, 24], [249, 274, 30], [238, 268, 22], [262, 279, 26], [6, 226, 26], [0, 240, 38], [13, 238, 24], [5, 262, 46],
    [17, 256, 28], [-2, 290, 54], [12, 284, 33], [206, 214, 17], [213, 217, 22], [222, 219, 18], [196, 206, 15], [202, 209, 19],
    [286, 205, 19], [279, 208, 22], [272, 206, 17], [263, 210, 24], [256, 214, 20], [299, 204, 16], [318, 203, 19], [326, 205, 15],
    [345, 203, 18], [360, 204, 22], [368, 206, 17], [384, 205, 20], [393, 207, 24], [401, 211, 19], [407, 216, 24], [414, 221, 17],
    [417, 230, 19], [421, 238, 15], [402, 206, 15], [407, 201, 13], [413, 202, 16], [419, 204, 14], [424, 200, 12], [396, 199, 15],
  ])
    tree(x, y, h);
  for (const [x, y, h] of [
    [232, 241, 21], [270, 277, 18], [210, 221, 15], [409, 223, 18], [292, 206, 15], [24, 246, 18],
  ])
    tree(x, y, h, { m: ID.larch, wide: 1.15 });
  for (const [x, y, h] of [
    [573, 218, 20], [580, 222, 27], [588, 219, 22], [596, 226, 31], [603, 221, 26], [576, 234, 24], [600, 248, 36], [568, 240, 17],
    [606, 276, 42], [575, 282, 20], [596, 262, 24],
  ])
    tree(x, y, h);
  /* the wood comes down to the back of the camp in clumps, so the clearing is the size of the camp. Its own random numbers, so no other tree changes. */
  {
    const wild = flora(s, random(4417));
    for (const [x, y, h, l] of [
      [277, 225, 20], [283, 221, 17], [289, 223, 22], [296, 219, 15], [303, 221, 18, 1], [322, 217, 14], [328, 219, 19], [335, 217, 15],
      [341, 220, 17], [362, 218, 15], [369, 221, 20], [376, 219, 16, 1], [383, 223, 23], [390, 221, 18], [396, 226, 24], [403, 230, 20],
      [409, 234, 17],
    ]) {
      casts.push([x, y, h * 0.2, h]);
      stand(y, () => {
        at(y);
        shade(x - 1, y + 1, h * 0.2, 1.4, 1);
        wild.spruce(x, y, h, l ? { m: ID.larch, wide: 1.15 } : {});
      });
    }
    for (const [x, y, r] of [
      [310, 222, 3], [349, 221, 3], [356, 220, 2], [272, 232, 3], [402, 240, 3],
    ])
      stand(y, () => {
        at(y);
        wild.bush(x, y, r);
      });
  }
  for (const [x, y, r] of [
    [130, 262, 5], [106, 259, 4], [72, 252, 5], [210, 266, 5], [218, 270, 4], [202, 268, 4], [30, 280, 5], [62, 283, 4], [190, 240, 4],
    [128, 290, 5], [182, 297, 4], [44, 250, 4], [158, 240, 4], [112, 226, 4], [120, 224, 3],
  ])
    leafy(x, y, r);
  for (const [x, y, r] of [
    [296, 281, 3], [308, 274, 2], [352, 269, 3], [381, 264, 2], [402, 256, 3], [412, 249, 2], [288, 268, 2], [24, 291, 3], [86, 290, 2],
    [236, 284, 3], [216, 246, 2],
  ])
    stand(y, () => {
      at(y);
      bush(x, y, r);
    });
  stand(252, () => church(121, 252), 'projects');
  stand(214, lighthouse, 'inbox');
  stand(230, jetty, 'inbox');
  stand(292, () => factory(counts.jobs), 'jobs');
  stand(302, halt);
  casts.push([121, 252, 5, 62], [136, 252, 12, 18], [541, 214, 4, 54], [581, 290, 6, 30]);
  HOUSES.forEach(([x, y, f], i) => {
    if (i >= counts.projects) return;
    casts.push([x, y, 12 * scale(y), 17 * scale(y)]);
    stand(
      y,
      () => {
        const p = house(x, y, f, i);
        if ([0, 2, 5, 8, 10].includes(i)) smokes.push([...p, scale(y), i]);
      },
      'projects',
    );
  });
  FAR.houses
    .slice(0, Math.max(0, counts.projects - HOUSES.length))
    .forEach(([x, y], i) => stand(y + 1, () => cottage(x, y, i), 'projects'));
  TENTS.forEach(([x, y, f, c], i) =>
    stand(
      y,
      () => (i < counts.sessions ? (casts.push([x, y, 7 * scale(y), 8 * scale(y)]), tent(x, y, f, c)) : i < 4 && pitch(x + 3, y)),
      i < counts.sessions ? 'sessions' : '',
    ),
  );
  FAR.tents.slice(0, Math.max(0, counts.sessions - TENTS.length)).forEach(([x, y], i) =>
    stand(
      y + 1,
      () => {
        at(y);
        for (let j = 0; j < 4; j++)
          for (let q = -3 + j; q <= 4 - (j >> 1); q++)
            put(x + q, y - j, ID[['cream', 'rust', 'teal'][i % 3]], q > 0 ? [0.6, 0.6] : [-0.6, 0.3], j === 3 ? 0.8 : 0);
        put(x - 1, y, ID.glow, FRONT);
        put(x - 1, y - 1, ID.ember, FRONT);
        lamp(x, y, 5, 0.5);
      },
      'sessions',
    ),
  );
  stand(
    FIRE[1],
    () => {
      const [x, y] = FIRE;
      at(y);
      if (counts.sessions) {
        s.hearth(x, y + 2, 40, 0.95);
        s.hearth(x, y - 8, 96, 0.36);
      }
      shade(x, y + 1, 9, 2.4, 0.8);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        put(x + Math.cos(a) * 4.6, y + Math.sin(a) * 1.8, ID.stone, [Math.cos(a) * 0.7, 0.6], 0.4);
        put(x + Math.cos(a) * 4.6, y + Math.sin(a) * 1.8 + 1, ID.stone, FRONT, -1);
      }
      for (const [a, b, w] of [
        [-17, 3, 7], [11, 4, 8], [2, 8, 8],
      ]) {
        box(x + a, y + b - 1, w, 1, ID.timber, UP, 0.8);
        box(x + a, y + b, w, 1, ID.oldwood, FRONT, -0.8);
        put(x + a + w, y + b, ID.hay, RIGHT);
      }
    },
    'sessions',
  );
  /* a canoe drawn up on the point, and washing between two trees behind the church */
  stand(266, () => {
    at(266);
    for (let i = 0; i < 13; i++) {
      const e = Math.min(i, 12 - i);
      put(378 + i, 263 - (e < 2 ? 1 : 0), ID.red, UP, 0.5);
      if (e > 0) put(378 + i, 264, ID.red, FRONT, -0.6);
    }
  });
  queue
    .sort((a, b) => a[0] - b[0])
    .forEach((q) => {
      s.owner = q[2];
      q[1]();
    });
  s.owner = 0;
  const LANDS = new Set([ID.grass, ID.earth, ID.meadow]);
  for (let i = 0; i < N; i++) if (LANDS.has(s.M[i])) s.O[i] = 0;
  /* small tents make a small target, so the trodden ground round each of them and round the fire answers too */
  const reach = (x: number, y: number, rx: number, ry: number) => {
    for (let j = -Math.ceil(ry); j <= ry; j++)
      for (let i = -Math.ceil(rx); i <= rx; i++) {
        const q = (y + j) * W + x + i;
        if (Math.hypot(i / rx, j / ry) <= 1 && !s.O[q] && LANDS.has(s.M[q])) s.O[q] = OF.sessions;
      }
  };
  if (counts.sessions) {
    reach(FIRE[0], FIRE[1] + 1, 24, 10);
    TENTS.slice(0, counts.sessions).forEach(([x, y, f]) => reach(x + (f ? -3 : 3), y - 3, 15, 8));
  }

  const { M, Z, SRC, RD } = s;
  /* the line, its embankment, the quay */
  for (let x = 0; x < W; x++) {
    const y = rail(x),
      over = x >= 294 && x < 448;
    at(303);
    if (x >= 446)
      for (let Y = 304; Y < QUAY; Y++) {
        const row = (Y - 304) >> 2,
          joint = (x + row * 4) % 9 === 0 || (Y - 304) % 4 === 3;
        put(x, Y, ID.stone, FRONT, Y === 304 ? 1.2 : joint ? -0.9 : (lattice((x / 9) | 0, row) - 0.5) * 1.1);
      }
    if (!over) {
      put(x, y + 2, ID.scree, UP, -0.4 + lattice(x, 1) * 0.6);
      put(x, y + 1, ID.oldwood, UP, x % 4 < 2 ? 0.3 : -0.5);
    }
    put(x, y, ID.iron, [0.3, 0.9], 1.6);
    if (x < 294)
      for (let j = 3; j < 9 + 2 * noise(x / 14, 5); j++)
        put(
          x,
          y + j,
          ID.stone,
          FRONT,
          (j === 3 ? 0.7 : -0.3) + ((x + (j >> 1) * 3) % 7 === 0 ? -0.8 : 0) + (lattice((x / 7) | 0, j >> 1) - 0.5) * 0.8,
        );
  }
  /* what the lake gives back. Nearer things are mirrored about their own waterline and hide what is beyond;
    the mountains and the sky are mirrored about the far shore. */
  for (let x = 286; x < W; x++) {
    const edges = [];
    let was = false;
    for (let y = 180; y < H; y++) {
      const i = y * W + x,
        w = M[i] === ID.water;
      if (w && !was) edges.push(y);
      was = w;
      if (!w) continue;
      let src = -1,
        d = y - 189;
      for (let e = edges.length - 1; e >= 0; e--) {
        const yb = edges[e],
          sy = 2 * yb - 1 - y;
        if (sy < 0 || yb < 196 || (y > 312 && x < 452 && yb < 306)) continue;
        const q = sy * W + x;
        if (M[q] !== ID.water && Z[q] >= yb - (yb > 300 ? 26 : 15) && Z[q] > 1) {
          src = q;
          d = y - yb;
          break;
        }
      }
      if (src < 0) {
        const sy = clamp(376 - y, 0, 188);
        src = sy * W + x;
        d = y - 189;
      }
      SRC[i] = src;
      RD[i] = clamp(d, 0, 255);
    }
  }
  /* the viaduct: five tall arches, a course of voussoirs, piers that taper up from the water */
  const span = 31,
    x0 = 294,
    arches = 5,
    deck = new Map();
  for (let x = x0 - 4; x < 450; x++) {
    const y = rail(x),
      k = (x - x0) % span,
      z = k - span / 2 + 0.5,
      half = 11.5,
      pier = Math.abs(z) > half || x < x0 || x >= x0 + span * arches,
      top = y + 6,
      soffit = top + half - Math.sqrt(Math.max(0, half * half - z * z));
    at(304);
    put(x, y - 1, ID.stone, UP, x % 6 < 1 ? -0.4 : 0.9);
    put(x, y - 2, ID.stone, [0.2, 0.9], x % 6 < 1 ? -9 : 0.3);
    for (let Y = y + 1; Y < (pier ? PIERS : soffit); Y++) {
      const row = (Y - y) >> 2,
        joint = (Y - y) % 4 === 3 || (x + row * 3) % 8 === 0,
        ring = !pier && Y > soffit - 2.6,
        t =
          (ring ? 0.9 : joint ? -0.6 : (lattice(((x + row * 3) / 8) | 0, row) - 0.5) * 0.9) -
          (Y > PIERS - 6 ? 0.8 : 0) -
          (Y === y + 3 ? 0.9 : 0);
      const edge = pier && x >= x0 && x < x0 + span * arches,
        face = edge && z < -half && z > -half - 3 ? [0.85, 0.15] : edge && z > half && z < half + 1.2 ? [-0.85, 0.1] : FRONT;
      put(x, Y, ID.stone, face, t);
      deck.set(Y * W + x, 1);
    }
  }
  for (let y = PIERS; y < H; y++)
    for (let x = 286; x < 452; x++) {
      const i = y * W + x,
        q = (PIERS * 2 - 1 - y) * W + x;
      if (M[i] === ID.water && deck.has(q)) {
        SRC[i] = q;
        RD[i] = y - PIERS;
      }
    }

  const rock = (x: number, y: number, w: number, h: number) => {
    at(y + 1, 0);
    shade(x - 1, y + 1, w * 0.7, 1.6, 0.8);
    for (let j = 0; j < h; j++)
      for (let i = -Math.ceil(w / 2); i <= w / 2; i++) {
        const e = (Math.abs(i + j * 0.25) / (w / 2)) ** 2.2 + ((j + 0.5) / h) ** 3;
        if (e > 1) continue;
        put(
          x + i,
          y - j,
          ID.rock,
          i > w * 0.14 - j * 0.2 ? [0.72, 0.35] : j > h * 0.55 ? [-0.2, 0.9] : [-0.66, 0.3],
          (j === 0 ? -1 : 0) - 0.3,
        );
      }
  };
  for (const r of [
    [318, 374, 11, 7], [329, 377, 7, 4], [455, 380, 13, 8], [466, 383, 7, 4], [508, 374, 9, 6], [248, 352, 10, 7], [256, 355, 6, 4],
    [128, 346, 12, 7], [407, 386, 8, 5],
  ])
    rock(r[0], r[1], r[2], r[3]);
  /* the way up from the front of the picture: a path to the crossing, with an old rail fence beside it */
  const WAY = [
    [208, 474], [194, 444], [180, 418], [176, 396], [190, 380], [214, 366], [232, 352], [236, 338], [227, 326], [217, 318], [213, 311],
  ];
  for (let y = 310; y < H; y++)
    for (let x = 150; x < 260; x++) {
      const d = nearPath(WAY, x, y),
        half = 2.6 + (y - 310) * 0.045;
      if (M[y * W + x] !== ID.grass) continue;
      at(y, 0);
      if (d < half + noise(x / 3, y / 2) * 1.6) put(x, y, ID.earth, UP, -1.5 - clamp((y - 330) / 50) * 0.6 + (d > half - 1 ? -0.5 : 0.2));
      else if (d < half + 3) s.tone(x, y, -0.5);
    }
  /* where the path meets the line: a ramp up through the wall, boards between the rails, a white gate standing open */
  {
    const cx = 213;
    for (let x = cx - 9; x <= cx + 9; x++) {
      const y = rail(x),
        q = x - cx;
      for (let Y = y - 7; Y <= y + 13; Y++) {
        const half = Y <= y + 2 ? 5 : 5 + (Y - y - 2) * 0.16,
          e = Math.abs(q) - half;
        if (e > 2.2) continue;
        at(303);
        if (Y >= y - 1 && Y <= y + 2) {
          if (e <= 1) put(x, Y, ID.timber, UP, (Y === y || Y === y + 2 ? -1 : 0.5) + (q % 3 === 0 ? -0.5 : 0));
          continue;
        }
        if (e <= 0)
          put(x, Y, ID.earth, UP, (Y < y ? 0.2 : -0.7 - (Y - y) * 0.05) + (noise(x / 2.5, Y / 1.6) > 0.62 ? 0.5 : 0) + (e > -1 ? -0.4 : 0));
        else if (Y > y + 2) put(x, Y, ID.stone, e < 1.2 ? [q < 0 ? 0.7 : -0.7, 0.4] : UP, e < 1.2 ? -1 : 0.8);
      }
      if (Math.abs(q) <= 5) {
        put(x, y, ID.iron, UP, 1.2);
      }
    }
    const gate = (x: number, y: number, f: number) => {
      at(y + 3, 0);
      box(x, y - 8, 2, 9, ID.white, FRONT, -0.2);
      put(x, y - 9, ID.white, UP, 0.6);
      put(x + 1, y - 9, ID.white, UP, 0.6);
      for (let k = 1; k < 7; k++) {
        const X = x + (f > 0 ? 1 : 0) + f * k,
          d = Math.round(k * 0.5);
        put(X, y - 6 + d, ID.white, UP, 0.3);
        put(X, y - 3 + d, ID.white, FRONT, -0.3);
        if (k === 6) for (let j = 0; j < 6; j++) put(X, y - 7 + d + j, ID.white, FRONT, 0);
      }
    };
    gate(cx - 9, rail(cx) + 7, -1);
    gate(cx + 8, rail(cx) + 7, 1);
  }
  const post = (x: number, y: number, h: number) => {
      at(y, 0);
      for (let j = 0; j < h; j++) put(x, y - j, ID.post, [0.4, 0.3], -0.6 + (j === h - 1 ? 1 : 0));
    },
    rails = [
      [166, 378], [178, 370], [191, 362], [204, 354], [214, 345], [217, 335], [211, 326],
    ];
  rails.forEach(([x, y], i) => {
    if (i) {
      const [a, b] = rails[i - 1];
      for (let k = 1; k < 13; k++) {
        const X = a + ((x - a) * k) / 13,
          Y = b + ((y - b) * k) / 13;
        at(Y, 0);
        put(X, Y - 5, ID.post, [0, 0.8], -0.7);
        put(X, Y - 2, ID.post, [0, 0.5], -1.2);
      }
    }
  });
  rails.forEach(([x, y]) => post(x, y, 7));
  /* flowers where the light gets in */
  for (let k = 0; k < 150; k++) {
    const c = [
        [232, 374], [150, 356], [330, 384], [404, 384], [128, 372],
      ][k % 5],
      x = c[0] + (R() - 0.5) * 46,
      y = c[1] + (R() - 0.5) * 16,
      i = Math.round(y) * W + Math.round(x);
    if (M[i] !== ID.grass || noise(x / 6, y / 4) < 0.45) continue;
    at(y, 0);
    put(x, y, [ID.bloom, ID.white, ID.ochre, ID.violet][(k >> 2) % 4], UP, -0.6);
    put(x, y + 1, ID.leaf, UP, -1);
  }
  /* two deer at the edge of the wood */
  const deer = (x: number, y: number, f: number, head: boolean) => {
    at(y, 0);
    const P = (i: number, j: number, m: number, fc: Face, t: number) => put(x + f * i, y - j, m, fc, t);
    for (let i = 0; i < 8; i++)
      for (let j = 4; j < 7; j++) if (!(i === 0 && j === 6)) P(i, j, ID.hide, j === 6 ? UP : FRONT, j === 4 ? -0.8 : -0.2);
    for (const i of [0, 1, 6, 7]) for (let j = 0; j < 4; j++) if (i % 7 === 0 || j > 1) P(i, j, ID.hide, FRONT, -1);
    P(-1, 6, ID.white, UP, 0);
    if (head)
      for (const [i, j] of [
        [8, 6], [8, 7], [9, 7], [9, 8], [9, 9], [10, 9], [11, 9], [10, 10], [9, 11], [8, 11],
      ])
        P(i, j, ID.hide, RIGHT, j > 10 ? 0.4 : 0);
    else
      for (const [i, j] of [
        [8, 5], [9, 4], [9, 3], [10, 2], [11, 1], [10, 3], [9, 5],
      ])
        P(i, j, ID.hide, RIGHT, 0);
  };
  deer(103, 351, 1, true);
  deer(119, 356, 1, false);
  const front = [];
  for (const [x, y, h] of [
    [74, 326, 20], [83, 329, 30], [92, 328, 23], [257, 332, 24], [266, 337, 36], [276, 342, 30], [287, 350, 46], [298, 360, 54],
    [279, 364, 34], [309, 373, 38], [268, 356, 22], [12, 350, 66], [34, 358, 50], [54, 362, 60], [70, 370, 44], [543, 374, 36],
    [553, 370, 52], [564, 376, 42], [529, 384, 30], [576, 366, 64], [588, 350, 48],
  ])
    front.push([x, y, h, -0.9]);
  for (const [x, y, h] of [
    [186, 331, 13], [194, 334, 17], [137, 340, 15], [246, 372, 15], [253, 376, 19], [156, 386, 16], [338, 392, 17], [347, 396, 23],
    [430, 396, 18], [120, 384, 14],
  ])
    front.push([x, y, h, -0.8]);
  for (const [x, y, h] of [
    [-4, 406, 172], [20, 412, 134], [42, 410, 104], [62, 416, 80], [82, 420, 58], [97, 424, 44], [126, 428, 52], [142, 424, 40],
    [284, 424, 62], [300, 428, 74], [317, 426, 50], [606, 410, 178], [588, 414, 130], [570, 416, 98], [551, 420, 78], [533, 424, 56],
    [516, 426, 42], [474, 424, 30],
  ])
    front.push([x, y, h, -1.6]);
  front
    .sort((a, b) => a[1] - b[1])
    .forEach(([x, y, h, l]) => {
      at(y, 0);
      shade(x, y, h * 0.2, 2, 0.6);
      spruce(x, y, h, { lift: l, wide: 1.12 });
    });
  foreground(s, rock, spruce, bush);
  return Object.assign(s, { near, smokes, casts, paths: {} });
}
/* below the picture's own frame, for a tall pane: the bank runs on toward us, with its own trees at the corners,
   a bench that looks over the lake, and the middle left open. It draws last, so nothing above it changes. */
function foreground(
  s: Sheet,
  rock: (x: number, y: number, w: number, h: number) => void,
  spruce: ReturnType<typeof flora>['spruce'],
  bush: ReturnType<typeof flora>['bush'],
) {
  const { M, put, at, box, shade } = s;
  for (const r of [
    [236, 414, 13, 8], [246, 417, 7, 4], [398, 424, 15, 9], [385, 427, 7, 5], [454, 408, 9, 6], [162, 436, 10, 6],
  ])
    rock(r[0], r[1], r[2], r[3]);
  {
    const x = 356,
      y = 412;
    at(y, 0);
    shade(x + 10, y + 1, 14, 2.4, 1);
    for (const i of [1, 19]) for (let j = 0; j < 11; j++) put(x + i, y - j, ID.oldwood, j > 4 ? FRONT : LEFT, -0.4);
    for (const j of [9, 7]) box(x, y - j, 21, 1, ID.timber, FRONT, j === 9 ? 0.7 : 0.1);
    box(x, y - 4, 21, 1, ID.timber, UP, 0.5);
    box(x, y - 3, 21, 1, ID.oldwood, FRONT, -0.8);
  }
  for (let k = 0; k < 260; k++) {
    const [cx, cy, rx, ry] = [
        [252, 432, 40, 16], [330, 420, 36, 20], [426, 428, 44, 18], [214, 404, 26, 10], [300, 440, 60, 12],
      ][k % 5],
      x = cx + (lattice(k, 91) - 0.5) * 2 * rx,
      y = cy + (lattice(k, 92) - 0.5) * 2 * ry,
      i = Math.round(y) * W + Math.round(x);
    if (y >= H - 1 || y < 396 || M[i] !== ID.grass || noise(x / 8, y / 5) < 0.45) continue;
    at(y, 0);
    const tall = 1 + Math.round(lattice(k, 93) * 2);
    for (let j = 0; j < tall; j++) put(x, y - j, ID.leaf, FRONT, -0.9);
    put(x, y - tall, [ID.bloom, ID.white, ID.ochre, ID.violet][(k >> 2) % 4], UP, -0.4);
    if (k % 3 === 0) put(x + 1, y - tall, [ID.bloom, ID.white, ID.ochre, ID.violet][(k >> 2) % 4], UP, -0.8);
  }
  for (const [x, y, r] of [
    [148, 440, 5], [318, 446, 6], [474, 446, 6], [270, 446, 4],
  ]) {
    at(y, 0);
    bush(x, y, r, ID.leaf, -1.3);
  }
  for (const [x, y, h] of [
    [116, 450, 46], [92, 456, 58], [60, 460, 70], [24, 466, 84], [-6, 470, 96], [492, 452, 44], [514, 458, 56], [546, 462, 70],
    [580, 468, 86], [608, 472, 100], [300, 470, 48], [322, 474, 60], [436, 474, 44],
  ]) {
    at(y, 0);
    shade(x, y, h * 0.2, 2, 0.6);
    spruce(x, y, h, { lift: -1.9, wide: 1.12 });
  }
}
