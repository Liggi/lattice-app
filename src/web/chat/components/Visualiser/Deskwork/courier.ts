import { type Pen, light } from '../Quayside/paint';
import { coin, ink, snow } from './tools';

export type Cargo = 'parcel' | 'letter' | 'answer';
const violet = '#8960e8', ribbon = '#cca1ff', pearl = '#e5f3ff', shadow = '#8191b7', ice = '#72ffff';

/** Folded work orders travelling out, a coral seal coming in, and a new
 * envelope for a reply. All three are drawn at their centre of mass. */
export function cargo(p: Pen, what: Cargo): void {
  const { r, px, line } = p;
  if (what === 'parcel') {
    r(-7, -5, 15, 11, ink); r(-8, -4, 17, 5, ink);
    r(-6, -4, 13, 9, '#523581'); r(-5, 1, 11, 3, violet);
    r(-7, -4, 15, 4, violet); r(-7, -4, 15, 1, ribbon); r(-6, -3, 2, 2, pearl);
    r(-2, -5, 5, 10, '#77354b'); r(-1, -4, 3, 9, '#ffac43'); r(-1, -4, 1, 8, '#ffed98');
    r(-2, -1, 5, 3, ink); r(-1, 0, 3, 1, coin); px(0, 0, snow);
    return;
  }
  const face = what === 'letter' ? '#fff1bd' : '#93fbfa';
  const fold = what === 'letter' ? '#a65449' : '#274e97';
  r(-7, -5, 15, 11, ink); r(-6, -4, 13, 9, face); r(-6, -4, 13, 1, snow);
  line(-6, 4, -2, 0, fold); line(6, 4, 2, 0, fold);
  line(-6, -3, 0, 1, fold); line(6, -3, 0, 1, fold);
  r(-2, -1, 5, 4, fold); r(-1, -1, 3, 3, what === 'letter' ? '#ff4d46' : '#7353ed'); px(-1, -1, snow);
}

function wing(p: Pen, flap: number, behind: boolean): void {
  const { poly, line } = p;
  const tip = -13 + 4 * flap, y = 14 * flap;
  const elbow = -7, rise = -4 + Math.min(3, flap * 7);
  poly(ink, 1, 0, -1, rise, elbow, rise - 2, tip - 4, y, tip, y + 2, elbow - 1, rise + 6, -3, 3);
  poly(behind ? shadow : pearl, 0, -1, -2, rise + 1, elbow, rise - 1, tip - 1, y, elbow, rise + 5, -3, 2);
  line(-3, rise + 1, elbow, rise, behind ? ribbon : snow, 2);
  line(elbow - 2, rise + 1, tip - 1, y, '#48466c', 2);
  if (!behind) {
    line(-5, rise + 3, -10, y * .66 + 1, shadow, 2);
    line(-5, rise + 1, -11, y * .75, snow);
  }
}

/** The harbour's tern banks, folds both wings and tips its head down to
 * watch the pen. The two sets of flight feathers move a beat apart. */
function tern(p: Pen, t: number, flying: boolean, up: number, nod: number): void {
  const { r, px, line, oval, poly } = p;
  const cycle = t * 18.7;
  if (flying) p.at(-1, -1, true, () => wing(p, Math.sin(cycle - .45) * up, true));
  // A forked tail, wire feet, a violet neckerchief.
  const tail = flying ? -2 + Math.round(Math.cos(cycle) * 2) : 4;
  poly(ink, -5, -2, -16, tail - 3, -12, tail + 1, -15, tail + 4, -4, 3);
  line(-5, 0, -14, tail - 2, pearl, 2); line(-5, 2, -13, tail + 2, shadow);
  line(-2, 3, -3, 8, ink, 2); line(1, 4, 1, 8, ink, 2);
  r(-3, 7, 3, 1, coin); r(1, 7, 3, 1, coin);
  oval(-1, 0, 9, 6, ink); oval(-1, 0, 8, 5, shadow); oval(0, -1, 7, 5, pearl);
  oval(2, 0, 5, 4, snow);
  line(4, -2, -10, -5, ink, 4); line(4, -2, -9, -5, violet, 3); line(3, -2, -8, -5, ribbon);
  p.at(5, -5 + nod, false, () => {
    oval(0, 0, 6, 6, ink); oval(0, 0, 5, 5, pearl); oval(1, -1, 4, 4, snow);
    r(4, 0, 7, 3, ink); r(5, 0, 5, 2, coin); r(5, 0, 4, 1, '#fff092');
    if (t % 1.9 < .1) r(0, 0, 3, 1, ink);
    else { oval(1, -1, 1, 2, ink); px(1, -2, snow); }
    r(-4, 1, 3, 1, '#ffab7d');
    r(-5, 3, 8, 3, ink); r(-4, 3, 7, 2, violet); r(-4, 3, 6, 1, ribbon); px(2, 4, coin);
  });
  if (flying) wing(p, Math.sin(cycle) * up, false);
  else {
    oval(-4, 0, 6, 4, ink); oval(-4, 0, 5, 3, shadow);
    line(-7, 0, -2, -2, snow, 2); line(-8, 2, -3, 0, pearl);
    r(-10, 1, 3, 1, '#4a4a76');
  }
}

/** On the Moon a small two-nozzle mail drone takes the same route. Its
 * runners fold, the two jets tilt and it looks down while it waits. */
function drone(p: Pen, t: number, flying: boolean, thrust: number, nod: number): void {
  const { r, px, line, oval } = p;
  const jet = flying ? 4 + 3 * thrust + 2 * Math.sin(t * 33) : 0;
  line(-4, -4, -8, -11, ink, 2); line(-4, -4, -8, -11, shadow);
  oval(-8, -11, 2, 2, ink); oval(-8, -11, 1, 1, coin);
  for (const dir of [-1, 1]) {
    const x = dir * 10, y = dir > 0 && flying ? -2 : 0;
    if (jet) {
      const u = x - Math.round(jet * .72), v = y + 4 + Math.round(jet);
      line(x - 2, y + 3, u, v, '#339af3', 3); line(x - 1, y + 3, u + 1, v - 2, ice, 2);
      r(x - 1, y + 4, 3, 2, snow);
      light(p, x, y + 6, 10, 11, '#4feeff', .45);
    }
    r(x - 3, y - 4, 7, 9, ink); r(x - 2, y - 3, 5, 6, violet);
    r(x - 2, y - 3, 5, 2, pearl); r(x - 1, y - 2, 2, 4, ribbon); r(x - 2, y + 3, 5, 1, ice);
    line(dir * 4, 3, dir * 5, 7, ink, 2); r(dir * 5 - 1, 7, 4, 2, ink);
    r(dir * 5, 7, 2, 1, pearl);
  }
  oval(0, -1, 10, 8, ink); oval(0, -1, 9, 7, shadow); oval(0, -2, 8, 6, pearl);
  r(-5, -7, 10, 2, snow); r(-4, 4, 9, 2, violet); r(-3, 4, 5, 1, ribbon);
  oval(2, -2 + nod, 7, 5, ink); oval(2, -2 + nod, 6, 4, '#243963');
  r(0, -4 + nod, 7, 5, ink); r(2, -4 + nod, 4, 5, ice);
  r(3, -4 + nod, 2, 2, snow); px(6, nod, '#308ac3'); r(-5, 0, 2, 2, coin);
}

export function courier(p: Pen, moon: boolean, t: number, flying: boolean, left: boolean, force: number, nod: number): void {
  p.at(0, 0, left, () => {
    if (moon) drone(p, t, flying, force, nod);
    else tern(p, t, flying, force, nod);
  });
}
