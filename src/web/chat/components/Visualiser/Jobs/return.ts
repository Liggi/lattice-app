import type { Part } from '../Crew/actors';
import { light, type Pen } from '../Quayside/paint';
import type { Press } from './station';

const ink = '#17132f', snow = '#fff7d9', gold = '#ffac42', mint = '#84ffd4';
const ease = (n: number) => { const u = Math.max(0, Math.min(1, n)); return u*u*(3-2*u); };

/** How it ended, on the machine and on the way back from it. */
export function stamp(p: Pen, x: number, y: number, stopped: boolean, full: number): void {
  const fill = stopped ? '#ff8988' : mint;
  const mark = stopped ? '#781b41' : '#0f4b44';
  p.at(x,y,false,() => {
    const {r,px,line} = p;
    const w = 7 + Math.round(full * 2);
    r(-w,-w+1,w*2+1,w*2,ink); r(1-w,-w,w*2-1,w*2+2,ink);
    r(1-w,1-w,w*2-1,w*2-1,fill); r(2-w,1-w,w*2-3,1,snow);
    r(1-w,w-1,w*2-1,1,stopped ? '#d44855' : '#2eae86');
    px(w-2,2-w,snow); px(w-3,2-w,snow);
    if (stopped) { line(-4,-4,2,2,mark,3); line(2,-4,-4,2,mark,3); }
    else { line(-5,-1,-2,2,mark,3); line(-2,2,3,-4,mark,3); }
  });
}

/** A gull lifts its wings before taking the weight and cups them as it brakes. */
function gull(p: Pen, beat: number, braking: number): void {
  const {poly,oval,r,px,line} = p;
  const tip = -4 + Math.sin(beat) * 9 - 3*braking;
  const elbow = -4 + .55 * tip;
  poly(ink,-5,-2,-1,tip-3,5,tip-6,3,-2);
  poly('#b0a0b8',-3,-2,0,tip-2,4,tip-5,2,-1);
  // Forked tail, bent legs and a curved neck.
  poly(ink,-5,2,-12,-2,-11,3,-5,5);
  line(-10,1,-4,3,snow);
  for (const x of [-3,2]) { line(x,3,x+1,8,ink,2); r(x,6,1,2,gold); }
  oval(-1,1,8,5,ink); oval(-1,1,7,4,'#c3a9a3'); oval(0,0,7,4,snow);
  oval(6,-2,5,5,ink); oval(6,-2,4,4,snow);
  r(7,-4,2,2,ink); r(9,-2,6,3,ink); r(9,-2,5,2,gold); px(14,0,gold);
  poly(ink,3,0,-2,elbow-2,-13,tip-2,-10,tip+3,-8,tip+3,-5,elbow+5,-1,3);
  poly('#bec2d8',2,0,-2,elbow,-11,tip,-8,tip+2,-4,elbow+4,-1,2);
  line(-6,elbow,-2,elbow,snow,2); line(-2,elbow,1,-1,snow,2);
}

function drone(p: Pen, t: number): void {
  const {oval,r,px} = p;
  for (const side of [-1,1]) {
    const x = side*9, flame = 3 + Math.sin(t*32 + x);
    r(x-2,-4,6,8,ink); r(x-1,-3,4,5,'#ff892e'); r(x-1,-3,4,1,snow);
    oval(x,4,2,flame,'#5bb9fa'); r(x,4,1,flame,mint);
    light(p,x,6,6,7,'#5ddbff',.55);
    r(side*4,2,2,7,ink); px(side*4,7,mint);
  }
  oval(0,-1,8,6,ink); oval(0,-1,7,5,'#7f98c0'); oval(0,-2,7,4,'#ecffff');
  r(-4,-4,11,6,ink); r(-2,-3,2,3,mint); r(3,-3,2,3,mint);
  r(-3,-10,1,4,ink); r(-4,-11,3,3,'#ff8f39'); px(-3,-11,snow);
}

const ARRIVE = 2.48;
/** Seconds from the end of the last job until whatever brought its result is out of sight. */
export const FLIGHT = 3.9;
/** Who has the result over them by now. */
export function deliveredAt(m: Press | undefined, t: number): number | undefined {
  if (m?.resultAt === undefined) return;
  const elapsed = t - m.resultAt;
  if (elapsed >= ARRIVE - .32 && elapsed < FLIGHT) return m.result?.who;
}

function point(m: Press, moon: boolean, age: number, person: Part) {
  const x0 = m.x - (moon ? 23 : 3), y0 = m.y - (moon ? 39 : 38);
  const x1 = person.x, y1 = person.y - 46;
  const u = ease((age-.81)/(ARRIVE-.81)), arc = Math.sin(Math.PI*u);
  const x = x0 + (x1-x0)*u;
  const y = y0 + (y1-y0)*u - Math.min(58,Math.max(32,Math.abs(x1-x0)*.39))*arc;
  return { x, y, flip: x1 < x0 };
}

/** Whether it can go back to whoever started it without passing through anybody, or landing on someone with a question or something to say. Never in a crowd. */
export function clearFlight(m: Press, moon: boolean, parts: readonly Part[]): boolean {
  const owner = parts.find(a => a.id === m.result?.who);
  if (!owner || owner.aboard || owner.asksAt || owner.bearing === 'asking' || owner.unheard || owner.place < 0 || parts.length > 5) return false;
  for (let age=.81;age<=ARRIVE+.05;age+=.08) {
    const {x,y}=point(m,moon,age,owner);
    if (parts.some(a => a.id !== owner.id && Math.abs(a.x-x)<24 && a.y-y > -8 && a.y-y<43)) return false;
  }
  return true;
}

/** The gull or the drone takes the stamp off the machine, lets go of it over whoever it is for, and is gone. */
export function courier(p: Pen, m: Press, moon: boolean, age: number, owner: Part, stopped: boolean): void {
  if (age < 0 || age > FLIGHT) return;
  const {x,y,flip} = point(m,moon,age,owner);
  const approach = ease(age/.51), go = ease((age-ARRIVE)/.98);
  const height = y - 15 - (1-approach)*29 - 66*go + Math.sin(age*10)*1.2;
  const left = x + (flip ? 1 : -1) * (16*(1-approach) - 24*go);
  if (go < 1) p.at(left,height,flip,() => {
    p.g.globalAlpha = ease(age/.24) * (1 - ease((go-.46)/.54));
    if (moon) drone(p,age); else gull(p,age*15,ease((age-2.15)/.4)*(1-go));
  });
  if (age < .29) return;
  const take = ease((age-.29)/.35);
  p.g.save();
  p.g.globalAlpha = 1 - ease((age-3.58)/.32);
  if (age >= ARRIVE) light(p,x,y,23,21,stopped ? '#ff7870' : mint,.56*(1-ease((age-ARRIVE)/.88)));
  stamp(p,m.x+(x-m.x)*take,m.y-18+(y-m.y+18)*take,stopped,1-take+ease((age-2.2)/.35));
  p.g.restore();
}
