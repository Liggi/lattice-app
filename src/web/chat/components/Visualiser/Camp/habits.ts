/**
 * What each person does with a quiet moment. One of these is theirs from the
 * day they start, at their own camp and at a project's table alike, so that
 * they are known by it as well as by their face. It says nothing about the
 * work, and never comes while there is any.
 */
import type { Habit } from '@/types/character';
import { path, type Frame } from '../Crew/acting';
import type { Part } from '../Crew/actors';
import { ink, light, type Pen } from '../Quayside/paint';
import { eased } from '../Together/easing';
import { spyglass } from '../Together/props';
import type { Hands } from '../Together/acting';

type Key = readonly [at: number, lean: number, lift: number, turn: number, tilt: number, wx: number, wy: number, fx: number, fy: number];
const ease = (k: number, from: number, to: number): number => { const u = Math.min(1, Math.max(0, (k - from) / (to - from))); return u * u * (3 - 2 * u); };
const between = (k: number, from: number, to: number): boolean => k >= from && k < to;

/** `k` is how long into it they are, out of LASTS.habit seconds. */
export function habit(a: Part, f: Frame, k: number, moon: boolean): Hands {
  const keys = (list: readonly Key[]): void => { const [lean, lift, turn, tilt, wx, wy, fx, fy] = path(k, list); Object.assign(f, { lean, lift, turn, tilt }); f.wrist = [wx, wy]; f.free = [fx, fy]; };
  f.view = 'near'; f.smile = k > 1;
  const play: Record<Habit, () => Hands> = {
    // Up to the eye, drawn out, along the horizon, and shut again against the palm.
    spyglass() {
      keys([[0, 0, 0, 0, 0, 6, -7, -5, -7], [.45, 0, 1, 0, 1, 7, -8, 5, -7], [.9, 1, 0, 0, 0, 9, -17, 8, -15], [1.4, 1, 0, 0, 0, 9, -17, 14, -16], [2.4, 1, -1, 0, -1, 9, -18, 14, -18], [3.4, 1, -1, 0, -1, 9, -19, 14, -20], [4.2, 1, 0, 0, 0, 9, -17, 14, -16], [4.7, 0, 0, 0, 0, 8, -10, 7, -9], [5.1, 0, 1, 0, 1, 8, -9, 5, -8], [6, 0, 0, 0, 0, 6, -7, -5, -7]]);
      const up = between(k, .8, 4.45), [x, y] = eased(a, f);
      f.view = up ? 'side' : 'near'; f.blink = between(k, 4.8, 4.95); f.smile = k > 2.9; f.gaze = up ? -1 : 1;
      return up ? { front: (p) => spyglass(p, x - 1, y - 1, moon, true, ease(k, .95, 1.4) - ease(k, 4, 4.4)), over: ['wrist'] } : { front: k > .2 && k < 5.7 ? (p) => spyglass(p, x, y, moon, false) : undefined, over: ['wrist'] };
    },
    // Both hands round it, a breath to cool it, a long sip and a sigh.
    tea() {
      keys([[0, 0, 0, 0, 0, 6, -7, -5, -7], [.5, 0, 1, 0, 1, 7, -9, 3, -8], [1.1, 1, 0, 0, 1, 8, -12, 4, -11], [2, 1, 0, 0, 1, 8, -12, 4, -11], [2.5, -1, 0, 0, -1, 7, -15, 4, -14], [3.7, -1, 0, 0, -1, 7, -15, 4, -14], [4.2, 0, 1, 0, 0, 7, -9, 3, -8], [5.2, 0, 2, 0, 0, 7, -9, 3, -8], [6, 0, 0, 0, 0, 6, -7, -5, -7]]);
      f.blink = between(k, 2.5, 3.8) || between(k, 4.4, 4.7); f.smile = k > 3.6;
      const [x, y] = eased(a, f), blows = between(k, 1.2, 2);
      return { front: between(k, .25, 5.75) ? (p) => {
        const { r, px } = p, c = x - 1, b = y - 3;
        r(c + 3, b, 4, 5, ink); r(c + 4, b + 1, 2, 3, '#ffd06d'); r(c - 4, b - 3, 9, 9, ink); r(c - 3, b - 2, 7, 7, moon ? '#d5dff2' : '#f9dfab'); r(c - 3, b - 2, 7, 1, '#753d41'); r(c - 3, b + 2, 7, 2, moon ? '#3f6fa3' : '#278e88');
        for (let i = 0; i < 7; i++) { const z = (i * 1.3 + k * 6) % 9; px(c + Math.sin(k * 3 + z * .8) * 1.4 + (blows ? z * .9 : 0), b - 4 - z, '#fff2dea0'); }
      } : undefined, over: ['wrist', 'free'] };
    },
    // Three strokes away from them, a breath to clear it, and a look at how it is coming on.
    whittle() {
      const cut = between(k, .6, 3.3) ? ((k - .6) % .9) / .9 : 0, out = cut < .55 ? ease(cut, 0, .55) : 1 - ease(cut, .55, 1);
      keys([[0, 0, 0, 0, 0, 6, -7, -5, -7], [.5, 1, 1, 1, 1, 7, -9, 5, -8], [3.3, 1, 1, 1, 1, 7, -9, 5, -8], [3.7, 1, 0, 0, 0, 7, -8, 8, -13], [4.2, 1, 0, 0, 0, 7, -8, 8, -13], [4.6, -1, 0, 0, -1, 6, -7, 9, -17], [5.4, -1, 0, 0, -1, 6, -7, 9, -17], [6, 0, 0, 0, 0, 6, -7, -5, -7]]);
      f.wrist = [f.wrist[0] + Math.round(out * 6), f.wrist[1] - Math.round(out * 2)]; f.down = k < 3.4 && k > .4; f.smile = k > 4.4;
      const [x, y] = eased(a, f), [hx, hy] = f.free;
      return { over: ['free', 'wrist'], front: between(k, .3, 5.8) ? (p) => {
        const { r, line, px } = p;
        r(hx + 1, hy - 5, 5, 8, ink); r(hx + 2, hy - 4, 3, 6, '#d59a68'); r(hx + 2, hy - 4, 1, 6, '#f3c088'); r(hx + 2, hy - 6, 1, 2, ink); r(hx + 4, hy - 6, 1, 2, ink);
        if (k < 3.7) { line(x + 1, y - 1, x + 6, y - 3, ink, 3); line(x + 2, y - 1, x + 6, y - 3, moon ? '#7afff6' : '#e6edf8'); }
        for (let i = 0; i < 3; i++) { const u = k - .85 - i * .9; if (u > 0 && u < .7) for (const j of [0, 1]) px(hx + 6 + u * (13 + j * 6), hy - 4 - Math.sin(u * 4) * 5 + u * u * 24, '#f3c088'); }
        if (between(k, 3.75, 4.2)) for (let i = 0; i < 4; i++) px(hx + 6 + (k - 3.75) * 24 + i * 2, hy - 3 + (i % 2) * 2, '#f3c08890');
      } : undefined };
    },
    // Cupped to the mouth and drawn along it, a foot going, and the notes off over the water.
    harmonica() {
      const slide = between(k, .9, 5) ? Math.round(1.6 * Math.sin(k * 4.4)) : 0;
      keys([[0, 0, 0, 0, 0, 6, -7, -5, -7], [.45, 0, 1, 0, 1, 7, -9, 4, -8], [.9, 0, 0, 0, 0, 10, -15, 5, -14], [2.2, 1, 1, 0, 1, 10, -14, 5, -13], [3.3, -1, 0, 0, -1, 10, -16, 5, -15], [5, 0, 0, 0, 0, 10, -15, 5, -14], [5.4, 0, 1, 0, 0, 7, -9, 4, -8], [6, 0, 0, 0, 0, 6, -7, -5, -7]]);
      f.wrist = [f.wrist[0] + slide, f.wrist[1]]; f.free = [f.free[0] + slide, f.free[1]]; f.foot = between(k, 1, 5) && k % .56 < .28 ? 2 : 0; f.blink = between(k, 1.1, 2.9) || between(k, 3.4, 4.7);
      const [x, y] = eased(a, f);
      return { over: ['free', 'wrist'], front: between(k, .3, 5.7) ? (p) => {
        const { r } = p;
        r(x - 7, y - 3, 9, 5, ink); r(x - 6, y - 2, 7, 3, moon ? '#8bd8e8' : '#c98246'); r(x - 6, y - 2, 7, 1, '#fff2cb');
        for (let i = 0; i < 5; i++) {
          const u = (k - 1.1 - i * .78) / 1.9;
          if (u <= 0 || u >= 1) continue;
          const nx = x + 7 + u * 15 + Math.sin(u * 7 + i) * 2, ny = y - 6 - u * 21, c = [moon ? '#8ffff1' : '#ffd98a', '#ff9cba', '#bfe9ff'][i % 3];
          p.g.globalAlpha = Math.min(1, u * 6, (1 - u) * 3); r(nx - 1, ny, 3, 2, c); r(nx + 1, ny - 5, 1, 6, c); if (i % 2) r(nx + 2, ny - 5, 2, 1, c); p.g.globalAlpha = 1;
        }
      } : undefined };
    },
    // Three of them, higher and slower where there is less to pull them down. The last goes behind the back.
    juggle() {
      const on = between(k, .6, 4.9), beat = moon ? 1.2 : .96, high = moon ? 25 : 20, hand = (n: number): number => (on ? Math.round(2 * Math.sin((k * 2 / beat + n) * Math.PI)) : 0);
      keys([[0, 0, 0, 0, 0, 6, -7, -5, -7], [.5, 0, 1, 0, 1, 9, -9, -7, -9], [.8, 0, 0, 0, -1, 9, -10, -7, -10], [4.9, 0, 0, 0, -1, 9, -10, -7, -10], [5.2, 0, 1, 0, 0, 8, -8, -6, -8], [6, 0, 0, 0, 0, 6, -7, -5, -7]]);
      f.view = 'forward'; f.wrist = [f.wrist[0], f.wrist[1] + hand(0)]; f.free = [f.free[0], f.free[1] + hand(1)]; f.gaze = on ? -1 : 0; f.smile = true; f.blink = false; f.foot = between(k, 5, 5.3) ? 1 : 0;
      eased(a, f);
      return { over: ['wrist', 'free'], front: (p: Pen) => {
        for (let i = 0; i < 3; i++) {
          const from = .7 + i * beat / 3, n = (k - from) / beat, u = n - Math.floor(n), right = Math.floor(n) % 2 === 0;
          const [x, y] = n < 0 || k > 4.9 ? (i % 2 ? [-7, -12 - (i > 1 ? 3 : 0)] : [9, -12 - (i > 1 ? 4 : 0)]) : [right ? 9 - 16 * u : -7 + 16 * u, -12 - high * 4 * u * (1 - u) * (1 - .12 * i)];
          if (k < .2 || k > 5.5) continue;
          p.oval(x, y, 2.5, 2.5, ink); p.oval(x, y, 1.5, 1.5, ['#ff6a5a', '#ffd257', '#6fd8c4'][i]); p.px(x - 1, y - 1, '#fffbe7'); if (moon) light(p, x, y, 6, 6, '#8ffff1', .3);
        }
      } };
    },
  };
  return play[a.habit ?? 'tea']();
}
