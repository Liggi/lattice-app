/**
 * What somebody carries, as it is worn and as it lies open in their hands.
 * Each keeps to a place and a colour of its own, so that it can be told from
 * across the picture and all three can be worn at once: a cream book with a
 * red pencil at the hip, a tall green one bristling with slips on the back,
 * and a white card of ticks at the belt.
 */
import type { Frame } from '../Crew/acting';
import type { Part } from '../Crew/actors';
import { ink, light, type Pen } from '../Quayside/paint';
import type { Belonging } from './kinds';

const cream = '#fff0cd', tan = '#e0a878', red = '#ee4a35', wine = '#8e2636';
const fir = '#1f6a5c', leaf = '#3f9f7f', night = '#123c3f', gold = '#ffce5e';
const tick = '#1d9a78', mint = '#7dffd8', cyan = '#5be7f4', slate = '#23385c', steel = '#8a9cc6', pale = '#e8f0fa', violet = '#a886f2';
/** What the Moon has for paper: a lit screen, bright enough to tell from a suit. */
const glass = '#c4f7f2', drawn = '#17638c', bound = '#6b4fc0';

/** Which of them somebody is using now, and so isn't wearing. */
const used = ({ doing, act }: Part): Belonging | undefined => (act?.shows && act.age > .24 && act.age < 1.32 ? act.shows : doing && doing.age > .3 && doing.age < doing.long - .35 ? doing.uses : undefined);

/** Goes on before the coat: what is on their back shows past the shoulder. */
export function wornBehind(p: Pen, a: Part, f: Frame, moon: boolean): void {
  if (!a.carries?.includes('casebook') || used(a) === 'casebook' || f.view === 'away') return;
  const { r, px } = p, x = moon ? -15 : -13;
  r(x, -15, 8, 13, ink);
  if (moon) { r(x + 1, -14, 6, 11, bound); r(x + 1, -14, 6, 1, '#d9c9ff'); r(x + 1, -13, 1, 9, violet); }
  else { r(x + 1, -14, 6, 11, fir); r(x + 1, -14, 6, 1, leaf); r(x + 1, -13, 1, 9, night); }
  // Slips between the pages.
  for (const [dx, h, c] of [[1, 3, moon ? pale : cream], [3, 4, moon ? cyan : gold], [5, 2, moon ? pale : '#ff9c7a']] as const) { r(x + dx - 1, -15 - h, 3, h + 1, ink); r(x + dx, -14 - h, 1, h, c); px(x + dx, -14 - h, '#ffffff'); }
}

/** Goes on over the coat. */
export function wornBefore(p: Pen, a: Part, f: Frame, moon: boolean): void {
  if (!a.carries?.length) return;
  const { r, px, line } = p, using = used(a), away = f.view === 'away';
  if (a.carries.includes('sketchbook') && using !== 'sketchbook') p.at(0, 0, away, () => {
    // At the hip, over the satchel, with the pencil through its spine.
    line(-10, -13, -8, -9, ink, 3); line(-9, -13, -8, -9, moon ? cyan : red, 1); px(-9, -14, moon ? pale : gold);
    r(-12, -10, 10, 9, ink);
    if (moon) { r(-11, -9, 8, 7, glass); r(-11, -9, 2, 7, gold); line(-8, -5, -6, -7, drawn); line(-6, -7, -4, -5, drawn); }
    else { r(-11, -9, 8, 7, cream); r(-11, -9, 2, 7, red); r(-11, -9, 1, 7, wine); r(-9, -3, 6, 1, tan); line(-8, -5, -6, -7, '#4f86a8'); line(-6, -7, -4, -5, '#4f86a8'); }
  });
  if (a.carries.includes('casebook') && using !== 'casebook' && away) {
    r(-5, -14, 9, 12, ink); r(-4, -13, 7, 10, moon ? bound : fir); r(-4, -13, 7, 1, moon ? '#d9c9ff' : leaf); r(-2, -10, 3, 3, moon ? violet : gold);
    for (const x of [-3, 0, 2]) { r(x, -16, 1, 3, moon ? violet : cream); }
  }
  if (a.carries.includes('checklist') && using !== 'checklist' && !away) {
    // Hung from the belt, under the hand on our side.
    const x = f.view === 'side' ? 2 : 1, y = -5 + (f.loose > 1 ? 1 : 0);
    r(x, y - 1, 7, 8, ink);
    r(x + 1, y, 5, 6, moon ? glass : '#fffbe9');
    for (const [i, on] of [[0, true], [2, true], [4, false]] as const) { px(x + 1, y + i + 1, on ? tick : moon ? steel : tan); r(x + 3, y + i + 1, 2, 1, moon ? '#7fb8c8' : '#c5a68c'); }
    if (moon) light(p, x + 2, y + 2, 7, 7, mint, .2);
  }
}

type Open = { x: number; y: number; k: number; moon: boolean };

/** Held up in front of them, and drawn on. `done` is how much of the picture is there. */
export function sketchbook(p: Pen, { x, y, moon }: Open, done: number, facing: boolean): void {
  p.at(x, y, false, () => {
    const { r, px, line } = p;
    r(-7, -6, 15, 12, ink);
    if (moon) { r(-6, -5, 13, 10, glass); r(-6, 4, 13, 1, '#6fb9c6'); r(-6, -5, 1, 10, gold); light(p, 0, 0, 14, 11, cyan, .16); } else { r(-6, -5, 13, 10, cream); r(-6, 4, 13, 1, tan); r(-6, -5, 1, 10, red); }
    if (!facing) { r(-6, -5, 13, 10, moon ? steel : red); r(-6, 4, 13, 1, moon ? slate : wine); r(-3, -3, 7, 3, moon ? glass : cream); return; }
    // A headland, the water under it and a light, a stroke at a time.
    const c = moon ? [drawn, '#c04b73', gold] : ['#3f7a9c', '#df6b45', gold], at = (n: number): boolean => done * 12 >= n;
    for (let i = 0; i < 9; i++) if (at(i * .55)) px(i - 3, [1, 0, -1, -1, -2, -1, 0, 1, 1][i], c[0]);
    for (let i = 0; i < 8; i++) if (at(5 + i * .3)) px(i - 2, 3, i % 3 === 2 ? c[1] : c[0]);
    if (at(8)) line(1, -4, 1, -2, c[1]);
    if (at(10)) { px(1, -4, c[2]); light(p, 1, -4, 6, 5, gold, .5); }
  });
}

/** Two pages of it side by side. With `struck` one of them has a line through it, and `blank` is one that has lost what was on it. */
export function casebook(p: Pen, { x, y, moon }: Open, open: number, struck: number, blank = false): void {
  p.at(x, y, false, () => {
    const { r, line } = p, half = Math.round(2 + 6 * open), paper = moon ? glass : cream;
    r(-half - 1, -6, half * 2 + 3, 12, ink); r(-half, 4, half * 2 + 1, 1, moon ? violet : fir);
    for (const side of [-1, 1]) {
      const left = side < 0 ? -half : 1;
      r(left, -5, half, 9, paper);
      if (half < 6 || (blank && side > 0)) continue;
      r(left + 1, -4, half - 3, 3, moon ? (side < 0 ? '#8fa8e8' : '#4fb8bf') : side < 0 ? '#e6b28c' : '#8cc7bb');
      r(left + 1, 0, half - 2, 1, moon ? '#6a9db4' : '#b98a6c'); r(left + 1, 2, half - 4, 1, moon ? '#6a9db4' : '#b98a6c');
    }
    r(0, -5, 1, 9, moon ? violet : tan);
    if (struck > 0 && half > 6) line(-half, 3, -half + Math.round((half - 1) * struck), 3 - Math.round(7 * struck), red, 2);
  });
}

/** The card held up, with as many of its three ticked as `done` says. */
export function checks(p: Pen, { x, y, moon }: Open, done: number): void {
  p.at(x, y, false, () => {
    const { r, px } = p;
    r(-5, -7, 11, 14, ink); r(-4, -6, 9, 12, moon ? glass : '#fffbe9'); r(-2, -8, 5, 3, ink); r(-1, -7, 3, 1, moon ? cyan : gold);
    for (let i = 0; i < 3; i++) {
      const top = -3 + i * 3, on = done > i;
      r(1, top + 1, 3, 1, moon ? '#6a9db4' : '#c5a68c');
      if (!on) { r(-3, top, 3, 2, moon ? '#93cdd2' : '#ecd3b4'); continue; }
      px(-3, top + 1, tick); px(-2, top + 2, tick); px(-1, top + 1, tick); px(0, top, tick);
      const fresh = 1 - (done - i - .02) * 1.6;
      if (fresh > 0) light(p, -1, top + 1, 9, 8, moon ? mint : gold, .8 * fresh);
    }
  });
}

/** A small print of somewhere they have been, held by its corner. */
export function print(p: Pen, { x, y, moon }: Open): void {
  p.at(x, y, false, () => {
    const { r, px } = p;
    r(-5, -6, 11, 12, ink); r(-4, -5, 9, 10, moon ? pale : '#fffbe9');
    r(-3, -4, 7, 6, moon ? '#2a4a86' : '#f08a5d'); r(-3, 0, 7, 2, moon ? drawn : '#3f7a9c');
    r(0, -3, 3, 3, gold); px(1, -3, '#fff6cf'); px(-2, -1, moon ? cyan : wine); px(-2, 0, moon ? cyan : wine);
    light(p, 1, -2, 8, 7, gold, .3);
  });
}

/** The same as things to pick up, on the page about somebody. */
export function lying(p: Pen, kind: Belonging, moon: boolean): void {
  const { r, line, px, oval } = p;
  oval(1, 11, 13, 2, '#2a16304a');
  if (kind === 'sketchbook') {
    line(8, -13, 13, 5, ink, 5); line(9, -13, 13, 5, moon ? cyan : red, 3); r(9, -13, 3, 2, moon ? pale : '#ffb0a0'); r(13, 6, 2, 3, moon ? pale : gold); px(14, 9, ink);
    r(-14, -9, 23, 20, ink); r(-13, -8, 21, 18, moon ? '#8fb6d8' : cream); r(-13, 8, 21, 2, moon ? '#4d74a8' : tan); r(-13, -8, 4, 18, moon ? gold : red); r(-13, -8, 1, 18, moon ? '#d98a3a' : wine);
    r(-7, -6, 13, 11, moon ? glass : '#fff9e6');
    for (let i = 0; i < 11; i++) { const top = [2, 1, 0, -1, -2, -2, -1, 0, 0, 1, 2][i]; r(i - 6, top, 1, 4 - top, moon ? '#6cc3cf' : '#79b7b0'); px(i - 6, top, moon ? drawn : '#2f6d86'); }
    r(1, -5, 2, 4, '#df6b45'); px(1, -5, gold); px(2, -5, gold); r(-6, 3, 11, 1, moon ? drawn : '#4f86a8');
  } else if (kind === 'casebook') {
    for (const [x, h, c] of [[-7, 5, moon ? violet : cream], [-2, 7, moon ? cyan : gold], [3, 4, moon ? pale : '#ff9c7a']] as const) { r(x - 1, -13 - h, 5, h + 3, ink); r(x, -12 - h, 3, h + 2, c); }
    r(-11, -12, 22, 23, ink); r(-10, -11, 20, 21, moon ? bound : fir); r(-10, -11, 20, 2, moon ? '#d9c9ff' : leaf); r(-10, -11, 4, 21, moon ? '#432d86' : night); r(-9, 7, 19, 3, moon ? pale : cream); r(-9, 8, 19, 1, moon ? steel : tan);
    r(-3, -6, 10, 9, ink); r(-2, -5, 8, 7, moon ? glass : cream); line(-1, 0, 4, -4, red, 2);
  } else if (kind === 'album') {
    r(-12, -10, 24, 21, ink); r(-11, -9, 22, 19, moon ? '#3d5fa8' : '#a5483f'); r(-11, -9, 3, 19, moon ? '#27407c' : wine); r(-11, -9, 22, 1, moon ? '#8fb6ee' : '#df7a66'); r(-7, 9, 18, 1, moon ? pale : cream);
    // A print slid under the ribbon, not quite straight.
    r(-6, -6, 14, 12, ink); r(-5, -5, 12, 10, moon ? pale : '#fffbe9'); r(-4, -4, 10, 6, moon ? '#2a4a86' : '#f08a5d'); r(-4, 0, 10, 2, moon ? drawn : '#3f7a9c'); r(0, -3, 3, 3, gold);
    for (const [x, y] of [[-6, -6], [6, -6], [-6, 4], [6, 4]] as const) r(x, y, 2, 2, moon ? violet : gold);
  } else {
    r(-9, -11, 19, 22, ink); r(-8, -10, 17, 20, moon ? steel : '#b06a45'); r(-6, -8, 13, 16, moon ? glass : '#fffbe9'); r(-4, -14, 9, 6, ink); r(-3, -13, 7, 4, moon ? cyan : gold); r(-3, -13, 7, 1, '#fffbe7');
    for (let i = 0; i < 3; i++) { const y = -5 + i * 4; line(-5, y + 1, -4, y + 2, tick, 1); line(-3, y + 1, -1, y - 1, tick, 1); r(1, y + 1, 5, 1, moon ? '#6a9db4' : '#b9977b'); }
  }
}
