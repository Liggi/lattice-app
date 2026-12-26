/** What stands at a camp and never moves: the tent or the shelter, the ring round the fire, and the ground they are on. */
import { grove } from '../Orbit/gardens';
import { blooms, tuft } from '../Quayside/garden';
import { candle, clamp, ink, lamp, lattice, light, noise, rgb, rope, shadow, type Pen } from '../Quayside/paint';
import type { RGB } from '../../Landscape/art/types';
import { looksHere, wearing } from '../Elsewhere/dress';
import { guide } from '../Orbit/quarry';
import { CAMP } from './places';

/** Canvas from its darkest fold to where the light falls on it. It is theirs, so it goes by who they are. */
const CLOTHS = [
  ['#592639', '#9d4542', '#d66540', '#f89149', '#ffb55b', '#ffdf92'],
  ['#173a4a', '#1f5d68', '#2c8584', '#48ac9c', '#7fd0b0', '#d2f5cc'],
  ['#3d2350', '#643670', '#8f5297', '#b978b8', '#dca6cf', '#ffdcea'],
  ['#5a3a2c', '#8c5e34', '#bd8a3e', '#e2b552', '#f8d67c', '#fff3bc'],
] as const;

export function tent(p: Pen, x: number, y: number, moon: boolean): void {
  const cloth = CLOTHS[looksHere(0) % CLOTHS.length], [fold, dark, mid, lit, bright, shine] = cloth;
  p.at(x, y, false, () => {
    const { r, line, poly, oval, px } = p;
    oval(0, 0, 37, 7, shadow);
    if (moon) {
      p.g.save(); p.g.beginPath(); p.g.rect(-45, -55, 90, 55); p.g.clip();
      oval(0, -7, 31, 33, '#1e1a43'); oval(0, -7, 30, 32, '#505784'); oval(-1, -9, 28, 29, '#b2b8df'); oval(-3, -10, 26, 26, '#696f9e'); oval(-5, -12, 23, 23, '#465286');
      r(-32, -8, 66, 9, ink); r(-31, -7, 64, 3, '#a89bc7'); r(-31, -6, 32, 2, '#5cf9ff');
      for (const dx of [-20, -8, 5, 17]) {
        line(dx * .43, -37, dx, -27, '#2e295b', 3); line(dx, -27, dx * 1.3, -10, '#2e295b', 3);
        line(dx * .43, -37, dx, -27, '#d3ddf8', 2); line(dx, -27, dx * 1.3, -10, '#8a9ec6', 2);
      }
      oval(-11, -19, 8, 7, ink); oval(-11, -19, 7, 6, '#538dbd'); oval(-11, -19, 6, 5, '#204b75'); r(-15, -22, 7, 2, '#83fff4');
      p.g.restore();
      // Their own colour is on the door.
      r(-1, -25, 22, 26, ink); r(1, -23, 18, 24, '#d4d1da'); r(3, -21, 14, 21, '#283459');
      r(5, -19, 11, 19, mid); r(5, -19, 11, 3, shine); r(5, -12, 2, 10, bright); r(4, -25, 12, 1, '#66fff2');
      r(0, 0, 22, 2, '#869ec7'); r(-2, 2, 26, 2, ink); r(-24, -39, 2, 9, ink); r(-24, -41, 7, 5, ink); r(-23, -40, 5, 3, lit);
      light(p, 11, -9, 17, 17, '#ff944f', .38);
      return;
    }
    // The cords are pegged out to each side.
    for (const side of [-1, 1]) {
      line(side * 20, -17, side * 36, 2, ink, 2); line(side * 20, -17, side * 36, 2, '#f9bd86');
      r(side * 36 - 1, -2, 3, 6, ink); r(side * 36, -2, 1, 4, '#ba6248');
    }
    poly(ink, -36, -3, -26, -16, -14, -39, -8, -41, 12, -43, 30, -5, 32, 1, -1, 3);
    poly(dark, -33, -5, -23, -19, -12, -39, 11, -41, -5, 1, -34, -3); poly(mid, -33, -6, -24, -19, -12, -39, 10, -41, -6, -3);
    poly(lit, -29, -9, -22, -20, -12, -38, 8, -40, -15, -10); poly(bright, -22, -20, -11, -38, 5, -40, -6, -29);
    line(-29, -7, -10, -38, bright); line(-21, -6, -7, -34, mid); line(-12, -39, 11, -42, shine, 2);
    for (let j = 0; j < 4; j++) line(-29 + j * 5, -7, -28 + j * 5, -9, bright);
    poly(ink, -11, 2, 9, -42, 13, -42, 34, 1); poly(dark, -9, 0, 10, -41, 12, -40, 31, 0); poly(bright, -8, -1, 10, -40, 13, -37, 23, -2);
    // Lamplight inside, whatever it is made of.
    poly('#6c283a', -3, 0, 11, -31, 26, 0); poly('#3b2336', 3, 0, 11, -26, 25, 0); poly('#e36632', 7, -1, 13, -24, 22, -2); poly('#ffb648', 8, -2, 12, -18, 20, -2);
    poly(shine, -7, -2, 11, -39, 2, -9, 5, -5); poly(lit, 12, -36, 31, -1, 26, 0, 19, -10);
    line(11, -41, -8, -1, shine); line(12, -40, 30, -3, bright);
    r(-2, -11, 8, 3, fold); r(-1, -11, 5, 1, shine); r(17, -12, 8, 3, fold); r(17, -12, 7, 1, bright);
    line(-30, -3, -7, 1, fold, 2); r(-8, 1, 39, 2, '#4d253c'); r(2, 2, 20, 3, fold); r(3, 2, 17, 1, bright);
    r(-16, -20, 7, 6, dark); r(-15, -19, 5, 4, shine); r(-13, -19, 1, 4, mid); r(-15, -17, 5, 1, mid);
    r(9, -48, 3, 9, ink); r(10, -48, 1, 8, '#e9ac71'); px(10, -48, candle);
    light(p, 11, -7, 25, 23, '#ff8025', .34); light(p, 12, 2, 20, 8, '#ff9833', .36);
  });
}

/** Stones and crossed logs, or the Moon's heater. The flames come separately. */
export function hearth(p: Pen, x: number, y: number, moon: boolean): void {
  const { line, r, oval } = p;
  oval(x, y + 2, 15, 5, shadow); oval(x, y, 13, 5, ink);
  if (moon) {
    oval(x, y - 3, 12, 4, '#8188b0'); oval(x, y - 4, 11, 3, '#1c3152'); oval(x, y - 4, 9, 2, '#5bdeec'); r(x - 7, y - 1, 14, 2, ink); r(x - 2, y, 5, 1, '#4afdea');
    return;
  }
  for (let i = 0; i < 10; i++) {
    const a = x + 10 * Math.sin(i * Math.PI / 5), b = y + 4 * Math.cos(i * Math.PI / 5);
    oval(a, b, 3, 2, '#41253c'); oval(a, b - 1, 2, 1, i % 2 ? '#986765' : '#c37859'); r(a - 1, b - 2, 2, 1, '#ffa866');
  }
  for (const side of [-1, 1]) { line(x - 8, y + side * 2, x + 6, y - side * 3, '#462335', 4); line(x - 8, y + side * 2, x + 6, y - side * 3, '#b24531', 2); }
}

/** It burns low while they are there. With `busy`, a job of theirs runs and the kettle over it is on the boil. */
export function flame(p: Pen, x: number, y: number, t: number, moon: boolean, busy: boolean): void {
  const { r, oval, px, line } = p, high = busy ? 1 : .68;
  light(p, x, y + 1, 35, 15, moon ? '#31e9fc' : '#ff5722', (.3 + .05 * Math.sin(t * 9)) * (.6 + .4 * high));
  if (moon) {
    for (let j = 0; j < 3; j++) oval(x, y - 4 - j * 4 * high + Math.sin(t * 3), 8 - j * 2, 1, ['#33b7df', '#48e1ee', '#c3ffff'][j]);
  } else {
    for (let i = 0; i < 3; i++) for (let w = 6 - i * 2, j = -w; j <= w; j++) {
      const h = ((w - Math.abs(j)) * 1.86 + 4 + Math.sin(t * 9 + j) * 1.9) * high;
      for (let k = 0; k < h; k++) px(x + j + Math.sin(k * .46 + t * 6) * k * .12, y - k - i * .45, ['#d33a28', '#ff8a1a', '#fff094'][i]);
    }
    for (let k = 0; k < 3; k++) { const f = (k * .33 + .4 * t) % 1; px(x + Math.sin(k * 5 + t * 3) * 3 + f * 5, y - 9 - f * 17, f > .7 ? '#ffa43c8d' : '#ffda5a'); }
  }
  light(p, x, y - 7, 23, 24, moon ? '#3ddddd' : '#ff6311', (.42 + Math.sin(t * 8) * .06) * high);
  if (!busy) return;
  for (const side of [-1, 1]) { line(x + side * 14, y + 1, x + side * 12, y - 24, ink, 3); line(x + side * 14, y + 1, x + side * 12, y - 24, moon ? '#a8bcd4' : '#a5674f'); }
  r(x - 13, y - 25, 27, 3, ink); r(x - 12, y - 24, 25, 1, moon ? '#e6edf8' : '#d79767');
  oval(x, y - 17, 6, 4, ink); oval(x, y - 17, 5, 3, moon ? '#7e90b7' : '#6a5a78'); r(x - 3, y - 19, 4, 1, '#fff0d0'); r(x + 5, y - 18, 3, 2, ink);
  for (let i = 0; i < 7; i++) { const u = (t * .32 + i / 7) % 1; p.g.globalAlpha = .55 * Math.sin(u * Math.PI); oval(x + 8 + Math.sin(u * 7 + i) * 3 + u * 5, y - 21 - u * 24, 1 + u * 4, 1 + u * 3, '#e8eef4'); }
  p.g.globalAlpha = 1;
}

/** Earth that has been walked on, in what grows there. */
const EARTH: Partial<Record<string, readonly [RGB, RGB, RGB]>> = { snow: [[112, 126, 176], [150, 166, 210], [206, 220, 244]], meadow: [[150, 112, 82], [190, 148, 104], [226, 190, 138]], dawn: [[170, 106, 100], [212, 146, 118], [246, 194, 148]], rain: [[44, 52, 74], [70, 80, 96], [106, 118, 124]], lantern: [[62, 38, 76], [98, 62, 98], [140, 94, 118]] };
const MAPLE: readonly [RGB, RGB, RGB] = [[82, 50, 54], [124, 78, 64], [172, 114, 80]];
const REGOLITH: readonly [RGB, RGB, RGB] = [[72, 62, 112], [112, 98, 152], [166, 150, 196]];
function clearing(p: Pen, x: number, y: number, rx: number, ry: number, moon: boolean): void {
  const country = wearing()?.country, colours = (country && EARTH[country]) ?? (moon && country !== 'maple' ? REGOLITH : MAPLE);
  for (let b = y - ry; b <= y + ry; b++) for (let a = x - rx; a <= x + rx; a++) {
    const far = Math.hypot((a - x) / rx, (b - y) / ry), edge = far + (noise(a / 9, b / 5) - .5) * .34;
    if (edge > .9) continue;
    const lie = noise(a / 17, b / 9) * .55 + noise(a / 4, b / 2.5) * .3 + lattice(a, b) * .15, k = clamp(lie * 1.7 - .35 - Math.max(0, edge - .6)), [low, middle, high] = colours;
    const from = k < .5 ? low : middle, into = k < .5 ? middle : high, u = Math.round((k % .5) * 2 * 5) / 5;
    p.r(a, b, 1, 1, rgb([0, 1, 2].map((i) => from[i] + (into[i] - from[i]) * u) as RGB));
  }
  for (let i = 0; i < rx * .5; i++) {
    const a = x + (lattice(i, 61) - .5) * rx * 1.7, b = y + (lattice(i, 62) - .5) * ry * 1.6;
    p.r(a - 1, b + 1, 4, 1, '#1d153555'); p.r(a - 1, b, 3, 1, rgb([...colours[2]] as RGB));
  }
}

/** Somebody's own camp, but for what they work at. `front` is only what stands before whoever lives at the back. */
export function camp(p: Pen, phone: boolean, moon: boolean, front: boolean): void {
  const at = CAMP[phone ? 'phone' : 'desktop'], [tx, ty] = at.tent, [fx, fy] = at.fire, [lx, ly] = at.lamp;
  if (!front) {
    clearing(p, phone ? 114 : 276, phone ? 198 : 194, phone ? 100 : 150, phone ? 50 : 48, moon);
    // What grows has come up round the edge of it.
    for (let i = 0; i < (phone ? 11 : 20); i++) {
      const u = i / (phone ? 11 : 20) * Math.PI * 2 + .2, a = (phone ? 114 : 276) + Math.cos(u) * (phone ? 98 : 148), b = (phone ? 200 : 196) + Math.sin(u) * (phone ? 46 : 44);
      if (b < 156 && a > tx - 30 && a < lx + 10) continue;
      if (moon) grove(p, a, b, 8 + lattice(i, 4) * 6, i % 3); else { tuft(p, a, b, 7 + lattice(i, 4) * 6, i % 4 === 1 ? 2 : 0); if (i % 3 === 0) blooms(p, a - 6, b + 4, 15, i % 2 === 0); }
    }
  }
  tent(p, tx, ty, moon);
  if (moon) guide(p, lx, ly, 24); else lamp(p, lx, ly, 22);
  rope(p, tx + 11, ty - (moon ? 38 : 45), lx, ly - (moon ? 24 : 32), phone ? 9 : 13, true);
  if (!front) hearth(p, fx, fy, moon);
}
