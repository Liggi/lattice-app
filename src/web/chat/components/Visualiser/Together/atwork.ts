/**
 * Sustained work, as it is for whoever is doing it. They hold things to their
 * own eyes, stand in front of what faces us, and look at what their hands are
 * on. Each kind goes through a few beats, and only one of them is the work's
 * own small motion: the rest is stopping, considering it, and going on.
 *
 * Distances are from between the feet, with where they face to the right.
 */
import { type Frame, lettersAt, lettering, path } from '../Crew/acting';
import { type Layout, type Part, type Tool, toolFor } from '../Crew/actors';
import { grip, type Layers } from '../Crew/crew';
import { measure } from '../Quayside/work';
import type { Pen } from '../Quayside/paint';
import type { Hands } from './acting';
import type { Burst, Pause } from './deeds';
import { eased } from './easing';
import * as held from './held';
import { PACKS } from './lasts';
import { flask, pencil } from './props';

type Key = readonly [at: number, lean: number, lift: number, turn: number, tilt: number, wx: number, wy: number, fx: number, fy: number];
export const during = (k: number, from: number, to: number): boolean => k >= from && k < to;
export const ease = (k: number, from: number, to: number): number => { const u = Math.min(1, Math.max(0, (k - from) / (to - from))); return u * u * (3 - 2 * u); };
export function put(f: Frame, k: number, list: readonly Key[]): void {
  const [lean, lift, turn, tilt, wx, wy, fx, fy] = path(k, list);
  Object.assign(f, { lean, lift, turn, tilt, wrist: [wx, wy], free: [fx, fy], armed: false, page: undefined, cup: undefined, lens: undefined, blink: false, foot: 0, gaze: 0, smile: false });
}
/** A pencil in the fingers, leaning back to the shoulder, with its point at `tip`. The hand is on our side of the point and rests on the board, clear of the face and of what is being written. */
export function write(f: Frame, [x, y]: readonly [number, number]): void { f.wrist = [x - 3, y + 1]; }
/** The pencil goes where the hand is, so the two can't come apart on the way. */
export function writing(p: Pen, id: number, [u, v]: readonly [number, number], moon: boolean): void { pencil(p, u - 2, v - 5, u + 3, v - 1, moon); grip(p, id, u, v, moon); p.r(u + 3, v - 2, 1, 2, moon ? '#fff2cb' : '#8c3039'); }
/** The same in a hand that has hold of something else: across the palm, with the end of it showing. */
const kept = (p: Pen, x: number, y: number, moon: boolean): void => pencil(p, x - 1, y + 1, x + 4, y + 4, moon);

/** Where the point is while `lines` of a page are written, two thirds of each on the line and the rest on the way to the next. */
const onLine = (lines: number): [along: number, across: number] => { const k = Math.min(3, Math.floor(lines)), u = Math.min(1, (lines - k) / 0.72); return [9 - k * 2, 6 - Math.round(u * [5, 4, 5, 3][k])]; };

/** For how long they are on the way round between their side and their front, in seconds: long enough to be seen, and too short to look at. */
const TURNS = 0.13;
/** On a board in the crook of the arm. */
function writes(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = (t + (a.beat ?? 0) % 2 * 11) % 17;
  if (during(k, 11, 15.6)) {
    // Round to us for a page, so that it is the back of the board we have.
    const u = k - 11, n = Math.floor(u * 7) % 4, up = during(u, 2.5, 3.5);
    put(f, u, [[0, 0, 0, 0, 0, 3, -9, -7, -5], [0.3, 0, 1, 0, 1, 3, -10, -7, -5], [2.4, 0, 1, 0, 1, 3, -10, -7, -5], [2.6, 0, 0, 1, 0, 5, -10, -7, -5], [3.4, 0, 0, 1, 0, 5, -10, -7, -5], [3.6, 0, 1, 0, 1, 3, -10, -7, -5], [4.6, 0, 1, 0, 1, 3, -10, -7, -5]]);
    if (u > 0.3 && !up && n !== 3) f.wrist = [5 + (n % 2), -10 - (n === 2 ? 1 : 0)];
    f.view = 'forward'; f.down = !up; f.blink = during(u, 0, 0.12) || during(u, 2.45, 2.58) || during(u, 4.48, 4.6); f.smile = up; f.foot = during(u, 2.5, 2.7) ? 1 : 0;
    const turns = u < TURNS || u > 4.6 - TURNS;
    if (turns) { f.view = 'near'; f.foot = 1; f.lift = 1; }
    const [x, y] = eased(a, f);
    if (turns) return { over: [], layers: { mid: (p) => held.comingRound(p, 1, -7, moon, 'board'), last: (p) => grip(p, a.id, x, y, moon) } };
    return { over: [], layers: { last: (p) => { p.line(x + 1, y - 1, x + 4, y - 7, '#1b1833', 3); p.line(x + 1, y - 1, x + 4, y - 7, moon ? '#86ffd8' : '#ffb547'); p.r(x + 4, y - 8, 1, 2, '#e98f79'); grip(p, a.id, x, y, moon); held.clipboardBack(p, 0, -3, moon); grip(p, a.id, -7, -2, moon); } } };
  }
  put(f, k, [
    [0, 1, 1, 1, 1, 9, -9, 11, -2], [4, 1, 1, 1, 1, 9, -9, 11, -2],
    // The end of a thought: off the page, up, and away along the quay.
    [4.25, 0, 0, 0, 0, 7, -11, 10, -2], [4.55, 0, 0, 1, -1, 9, -12, 10, -2], [5.7, 0, 0, 1, -1, 9, -12, 10, -2], [5.95, 0, 1, 0, 1, 7, -11, 11, -2], [6.2, 2, 2, 1, 1, 9, -9, 11, -2], [7.3, 2, 2, 1, 1, 9, -9, 11, -2],
    // Out at arm's length, for the whole of it.
    [7.6, 0, 0, 0, 0, 8, -6, 9, -4], [7.95, -2, 0, -1, -1, 11, -7, 12, -6], [8.7, -2, 0, -1, -1, 11, -7, 12, -6], [8.95, -2, 0, 0, 0, 11, -7, 12, -6], [9.6, -2, 0, 0, 0, 11, -7, 12, -6], [9.85, 0, 1, 0, 1, 8, -6, 11, -2],
    // Over with it.
    [10.05, 0, 1, 0, 1, 5, -5, 11, -2], [10.4, 0, 0, 0, 0, 10, -15, 11, -2], [10.7, 0, 1, 0, 1, 16, -10, 11, -2], [11, 0, 1, 0, 1, 8, -8, 11, -2], [15.6, 0, 1, 0, 1, 8, -9, 11, -2], [15.9, 1, 1, 1, 1, 9, -9, 11, -2], [17, 1, 1, 1, 1, 9, -9, 11, -2],
  ]);
  const out = ease(k, 7.55, 7.95) * (1 - ease(k, 9.55, 9.9)), thinks = during(k, 4.3, 5.85), busy = k < 4 || during(k, 6.2, 7.3) || k > 15.9;
  const lines = k < 4 ? 1.4 + k * 0.5 : k < 6.2 ? 3.4 : k < 7.3 ? 3.4 + (k - 6.2) * 0.5 : k < 10.4 ? 4 : k < 15.9 ? 0 : (k - 15.9) * 0.5, whole = k > 15.9 ? 0.85 + (k - 15.9) * 0.5 : lines;
  f.view = 'near'; f.down = !thinks; f.blink = during(k, 4.2, 4.32) || during(k, 5.8, 5.92) || during(k, 8.75, 8.87) || during(k, 15.6, 15.72); f.smile = during(k, 8, 9.7); f.gaze = thinks ? -1 : 0;
  const x = 4 + Math.round(4 * out), y = -7 - Math.round(out * 2) + (thinks ? 1 : 0), rise = Math.round(3 + 3 * out - (thinks ? 1 : 0)), turn = ease(k, 10.05, 10.75), [i, j] = onLine(whole);
  // Where on the board the point goes, as `flat` lays it out.
  const tip = held.onBoard(x, y, rise, i, j);
  if (busy) write(f, tip);
  return { over: [], layers: { mid: (p) => held.clipboard(p, x, y, moon, rise, whole, turn > 0 && turn < 1 ? turn : 0), last: (p) => {
    const [u, v] = f.wrist;
    if (out > 0.6) grip(p, a.id, ...f.free, moon);
    if (busy) { writing(p, a.id, f.wrist, moon); return; }
    if (thinks) pencil(p, u + 1, v, u + 5, v - 6, moon); else kept(p, u, v, moon);
    grip(p, a.id, u, v, moon);
  } } };
}

/** With a book of their own. */
function reads(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = (t + (a.beat ?? 0) % 2 * 9.4) % 16.5;
  if (during(k, 9.4, 14.6)) {
    const u = k - 9.4, turn = ease(u, 2.2, 2.9), laughs = during(u, 3.4, 4.3);
    put(f, u, [[0, 0, 0, 0, 0, 7, -4, -7, -4], [0.3, 0, 1, -1, 1, 7, -4, -7, -4], [1.1, 0, 1, 1, 1, 7, -4, -7, -4], [2, 0, 1, 1, 1, 7, -4, -7, -4], [2.3, 0, 1, 1, 1, 6, -9, -7, -4], [2.7, 0, 1, -1, 1, 1, -12, -7, -4], [3, 0, 1, -1, 1, 7, -4, -7, -4], [3.4, 0, 1, 0, 1, 7, -4, -7, -4], [3.55, 0, 0, 0, 0, 7, -5, -7, -5], [3.7, 0, 2, 0, 1, 7, -3, -7, -3], [3.85, 0, 0, 0, 0, 7, -5, -7, -5], [4.05, 0, 1, 0, 1, 7, -4, -7, -4], [5.2, 0, 1, 0, 1, 7, -4, -7, -4]]);
    f.view = 'forward'; f.down = true; f.blink = laughs || during(u, 0, 0.12) || during(u, 5.08, 5.2); f.smile = u > 3.2;
    const turns = u < TURNS || u > 5.2 - TURNS;
    if (turns) { f.view = 'near'; f.foot = 1; f.lift = 1; }
    eased(a, f);
    if (turns) return { over: ['wrist'], layers: { mid: (p) => held.comingRound(p, 1, -5, moon, 'book') } };
    const y = f.wrist[1] < -5 ? -4 : f.wrist[1];
    return { over: [], layers: { last: (p) => { held.openBookBack(p, 0, y, moon, turn); if (f.wrist[1] >= -5) grip(p, a.id, 7, y + 2, moon); else grip(p, a.id, f.wrist[0], f.wrist[1], moon); grip(p, a.id, -7, y + 2, moon); } } };
  }
  put(f, k, [
    [0, 1, 1, 0, 1, 8, -1, 11, -2], [0.9, 1, 1, 1, 1, 8, -1, 11, -2], [2.4, 1, 1, 0, 1, 8, -1, 11, -2],
    // A leaf over, from the corner next to us.
    [2.7, 1, 1, 0, 1, 13, -1, 11, -2], [2.95, 1, 0, 0, 0, 13, -9, 11, -2], [3.25, 1, 1, 0, 1, 13, -10, 11, -2], [3.5, 1, 1, 0, 1, 8, -1, 11, -2],
    [4.3, 1, 1, 1, 1, 8, -1, 11, -2], [5.2, 1, 1, 1, 1, 8, -1, 11, -2],
    // Something in it: nearer, and a finger under the line.
    [5.5, 2, 2, 1, 1, 11, -7, 10, -3], [6.6, 2, 2, 1, 1, 10, -5, 10, -3],
    // And up from it, to think.
    [6.9, 0, 0, 0, 0, 8, -2, 10, -3], [7.2, 0, -1, 1, -1, 8, -2, 10, -3], [8.4, 0, -1, 1, -1, 8, -2, 10, -3], [8.7, 0, 1, 0, 1, 8, -1, 11, -2], [9.4, 0, 1, 0, 1, 8, -1, 11, -2], [14.6, 0, 1, 0, 1, 8, -1, 11, -2], [15, 1, 1, 0, 1, 8, -1, 11, -2], [16.5, 1, 1, 0, 1, 8, -1, 11, -2],
  ]);
  const turn = ease(k, 2.7, 3.3), near_ = ease(k, 5.2, 5.6) * (1 - ease(k, 6.6, 6.9)), thinks = during(k, 7, 8.6);
  f.view = 'near'; f.down = !thinks; f.gaze = thinks ? -1 : 0; f.blink = during(k, 1.6, 1.7) || during(k, 6.95, 7.07) || during(k, 8.55, 8.7) || during(k, 14.6, 14.72); f.smile = during(k, 7.6, 8.5);
  const y = -4 - Math.round(2 * near_) + (thinks ? 1 : 0), rise = thinks ? 0 : 2 + Math.round(near_);
  return { over: near_ > 0.5 || during(k, 2.6, 3.45) ? [] : ['wrist'], layers: { mid: (p) => held.openBook(p, 4, y, moon, rise, turn < 1 ? turn : 0, near_ > 0.5 ? 1 : undefined) } };
}

/** A small thing in one hand, and a glass to see it by in the other. */
function examines(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = t % 9.6;
  put(f, k, [
    [0, 1, 1, 1, 0, 9, -8, 14, -7], [0.8, 2, 1, 1, 1, 10, -8, 14, -8], [1.9, 2, 1, 1, 1, 10, -8, 14, -8], [2.2, 1, 1, 1, 0, 9, -9, 14, -9], [3.3, 1, 1, 1, 0, 9, -9, 14, -9],
    [3.6, 3, 2, 1, 1, 11, -8, 15, -7], [5, 3, 2, 1, 1, 11, -8, 15, -7],
    // Down with both, and out to where it came from.
    [5.3, 0, 0, 0, 0, 7, -6, 11, -6], [5.6, 0, -1, 1, -1, 6, -6, 11, -6], [6.8, 0, -1, 1, -1, 6, -6, 11, -6], [7, 0, 2, 0, 1, 6, -6, 11, -6], [7.2, 0, 0, 0, 0, 7, -7, 12, -7], [7.7, 1, 1, 1, 0, 9, -8, 14, -7], [9.6, 1, 1, 1, 0, 9, -8, 14, -7],
  ]);
  const away = during(k, 5.2, 7.6);
  f.view = during(k, 0.5, 5) ? 'side' : 'near'; f.down = !away && !during(k, 2.1, 3.4); f.gaze = away ? -1 : 0; f.blink = during(k, 2.05, 2.15) || during(k, 5.25, 5.4) || during(k, 7, 7.12); f.smile = during(k, 6.9, 8.2);
  const [u, v] = eased(a, f), [x, y] = f.free, turn = Math.min(0.99, Math.max(0, during(k, 1.9, 2.4) ? (k - 1.9) * 2 : during(k, 3.3, 3.8) ? 0.4 + (k - 3.3) : k < 1.9 ? 0 : k < 5 ? 0.7 : 0));
  return { over: [], layers: { mid: (p) => { grip(p, a.id, x, y, moon); held.find(p, x + 1, y - 2, moon, turn); held.readingGlass(p, u + 1, v - 1, moon, away ? 2 : 1); } } };
}

/** Where something that stands at one place is from somebody working at it. */
const from = ({ stations }: Layout, a: Part, place: number, dx: number, dy: number): [number, number] => [stations[place][0] + dx - a.x, stations[place][1] + dy - a.y];

/** At the easel, with their back to us and what they are painting in front of them both. */
function paints(a: Part, f: Frame, layout: Layout, t: number): Hands {
  const { moon } = layout, [ex, ey] = from(layout, a, 5, moon ? 21 : 19, moon ? 0 : 1), k = t % 12.4;
  put(f, k, [
    [0, 0, 0, 0, 0, 9, -14, -9, -7], [4.4, 0, 0, 0, 0, 9, -14, -9, -7],
    // Back on the heels, one way and the other.
    [4.7, -1, 0, 0, 0, 7, -7, -9, -7], [5, -1, 0, -1, 0, 6, -6, -9, -7], [5.7, -1, 0, -1, 0, 6, -6, -9, -7], [6, -1, 0, 1, 0, 6, -6, -9, -7], [6.6, -1, 0, 1, 0, 6, -6, -9, -7],
    // More colour.
    [6.9, 0, 1, -1, 1, -4, -8, -9, -7], [7.05, 0, 1, -1, 1, -6, -7, -9, -7], [7.25, 0, 1, -1, 1, -4, -8, -9, -7], [7.4, 0, 1, -1, 1, -6, -7, -9, -7], [7.7, 0, 0, 0, 0, 9, -14, -9, -7], [10.6, 0, 0, 0, 0, 9, -14, -9, -7],
    [10.9, 0, 0, 0, 0, 6, -6, -9, -7], [11.2, 0, 1, 0, 1, 6, -5, -9, -7], [11.5, 0, 0, 0, 0, 6, -6, -9, -7], [12.4, 0, 0, 0, 0, 9, -14, -9, -7],
  ]);
  const at = k < 6 ? 1 - ease(k, 4.1, 4.6) : k < 11.5 ? ease(k, 7.35, 7.8) * (1 - ease(k, 10.4, 10.9)) : ease(k, 12, 12.4), paints_ = at > 0.94, [u, v] = path(lettersAt(t), lettering), tip: [number, number] = [ex + u, ey + v];
  f.armed = true; f.view = 'away'; f.round = !during(k, 6.8, 7.5); f.smile = during(k, 5.6, 6.7) || k > 10.9; f.blink = during(k, 5, 5.12) || during(k, 8.6, 8.7);
  if (at > 0) f.wrist = [Math.round(f.wrist[0] + (tip[0] - 4 - f.wrist[0]) * at), Math.round(f.wrist[1] + (tip[1] + 4 - f.wrist[1]) * at)];
  if (paints_) { f.lift = tip[1] < -20 ? -1 : 0; f.lean = tip[0] > 14 ? 1 : 0; }
  const [x, y] = eased(a, f);
  return { over: [], layers: { under: (p) => palette(p, -10, -8, moon), last: (p) => brush(p, a, moon, [x, y], paints_ ? tip : x < 0 ? [x - 3, y - 3] : [x + 4, y - (y > -8 ? 0 : 3)]) } };
}
/** In the hand, from there to its point. */
function brush(p: Pen, a: Part, moon: boolean, [x, y]: readonly [number, number], tip: readonly [number, number]): void {
  p.line(x, y, tip[0] - 1, tip[1] + 1, '#1b1833', 3); p.line(x, y, tip[0], tip[1], moon ? '#86ffd8' : '#ffb547'); p.r(tip[0], tip[1] - 1, 2, 2, moon ? '#fff2cb' : '#8c3039');
  grip(p, a.id, x, y, moon);
}
function palette(p: Pen, x: number, y: number, moon: boolean): void {
  p.oval(x, y, 6, 4, '#1b1833'); p.oval(x, y, 5, 3, moon ? '#7e90b7' : '#c98d62'); p.oval(x, y - 1, 4, 2, moon ? '#aabddd' : '#e6ae78');
  for (const [i, c] of (moon ? ['#58e9fa', '#ffb547', '#86ffd8'] : ['#c43c3a', '#3d8f8a', '#ffd15a']).entries()) p.r(x - 4 + i * 3, y - 1 - (i % 2), 2, 2, c);
}
/** Well back from it, with a hand up to measure by. */
function measures(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = t % 8.8;
  put(f, k, [
    [0, 0, 0, 0, 0, 7, -7, -8, -7], [0.4, 0, 0, 1, 0, 14, -20, -8, -7], [1.5, 0, 0, 1, 0, 14, -20, -8, -7], [1.7, 0, 0, 1, 0, 14, -17, -8, -7], [2.6, 0, 0, 0, 0, 14, -17, -8, -7], [2.8, 1, 0, 0, 0, 16, -19, -8, -7], [3.6, 1, 0, 0, 0, 16, -19, -8, -7],
    [4, 0, 0, 0, 0, 6, -12, -8, -7], [4.3, 0, 0, -1, 0, 6, -12, -8, -7], [5.4, 0, 0, -1, 0, 6, -12, -8, -7], [5.7, 0, 0, 1, 0, 6, -12, -8, -7], [6.8, 0, 0, 1, 0, 6, -12, -8, -7],
    [7, 0, 1, 1, 1, 6, -12, -8, -7], [7.2, 0, 0, 1, 0, 6, -12, -8, -7], [7.4, 0, 1, 1, 1, 6, -12, -8, -7], [7.6, 0, 0, 0, 0, 7, -8, -8, -7], [8.8, 0, 0, 0, 0, 7, -7, -8, -7],
  ]);
  f.view = 'away'; f.round = true; f.blink = during(k, 0.5, 3.5) || during(k, 6.1, 6.2); f.smile = k > 6.9;
  const [x, y] = eased(a, f);
  return { over: [], layers: { last: (p) => { if (during(k, 0.35, 3.7)) p.r(x - 1, y - 5, 3, 4, '#1b1833'); grip(p, a.id, x, y, moon); if (during(k, 0.35, 3.7)) p.r(x, y - 4, 1, 3, moon ? '#fff2cc' : '#ffb984'); } } };
}
/** Along what is drawn on the big chart, with a long pointer and their back to us. */
function traces(a: Part, f: Frame, layout: Layout, t: number): Hands {
  const { moon } = layout, [ex, ey] = from(layout, a, 11, 0, 0), k = t % 10.2;
  const [u, v] = path(k, [[0, 14, -16], [0.5, 14, -16], [1.2, 20, -19], [1.6, 20, -19], [2, 24, -18], [2.7, 28, -22], [3.2, 28, -22], [3.35, 28, -20], [3.5, 28, -22], [3.65, 28, -20], [3.8, 28, -22], [6.3, 28, -22], [6.8, 24, -18], [7.2, 20, -19], [7.7, 14, -16], [8, 20, -19], [8.4, 28, -22], [9.2, 28, -22], [10.2, 14, -16]]);
  const tip: [number, number] = [ex + u, ey + v];
  put(f, k, [[0, 0, 0, 0, 0, 8, -12, -7, -7], [2.7, 1, 0, 0, 0, 8, -12, -7, -7], [3.9, 1, 0, 0, 0, 8, -12, -7, -7], [4.2, 0, 0, 0, 0, 8, -12, -7, -7], [4.4, 0, 0, -1, 0, 8, -12, -6, -13], [6, 0, 0, -1, 0, 8, -12, -6, -13], [6.3, 0, 0, 0, 0, 8, -12, -7, -7], [10.2, 0, 0, 0, 0, 8, -12, -7, -7]]);
  f.wrist = [Math.round(tip[0] * 0.35 + 5), Math.round(tip[1] * 0.45 - 3)];
  f.view = 'away'; f.round = true; f.blink = during(k, 4.3, 4.42) || during(k, 6.9, 7); f.smile = during(k, 8.4, 9.4); f.foot = during(k, 4.2, 4.4) ? 1 : 0;
  const [x, y] = eased(a, f);
  return { over: [], layers: { last: (p) => { p.line(x - 2, y + 1, tip[0] - 1, tip[1], '#1b1833', 3); p.line(x - 2, y + 1, tip[0], tip[1], moon ? '#86ffd8' : '#ffb54c'); p.r(tip[0] - 1, tip[1] - 1, 3, 3, moon ? '#29edee' : '#a53434'); p.r(tip[0], tip[1], 1, 1, '#fff2cb'); grip(p, a.id, x, y, moon); } } };
}
/** Up against the notices on the wall behind, with the glass over them. */
function scans(a: Part, f: Frame, { moon, phone }: Layout, t: number): Hands {
  const k = t % 9;
  put(f, k, [[0, 0, 0, 0, 0, 9, -16, -6, -7], [1.1, 0, 0, 0, 0, 13, -16, -6, -7], [1.5, 0, 0, 0, 0, 13, -16, -6, -7], [1.7, 0, 0, 0, 0, 9, -13, -6, -7], [2.8, 0, 0, 0, 0, 13, -13, -6, -7], [3.4, 1, 0, 1, 0, 15, -14, -6, -7], [4.8, 1, 0, 1, 0, 15, -14, -6, -7], [5.1, 0, 0, 0, 0, 8, -8, -6, -7], [5.4, 0, 0, -1, 0, 8, -8, -6, -13], [6.9, 0, 0, -1, 0, 8, -8, -6, -13], [7.1, 0, 1, 0, 1, 8, -8, -6, -13], [7.3, 0, 0, 0, 0, 8, -8, -6, -7], [7.8, 0, 0, 0, 0, 9, -16, -6, -7], [9, 0, 0, 0, 0, 9, -16, -6, -7]]);
  // They hang lower on a phone's harbour.
  if (phone && !moon && !during(k, 5, 7.5)) f.wrist = [f.wrist[0], f.wrist[1] + 5];
  f.flip = moon || !phone; f.view = 'away'; f.round = true; f.blink = during(k, 5.3, 5.4); f.smile = k > 7 && k < 8.4;
  const [x, y] = eased(a, f);
  // The wall is beyond them, and so from here the glass is a whole round one.
  return { over: [], layers: { last: (p) => { p.line(x, y, x + 2, y - 4, '#1b1833', 3); p.line(x, y, x + 2, y - 4, moon ? '#7e90b7' : '#c98d62'); p.oval(x + 3, y - 8, 5, 5, '#1b1833'); p.oval(x + 3, y - 8, 4, 4, moon ? '#e6edf8' : '#ffb347'); p.oval(x + 3, y - 8, 3, 3, '#5fc6d6'); p.r(x + 1, y - 10, 2, 2, '#ffffff'); p.r(x + 3, y - 7, 3, 1, '#2f7f95'); grip(p, a.id, x, y, moon); } } };
}


/** Something in a flask, going round, and up against the light. */
function tries(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = t % 11, [sx, sy] = [[0, 0], [2, -1], [3, 0], [1, 1]][Math.floor(k * 5) % 4], swirls = k < 1.7 || during(k, 7.2, 8.8);
  put(f, k, [
    [0, 0, 1, 1, 1, 9, -7, 5, -5], [1.7, 0, 1, 1, 1, 9, -7, 5, -5], [2.1, 0, 0, 0, -1, 11, -17, 4, -6], [4.3, 0, 0, 1, -1, 11, -18, 4, -6], [4.7, 0, 1, 0, 1, 11, -9, 6, -6],
    // Right down to it.
    [5.1, 3, 3, 1, 1, 13, -7, 8, -5], [6.2, 3, 3, 1, 1, 13, -7, 8, -5], [6.5, 0, 0, 0, 0, 10, -8, 5, -5], [6.8, 0, -1, 0, -1, 10, -8, 5, -5], [7.2, 0, 1, 1, 1, 9, -7, 5, -5], [8.8, 0, 1, 1, 1, 9, -7, 5, -5],
    [9.2, 0, 0, 0, -1, 10, -14, 4, -6], [10.4, 0, 0, 0, -1, 10, -14, 4, -6], [11, 0, 1, 1, 1, 9, -7, 5, -5],
  ]);
  const up = during(k, 1.9, 4.5) || during(k, 9, 10.7);
  if (swirls) { f.wrist = [9 + sx, -7 + sy]; f.free = [5 + sx, -5 + sy]; }
  f.view = during(k, 4.9, 6.3) ? 'side' : 'near'; f.down = !up && !during(k, 6.4, 7); f.gaze = up ? -1 : 0; f.blink = during(k, 3, 3.1) || during(k, 6.45, 6.58) || during(k, 8.85, 8.95); f.smile = during(k, 6.5, 8.9);
  const [x, y] = eased(a, f);
  return { over: [], layers: { last: (p) => { flask(p, x + 1, y + 1, moon, moon ? '#5dffd2' : '#59e0b0', swirls ? (sx > 1 ? 1 : -1) : 0, up ? 0.7 : 0.25); grip(p, a.id, x, y, moon); if (!up) grip(p, a.id, ...f.free, moon); } } };
}

/** The ledger on the desk, from its near end: where a finger is on it, that many lines down. */
const lineOf = (moon: boolean, line: number, across = 0): [number, number] => [(moon ? 8 : 9) + 10 - line * 2 + across, -11 - across];
/** Over it, line by line, and then the leaf. */
function studies(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = (t + (a.beat ?? 0) % 2 * 5.4) % 12.6, line = Math.min(4, Math.floor(k / 0.85)), [x, y] = lineOf(moon, line), turn = ease(k, 4.6, 5.2);
  put(f, k, [
    [0, 3, 1, 1, 1, x, y, 9, -7], [4.2, 2, 1, 0, 1, x, y, 9, -7], [4.55, 2, 1, 0, 1, 12, -10, 9, -7], [4.9, 2, 0, 0, 0, 13, -20, 9, -7], [5.2, 3, 0, 1, 0, 14, -17, 9, -7], [5.5, 2, 1, 1, 1, 9, -9, 9, -7],
    // On an elbow for a while.
    [5.8, 2, 2, 1, 1, 7, -11, 11, -7], [7.2, 2, 2, 0, 1, 7, -11, 11, -7], [8.7, 2, 2, 1, 1, 7, -11, 11, -7], [9, 0, 0, 0, 0, 6, -10, 9, -6], [9.3, 0, -1, 1, -1, 6, -10, 9, -6], [10.4, 0, -1, 1, -1, 6, -10, 9, -6], [10.7, 0, 1, 0, 1, 7, -9, 9, -7], [11.2, 3, 1, 1, 1, 18, -11, 9, -7], [12.6, 3, 1, 1, 1, x, y, 9, -7],
  ]);
  const thinks = during(k, 9.1, 10.6);
  f.view = during(k, 0, 8.9) || k > 11 ? 'side' : 'near'; f.down = !thinks; f.gaze = thinks ? -1 : 1; f.blink = during(k, 2.5, 2.6) || during(k, 7.2, 7.32) || during(k, 9.02, 9.14); f.smile = during(k, 9.6, 10.8); f.page = turn > 0 && turn < 1 ? turn : undefined;
  return { over: [], layers: { last: (p) => grip(p, a.id, ...f.wrist, moon) } };
}
/** The same with a pencil, putting each line right. */
function ticks(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = t % 8.4, done = Math.min(5, k / 1.1), line = Math.min(4, Math.floor(done)), u = done - line, tip = lineOf(moon, line, during(u, 0.55, 0.8) ? 2 : 0);
  put(f, k, [[0, 3, 1, 1, 1, 0, 0, 9, -7], [5.4, 2, 1, 0, 1, 0, 0, 9, -7], [5.8, 0, 0, 0, 0, 8, -12, 9, -6], [6.2, 0, 0, 1, -1, 8, -13, 9, -6], [7.2, 0, 0, 1, -1, 8, -13, 9, -6], [7.4, 0, 2, 0, 1, 8, -12, 9, -6], [7.7, 0, 0, 0, 0, 8, -12, 9, -6], [8.4, 3, 1, 1, 1, 12, -14, 9, -7]]);
  const busy = k < 5.5;
  if (busy) { f.wrist = [tip[0] - 3, tip[1] - 4]; f.lift = during(u, 0.6, 0.75) ? 2 : 1; }
  f.view = busy ? 'side' : 'near'; f.down = busy; f.gaze = busy ? 1 : 0; f.blink = during(k, 5.6, 5.72); f.smile = k > 7.1;
  const [x, y] = eased(a, f), marks = busy ? line + (u > 0.6 ? 1 : 0) : 5;
  return { over: [], layers: { last: (p) => { for (let i = 0; i < marks; i++) { const [m, n] = lineOf(moon, i); p.r(m, n + 1, 1, 1, moon ? '#ffb547' : '#e0323f'); p.r(m, n, 1, 1, moon ? '#ffb547' : '#e0323f'); p.r(m + 1, n - 1, 1, 1, moon ? '#ffb547' : '#e0323f'); } pencil(p, x - (busy ? 1 : 0), y - (busy ? 4 : 0), ...(busy ? tip : [x + 2, y + 3] as const), moon); grip(p, a.id, x, y, moon); } } };
}
/** At the end of the long table, over what is drawn on it. */
function drafts(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = t % 11, list = [[0, 22, -11], [0.8, 25, -9], [1.7, 21, -8], [2, 20, -11], [2.9, 23, -13], [3.9, 25, -10], [4.2, 23, -9], [4.5, 23, -10], [7.4, 20, -9], [8.2, 24, -10], [9, 21, -12], [9.8, 19, -9], [11, 22, -11]] as const, [tx, ty] = path(k, list), busy = k < 4.5 || during(k, 7.4, 10.8);
  put(f, k, [
    [0, 4, 2, 1, 1, 0, 0, 14, -8], [4.5, 4, 2, 1, 1, 0, 0, 14, -8], [4.8, 1, 0, 0, 0, 11, -11, 10, -7], [5.1, -1, 0, 0, 0, 6, -13, -5, -7], [5.6, -1, 0, 1, -1, 5, -13, -5, -7], [6.3, -1, 0, -1, 0, 5, -13, -5, -7], [6.7, -1, 2, 0, 1, 5, -12, -5, -7], [6.9, 0, 0, 0, 0, 7, -11, 5, -7], [7.3, 3, 2, 1, 1, 14, -13, 14, -8], [11, 4, 2, 1, 1, 14, -13, 14, -8],
  ]);
  if (busy) write(f, [tx, ty]);
  f.view = busy ? 'side' : 'near'; f.down = true; f.gaze = 1; f.blink = during(k, 4.9, 5.02) || during(k, 2.4, 2.5); f.smile = during(k, 6.2, 7.3);
  const [x, y] = eased(a, f);
  return { over: [], layers: { last: (p) => { if (busy) { grip(p, a.id, ...f.free, moon); writing(p, a.id, [x, y], moon); return; } pencil(p, x, y, x + 2, y - 6, moon); grip(p, a.id, x, y, moon); } } };
}
/** Two reports next to each other on the table, from one to the other and back. */
function weighs(a: Part, f: Frame, moon: boolean, t: number): Hands {
  const k = Number.isFinite(a.since) ? Math.max(0, a.since - 1.4) % 10 : t % 10, laid = Math.min(1.4, a.since), lays = laid < 1.4;
  const [tx, ty] = path(k, [[0, 23, -12], [0.6, 23, -9], [0.8, 20, -13], [1.4, 20, -9], [1.6, 18, -13], [2.1, 18, -10], [2.7, 36, -13], [3.3, 36, -9], [3.5, 33, -13], [4.1, 33, -9], [4.6, 20, -11], [4.8, 20, -9], [5, 20, -11], [5.4, 33, -11], [5.6, 33, -9], [5.8, 33, -11], [8.6, 33, -12], [8.8, 33, -8], [9.1, 35, -13], [9.4, 35, -13], [10, 23, -12]]), busy = k < 6 || k > 8.5;
  put(f, k, [
    [0, 3, 2, 0, 1, 14, -14, 13, -8], [2.2, 3, 2, 0, 1, 14, -14, 13, -8], [2.7, 4, 1, 2, 1, 14, -14, 13, -8], [4.2, 4, 1, 2, 1, 14, -14, 13, -8], [4.6, 3, 1, 0, 1, 14, -14, 13, -8], [5.4, 4, 1, 2, 1, 14, -14, 13, -8], [6, 4, 1, 1, 1, 14, -14, 13, -8],
    [6.3, 0, 0, 0, 0, 6, -12, -4, -7], [6.8, 0, 0, 1, -1, 6, -12, -4, -7], [7.7, 0, 0, 1, -1, 6, -12, -4, -7], [8, 0, 2, 0, 1, 6, -12, -4, -7], [8.2, 0, 0, 0, 0, 7, -11, 5, -7], [8.6, 4, 1, 2, 1, 14, -14, 13, -8], [10, 3, 2, 0, 1, 14, -14, 13, -8],
  ]);
  if (lays) put(f, laid, [[0, 0, 1, 0, 1, 8, -8, 6, -7], [0.35, 3, 2, 0, 1, 17, -10, 13, -8], [0.6, 1, 0, 0, 1, 9, -9, 8, -7], [1, 5, 2, 2, 1, 24, -11, 13, -8], [1.4, 3, 1, 0, 1, 14, -14, 13, -8]]);
  else if (busy) f.wrist = [Math.round(tx * 0.6 + 3), Math.round(ty * 0.5 - 6)];
  const thinks = !lays && during(k, 6.4, 7.9);
  f.view = lays || busy ? 'side' : 'near'; f.down = !thinks; f.gaze = thinks ? -1 : 1; f.blink = during(k, 6.2, 6.32) || during(k, 2.4, 2.5); f.smile = !lays && k > 7.9;
  const [x, y] = eased(a, f), down = (from: number): number => (lays ? ease(laid, from, from + 0.3) : 1), second = down(0.7);
  return { over: [], layers: { mid: (p) => {
    const one = held.sheetFlat(p, Math.round(8 + 7 * down(0.05)), -12, moon, false, 0, 12, 9); one.mark(4, 2, moon ? '#ffb547' : '#e0323f', 2);
    if (second > 0) { const two = held.sheetFlat(p, Math.round(12 + 17 * second), -12, moon, false, 0, 12, 9); if (k > 8.8) { two.mark(6, 2, moon ? '#86ffd8' : '#e0323f'); two.mark(7, 3, moon ? '#86ffd8' : '#e0323f', 2); two.mark(8, 5, moon ? '#86ffd8' : '#e0323f', 2); } }
  }, last: (p) => { if (!lays) pencil(p, x - 2, y - 2, ...(busy ? [tx, ty] as const : [x + 2, y - 6] as const), moon); grip(p, a.id, x, y, moon); } } };
}

/** What stays with somebody when they stop. */
type Kept = 'board' | 'book';
const keptBy = (tool: Tool | undefined): Kept | undefined => (tool === 'pad' ? 'board' : tool === 'book' ? 'book' : undefined);
/** Where they would hold it. */
const upheld = (p: Pen, moon: boolean, kept: Kept, y = 0, rise = 3): void => { if (kept === 'board') held.clipboard(p, 4, -7 + y, moon, rise, 3); else held.openBook(p, 5, -5 + y, moon, rise - 1, 0); };
/** From the crook of the arm to down at the side, `down` of the way, in the hand that is further off. */
function lowered(a: Part, f: Frame, moon: boolean, kept: Kept, down: number): Layers {
  f.free = [Math.round(9 - 15 * down), Math.round(-3 - 4 * down + 3 * Math.sin(down * Math.PI))];
  eased(a, f);
  const [x, y] = f.free;
  if (down < 0.25) return { mid: (p) => upheld(p, moon, kept, Math.round(down * 8), 3 - Math.round(down * 8)) };
  return down < 0.7 ? { mid: (p) => held.atSide(p, x, y, moon, kept) } : { under: (p) => held.atSide(p, x, y, moon, kept) };
}
const down = (k: number, from: number, to: number, take = 0.4): number => ease(k, from, from + take) * (1 - ease(k, to - take, to));

/** For how long something is on its way out of the satchel or into it, in seconds. */
const TAKES = 0.5;
/** From the satchel to where it is worked with. */
function takesUp(a: Part, f: Frame, moon: boolean, k: number, tool: Tool): Hands {
  const kept = keptBy(tool);
  put(f, k, kept ? [[0, -1, 2, 0, 1, 5, -8, -6, -6], [0.3, 0, 0, 0, 1, 6, -8, 2, -6], [TAKES, 1, 1, 1, 1, 8, -9, 9, -3]] : [[0, -1, 2, -1, 1, -1, -6, 5, -6], [0.22, -1, 2, -1, 1, -1, -6, 5, -6], [TAKES, 0, 1, 1, 1, 9, -8, tool === 'lens' ? 14 : 5, tool === 'lens' ? -7 : -5]]);
  f.view = 'near'; f.down = true;
  if (kept) return { over: [], layers: lowered(a, f, moon, kept, 1 - ease(k, 0, 0.45)) };
  const [x, y] = eased(a, f);
  return { over: [], layers: { last: (p) => { if (k < 0.16) return; if (tool === 'flask') flask(p, x + 1, y + 1, moon, moon ? '#5dffd2' : '#59e0b0', 1, 0.2); else held.readingGlass(p, x + 1, y - 1, moon, 1); grip(p, a.id, x, y, moon); } } };
}
/** And away again, for something else to take both hands. Nothing once it is in. */
export function stows(a: Part, f: Frame, moon: boolean, k: number, tool: Tool | undefined): Layers | undefined {
  const kept = keptBy(tool);
  if (k >= TAKES) return undefined;
  if (kept) {
    if (k < 0.36) return lowered(a, f, moon, kept, ease(k, 0, 0.34));
    f.free = [-6 + Math.round((k - 0.36) * 34), -7]; eased(a, f);
    const [x, y] = f.free;
    return { under: (p) => held.atSide(p, x, y, moon, kept) };
  }
  if (tool !== 'flask' && tool !== 'lens') return undefined;
  const u = ease(k, 0, 0.32); f.wrist = [Math.round(9 - 10 * u), Math.round(-8 + 2 * u)];
  const [x, y] = eased(a, f);
  return { last: (p) => { if (k > 0.36) return; if (tool === 'flask') flask(p, x + 1, y + 1, moon, moon ? '#5dffd2' : '#59e0b0', 0, 0.2); else held.readingGlass(p, x + 1, y - 1, moon, 1); grip(p, a.id, x, y, moon); } };
}

/** A moment off it, with what they had in hand still in hand. */
export function rests(a: Part, f: Frame, layout: Layout, k: number, t: number, kind: Pause, tool: Tool | undefined): Hands {
  const { moon } = layout, kept = keptBy(tool), turned = tool === 'lettering' || tool === 'proof' || tool === 'pointer' || (a.place === 6 && tool === 'lens');
  const n = Math.floor(k * 9) % 2;
  if (tool === 'pole') {
    // One hand stays on it.
    put(f, k, kind === 'back' ? [[0, 2, 1, 0, 1, 9, -9, -4, -6], [0.5, -1, 0, 0, 0, 9, -11, -6, -7], [1.4, -1, 0, 1, -1, 9, -11, -6, -7], [2.4, -1, 0, -1, -1, 9, -11, -6, -7], [3, 1, 1, 0, 1, 9, -9, -4, -6], [3.4, 2, 1, 0, 1, 9, -9, -4, -6]]
      : kind === 'gaze' ? [[0, 2, 1, 0, 1, 9, -9, -4, -6], [0.5, 0, 0, 0, -1, 9, -11, 4, -20], [1.6, 0, -1, 1, -1, 9, -11, 5, -20], [2.3, 0, 0, 0, 0, 9, -11, -4, -8], [2.8, 2, 1, 0, 1, 9, -9, -4, -6]]
      : kind === 'stretch' ? [[0, 2, 1, 0, 1, 9, -9, -4, -6], [0.5, 0, 2, 0, 1, 9, -10, -6, -6], [0.9, 0, -1, 0, -1, 9, -12, -8, -23], [1.6, -1, -1, 0, -1, 9, -12, -10, -23], [2, 0, 1, 0, 1, 9, -11, -6, -8], [2.4, 2, 1, 0, 1, 9, -9, -4, -6]]
      : [[0, 2, 1, 0, 1, 9, -9, -4, -6], [0.3, 0, 1, 0, 1, 9, -10, 0, -22], [1.2, 0, 1, 0, 1, 9, -10, 0, -22], [1.6, 2, 1, 0, 1, 9, -9, -4, -6]]);
    if (kind === 'rub' && during(k, 0.3, 1.2)) f.free = [n * 2, -22];
    f.view = 'near'; f.gaze = kind === 'rub' ? 1 : -1; f.blink = kind === 'stretch' && during(k, 0.6, 1.7); f.smile = k > 1;
    return sounds(a, f);
  }
  if (turned) {
    if (kind === 'gaze') { put(f, k, [[0, 0, 0, 0, 0, 7, -8, -7, -7], [0.3, 0, 0, 0, 0, 6, -8, -7, -7], [0.7, 0, 0, 0, -1, 9, -20, -7, -7], [1.4, 0, -1, 1, -1, 9, -21, -7, -7], [2, 0, 0, 0, -1, 9, -20, -7, -7], [2.4, 0, 1, 0, 1, 6, -8, -7, -7], [2.8, 0, 0, 0, 0, 7, -8, -7, -7]]); const out = during(k, 0.3, 2.45); f.flip = out !== f.flip; f.view = !during(k, 0.15, 2.65) ? 'away' : during(k, 0.45, 2.3) ? 'near' : 'forward'; f.round = true; f.gaze = -1; }
    else if (kind === 'stretch') { put(f, k, [[0, 0, 0, 0, 0, 8, -8, -8, -7], [0.3, 0, 2, 0, 1, 7, -8, -7, -8], [0.8, -1, -1, 0, -1, 9, -23, -8, -7], [1.2, -2, -1, 0, -1, 10, -24, -8, -6], [1.5, -1, -1, 0, -1, 8, -24, -8, -7], [1.9, 0, 1, 0, 1, 9, -9, -8, -8], [2.4, 0, 0, 0, 0, 8, -8, -8, -7]]); f.view = 'away'; f.round = false; }
    else if (kind === 'rub') { put(f, k, [[0, 0, 0, 0, 0, 9, -8, -8, -7], [1.6, 0, 0, 0, 0, 9, -8, -8, -7]]); if (during(k, 0.2, 1.3)) { f.wrist = [10 + n, -4 - n * 2]; f.lift = n; } f.view = 'away'; f.round = true; f.smile = true; }
    else { put(f, k, [[0, 0, 0, 0, 0, 8, -9, -8, -7], [0.4, -2, 0, 0, 0, 6, -13, -8, -7], [1.3, -2, 0, -2, 0, 6, -13, -8, -7], [1.6, -2, 0, 1, 0, 6, -13, -8, -7], [2.3, -2, 0, 1, 0, 6, -13, -8, -7], [2.5, -1, 2, 0, 1, 6, -12, -8, -7], [2.7, 0, 0, 0, 0, 6, -12, -8, -7], [3.4, 0, 0, 0, 0, 8, -9, -8, -7]]); f.view = 'away'; f.round = true; f.smile = k > 2.3; f.foot = during(k, 0.1, 0.4) ? 2 : 0; }
    const [x, y] = eased(a, f), [u, v] = f.free, paint = tool === 'lettering', facing = f.view === 'near' || f.view === 'forward';
    f.armed = paint;
    return paint ? { over: [], layers: { [v < -13 || facing ? 'mid' : 'under']: (p: Pen) => palette(p, u - 1, v - 1, moon), last: (p) => brush(p, a, moon, [x, y], [x + 4, y - 4]) } } : { over: [], layers: {} };
  }
  if (tool === 'flask' || tool === 'lens') {
    // What they are looking into stays level in the hand that is further off, and the other does the rest.
    put(f, k, kind === 'back' ? [[0, 1, 1, 1, 1, 9, -8, 11, -6], [0.35, -1, 0, 0, 0, 6, -10, 10, -5], [0.7, -2, 0, 0, -1, 5, -13, 10, -5], [1.5, -2, 0, 1, -1, 5, -13, 10, -5], [1.9, -2, 0, -1, 0, 5, -13, 10, -5], [2.5, -1, 2, 0, 1, 5, -12, 10, -5], [2.8, 0, 0, 0, 0, 7, -10, 10, -5], [3.4, 1, 1, 1, 1, 9, -8, 11, -6]]
      : kind === 'gaze' ? [[0, 1, 1, 0, 1, 9, -8, 11, -6], [0.35, 0, 0, 0, 0, 7, -9, 10, -5], [0.7, 0, 0, 0, -1, 9, -19, 10, -5], [1.4, 0, -1, 1, -1, 9, -20, 10, -5], [2.1, 0, 0, 0, -1, 9, -19, 10, -5], [2.45, 0, 1, 0, 1, 7, -9, 10, -5], [2.8, 1, 1, 0, 1, 9, -8, 11, -6]]
      : kind === 'stretch' ? [[0, 1, 1, 0, 1, 9, -8, 11, -6], [0.35, 0, 2, 0, 1, 5, -8, 10, -4], [0.8, -1, -1, 0, -1, 3, -25, 10, -5], [1.5, -2, -1, -1, -1, 1, -25, 10, -5], [1.8, 0, 0, 0, 0, 8, -14, 10, -5], [2.1, 0, 2, 0, 1, 7, -7, 10, -4], [2.4, 1, 1, 0, 1, 9, -8, 11, -6]]
      : [[0, 1, 1, 0, 1, 9, -8, 11, -6], [0.3, 0, 1, 0, 1, 7, -10, 10, -5], [1.3, 0, 1, 0, 1, 7, -10, 10, -5], [1.6, 1, 1, 0, 1, 9, -8, 11, -6]]);
    if (kind === 'rub' && during(k, 0.3, 1.2)) f.wrist = [7 + n * 2, -10 + n];
    f.flip = kind === 'gaze' && during(k, 0.35, 2.45) ? !f.flip : f.flip; f.view = kind === 'gaze' && (during(k, 0.2, 0.5) || during(k, 2.3, 2.55)) ? 'forward' : 'near';
    f.gaze = kind === 'gaze' || (kind === 'back' && during(k, 0.6, 2.4)) ? -1 : 0; f.down = kind === 'rub' || (kind === 'back' && !during(k, 0.5, 2.6)); f.blink = (kind === 'stretch' && during(k, 0.6, 1.7)) || (kind === 'back' && during(k, 1.55, 1.68)); f.smile = kind !== 'back' || k > 2.3;
    const [x, y] = eased(a, f), [u, v] = f.free;
    return { over: [], layers: { mid: (p) => { if (tool === 'flask') { flask(p, u + 1, v, moon, moon ? '#5dffd2' : '#59e0b0', 0, 0.25); grip(p, a.id, u, v, moon); } else { grip(p, a.id, u, v, moon); held.find(p, u + 1, v - 2, moon, 0.7); } }, last: (p) => { if (tool === 'lens') { held.readingGlass(p, x + 1, y - 1, moon, kind === 'rub' ? 2 : 1); grip(p, a.id, x, y, moon); } } } };
  }
  if (kind === 'stretch') {
    put(f, k, [[0, 0, 0, 0, 0, 6, -7, kept ? 7 : -6, kept ? -4 : -7], [0.3, 0, 2, 0, 1, 5, -9, -5, -9], [0.6, 0, 0, 0, -1, 10, -18, -10, -18], [0.9, 0, -1, 0, -1, 9, -23, -9, -23], [1.2, 1, -1, 0, -1, 10, -23, -8, -24], [1.5, -1, -1, 0, -1, 8, -24, -10, -23], [1.8, 0, 0, 0, 0, 10, -12, -10, -12], [2.1, 0, 2, 0, 1, 6, -6, -6, -6], [2.4, 0, 0, 0, 0, 6, -7, kept ? 7 : -6, kept ? -4 : -7]]);
    f.view = during(k, 0.1, 2.3) ? 'forward' : 'near'; f.blink = during(k, 0.55, 1.7); f.smile = true;
    eased(a, f);
    const [x, y] = f.free;
    return kept ? { over: [], layers: { mid: (p) => { if (f.view === 'near') upheld(p, moon, kept); else held.inHand(p, x, y, moon, kept, y < -13); }, last: (p) => { if (f.view === 'forward') grip(p, a.id, x, y, moon); } } } : { over: [] };
  }
  if (kind === 'rub') {
    put(f, k, [[0, 1, 1, 0, 1, 7, -9, 2, -9], [1.3, 0, 1, 0, 1, 7, -9, 2, -9], [1.6, 1, 1, 0, 1, 8, -9, kept ? 9 : -4, kept ? -3 : -7]]);
    if (k < 1.25) { f.wrist = [7 + n, -9 - n]; f.free = [5 - n, -9 + n]; }
    f.view = 'near'; f.down = true; f.smile = true;
    return kept ? { over: [], layers: { mid: (p) => (k < 0.12 || k > 1.42 ? upheld(p, moon, kept) : held.tucked(p, moon, kept)), last: (p) => { if (during(k, 0.12, 1.25)) { grip(p, a.id, ...f.free, moon); grip(p, a.id, ...f.wrist, moon); } } } } : { over: [] };
  }
  if (kind === 'gaze') {
    put(f, k, [[0, 1, 1, 0, 1, 8, -9, -4, -7], [0.3, 0, 0, 0, 0, 6, -8, -6, -8], [0.7, 0, 0, 0, -1, 9, -20, -6, -8], [1.4, 0, -1, 1, -1, 9, -21, -6, -8], [2, 0, 0, 0, -1, 9, -20, -6, -8], [2.4, 0, 1, 0, 1, 6, -8, -6, -8], [2.8, 1, 1, 0, 1, 7, -8, -4, -7]]);
    f.flip = during(k, 0.35, 2.4) ? !f.flip : f.flip; f.view = during(k, 0.2, 0.5) || during(k, 2.25, 2.5) ? 'forward' : 'near'; f.gaze = -1;
    if (!kept) return { over: [] };
    const layers = lowered(a, f, moon, kept, down(k, 0, 2.8, 0.35));
    return { over: [], layers };
  }
  put(f, k, [[0, 1, 1, 1, 1, 9, -9, -4, -7], [0.3, -1, 0, 0, 0, 6, -8, -5, -7], [0.7, -2, 0, 0, -1, 5, -13, -2, -8], [1.5, -2, 0, 1, -1, 5, -13, -2, -8], [1.7, -2, 0, -1, 0, 5, -13, -2, -8], [2.4, -2, 1, -1, 1, 5, -13, -2, -8], [2.6, -1, 0, 0, -1, 6, -12, -2, -8], [2.8, 0, 1, 1, 1, 7, -9, -4, -7], [3.4, 1, 1, 1, 1, 8, -9, -4, -7]]);
  f.view = 'near'; f.gaze = during(k, 0.6, 2.6) ? -1 : 1; f.down = !during(k, 0.6, 2.6); f.blink = during(k, 1.55, 1.68); f.smile = k > 2.3; f.foot = during(k, 0.1, 0.4) ? 2 : 0;
  return kept ? { over: [], layers: lowered(a, f, moon, kept, down(k, 0.05, 3.2)) } : { over: [] };
}
/** With the marked pole in the nearer hand, as far up as that is. */
function sounds(a: Part, f: Frame): Hands {
  const [x, y] = eased(a, f);
  return { front: (p) => p.at(0, 0, true, () => measure(p, 0, y + 8)), over: x > 0 ? ['wrist'] : [], layers: {} };
}

/** The work itself with the pace up. Each is on the thing itself: the board, the sheet at the easel, the chart on the wall. */
export function hurries(a: Part, f: Frame, layout: Layout, k: number, t: number, kind: Burst, tool: Tool | undefined): Hands {
  const { moon } = layout, wet = moon ? '#d9feff' : '#fff2cb', dry = moon ? '#58e9fa' : '#c43c3a';
  if (kind === 'delve') {
    if (tool === 'ledger') {
      put(f, k, [[0, 3, 1, 1, 1, 17, -11, 9, -7], [0.3, 1, 0, 0, 0, 12, -14, 9, -7], [1.6, 1, 0, 0, 0, 12, -14, 9, -7], [1.8, 5, 3, 1, 1, 18, -11, 11, -7], [2.6, 5, 3, 1, 1, 13, -11, 11, -7], [2.8, 0, -1, 0, -1, 8, -12, 9, -6], [3.3, 0, 0, 0, 0, 8, -12, 9, -6], [3.5, 0, 2, 0, 1, 9, -10, 9, -7], [3.9, 3, 1, 1, 1, 17, -11, 9, -7]]);
      const riffles = during(k, 0.35, 1.6), u = k * 4.5 % 1;
      if (riffles) { f.wrist = [Math.round(12 + 2 * u), Math.round(-10 - 7 * Math.sin(u * Math.PI))]; f.turn = u > 0.5 ? 1 : 0; }
      if (during(k, 2, 2.6)) f.wrist = [18 - Math.floor((k - 2) * 5) * 2, -11 - Math.floor(k * 9) % 2];
      f.page = riffles ? u : undefined; f.view = during(k, 2.7, 3.5) ? 'near' : 'side'; f.down = !during(k, 2.75, 3.4); f.gaze = 1; f.blink = during(k, 1.62, 1.72); f.smile = k > 2;
      return { over: [], layers: { last: (p) => { if (k > 2) { const [x, y] = lineOf(moon, 3); p.r(x, y - 2, 1, 4, moon ? '#ffb547' : '#e0323f'); } grip(p, a.id, ...f.wrist, moon); } } };
    }
    // Round to us, with the leaves going over the top of the covers.
    put(f, k, [[0, 0, 1, 0, 1, 7, -3, -7, -3], [0.3, 0, 1, 0, 1, 5, -9, -7, -3], [1.5, 0, 1, 0, 1, 5, -9, -7, -3], [1.62, 0, -2, 0, -1, 7, -4, -7, -3], [1.8, 0, 2, 0, 1, 7, -3, -7, -3], [2.4, 0, 2, 0, 1, 7, -3, -7, -3], [2.6, 0, -1, 0, -1, 7, -3, -7, -3], [2.75, 0, 0, 0, -1, 7, -6, -7, -3], [2.95, 0, 0, 0, 0, 3, -13, -7, -3], [3.15, 0, 1, 0, 1, 3, -9, -7, -3], [3.4, 0, 1, 0, 1, 7, -3, -7, -3], [3.9, 0, 1, 0, 1, 7, -3, -7, -3]]);
    const riffles = during(k, 0.3, 1.5), u = k * 4.5 % 1, scans_ = during(k, 1.85, 2.45);
    if (riffles) { f.wrist = [Math.round(6 - 5 * u), Math.round(-8 - 3 * Math.sin(u * Math.PI))]; f.turn = Math.floor(k * 3) % 2 ? 1 : -1; }
    if (scans_) f.turn = Math.floor((k - 1.85) * 6) % 2 ? 1 : -1;
    f.view = 'forward'; f.down = !during(k, 1.52, 1.7) && !during(k, 2.5, 3.1); f.blink = during(k, 1.72, 1.82) || during(k, 3.12, 3.22); f.smile = k > 1.85;
    return { over: [], layers: { last: (p) => {
      const [x, y] = eased(a, f), slip = moon ? '#ffb547' : '#e0323f';
      if (k > 3.1) { p.r(2, -12, 4, 5, '#1b1833'); p.r(3, -11, 2, 4, slip); }
      held.openBookBack(p, 0, -3, moon, riffles ? u : 0);
      if (during(k, 2.8, 3.1)) { p.r(x - 1, y + 1, 4, 5, '#1b1833'); p.r(x, y + 1, 2, 4, slip); }
      grip(p, a.id, x, Math.max(y, -14), moon); grip(p, a.id, -7, -1, moon);
    } } };
  }
  if (kind === 'stroke') {
    if (tool === 'lettering') {
      const [ex, ey] = from(layout, a, 5, moon ? 21 : 19, moon ? 0 : 1), list = [[0, 4, -13], [0.5, -4, -8], [1.3, -7, -10], [1.62, 7, -19], [1.9, 7, -19], [2.05, 8, -15], [2.35, -6, -11], [2.5, -6, -11], [2.62, -5, -13], [2.92, 7, -10], [3.8, 4, -13]] as const, tip = (at: number): [number, number] => { const [u, v] = path(at, list); return [ex + u, ey + v]; };
      put(f, k, [[0, 0, 0, 0, 0, 8, -9, -9, -7], [0.4, -2, 1, 0, 0, 5, -8, -9, -7], [1.1, -2, 1, -1, 0, 5, -8, -9, -7], [1.3, 0, 3, 0, 1, 8, -8, -9, -7], [1.62, 3, -1, 1, -1, 16, -18, -9, -7], [2.05, 3, 0, 1, 0, 16, -14, -9, -7], [2.35, 0, 1, 0, 0, 8, -9, -9, -7], [2.92, 3, 2, 1, 1, 17, -8, -9, -7], [3.2, -1, 0, 0, 0, 8, -8, -9, -7], [3.5, -1, 2, 0, 1, 8, -8, -9, -7], [3.8, 0, 0, 0, 0, 8, -9, -9, -7]]);
      const on = during(k, 1.25, 3), now = tip(k);
      if (on) f.wrist = [now[0] - 4, now[1] + 3];
      f.armed = true; f.view = 'away'; f.round = !during(k, 1.35, 1.6); f.smile = k > 3; f.foot = during(k, 0.1, 0.35) || during(k, 1.35, 1.6) ? 2 : 0;
      const [x, y] = eased(a, f);
      return { over: [], layers: { under: (p) => palette(p, -10, -8, moon), last: (p) => {
        // Wet, and then as it dries.
        for (let i = 40; i > 0; i--) { const then = k - i * 0.045; if (then < 1.25 || !(during(then, 1.3, 1.64) || during(then, 2.03, 2.37) || during(then, 2.6, 2.94))) continue; const [u, v] = tip(then); p.r(u, v, 2, 2, i < 9 ? wet : moon ? '#2fb3c4' : '#4fb7a4'); }
        brush(p, a, moon, [x, y], on ? now : [x + 4, y - 4]);
      } } };
    }
    if (tool === 'draft') {
      // A long line by the rule, pulled in one go.
      const list = [[0, 22, -11], [0.8, 29, -14], [1.2, 29, -14], [1.9, 19, -11], [2.2, 19, -11], [2.5, 22, -14], [3.8, 22, -11]] as const, [tx, ty] = path(k, list), rules = during(k, 0.45, 2.5);
      put(f, k, [[0, 4, 2, 1, 1, 0, 0, 14, -8], [0.45, 4, 2, 1, 1, 0, 0, 17, -8], [1.2, 5, 2, 2, 1, 0, 0, 17, -8], [1.9, 2, 1, 0, 1, 0, 0, 17, -8], [2.2, 2, 1, 0, 1, 16, -17, 17, -8], [2.6, 1, 0, 0, 0, 9, -12, 10, -8], [2.8, 3, 2, 1, 1, 14, -11, 10, -8], [3.05, 4, 2, 1, 1, 24, -12, 10, -8], [3.4, 0, 0, 0, 0, 8, -12, 10, -8], [3.8, 4, 2, 1, 1, 20, -17, 14, -8]]);
      if (k < 2.2) write(f, [tx, ty]);
      f.view = 'side'; f.down = true; f.gaze = 1; f.smile = k > 2.4; f.blink = during(k, 0.95, 1.05);
      const [x, y] = eased(a, f);
      return { over: [], layers: { last: (p) => {
        if (rules) { p.line(16, -9, 34, -13, '#1b1833', 4); p.line(16, -10, 34, -14, moon ? '#e6edf8' : '#ffd98a', 2); }
        if (k > 1.2) for (let i = 0; i < 10; i++) { const u = 29 - i; if (u >= tx || k > 1.9) p.r(u, Math.round(-14 + i * 3 / 10), 1, 1, dry); }
        grip(p, a.id, ...f.free, moon); if (k < 2.2) { writing(p, a.id, [x, y], moon); return; } pencil(p, x, y, x + 2, y - 6, moon); grip(p, a.id, x, y, moon);
      } } };
    }
    // On the board, quick and large, and a blow across it to finish.
    const list = [[0, 9, 6], [0.4, 9, 6], [0.62, 9, 3], [0.84, 7, 1], [1.04, 6, 3], [1.24, 6, 5], [1.44, 4, 6], [1.62, 3, 4], [1.8, 3, 2], [3.8, 9, 6]] as const, busy = during(k, 0.4, 1.8), [i, j] = path(k, list);
    put(f, k, [[0, 1, 1, 1, 1, 9, -11, 10, -3], [0.4, 2, 2, 1, 1, 9, -11, 10, -3], [1.8, 2, 2, 1, 1, 9, -11, 10, -3], [2, 0, -1, 0, -1, 7, -9, 10, -3], [2.2, 0, 0, 0, 0, 7, -8, 10, -3], [2.5, -2, 0, -1, -1, 9, -6, 12, -5], [2.95, -2, 0, -1, -1, 9, -6, 12, -5], [3.1, -2, 1, 0, 1, 9, -6, 12, -5], [3.3, -2, 0, 0, 0, 9, -6, 12, -5], [3.8, 1, 1, 1, 1, 9, -11, 10, -3]]);
    // Up from it, and then out at arm's length, for how it looks.
    const out = ease(k, 2.2, 2.5) * (1 - ease(k, 3.4, 3.7)), x0 = 4 + Math.round(2 * out), y0 = -7 - Math.round(2 * out), rise = 3 + Math.round(2 * out), tip = held.onBoard(x0, y0, rise, i, j);
    if (busy) { write(f, tip); f.lift = 1 + (Math.floor(k * 6) % 2); f.lean = i > 6 ? 2 : 1; }
    f.view = 'near'; f.down = true; f.blink = during(k, 1.88, 2) || during(k, 3.06, 3.16); f.smile = k > 2.4;
    const at_ = eased(a, f);
    return { over: [], layers: { mid: (p) => {
      const it = held.clipboard(p, x0, y0, moon, rise, 0), ink = moon ? '#8ff1ec' : '#a5553e';
      let was: readonly [number, number] | undefined;
      for (let at = 0.4; at <= Math.min(k, 1.8); at += 0.03) { const [u, v] = path(at, list); if (!was || was[0] !== u || was[1] !== v) it.mark(u, v, k - at < 0.25 ? wet : ink); was = [u, v]; }
    }, last: (p) => {
      if (busy) { writing(p, a.id, at_, moon); return; }
      if (out > 0.5) grip(p, a.id, ...f.free, moon);
      kept(p, ...at_, moon); grip(p, a.id, ...at_, moon);
    } } };
  }
  if (kind === 'test') {
    if (tool === 'pole') {
      // Up hand over hand, for how far up it is wet.
      put(f, k, [[0, 2, 1, 0, 1, 9, -9, -4, -6], [0.3, 1, 2, 0, 1, 9, -6, 9, -11], [0.6, 0, 0, 0, 0, 9, -12, 9, -6], [0.75, 1, 2, 0, 1, 9, -12, 9, -7], [1.05, 0, 0, 0, 0, 9, -17, 9, -11], [1.4, 3, 3, 1, 1, 9, -17, 8, -8], [2.2, 3, 3, 1, 1, 9, -17, 8, -8], [2.4, 0, -1, 0, -1, 9, -17, 8, -9], [2.7, 0, 0, 0, 0, 9, -16, 8, -9], [3.3, 2, 1, 0, 1, 9, -9, -4, -6], [3.8, 2, 1, 0, 1, 9, -9, -4, -6]]);
      f.view = 'side'; f.down = k < 2.35; f.gaze = 1; f.smile = k > 2.3; f.blink = during(k, 1.9, 2) || during(k, 2.36, 2.46);
      return sounds(a, f);
    }
    if (tool === 'ledger') { const out = ticks(a, f, moon, k < 2.6 ? k * 2.1 : 5.6 + (k - 2.6) * 1.6); return out; }
    if (tool === 'proof' || tool === 'lettering') {
      // A frame of both hands, to see it through.
      put(f, k, [[0, 0, 0, 0, 0, 7, -7, -8, -7], [0.4, 0, 1, 0, 1, 8, -10, -3, -10], [0.8, 0, 0, 1, 0, 17, -20, 9, -20], [1.4, 0, 0, 1, 0, 17, -20, 9, -20], [1.7, 1, 0, 1, 0, 18, -17, 10, -17], [2.2, 1, 0, 1, 0, 18, -17, 10, -17], [2.5, 0, 0, 0, 0, 8, -8, -7, -8], [2.8, 0, 2, 0, 1, 8, -8, -7, -8], [3, 0, 0, 0, 0, 12, -20, -7, -8], [3.4, 0, 0, 0, 0, 12, -20, -7, -8], [3.8, 0, 0, 0, 0, 7, -7, -8, -7]]);
      f.view = 'away'; f.round = true; f.smile = k > 2.4;
      const framed = during(k, 0.7, 2.3), [x, y] = eased(a, f), [u, v] = f.free, skin = moon ? '#fff2cc' : '#ffb984';
      return { over: [], layers: { last: (p) => {
        if (framed) { p.r(u - 1, v - 1, 5, 3, '#1b1833'); p.r(u - 1, v - 4, 3, 5, '#1b1833'); p.r(u, v, 4, 1, skin); p.r(u, v - 4, 1, 4, skin); p.r(x - 3, y - 4, 5, 3, '#1b1833'); p.r(x - 1, y - 4, 3, 5, '#1b1833'); p.r(x - 3, y - 3, 4, 1, skin); p.r(x, y - 3, 1, 4, skin); grip(p, a.id, u, v, moon); }
        if (during(k, 2.95, 3.5)) { p.r(x - 1, y - 5, 3, 4, '#1b1833'); p.r(x, y - 4, 1, 3, skin); }
        grip(p, a.id, x, y, moon);
      } } };
    }
    if (tool === 'pointer') {
      const out = traces(a, f, layout, k < 0.5 ? k : during(k, 0.5, 1.7) ? 2.7 + (k - 0.5) * 0.9 : k < 2.8 ? 3.8 + (k - 1.7) * 2 : 6.3 + (k - 2.8) * 3.9);
      f.lift = during(k, 0.6, 1.7) ? Math.floor(k * 7) % 2 : f.lift;
      return out;
    }
    put(f, k, [[0, 0, 1, 1, 1, 9, -7, 5, -5], [0.3, 0, 0, 0, 0, 10, -8, 5, -7], [1.3, 0, 0, 0, 0, 10, -8, 5, -7], [1.5, 2, 2, 1, 1, 11, -7, 6, -6], [1.95, 2, 2, 1, 1, 11, -7, 6, -6], [2.15, 0, 2, 0, 1, 9, -9, 3, -6], [2.35, 0, -2, 0, -1, 13, -20, -6, -9], [2.5, 0, 0, 0, -1, 13, -19, -6, -8], [3.1, 0, 0, 1, -1, 13, -19, -6, -8], [3.4, 0, 2, 0, 1, 10, -8, 4, -6], [3.8, 0, 1, 1, 1, 9, -7, 5, -5]]);
    // Round and round, with the shoulders in it.
    const shakes = during(k, 0.35, 1.28), m = Math.floor(k * 9) % 4, [sx, sy] = [[0, 0], [2, -1], [3, 1], [1, 2]][m];
    if (shakes) { f.wrist = [9 + sx, -8 + sy]; f.free = [4 + sx, -7 + sy]; f.lean = m > 1 ? 1 : 0; f.lift = m % 2; }
    f.view = 'near'; f.down = k < 2; f.gaze = during(k, 2.2, 3.2) ? -1 : 0; f.smile = k > 2.1; f.blink = during(k, 2, 2.12);
    const [x, y] = eased(a, f), turns = ease(k, 1.35, 1.95), fill = k < 0.3 ? (moon ? '#5dffd2' : '#59e0b0') : turns < 0.3 ? (moon ? '#8f7bff' : '#b46ad0') : turns < 0.75 ? '#ffb02e' : moon ? '#5dffd2' : '#59e0b0', lit = 0.25 + 0.75 * (during(k, 1.35, 2) ? ease(k, 1.35, 1.5) : ease(k, 2.25, 2.5) * (1 - ease(k, 3.1, 3.4)));
    return { over: [], layers: { last: (p) => {
      flask(p, x + 1, y + 1, moon, fill, shakes ? (m > 1 ? 1 : -1) : 0, lit);
      // It comes up in bubbles as it turns.
      if (during(k, 1.35, 2.2)) for (let i = 0; i < 6; i++) { const u = (k * 1.9 + i * 0.21) % 1; p.r(x - 1 + (i * 5) % 8, y - 13 - Math.round(u * 11), u < 0.6 ? 2 : 1, u < 0.6 ? 2 : 1, i % 2 ? '#fff6d8' : fill); }
      grip(p, a.id, x, y, moon); if (k < 2.2) grip(p, a.id, ...f.free, moon);
    } } };
  }
  // Something seen: a start, a look at it again, and round to us to write it down.
  const wall = a.place === 6 && tool === 'lens', glass = tool === 'lens' && !wall;
  put(f, k, [[0, 1, 1, 1, 1, 9, -8, glass ? 14 : -4, -7], [0.16, 0, 2, 0, 1, 8, -8, glass ? 13 : -5, -7], [0.32, 0, -4, 0, -1, 8, -12, glass ? 12 : -8, -12], [0.48, 0, 1, 0, 0, 9, -14, glass ? 12 : -6, -9], [0.6, 1, 0, 1, -1, 12, -18, glass ? 13 : -6, -10], [1, 2, 0, 1, -1, 14, -19, glass ? 13 : -6, -11], [1.7, 2, 0, 1, -1, 14, -19, glass ? 13 : -6, -11], [1.95, 0, 1, 0, 1, 7, -8, -4, -5], [2.1, 0, 1, 0, 1, 5, -10, -6, -4], [3.15, 0, 1, 0, 1, 5, -10, -6, -4], [3.35, 0, 0, 0, -1, 6, -8, -6, -4], [3.55, 0, 1, 0, 1, 7, -8, -4, -6], [3.9, 1, 1, 1, 1, 9, -8, glass ? 14 : -4, -7]]);
  const notes = during(k, 1.95, 3.6), writes_ = during(k, 2.15, 3.1), w = Math.floor(k * 8) % 4;
  // What is in the other hand comes up to the eyes with the glass, instead of the glass going up without it.
  if (glass && during(k, 0.4, 1.9)) { const u = ease(k, 0.4, 0.75) * (1 - ease(k, 1.65, 1.88)), n = during(k, 1.1, 1.4) ? 1 : 0; f.wrist = [9 + Math.round(2 * u) - n, -8 - Math.round(3 * u)]; f.free = [13 + Math.round(3 * u), -7 - Math.round(3 * u)]; f.tilt = 0; }
  if (writes_ && w !== 3) f.wrist = [4 + w % 2, -9 - (w === 2 ? 1 : 0)];
  if (wall && !notes) f.flip = moon || !layout.phone;
  f.view = notes ? 'forward' : wall ? 'away' : 'near'; f.round = true; f.down = notes && k < 3.25; f.gaze = during(k, 0.2, 1.9) && !glass ? -1 : 0; f.smile = k > 0.2; f.blink = during(k, 1.88, 2) || during(k, 3.2, 3.3);
  const [x, y] = eased(a, f), [u, v] = f.free;
  return { over: [], layers: { mid: (p) => { if (glass && !notes) { grip(p, a.id, u, v, moon); held.find(p, u + 1, v - 2, moon, 0.7); held.readingGlass(p, x + 1, y - 1, moon, 1); } }, last: (p) => {
    if (!notes) { grip(p, a.id, x, y, moon); return; }
    p.line(x + 1, y - 1, x + 4, y - 6, '#1b1833', 3); p.line(x + 1, y - 1, x + 4, y - 6, moon ? '#86ffd8' : '#ffb547'); grip(p, a.id, x, y, moon);
    held.notesBack(p, -1, -4, moon); grip(p, a.id, -6, -3, moon);
  } } };
}

/** The work of somebody at their place, or nothing for what needs no more than its own drawing. */
export function atWork(a: Part, f: Frame, layout: Layout, t: number): Hands | undefined {
  const { moon } = layout;
  if (a.stowing !== undefined) {
    // Going to another place. What stands where it is stays there.
    const layers = stows(a, f, moon, a.stowing * PACKS, a.tool);
    return layers && { over: [], layers };
  }
  if (a.bearing !== 'working' || a.act || a.place < 0) return undefined;
  const tool = toolFor(a);
  if (!a.tool || a.tool !== tool) return undefined;
  if (a.takes) {
    const held_ = tool === 'pad' || tool === 'book' || tool === 'flask' || (tool === 'lens' && a.place !== 6);
    if (held_ && t < TAKES) return takesUp(a, f, moon, t, tool);
    // On from where that leaves it, to one side of them.
    if (held_) { t -= TAKES; a = { ...a, beat: 0 }; }
  }
  if (a.place === 6 && tool === 'lens') return scans(a, f, layout, t);
  switch (tool) {
    case 'pad': return writes(a, f, moon, t);
    case 'book': return reads(a, f, moon, t);
    case 'lens': return examines(a, f, moon, t);
    case 'flask': return tries(a, f, moon, t);
    case 'ledger': return a.activity === 'check' ? ticks(a, f, moon, t) : studies(a, f, moon, t);
    case 'lettering': return paints(a, f, layout, t);
    case 'proof': return measures(a, f, moon, t);
    case 'pointer': return traces(a, f, layout, t);
    case 'draft': return drafts(a, f, moon, t);
    case 'folio': return weighs(a, f, moon, t);
    // Over what lies in front of them, with their eyes on it.
    case 'dividers': case 'pole': f.down = f.gaze > 0; return undefined;
    default: return undefined;
  }
}
