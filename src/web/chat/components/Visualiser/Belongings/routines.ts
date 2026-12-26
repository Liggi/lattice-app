/**
 * What somebody does with what they carry in a quiet moment, and when they
 * really go back to it for the work: draws what is in front of them, holds two
 * explanations against each other and strikes one out, goes down the checks, or
 * takes out a print and is glad of it.
 */
import type { Frame } from '../Crew/acting';
import { path } from '../Crew/acting';
import type { Part } from '../Crew/actors';
import type { Hands } from '../Together/acting';
import { eased } from '../Together/easing';
import { ink } from '../Quayside/paint';
import type { Belonging } from './kinds';
import { casebook, checks, print, sketchbook } from './paint';

type Key = readonly [at: number, lean: number, lift: number, turn: number, tilt: number, wx: number, wy: number, fx: number, fy: number];
const ease = (k: number, from: number, to: number): number => { const u = Math.min(1, Math.max(0, (k - from) / (to - from))); return u * u * (3 - 2 * u); };
const between = (k: number, from: number, to: number): boolean => k >= from && k < to;

/** `k` is how long into it they are, out of LASTS.habit seconds. */
export function consult(a: Part, f: Frame, k: number, moon: boolean, kind: Belonging, blank = false): Hands {
  const keys = (list: readonly Key[]): void => { const [lean, lift, turn, tilt, wx, wy, fx, fy] = path(k, list); Object.assign(f, { lean, lift, turn, tilt }); f.wrist = [wx, wy]; f.free = [fx, fy]; };
  f.view = 'near';
  const play: Record<Belonging, () => Hands> = {
    // Out of the strap, a long look at what is there, some quick lines, another look, and out at arm's length to see.
    sketchbook() {
      keys([[0, 0, 0, 0, 0, 6, -7, -6, -7], [.35, -1, 1, 0, 1, 4, -7, -8, -6], [.8, 0, 0, 0, 0, 9, -11, 3, -9], [1.5, 0, -1, 0, -1, 9, -11, 3, -9], [1.8, 1, 1, 1, 1, 10, -12, 3, -9], [3, 1, 1, 1, 1, 10, -12, 3, -9], [3.3, 0, -1, 0, -1, 9, -11, 3, -9], [3.6, 1, 1, 1, 1, 10, -12, 3, -9], [4.4, 1, 1, 1, 1, 10, -12, 3, -9], [4.7, -1, 0, 0, -1, 6, -9, 8, -13], [5.4, -1, 0, 0, -1, 6, -9, 8, -13], [5.75, 0, 1, 0, 0, 4, -7, -7, -6], [6, 0, 0, 0, 0, 6, -7, -6, -7]]);
      const draws = !blank && (between(k, 1.8, 3) || between(k, 3.6, 4.4)), shows = between(k, 4.55, 5.45), looks = between(k, .85, 1.7) || between(k, 3.05, 3.5);
      f.gaze = looks ? -1 : 1; f.view = looks ? 'forward' : 'near'; f.down = draws; f.smile = k > 4.4 && !blank; f.blink = between(k, 1.62, 1.74) || between(k, 5, 5.12);
      if (draws) f.wrist = [f.wrist[0] + Math.round(2 * Math.sin(k * 13)), f.wrist[1] + Math.round(1.4 * Math.sin(k * 8.3))];
      const [x, y] = eased(a, f), [hx, hy] = f.free, done = blank ? 0 : ease(k, 1.8, 3) * .62 + ease(k, 3.6, 4.4) * .38;
      return { over: ['free', 'wrist'], front: between(k, .35, 5.65) ? (p) => {
        sketchbook(p, { x: hx + (shows ? 3 : 5), y: hy - (shows ? 3 : 1), k, moon }, done, k > .6 && k < 5.5);
        if (k < 4.6) { p.line(x, y - 1, x + 3, y - 6, ink, 3); p.line(x + 1, y - 1, x + 3, y - 5, moon ? '#5be7f4' : '#ee4a35'); }
      } : undefined };
    },
    // Opened wide, one side and then the other, back to the first, and a line through it.
    casebook() {
      keys([[0, 0, 0, 0, 0, 6, -7, -6, -7], [.4, -1, 0, 0, 0, 3, -12, -8, -13], [.9, 0, 0, 0, 0, 9, -9, -7, -9], [1.3, 0, 1, 0, 1, 9, -9, -7, -9], [3.3, 0, 1, 0, 1, 9, -9, -7, -9], [3.6, 0, 0, 0, 0, 1, -11, -7, -9], [3.8, 0, 1, 0, 1, -7, -6, -7, -9], [4.25, 0, 0, 0, 0, 0, -13, -7, -9], [4.6, 0, 0, 0, -1, 9, -9, -7, -9], [5.3, 0, 0, 0, 0, 5, -9, -4, -9], [5.7, -1, 0, 0, 0, 3, -12, -8, -13], [6, 0, 0, 0, 0, 6, -7, -6, -7]]);
      f.view = 'forward'; f.down = between(k, 1, 4.4);
      // A head that goes from one page to the other.
      f.turn = between(k, 1.2, 1.9) || between(k, 2.6, 4.2) ? -1 : between(k, 1.9, 2.6) ? 1 : 0; f.flip = false;
      f.gaze = f.down ? 1 : 0; f.blink = between(k, 1.86, 1.96) || between(k, 2.56, 2.66); f.smile = k > 4.4 && !blank; f.tilt = between(k, 4.7, 4.95) ? 1 : f.tilt;
      eased(a, f);
      const open = ease(k, .5, .95) - ease(k, 4.95, 5.35);
      return { over: ['free', 'wrist'], front: between(k, .4, 5.65) ? (p) => {
        casebook(p, { x: 1, y: -7, k, moon }, open, blank ? 0 : ease(k, 3.8, 4.2), blank);
        if (!blank && between(k, 3.6, 4.45)) { const [x, y] = f.wrist; p.line(x - 1, y + 1, x + 2, y - 4, ink, 3); p.line(x, y + 1, x + 2, y - 3, '#ee4a35'); }
      } : undefined };
    },
    // Up off the belt, a tap for each, a nod, and a pat once it is back.
    checklist() {
      const taps = [1.3, 2.3, 3.3], n = taps.filter((at) => k >= at).length, last = taps[n - 1], since = last === undefined ? 9 : k - last;
      keys([[0, 0, 0, 0, 0, 6, -7, -6, -7], [.4, 0, 1, 1, 1, 4, -6, 1, -7], [.9, 0, 0, 0, 0, 10, -13, 5, -8], [3.8, 0, 0, 0, 0, 10, -13, 5, -8], [4.2, 0, 0, 0, -1, 7, -9, 5, -9], [4.5, 0, 1, 0, 1, 7, -9, 5, -9], [4.8, 0, 0, 0, 0, 6, -8, 2, -7], [5.2, 0, 0, 0, 0, 4, -8, -5, -7], [5.4, 0, 1, 0, 0, 4, -6, -5, -7], [5.6, 0, 0, 0, 0, 5, -8, -5, -7], [6, 0, 0, 0, 0, 6, -7, -6, -7]]);
      if (between(k, .9, 3.8)) { const next = Math.min(2, since < .3 ? n - 1 : n), hit = taps.some((at) => between(k, at - .08, at + .16)); f.wrist = [hit ? 8 : 11, -13 + next * 3 + (hit ? 0 : -1)]; f.tilt = since < .3 ? 1 : 0; }
      f.down = between(k, .5, 4.1); f.gaze = 1; f.smile = k > 3.4; f.blink = between(k, 4.3, 4.45);
      eased(a, f);
      const [hx, hy] = f.free;
      return { over: ['free', 'wrist'], front: between(k, .4, 4.95) ? (p) => checks(p, { x: hx + 1, y: hy - 4, k, moon }, last === undefined ? 0 : n - 1 + Math.min(1, .05 + since)) : undefined };
    },
    // From inside the coat, close for a look, a smile, held to the light, and put away over the heart.
    album() {
      keys([[0, 0, 0, 0, 0, 6, -7, -6, -7], [.4, 0, 0, 0, 0, 1, -10, -6, -7], [.7, 0, 0, 0, 0, 1, -10, -6, -7], [1.1, 0, 0, 0, 0, 7, -11, 0, -8], [2.7, 0, 0, 0, 1, 7, -11, 0, -8], [3.1, -1, 0, 0, -1, 10, -16, -4, -7], [4.2, -1, 0, 0, -1, 10, -16, -4, -7], [4.6, 0, 0, 0, 0, 1, -10, -5, -7], [5.4, 0, 0, 0, 0, 1, -10, -5, -7], [6, 0, 0, 0, 0, 6, -7, -6, -7]]);
      f.gaze = 1; f.down = between(k, 1, 2.8); f.smile = k > 1.7; f.blink = between(k, 2.75, 2.87) || between(k, 4.65, 5.1);
      eased(a, f);
      const [hx, hy] = f.wrist;
      return { over: ['wrist'], front: between(k, .75, 4.55) ? (p) => print(p, { x: hx + 1, y: hy - 4, k, moon }) : undefined };
    },
  };
  return play[kind]();
}
