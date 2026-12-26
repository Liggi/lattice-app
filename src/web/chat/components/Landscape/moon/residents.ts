import { TALL, clamp, lattice, lerp, noise, ramp, smooth } from '../art/engine';
import type { Totals } from '../art/types';
import { blend, type Brush, type Point } from './brush';
import type { Light } from './day';
import { along, figure, type Round } from './people';
import { alloy, chalk, ochre, outline, steel } from './roofs';
import type { Stage } from './stage';
import { HEARTH, PIVOT, SPRING, STACKS, WHEEL, YARD } from './town';

/* Everything in the settlement that moves. Each keeps to a clock of its own, of a length that shares no factor with
   the others', so the town never comes round to the same moment twice while anyone is watching. Time is in seconds. */

const PI2 = 2 * Math.PI;
/** 0 to 1 and round again. */
const round = (s: number, every: number, from = 0): number => (((s + from) / every) % 1 + 1) % 1;

/* ---- the water that falls ---- */
function fall(b: Stage, s: number): void {
  const [x, top] = SPRING,
    foot = 257;
  b.foot = foot + 2;
  const step = Math.floor(s * 12);
  // It comes out of the dark of the arch, and quickens as the channel narrows.
  for (let y = 199; y < top; y++)
    for (let u = -4; u <= 4; u++) {
      const run = noise(u * 0.9 + 20, (y - step * 0.8) / 2.6);
      b.rect(y === top - 1 || run > 0.72 ? '#d2f4f4' : Math.abs(u) === 4 ? '#24507e' : run > 0.5 ? '#5cb4d4' : y < 202 ? '#24507e' : '#3a86b6', x + u, y);
    }
  for (let y = top; y < foot; y++) {
    const t = (y - top) / (foot - top);
    // It leaves the lip whole, spreads, and comes apart as it falls.
    const half = 3 + 2.6 * t ** 0.7 + (noise(y / 3.1, step / 5) - 0.5) * 1.6 * t;
    for (let u = Math.round(-half); u <= Math.round(half); u++) {
      const strand = lattice(u, 7),
        speed = 2.2 + strand * 1.4;
      const run = noise(u * 1.7 + 3, (y - step * speed) / 7.5);
      const edge = Math.abs(u) > half - 1.2;
      const c = run > 0.66 ? '#f4ffff' : run > 0.5 ? '#a9e6f0' : edge ? '#6fbcd6' : run > 0.34 ? '#5cb4d4' : '#3a86b6';
      b.alpha = edge ? 0.62 : 0.94;
      b.rect(c, x + u, y);
    }
  }
  // Where it lands: a boil of foam, rings going out, and spray that hangs over it.
  b.alpha = 1;
  for (let i = 0; i < 9; i++) {
    const t = round(s, 0.9 + lattice(i, 3) * 0.5, lattice(i, 5));
    b.rect(t < 0.5 ? '#f4ffff' : '#a9e6f0', x - 6 + lattice(i, 9) * 13, foot - Math.sin(t * Math.PI) * 3.4, 2, 1);
  }
  for (let i = 0; i < 3; i++) {
    const t = round(s, 3.3, i * 1.1);
    b.alpha = (1 - t) * 0.6;
    const w = 6 + t * 15;
    b.rect('#d2f4f4', x - w, foot + 1 + t * 5, w * 0.7);
    b.rect('#d2f4f4', x + w * 0.35, foot + 1 + t * 5, w * 0.7);
  }
  for (let i = 0; i < 12; i++) {
    const t = round(s, 4.6 + lattice(i, 13) * 2, lattice(i, 14) * 7);
    b.alpha = Math.sin(t * Math.PI) * 0.26;
    b.oval('#e6f6f4', x + (lattice(i, 15) - 0.5) * 15 - t * 7, foot - 1 - t * 10, 2 + t * 3.4, 1 + t * 1.6);
  }
  b.alpha = 1;
  b.glow('#14cce2', x, foot - 1, 21, 0.36, 0.6);
}

/** Banks of mist going slowly along the far shore. */
function mist(b: Stage, s: number, l: Light): void {
  b.foot = 240;
  const thick = clamp(l.vapour * 0.62 - 0.12);
  if (thick < 0.03) return;
  for (let i = 0; i < 7; i++) {
    const y = 214 + i * 4 + lattice(i, 22) * 5,
      long = 60 + lattice(i, 23) * 90;
    const x = ((lattice(i, 24) * 800 + s * (1.1 + lattice(i, 25) * 1.6)) % 860) - 150;
    for (let j = -1; j < 3; j++) {
      const w = long * (1 - Math.abs(j - 0.5) * 0.24);
      b.alpha = thick * (j === 0 || j === 1 ? 0.3 : 0.16);
      b.rect('#ffc9c2', x + (long - w) * (0.3 + lattice(i * 5 + j, 26) * 0.4), y + j, w);
    }
  }
  b.alpha = 1;
}

/* ---- Today ---- */
/** The telescope keeps the largest of the small moons in view, and rests on the horizon when that has set. */
function telescope(b: Stage, l: Light): void {
  const [px, py] = PIVOT;
  const { wanderer } = l.moons;
  const up = wanderer.y < 165;
  const aim = up ? Math.atan2(py - 4 - wanderer.y, wanderer.x - px) : 0.72;
  const a = Math.round(clamp(aim, 0.3, Math.PI - 0.3) * 14) / 14;
  const [dx, dy] = [Math.cos(a), -Math.sin(a)];
  b.foot = 200;
  const tube = (c: string, from: number, to: number, wide: number, off = 0): void => {
    for (let t = from; t <= to; t += 0.5)
      for (let w = -wide / 2; w <= wide / 2; w += 0.5) b.rect(c, px + 1 + dx * t - dy * (w + off), py - 4 + dy * t + dx * (w + off));
  };
  const top = dx > 0 ? -1 : 1;
  // It looks out through the slit, so the dome closes round the bottom of the tube.
  const [bx, by] = [px + 1 + dx * 4, py - 4 + dy * 4];
  b.oval('#241d45', bx, by, 5, 4);
  b.oval('#54456c', bx + dx, by + 1, 3, 2);
  tube(outline, 5, 19, 6.4);
  tube(outline, 17, 21, 8.4);
  tube('#a77a8b', 4, 18, 4.2);
  tube('#ffdcae', 4, 18, 2, top * 0.9);
  tube('#fff6d8', 7, 17, 0.6, top * 1.6);
  tube('#54456c', 4, 6, 4.2);
  tube('#f07345', 10, 11.5, 4.4);
  tube('#8f6f84', 17.5, 20, 6.4);
  tube('#fff0cd', 17.5, 20, 2, top * 1.8);
  const [ex, ey] = [px + 1 + dx * 20.5, py - 4 + dy * 20.5];
  for (let w = -2.2; w <= 2.2; w += 0.5) b.glowing('#5fa3b8', '#9cfbff', ex - dy * w, ey + dx * w);
  b.glow('#31e0ec', ex, ey, 9, 0.6);
}

/* ---- Projects ---- */
function crane(b: Stage, s: number): void {
  // Out along the arm, down, up again with a crate, and back.
  const t = s % 47;
  const out = ramp(3, 11, t) - ramp(29, 38, t),
    down = ramp(13, 18, t) - ramp(22, 28, t) + ramp(39, 43, t) - ramp(45, 47, t);
  const x = Math.round(lerp(212, 192, out)),
    y = Math.round(lerp(263, 284, down)),
    loaded = t > 20 && t < 43;
  b.foot = 300;
  b.rect(outline, x - 3, 255, 8, 3);
  b.rect('#ffa253', x - 2, 255, 6, 2);
  b.rect(outline, x, 258, 1, y - 258);
  b.rect(ochre, x - 1, y, 3, 2);
  if (loaded) {
    b.rect(outline, x - 4, y + 2, 9, 7);
    b.rect('#3a8a92', x - 3, y + 3, 7, 5);
    b.rect('#a5dcd0', x - 3, y + 3, 7);
    b.rect('#1f5a66', x - 3, y + 5, 7);
  }
}
/** Ground crew keep the shuttle warm: its lifting rings breathe, and now and then it lets off pressure. */
function idling(b: Stage, s: number): void {
  b.foot = 330;
  const breath = 0.5 + 0.5 * Math.sin(s * 1.7);
  for (const [x, y] of [[183, 282], [206, 297]]) {
    b.alpha = 0.35 + 0.55 * breath;
    b.oval('#7ff5f0', x, y, 2, 0.6);
    b.alpha = 1;
    b.glow('#29babe', x, y, 9, 0.3 + breath * 0.3);
  }
  const t = s % 23;
  if (t < 4)
    for (let i = 0; i < 6; i++) {
      const n = clamp((t - i * 0.18) / 2.6);
      if (!n || n >= 1) continue;
      b.alpha = (1 - n) * 0.5;
      b.oval('#ffe6d8', 218 + n * (7 + i * 2.2), 300 - n * (2 + i), 1 + n * 3, 1 + n * 1.6);
    }
  b.alpha = 1;
}

/* ---- Jobs ---- */
function turbine(b: Stage, s: number, jobs: number): void {
  const [x, y] = WHEEL;
  b.foot = 366;
  const a0 = jobs ? s * (0.5 + Math.min(jobs, 8) * 0.16) : 0;
  for (let j = 0; j < 9; j++) {
    const a = a0 + (j * PI2) / 9;
    const from: Point = [x + Math.cos(a) * 3, y + Math.sin(a) * 3],
      to: Point = [x + Math.cos(a + 0.34) * 12.4, y + Math.sin(a + 0.34) * 12.4];
    b.line('#2f6076', ...from, ...to, 2, 2);
    b.line(Math.sin(a) < 0 ? '#9fe6e0' : '#5fa8b4', ...from, ...to);
    if (jobs) b.glowing('#7ee6e0', '#c9ffff', to[0], to[1], 2, 1);
  }
  b.oval(chalk, x, y, 5);
  b.oval(steel, x, y, 4);
  b.oval(jobs ? '#53cad5' : '#4a6f86', x, y, 2);
  b.rect('#fff6e0', x - 1, y - 1);
  if (jobs) b.glow('#29babe', x, y, 11, 0.4 + 0.12 * Math.sin(s * 2.1));
}
function steam(b: Stage, s: number, jobs: number): void {
  if (!jobs) return;
  b.foot = 340;
  // Each puff swells as it goes up and leans with the wind. The nearest to the stack are drawn last.
  const many = 13;
  for (const [k, [x, y]] of STACKS.entries())
    for (const part of [0, 1, 2])
      for (let i = many - 1; i >= 0; i--) {
        const every = 11.7 + k * 1.3;
        const t = round(s, every, (i / many) * every);
        const n = t ** 0.85;
        const u = x - n * 11 - n * n * (25 + 5 * k) - Math.sin(n * 4.4 + i * 1.7 + k) * 2.4 * n,
          v = y - 3 - n * (35 + Math.min(jobs, 8) * 2) + (lattice(i, k) - 0.5) * 5 * n,
          r = 2.2 + n * 7 + lattice(i, k + 4) * 2 * n;
        b.alpha = 0.92 * ramp(1, 0.32, t) ** 1.3;
        if (part === 0) b.oval('#8d6f96', u, v + r * 0.16, r, r * 0.74);
        else if (part === 1) b.oval('#cfa4ac', u + r * 0.16, v - r * 0.12, r * 0.8, r * 0.56);
        else if (r > 3) b.oval('#ffe4cc', u + r * 0.32, v - r * 0.36, r * 0.46, r * 0.26);
      }
  b.alpha = 1;
}

/* ---- Priority inbox ---- */
/** Post comes in over the lake, is set down in the yard, and the carrier goes back for more. */
function carrier(b: Stage, s: number, waiting: number): void {
  const every = waiting ? 31 : 67,
    t = (s + 9) % every;
  // The receiver answers each one: a pulse runs down the arm into the dish.
  const call = (s + 9) % (every / 2);
  b.foot = 290;
  if (call < 1.4) {
    const n = clamp(call / 1.1);
    b.lamp(lerp(515, 527, n), lerp(202, 221, n), 10, true);
  }
  if (t > 24) return;
  const [px, py] = YARD;
  const come = smooth(clamp(t / 11)),
    land = ramp(10, 14, t),
    rise = ramp(16.5, 20, t),
    go = clamp((t - 18.5) / 5.5) ** 2;
  const x = lerp(lerp(396, px, come), 632, go),
    y = lerp(lerp(118, 238, come), py - 8, land - rise) - go * 46 + Math.sin(s * 2.3) * (1 - land * 0.8);
  const landed = land - rise;
  b.foot = 278;
  b.alpha = 0.4 * landed;
  if (landed > 0) b.oval('#120f2c', px, py, 2 + 5 * landed, 1);
  b.alpha = 1;
  const u = Math.round(x),
    v = Math.round(y);
  if (t < 16) {
    b.rect(outline, u - 2, v + 3, 6, 5);
    b.rect('#e0a878', u - 1, v + 4, 4, 3);
    b.rect('#fff0cd', u - 1, v + 4, 4, 1);
    b.rect('#ce516b', u, v + 4, 1, 3);
  }
  b.rect(outline, u - 4, v - 1, 10, 4);
  b.rect('#ffa253', u - 3, v, 8, 2);
  b.rect('#fff0cd', u - 3, v, 8, 1);
  b.rect('#31586e', u + 3, v, 2, 1);
  // Two rotors, quicker than the eye.
  const spun = Math.floor(s * 24) % 2;
  for (const d of [-5, 5]) {
    b.rect(outline, u + d, v - 2, 2, 1);
    b.alpha = 0.7;
    b.rect('#e8d7dc', u + d - 2 + spun, v - 3, 5, 1);
    b.alpha = 1;
  }
  if (t < 16) b.lamp(u + 1, v + 9, 5);
  if (Math.floor(s * 2) % 2) b.lamp(u - 4, v + 1, 6, true);
}

/* ---- Sessions ---- */
function fire(b: Stage, s: number): void {
  const [x, y] = HEARTH;
  b.foot = y + 1;
  const step = Math.floor(s * 11);
  const flicker = noise(step / 2.3, 4);
  b.rect('#5a2c3c', x - 4, y, 9, 1);
  for (const [c, w, h] of [['#e2482e', 5, 8], ['#ff8a35', 4, 7], ['#ffc556', 3, 5], ['#fffdc4', 1.4, 3]] as const)
    for (let u = -Math.ceil(w); u <= w; u++) {
      const tall = h * Math.sqrt(Math.max(0, 1 - (u / (w + 0.4)) ** 2)) * (0.62 + 0.7 * noise(u * 0.8 + 9, step / 1.9));
      b.plainly(() => b.rect(c, x + u, y - tall, 1, tall + 1));
    }
  for (let i = 0; i < 5; i++) {
    const t = round(s, 2.1 + lattice(i, 31), lattice(i, 32) * 3);
    b.alpha = 1 - t;
    b.plainly(() => b.rect('#ffb45c', x + Math.sin(t * 6 + i * 2) * (1 + 4 * t) - t * 4, y - 5 - t * 17));
  }
  b.alpha = 1;
  const { power } = b;
  b.power = Math.max(0.3, power);
  b.glow('#ff7a26', x, y - 2, 26, 0.2 + flicker * 0.26, 0.6);
  b.power = power;
}

/* ---- the lake ---- */
/** The ferry between the village under the observatory and the landing below the receiver. */
const FERRY: Round = { way: [[279, 262], [330, 270], [394, 281], [428, 300], [434, 306]], rest: [14, 11], pace: 4.6, from: 37 };
function ferry(b: Stage, s: number): void {
  const { x, y, left, walking } = along(FERRY, s);
  const u = Math.round(x),
    v = Math.round(y + (walking ? 0 : Math.sin(s * 1.1) * 0.5));
  const way = left ? -1 : 1;
  b.foot = v + 1;
  if (walking) {
    // The wake opens behind it and lies on the water for a while.
    for (let j = 1; j < 30; j++) {
      b.alpha = 0.5 * (1 - j / 30);
      if ((j + Math.floor(s * 5)) % 5 < 3) {
        b.rect('#ffe6d8', u - way * (8 + j), v + 1 + j * 0.15, 1);
        b.rect('#ffe6d8', u - way * (8 + j), v + 1 - j * 0.06, 1);
      }
    }
    b.alpha = 0.8;
    b.rect('#fff6ea', u + way * 9, v, 2);
  }
  // Its reflection, broken by the water it stirs.
  for (let j = 1; j < 6; j++) {
    b.alpha = 0.42 - j * 0.06;
    b.rect(j < 3 ? '#2a2548' : '#d27351', u - 7 + ((j + Math.floor(s * 4)) % 3), v + j + 1, 13 - j);
  }
  b.alpha = 1;
  const at = (c: string, dx: number, dy: number, w: number, h = 1): void => b.rect(c, left ? u - dx - w + 1 : u + dx, v + dy, w, h);
  at(outline, -9, -3, 19, 4);
  at(outline, 8, -4, 4, 2);
  at('#c4543c', -8, -2, 17, 2);
  at('#ff9b5c', -8, -3, 18);
  at(outline, -6, -9, 12, 6);
  at('#f2d0a4', -5, -8, 10, 5);
  at('#fff6dc', -6, -9, 12);
  for (let i = 0; i < 3; i++) {
    const dx = -4 + i * 3;
    b.glowing('#4c7390', '#ffd76e', left ? u - dx - 1 : u + dx, v - 7, 2, 2);
  }
  at(outline, -3, -13, 2, 4);
  at('#ff7734', -3, -13, 2, 2);
  b.glow('#ff7a22', u, v - 6, 12, 0.5);
  b.lamp(left ? u - 10 : u + 10, v - 4, 7);
  // Lamplight on the water.
  for (let j = 2; j < 11; j++) {
    b.alpha = (1 - j / 11) * 0.8 * Math.min(1, b.power);
    if (b.alpha > 0.02 && (j + Math.floor(s * 6)) % 3) b.plainly(() => b.rect('#ffc060', u - 2 + Math.round(Math.sin(j * 1.3 + s * 3)), v + j, 3));
  }
  b.alpha = 1;
}

/** Long-winged birds, which cross the sky behind the observatory in a loose line, and go to roost at dusk. */
function birds(b: Stage, s: number, l: Light): void {
  const out = ramp(-0.05, 0.12, l.height) * (1 - l.eclipse) * (l.weather === 'rain' || l.weather === 'snow' ? 0 : 1);
  const t = (s + 13) % 71;
  if (out < 0.1 || t > 47) return;
  b.foot = 3;
  b.alpha = out * 0.86;
  for (let i = 0; i < 6; i++) {
    const x = Math.round(640 - t * 14 - i * 11 + Math.abs(i - 2) * 5 + Math.sin(s * 0.5 + i * 2) * 3);
    const y = Math.round(128 + Math.sin(x / 74) * 9 + (i % 2 ? i * 4 : -i * 2) + Math.sin(s * 1.3 + i) * 1.4);
    // They flap in bursts, and glide between.
    const beat = noise(s * 0.7 + i * 9, 3) > 0.42 ? Math.floor(s * 8 + i * 1.7) % 4 : 1;
    const [inner, tip] = [[-2, -4], [-1, 0], [1, 3], [-1, 0]][beat];
    b.rect('#4a3768', x - 1, y, 4, 1);
    b.rect('#ffb45c', x - 2, y);
    for (const d of [-1, 1]) {
      const root = d < 0 ? x - 1 : x + 1;
      b.line('#4a3768', root, y, root + d * 3, y + inner);
      b.line('#4a3768', root + d * 3, y + inner, root + d * 5, y + tip);
    }
  }
  b.alpha = 1;
}

/** Glow-moths come out with the lamps, over the garden and among the plants on our own side. */
function moths(b: Stage, s: number): void {
  const out = ramp(0.7, 1, b.power);
  if (!out) return;
  for (let i = 0; i < 17; i++) {
    const near = i > 7;
    const x0 = near ? 40 + lattice(i, 51) * 520 : 240 + lattice(i, 51) * 105,
      y0 = near ? 418 + lattice(i, 52) * 58 : 300 + lattice(i, 52) * 40;
    const x = x0 + Math.sin(s * 0.31 + i * 2) * 11 + Math.sin(s * 0.83 + i) * 4,
      y = y0 + Math.sin(s * 0.47 + i * 3) * 6;
    const pulse = Math.max(0, Math.sin(s * (0.9 + lattice(i, 53) * 0.5) + i * 1.9));
    if (pulse < 0.08) continue;
    b.foot = near ? TALL : y0 + 14;
    b.alpha = out * pulse;
    b.plainly(() => b.rect(i % 3 ? '#ffe9a0' : '#a8fff0', x, y));
    b.glow(i % 3 ? '#ffb347' : '#35d6c0', x, y, 6, 0.5);
  }
  b.alpha = 1;
}

/* ---- the crew ---- */
interface Local extends Round {
  hue: string;
  pearl?: boolean;
  /** Has something to carry on the way out, or on the way back. */
  carries?: 'out' | 'back';
}
const AT_PROJECTS: Local[] = [
  { hue: '#ff772a', way: [[122, 297], [128, 306], [160, 313]], rest: [6, 9], pace: 7, from: 8 },
  { hue: '#67beb1', pearl: true, way: [[110, 299], [104, 308], [84, 314], [71, 318]], rest: [11, 13], pace: 6, from: 27, carries: 'back' },
  { hue: '#ffb258', pearl: true, way: [[160, 319], [186, 321], [223, 318]], rest: [8, 12], pace: 6, from: 16 },
  { hue: '#dd5177', pearl: true, way: [[74, 299], [88, 303], [118, 306]], rest: [17, 7], pace: 6, from: 3, carries: 'out' },
  { hue: '#7fa7e0', pearl: true, way: [[140, 309], [148, 303]], rest: [21, 16], pace: 5, from: 30 },
];
const AT_SESSIONS: Local[] = [
  { hue: '#e97587', pearl: true, way: [[286, 326], [300, 334], [305, 340]], rest: [9, 19], pace: 5, from: 24 },
  { hue: '#ff8558', pearl: true, way: [[262, 345], [270, 334], [284, 327]], rest: [15, 8], pace: 5, from: 4, carries: 'out' },
];
const AT_INBOX: Local[] = [{ hue: '#ffb258', pearl: true, way: [[516, 272], [540, 271], [557, 272]], rest: [7, 5], pace: 7, from: 15, carries: 'back' }];
const AT_JOBS: Local[] = [
  { hue: '#ff772a', way: [[469, 359], [476, 368], [512, 368]], rest: [8, 10], pace: 7, from: 12, carries: 'back' },
  { hue: '#67beb1', pearl: true, way: [[526, 369], [560, 370]], rest: [16, 9], pace: 6, from: 2 },
];

function crew(b: Stage, s: number, locals: Local[]): void {
  for (const it of locals) {
    const { x, y, left, walking, back } = along(it, s);
    b.foot = Math.round(y) + 1;
    // Someone who has stopped looks about now and then.
    const glance = noise(s * 0.21 + it.from, 8) > 0.55;
    figure(b, Math.round(x), Math.round(y), it.hue, it.pearl, {
      stride: walking ? Math.floor(s * it.pace * 0.72) % 4 : undefined,
      left: walking ? left : glance,
      carrying: it.carries !== undefined && walking && back === (it.carries === 'back'),
    });
  }
}

export function distantTraffic(b: Stage, f: number): void {
  b.foot = 3;
  const dx = ((f * 0.31 + 324) % 680) - 62;
  const y = Math.round(165 + Math.sin(dx / 51) * 8 - dx * 0.25);
  for (let j = 1; j <= 26; j++) {
    b.alpha = (1 - j / 27) * 0.72;
    b.rect('#ffc097', dx - j, y + j * 0.27);
  }
  b.alpha = 1;
  b.lamp(dx, y, 7);
  b.glowing('#fff8e8', '#fff3cf', dx, y, 3);
  const x = 190 - ((f * 0.16 + 79) % 256),
    v = 81 + Math.sin(x / 38) * 4;
  b.rect('#a3cfff57', x + 6, v, 47);
  b.poly('#140f36', [x - 11, v + 2], [x - 4, v - 3], [x + 7, v - 3], [x + 11, v - 7], [x + 12, v + 2]);
  b.rect('#fe803f', x - 3, v - 3, 11, 3);
  b.rect('#fff3b4', x - 1, v - 3, 3, 3);
  b.rect('#92eaff', x - 6, v - 1, 4);
  b.rect(outline, x - 2, v + 2, 8, 2);
  b.lamp(x + 12, v, 7, true);
}

/** A pennant that shows which way the wind is. */
function pennant(b: Brush, x: number, y: number, hue: string, s: number): void {
  for (let i = 0; i < 8; i++) {
    const v = y + Math.round(Math.sin(s * 4.2 - i * 0.9) * i * 0.2),
      h = i < 6 ? 4 - (i >> 1) : 1;
    b.rect(i % 3 ? hue : blend(hue, '#241d45', 0.3), x - 1 - i, v, 1, h);
  }
}

export function residents(b: Stage, f: number, l: Light, { projects, sessions, inbox, jobs }: Totals): void {
  const s = f / 10;
  mist(b, s, l);
  telescope(b, l);
  fall(b, s);
  birds(b, s, l);
  ferry(b, s);
  crane(b, s);
  idling(b, s);
  b.foot = 300;
  pennant(b, 153, 223, '#ff8a31', s);
  b.foot = 330;
  pennant(b, 285, 279, '#8fd49a', s + 3);
  b.rect(alloy, 285, 278, 1, 7);
  crew(b, s, AT_PROJECTS.slice(0, projects ?? 0));
  if (sessions) {
    // Whoever has the fire tonight sits by it.
    b.foot = 343;
    if (sessions > 1) figure(b, 299, 340, '#66bcd5', true, { left: true, seated: true });
    if (sessions > 2) figure(b, 275, 340, '#f2924d', false, { seated: true });
  }
  crew(b, s, AT_SESSIONS.slice(0, sessions ?? 0));
  fire(b, s);
  carrier(b, s, inbox ?? 0);
  crew(b, s, inbox ? AT_INBOX : []);
  steam(b, s, jobs ?? 0);
  turbine(b, s, jobs ?? 0);
  crew(b, s, AT_JOBS.slice(0, jobs ?? 0));
  moths(b, s);
  b.foot = Infinity;
  b.alpha = 1;
}
