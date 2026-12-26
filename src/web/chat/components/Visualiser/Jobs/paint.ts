import { light, type Pen } from '../Quayside/paint';
import { portrait } from '../Crew/portrait';
import type { Part } from '../Crew/actors';
import { lookOf } from '../Elsewhere/dress';
import { plate } from '../Orbit/quarry';
import { PLANKS } from './places';
import { engaged, type Press } from './station';
import { courier, stamp } from './return';

const edge = '#17132e', shadow = '#3d263e', fire = '#ec7738', brass = '#ffc060', paper = '#fff2bf';
const hull = '#354774', ice = '#90bbde', white = '#edfaff', blue = '#15243e', teal = '#72fff0';
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => 1 - (1 - clamp(v)) ** 3;

/** Figures big enough to read at this size, a row of five bits at a time. The last is a plus. */
const numbers = [
  [14, 27, 27, 27, 27, 27, 14], [4, 12, 28, 12, 12, 12, 31], [14, 27, 3, 6, 12, 24, 31],
  [30, 3, 3, 14, 3, 3, 30], [6, 14, 30, 27, 31, 6, 6], [31, 24, 30, 3, 3, 27, 14],
  [14, 24, 30, 27, 27, 27, 14], [31, 3, 6, 6, 12, 12, 12], [14, 27, 27, 14, 27, 27, 14],
  [14, 27, 27, 27, 15, 3, 14], [0, 4, 4, 31, 4, 4, 0],
];
function number(p: Pen, n: number, colour: string): void {
  const ns = n > 99 ? [9, 10] : String(n).split('').map(Number);
  ns.forEach((digit, i) => {
    const x = (i * 6 - 3 * (ns.length - 1)) * 2 - 5;
    numbers[digit].forEach((mask, j) => {
      for (let k = 0; k < 5; k++) if (mask & (16 >> k)) p.r(x + k * 2, j * 2 - 7, 2, 2, colour);
    });
  });
}

function flywheel(p: Pen, angle: number): void {
  const { oval, line, px } = p;
  oval(18, -11, 8, 8, edge); oval(18, -11, 7, 7, fire); oval(18, -11, 6, 6, shadow);
  for (let i = 0; i < 6; i++) {
    const a = angle + Math.PI * i / 3;
    line(18, -11, 18 + Math.cos(a) * 6, -11 + Math.sin(a) * 6, i ? fire : paper);
  }
  oval(18, -11, 3, 3, edge); oval(18, -11, 2, 2, brass); px(18, -12, paper);
}

function mill(p: Pen, moving: boolean, t: number): void {
  const { oval, r, px, line } = p;
  const turn = moving ? t * 3.8 : 0;
  // The axle comes from the waterwheel.
  r(9, -19, 21, 6, edge); r(10, -18, 20, 4, '#94503c'); r(10, -18, 20, 1, brass);
  for (const x of [24, 28]) {
    r(x, -20, 3, 8, edge); r(x + 1, -19, 1, 5, fire);
  }
  r(-15, -25, 31, 24, edge); r(-14, -24, 29, 21, '#8a3a32');
  r(-13, -23, 27, 11, '#d96830'); r(-14, -21, 29, 2, brass);
  r(8, -35, 7, 20, edge); r(9, -34, 5, 14, '#973e33'); r(10, -34, 2, 14, fire);
  for (const y of [-37, -33, -28]) { r(7, y, 9, 3, edge); r(8, y + 1, 7, 1, brass); }
  if (moving) for (let i = 0; i < 3; i++) {
    const u = (t * .68 + i / 3) % 1, x = 11 + 8 * u + 1.5 * Math.sin(8 * u), y = -38 - u * 25;
    p.g.save(); p.g.globalAlpha = .8 * (1 - u);
    oval(x, y, 2 + 4 * u, 1 + 4 * u, '#ffd599'); oval(x + 1, y - 1, 1 + 3 * u, 1 + 3 * u, '#fff9d9');
    p.g.restore();
  }
  for (const x of [-13, 13]) {
    r(x - 2, -22, 5, 21, edge); r(x - 1, -21, 3, 18, fire);
    r(x - 1, -21, 1, 16, brass); px(x, -20, paper);
  }
  r(-16, -4, 33, 5, edge); r(-15, -3, 31, 2, '#a94936'); r(-14, -3, 28, 1, fire);
  flywheel(p, turn);
  const crank = 18 + 4 * Math.cos(turn), y = -11 + 4 * Math.sin(turn);
  line(crank, y, 10, y - 10, edge, 3); line(crank + 1, y, 11, y - 10, brass);
  oval(crank, y, 2, 2, edge); px(crank, y, paper);
  r(-12, y - 14, 25, 5, edge); r(-11, y - 13, 23, 3, fire); r(-10, y - 13, 21, 1, brass);
}

/** The dish turns as it follows something across the sky, and what it hears comes down to its horn. */
function receiver(p: Pen, moving: boolean, t: number): void {
  const { line, oval, r, px, poly } = p;
  const theta = moving ? -.46 + Math.sin(t * 1.32) * .48 : -.61;
  const c = Math.cos(theta), s = Math.sin(theta);
  const v = (u: number, n: number): [number, number] => [u * c - n * s, -39 + u * s + n * c];
  r(-4, -40, 9, 16, edge); r(-2, -40, 5, 15, hull); r(-1, -38, 2, 12, ice);
  oval(0, -38, 6, 6, edge); oval(0, -38, 4, 4, fire); oval(0, -38, 2, 2, paper);
  poly(edge, ...v(-19,-8), ...v(19,-8), ...v(17,-3), ...v(11,1), ...v(4,3), ...v(-5,3), ...v(-12,1), ...v(-17,-3));
  poly(hull, ...v(-17,-7), ...v(17,-7), ...v(15,-3), ...v(9,1), ...v(-5,2), ...v(-12,-1));
  poly(ice, ...v(-17,-7), ...v(16,-7), ...v(10,-3), ...v(1,0), ...v(-8,-1), ...v(-14,-3));
  line(...v(-18,-8), ...v(18,-8), edge, 3); line(...v(-17,-8), ...v(17,-8), white, 2);
  for (const x of [-13, 0, 13]) line(...v(x,-8), ...v(0,-17), edge, x === 0 ? 3 : 1);
  line(...v(0,-8), ...v(0,-17), ice);
  const [x, y] = v(0,-17);
  oval(x, y, 4, 3, edge); r(x - 2, y - 1, 5, 3, moving ? teal : ice); px(x, y - 1, white);
  if (moving) {
    light(p,x,y,15,14,teal,.72);
    for (let i = 0; i < 2; i++) {
      const u = (t * .85 + i * .5) % 1, length = 4 + u * 9;
      p.g.save(); p.g.globalAlpha = .94 * Math.sin(Math.PI * u);
      for (let j = -length; j <= length; j++) r(...v(j, -23 - u * 12 + j*j*.03), 2, 2, teal);
      p.g.restore();
    }
  }
  plate(p,-17,-31,35,32,5,edge); plate(p,-16,-30,33,29,5,hull); plate(p,-15,-29,31,22,3,ice);
  r(-12,-30,25,2,white); r(-12,-3,25,1,ice);
  for (const side of [-1,1]) {
    const x = 15 * side;
    r(x - 2,-21,5,14,edge);
    for (let i=0; i<4; i++) r(x - 1,-20 + i*3,3,2,moving && (i + Math.floor(t*5))%4 < 2 ? teal : ice);
  }
}

/** Whose job it is, or how many there are, on a sheet in the mill or the receiver's screen, over how far along it is. */
function ticket(p: Pen, m: Press, moon: boolean, t: number, on: boolean): void {
  const { r, g, px } = p;
  const lit = m.trouble ? brass : m.moving ? teal : '#b8bed3';
  const rise = m.switchAt === undefined ? 1 : ease((t - m.switchAt) * 2.4);
  const y = moon ? -19 : -24;
  if (moon) {
    plate(p, -14,-29,29,23,3,edge); plate(p,-13,-28,27,21,3,blue);
    if (!on) { r(-7,-16,15,1,hull); return; }
  }
  if (!on) return;
  g.save(); g.beginPath(); g.rect(-15, -40, 31, moon ? 33 : 29); g.clip();
  p.at(0, y + (moon ? 0 : (1 - rise) * 26), false, () => {
    if (!moon) {
      r(-13,-13,27,26,edge); r(-12,-12,25,25,'#ffd28a'); r(-11,-11,23,23,paper);
      for (const x of [-11,11]) for (let i=0; i<5; i++) px(x,-9+i*4,'#bd774a');
    } else g.globalAlpha = rise;
    if (m.owner === undefined || m.count > 1) number(p,m.count,moon ? white : shadow);
    else {
      const who = lookOf(m.owner);
      p.at(-1, moon ? 1 : 2, false, () => portrait(p, who, moon, { view:'near', blink:false, gaze:0, loose:0, smile:true }));
    }
    if (moon) for (let j=-9; j<=8; j+=3) r(-11,j,23,1,'#90f8fb21');
  });
  g.restore();
  if (m.share !== undefined) {
    const len = 23, n = Math.floor(len * m.share);
    r(-13,-9,27,6,edge); r(-11,-8,len,3,'#454368');
    if (n) { r(-11,-8,n,3,lit); r(-11,-8,n,1,white); }
    if (m.stepAt && t - m.stepAt < .52) light(p,n-11,-6,12,10,lit,.82 * (1-(t-m.stepAt)/.52));
  } else if (!moon) {
    r(-12,-11,25,7,edge); r(-11,-10,23,4,shadow); r(-11,-10,23,1,brass);
    for (let i=0; i<4; i++) r(-10+i*6,-9,3,2,fire);
  }
  if (!m.moving) {
    r(-6,-13,13,11,edge);
    if (m.trouble) { r(-1,-12,3,5,lit); r(-1,-6,3,2,lit); }
    else { r(-3,-11,2,7,lit); r(2,-11,2,7,lit); }
  }
}

/** The landing the mill stands on where the wheel is out over the stream. */
export function planks({ r }: Pen): void {
  const { x0, x1, y0, y1 } = PLANKS, w = x1 - x0;
  for (const x of [x0 + 22, x0 + 45, x1 - 7]) { r(x, y1, 5, 6, edge); r(x + 1, y1, 2, 5, '#6d4139'); }
  r(x0, y0 - 1, w + 1, y1 - y0 + 4, edge);
  for (let x = x0; x < x1; x += 7) {
    const wide = Math.min(6, x1 - x);
    r(x, y0, wide, y1 - y0, (x - x0) % 21 ? '#8f584b' : '#824d46');
    r(x, y0, wide, 1, '#b9785a');
  }
  r(x0, y1, w, 2, '#5c3539');
}

export function paintPress(p: Pen, m: Press, moon: boolean, t: number): void {
  const on = Boolean(m.count) && engaged(m,t), moving = on && m.moving;
  const age = m.switchAt === undefined ? Infinity : t - m.switchAt;
  const { r, line, oval, px } = p;
  p.at(m.x,m.y,false,() => {
    oval(0,1,20,4,'#100e2985');
    if (moving) light(p,0,0,29,10,moon ? teal : fire,.56);
    if (moon) receiver(p,moving,t); else mill(p,moving,t);
    ticket(p,m,moon,t,on);
    if (!moon) {
      r(-14,-14,29,4,edge); r(-13,-13,27,2,fire); r(-12,-13,25,1,brass);
    }
    // It comes down with the hand that pulls it, and goes back up by itself.
    const down = on ? 1 : age < 0 ? clamp(1 + age/.26) : 0;
    const y = -18 + 12 * down;
    line(-15,-11,-17,y,edge,3); line(-14,-10,-16,y,brass);
    oval(-16,y,3,3,edge); oval(-16,y,2,2,'#ff6233'); px(-17,y-1,paper);
    if (age >= 0 && age < .8) light(p,0,-15,39,34,moon ? teal : paper,.8 * (1 - age/.8));
    if (m.result && !m.count) {
      // Once the stamp has been taken off there is only its light.
      if (m.resultAt === undefined || t - m.resultAt < .29) stamp(p,0,-18,m.result.stopped,1);
      else {
        const colour = m.result.stopped ? '#ff9684' : '#8affca';
        r(-9,-7,19,2,colour);
        light(p,0,-7,16,10,colour,.45);
      }
    }
  });
}

/** The result on its way back to whoever started the job. */
export function returnTicket(p: Pen, m: Press, moon: boolean, t: number, parts: readonly Part[]): void {
  const result = m.result;
  if (!result || m.resultAt === undefined) return;
  const starter = parts.find(a => a.id === result.who);
  if (starter) courier(p,m,moon,t - m.resultAt,starter,result.stopped);
}
