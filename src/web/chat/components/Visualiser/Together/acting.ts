/**
 * How everything in deeds.ts is acted. Each has a beat before it, something
 * that happens, and a beat after, and two people together never move at once:
 * one does something, and the other answers it about half a second later.
 *
 * Distances are from between the feet, with where they face to the right.
 */
import { type Frame, path } from '../Crew/acting';
import { type Layout, type Part, toolFor } from '../Crew/actors';
import { grip, type Layers } from '../Crew/crew';
import type { Pen } from '../Quayside/paint';
import { hurries, rests, stows, write, writing } from './atwork';
import { eased } from './easing';
import * as held from './held';
import { LANDS_AT, LASTS } from './lasts';
import type { Thing } from './deeds';
import { beacon, carving } from '../Camp/carving';
import { habit } from '../Camp/habits';
import { handwork } from '../Deskwork/acting';
import { consult } from '../Belongings/routines';
import * as props from './props';

type Paint = (p: Pen) => void;
/** What is in somebody's hands, and whether they are in front of it or behind it. */
export interface Hands { behind?: Paint; front?: Paint; /** Hands that go over what is drawn in front. */ over: ('wrist' | 'free')[]; /** What is drawn in among them, in the same light. */ layers?: Layers }

type Key = readonly [at: number, lean: number, lift: number, turn: number, tilt: number, wx: number, wy: number, fx: number, fy: number];
const during = (k: number, from: number, to: number): boolean => k >= from && k < to;
const ease = (k: number, from: number, to: number): number => { const u = Math.min(1, Math.max(0, (k - from) / (to - from))); return u * u * (3 - 2 * u); };

/** Things that take both hands. */
const BOTH: Partial<Record<Thing, { side: readonly [number, number]; front: readonly [number, number]; half: number }>> = {
  packet: { side: [5, -9], front: [0, -8], half: 6 }, books: { side: [8, -7], front: [0, -6], half: 5 }, crate: { side: [9, -8], front: [0, -7], half: 8 },
  sheet: { side: [4, -10], front: [0, -9], half: 7 }, blank: { side: [4, -10], front: [0, -9], half: 7 },
};
/** What lies flat on both hands, level whatever the legs do, so that nothing slides off it. */
function level(p: Pen, kind: Thing, x: number, y: number, moon: boolean, facing: boolean): void {
  if (kind === 'packet') { if (facing) held.packetLevel(p, x, y, moon); else held.packetFlat(p, x, y, moon); } else if (facing) held.sheetLevel(p, x, y, moon, kind === 'blank'); else held.sheetFlat(p, x, y, moon, kind === 'blank');
}
function carry(a: Part, f: Frame, moon: boolean, t: number, kind: Thing): Hands {
  const back = f.view === 'away', front = f.view === 'forward' || back, rise = a.step?.rise ?? 0;
  const both = BOTH[kind], put = (paint: Paint, over: Hands['over']): Hands => (back ? { behind: paint, over: [] } : { front: paint, over });
  if (both && kind !== 'books' && kind !== 'crate') {
    const [x, y] = front ? both.front : both.side, up = y + (rise > 1 ? 1 : 0), glance = Math.sin(t * 1.1 + a.id) > 0.35;
    f.wrist = front ? [both.half, up + 2] : [x + 5, up + 4]; f.free = front ? [-both.half, up + 2] : [x + 9, up + 3]; f.lean = front ? 0 : kind === 'packet' ? 1 : 0;
    // Their eyes go down to it and up to where they are going.
    f.down = glance && !back; f.tilt = glance ? 1 : 0;
    if (back) return { over: [], layers: { beyond: true, mid: (p) => level(p, kind, 5, up - 1, moon, true) } };
    return { over: [], layers: { mid: (p) => level(p, kind, x, up, moon, front), last: front ? (p) => { grip(p, a.id, ...f.wrist, moon); grip(p, a.id, ...f.free, moon); } : undefined } };
  }
  if (both) {
    const [x, y] = front ? both.front : both.side, up = y - (rise > 1 ? 1 : 0);
    f.wrist = front ? [both.half, up + 2] : [x + (kind === 'crate' ? 3 : 2), up + 2]; f.free = front ? [-both.half, up + 2] : [x - 5, up + 3];
    if (kind === 'crate') f.lean = front ? 0 : -1;
    // From behind, enough of it shows past them to tell what it is.
    return put((p) => props.thing(p, kind, x + (back ? 4 : 0), up - (back ? 1 : 0), moon, t, 0), ['wrist', 'free']);
  }
  if (kind === 'carving' || kind === 'light') {
    // In both hands, and looked at on the way.
    const [x, y] = front ? [0, -5] : [10, -6], up = y - (rise > 1 ? 1 : 0), glance = Math.sin(t * 1.3) > 0.2;
    f.wrist = front ? [6, up - 1] : [x - 4, up - 1]; f.free = front ? [-6, up - 1] : [x + 4, up - 1]; f.lean = 0; f.smile = true; f.down = glance && !back; f.tilt = glance ? 1 : 0;
    return put((p) => keep(p, a, kind, x, up, moon), front ? ['wrist', 'free'] : ['wrist']);
  }
  if (kind === 'lamp') {
    f.lean = 0;
    f.free = front ? [-4, -6] : [-6, -6];
    if (!moon) { f.wrist = [front ? 8 : 7, -10]; const [x, y] = eased(a, f); return put((p) => props.crook(p, x, y, front ? 3 : 8, -15 - rise, 0.8 * Math.sin(t * 5)), ['wrist']); }
    // Both hands behind their back, with the helper at their shoulder.
    f.wrist = front ? [4, -6] : [-3, -6];
    return { behind: (p) => props.helper(p, -17, -35, t), over: [] };
  }
  if (kind === 'kit') { f.wrist = [front ? 7 : 5, -5]; f.lean = front ? 0 : -1; const [x, y] = eased(a, f); return put((p) => props.kit(p, x, y, moon), ['wrist']); }
  if (kind === 'spyglass') { f.wrist = [front ? 6 : 7, -8]; const [x, y] = eased(a, f); return put((p) => props.spyglass(p, x, y, moon, false), ['wrist']); }
  if (kind === 'roll') { f.wrist = [front ? 8 : 9, -9 - rise]; const [x, y] = eased(a, f); return put((p) => props.roll(p, x, y, moon, -3), ['wrist']); }
  // A jar, level, whatever the legs do.
  f.wrist = [front ? 5 : 9, -10]; f.free = [front ? -2 : 5, -8];
  const [x, y] = eased(a, f);
  return put((p) => props.thing(p, kind, x, y - 1, moon, t, 0), ['wrist']);
}

function keep(p: Pen, a: Part, kind: Thing, x: number, y: number, moon: boolean): void {
  if (kind === 'light' || !a.animal) beacon(p, x, y, 1, moon); else carving(p, x, y, a.animal, moon);
}

/** Changes how they stand to what they are doing, and says what is in their hands. */
export function perform(a: Part, f: Frame, layout: Layout, t: number): Hands | undefined {
  const { doing } = a, { moon } = layout;
  if (!doing) {
    if (a.gait === 'stroll') { f.lean = 0; f.free = f.view === 'near' || f.view === 'side' ? [-6, -6] : f.free; }
    if (a.gait === 'brisk' && f.view !== 'forward' && f.view !== 'away') f.lean = 2;
    if (!a.holds) return undefined;
    return carry(a, f, moon, t, a.holds);
  }
  const { kind, age, long, on, holds } = doing, k = age * LASTS[kind] / long;
  /** Where the other's hands are met: half way, whichever of them is further back, and never so close that what is held covers them. */
  const [dx, dy] = doing.reach ?? [24, 0], mid: [number, number] = [Math.round(Math.min(17, Math.max(10, Math.abs(dx) / 2))), Math.round(dy / 2) - 10];
  f.armed = false; f.page = undefined; f.cup = undefined; f.lens = undefined; f.blink = false; f.foot = 0; f.gaze = 0;
  /** What is theirs to work with, where they are. */
  const tool = a.place > 0 ? toolFor({ place: a.place, bearing: 'working', activity: on ?? a.activity }) : undefined;
  const keys = (list: readonly Key[]): void => { const [lean, lift, turn, tilt, wx, wy, fx, fy] = path(k, list); Object.assign(f, { lean, lift, turn, tilt }); f.wrist = [wx, wy]; f.free = [fx, fy]; };
  const at = (): readonly [number, number] => eased(a, f), kept = holds === 'carving' || holds === 'light';
  // Somebody at rest stands whichever way they like, and turns to what they do now.
  if (kept || kind === 'habit') f.flip = a.face === 'left';
  switch (kind) {
    case 'web': case 'slack': case 'pr': case 'handoff': case 'reply': return handwork(a, f, layout, kind, age);

    // At their own place, between one bit of the work and the next, and the work with the pace up.
    case 'back': case 'stretch': case 'gaze': case 'rub': return rests(a, f, layout, k, t, kind, tool);
    case 'delve': case 'stroke': case 'test': case 'spot': return hurries(a, f, layout, k, t, kind, tool);
    case 'gather': case 'settle': {
      const away = kind === 'gather' && k < 0.4 ? stows(a, f, moon, k * 1.25, tool) : undefined;
      if (away) { f.view = 'near'; f.down = true; f.lift = 1; return { over: [], layers: away }; }
      const up = kind === 'gather' ? ease(k, 0.42, 0.8) : 1 - ease(k, 0.1, 0.5);
      if (up > 0.95 && holds) { const hands = carry(a, f, moon, t, holds); f.lean = 0; return hands; }
      f.view = 'near'; f.gaze = 1; f.lean = Math.round(3 - 2 * up); f.lift = Math.round(2 - 2 * up); f.wrist = [Math.round(13 - 4 * up), -8]; f.free = [Math.round(8 - 4 * up), -7];
      const [x, y] = at();
      if (holds === 'sheet' || holds === 'blank') { f.down = true; f.free = [x + 2, y + 1]; return up > 0.05 ? { over: [], layers: { mid: (p) => level(p, holds, x - 6, y - 3, moon, false) } } : { over: [] }; }
      if (kept) return up > 0.05 ? { front: (p) => keep(p, a, holds, x + 2, y + 5 - Math.round(4 * up), moon), over: ['wrist'] } : { over: [] };
      return holds && holds !== 'spyglass' && up > 0.05 ? { front: (p) => props.thing(p, holds, x - 2, y - Math.round(2 * up), moon, t, 0), over: ['wrist'] } : { over: [] };
    }

    case 'habit': return doing.uses ? consult(a, f, k, moon, doing.uses, doing.blank) : habit(a, f, k, moon);
    case 'place': {
      // Up for a look at it, down where it is to stay, and a step back to see.
      keys([[0, 0, 0, 0, 0, 6, -7, 14, -7], [.3, 0, -1, 0, -1, 9, -13, 15, -13], [.5, 0, -1, 0, -1, 9, -13, 15, -13], [.85, 3, 1, 1, 1, 12, -11, 17, -11], [1.05, 3, 1, 1, 1, 12, -11, 17, -11], [1.3, 0, 0, 0, 0, 7, -8, -5, -7], [1.6, -1, 0, 0, -1, 7, -9, -6, -8], [2.1, 0, 0, 0, 0, 6, -7, -6, -7]]);
      f.view = k < 1.2 ? 'side' : 'near'; f.down = during(k, .6, 1.15); f.smile = true; f.blink = during(k, 1.75, 1.9);
      const [x, y] = at();
      return k < LANDS_AT && holds ? { front: (p) => keep(p, a, holds, x + 4, y + 1, moon), over: ['wrist'] } : { over: [] };
    }
    case 'engage': {
      // The sheet goes in under the rollers, then up for the lever, down with it (it catches at CATCHES), and a look at it going.
      keys([[0, 0, 0, 0, 1, 9, -8, 9, -7], [.34, 2, 1, 1, 0, 13, -11, 11, -9],
        [.53, 3, 1, 1, 1, 15, -11, 12, -8], [.7, 0, -1, 0, -1, 9, -14, -4, -6],
        [.94, 1, -1, 0, -1, 12, -19, -4, -7], [1.05, 1, -1, 0, -1, 12, -19, -4, -7],
        [1.31, 3, 3, 1, 1, 12, -7, -6, -6], [1.48, -2, -1, -1, -1, 7, -9, -6, -7],
        [1.7, -1, 0, 0, -1, 7, -8, -6, -7], [2.05, 0, 0, 0, 0, 6, -7, -6, -7]]);
      f.view = k < 1.4 ? 'side' : 'near'; f.smile = k > 1.4; f.down = k > .15 && k < .62;
      const [x, y] = at();
      return { front: k < .55 ? (p) => level(p, 'sheet', x - 5, y - 3, moon, false) : undefined, over: ['wrist'] };
    }
    // Off for something.
    case 'shelve': {
      keys([[0, 0, 0, 0, 0, 6, -8, -6, -8], [0.45, 0, -1, 0, -1, 7, -24, -6, -8], [0.8, 0, -1, 0, -1, 5, -26, -6, -8], [1.1, 0, 0, 0, 0, 6, -11, -6, -8], [1.4, 0, 1, 0, 1, 6, -9, -6, -9], [1.8, 0, -1, 0, -1, 4, -18, -8, -23], [2.3, 0, -1, 0, -1, 5, -17, -7, -25], [2.7, 0, 1, 0, 1, 5, -9, -6, -11], [3.4, 0, 0, 0, 0, 6, -8, -6, -8]]);
      f.view = 'away';
      const out = during(k, 0.3, 0.95), back = during(k, 2.1, 2.75), [x, y] = back ? f.free : f.wrist, left = k < 0.3 ? 2 : k < 2.75 ? 1 : 2;
      return { behind: (p) => props.books(p, 4, -7, moon, left), front: out || back ? (p) => props.books(p, x, y - 1, moon, 1) : undefined, over: out ? ['wrist'] : back ? ['free'] : [] };
    }
    case 'hang': {
      // From their side of the line: flat on the hands, up with both arms, a peg at each end, and a step back.
      const turned = k > 0.35, up = ease(k, 0.45, 0.85), off = k > 1.5, next = k > 2.5;
      keys([[0, 0, 1, 0, 1, 9, -6, 13, -7], [0.35, 0, 0, 0, 0, 16, -11, 6, -11], [0.55, 0, 1, 1, 0, 18, -13, 7, -13], [0.85, 1, -1, 1, 0, 20, -23, 9, -23], [1.05, 1, -1, 0, 0, 20, -24, 9, -23], [1.15, 1, 0, 0, 0, 20, -21, 9, -23], [1.3, 1, -1, 1, 0, 20, -23, 9, -24], [1.42, 1, 0, 1, 0, 20, -23, 9, -21], [1.5, 1, -1, 1, 0, 20, -23, 9, -23], [1.75, -1, 0, 0, 0, 7, -8, -6, -8], [2, -2, 0, -1, 0, 6, -12, -6, -8], [2.25, -2, 0, 1, 0, 6, -12, -6, -8], [2.45, -1, 2, 0, 1, 7, -9, -6, -7], [2.8, 0, 2, 0, 1, 12, -5, 13, -6], [3.2, 0, 1, 0, 1, 9, -6, 13, -7]]);
      f.view = turned && k < 2.6 ? 'away' : 'near'; f.round = true; f.down = !turned || k > 2.6; f.smile = k > 1.9; f.foot = during(k, 1.55, 1.75) ? 2 : 0;
      if (!turned) return { over: [], layers: { mid: (p) => level(p, 'sheet', 4, -10, moon, false) } };
      // It stays up on the line while they look at it, and they come away with a clean one.
      if (next) return { over: [], layers: { mid: (p) => { if (k > 2.7) level(p, 'blank', 4, -10, moon, false); } } };
      const y = Math.round(-14 - 11 * up);
      return { over: [], front: off ? undefined : (p) => props.sheet(p, 14 + Math.round(up), y, moon, false), layers: off ? {} : { beyond: false } };
    }
    case 'rummage': {
      keys([[0, 1, 0, 0, 0, 8, -9, -4, -7], [0.35, 4, 4, 1, 1, 13, -3, 9, -3], [0.7, 4, 3, 1, 1, 11, -5, 11, -2], [1, 4, 4, 0, 1, 14, -2, 9, -4], [1.3, 4, 3, 1, 1, 11, -4, 12, -2], [1.6, 2, 1, 1, 0, 9, -13, 5, -6], [2, 1, 0, 0, -1, 9, -15, 5, -7], [2.25, 3, 3, 1, 1, 12, -4, 6, -4], [2.7, 0, 1, 0, 0, 12, -6, 4, -5], [3, 0, 0, 0, 0, 12, -6, 4, -5]]);
      f.view = k < 1.4 ? 'side' : 'near'; f.gaze = 1; f.foot = during(k, 0.3, 1.4) ? 1 : 0;
      const [x, y] = at();
      if (during(k, 1.4, 2.2)) return { front: (p) => props.jar(p, x, y - 1, moon, 0.6), over: ['wrist'] };
      return k > 2.35 ? { front: (p) => props.box(p, 8, y, moon), over: ['wrist', 'free'] } : undefined;
    }
    case 'dip': {
      keys([[0, 0, 0, 0, 0, 9, -10, 5, -8], [0.45, 4, 5, 1, 1, 14, -2, -2, -4], [0.8, 4, 5, 1, 1, 15, 3, -2, -4], [1.25, 4, 5, 1, 1, 14, 3, -2, -4], [1.6, 2, 2, 1, 0, 11, -8, 4, -6], [2, 0, 0, 0, -1, 10, -19, -4, -8], [2.4, 0, 0, 1, -1, 11, -20, -4, -8], [2.7, 0, 0, 0, -1, 9, -19, -4, -8], [3.1, 0, 0, 1, -1, 11, -19, -4, -8], [3.45, 0, 1, 0, 1, 9, -11, 5, -8], [3.8, 0, 0, 0, 0, 9, -10, 5, -8]]);
      f.view = during(k, 0.3, 1.5) ? 'side' : 'near'; f.gaze = during(k, 1.9, 3.2) ? -1 : 1; f.smile = k > 3.1;
      const [x, y] = at(), full = ease(k, 0.8, 1.3), lit = ease(k, 1.8, 2.1) * (1 - ease(k, 3.1, 3.4));
      return { front: (p) => { props.jar(p, x, y - 1, moon, full, 0.25 + 0.75 * lit); if (during(k, 0.75, 1.5)) { const n = Math.floor((k - 0.75) * 10); p.r(x - 5 - n, 5, 3, 1, '#9fe6e0'); p.r(x + 4 + n, 5, 3, 1, '#9fe6e0'); } if (during(k, 1.45, 1.9)) p.r(x, y + 4 + Math.floor((k - 1.45) * 22), 1, 2, '#9fe6e0'); }, over: ['wrist'] };
    }
    case 'spy': {
      keys([[0, 0, 0, 0, 0, 7, -8, -5, -7], [0.3, 0, 1, 0, 1, 8, -9, 5, -8], [0.7, 0, 0, 0, 0, 9, -18, 14, -17], [1.2, 1, 0, 1, 0, 10, -18, 15, -17], [1.9, 2, 0, 1, 0, 11, -18, 16, -18], [2.4, 1, -1, 1, -1, 10, -19, 15, -19], [3, 0, 0, 0, 0, 9, -18, 14, -17], [3.4, 0, 1, 0, 1, 8, -9, 4, -8], [3.8, 0, 0, 0, -1, 7, -9, -4, -8], [4.4, 0, 0, 0, 0, 7, -8, -5, -7]]);
      const up = during(k, 0.6, 3.15), [x, y] = at();
      f.view = up ? 'side' : 'near'; f.blink = during(k, 0.45, 0.6); f.smile = k > 3.3; f.gaze = k > 3.6 ? 0 : 1;
      return { front: (p) => props.spyglass(p, up ? x - 1 : x, up ? y - 1 : y, moon, up, ease(k, 0.6, 0.9)), over: up ? ['wrist', 'free'] : ['wrist'] };
    }
    case 'mend': {
      const n = k * 1.6 % 1, turn = during(k, 0.8, 3.6);
      keys([[0, 0, 0, 0, 0, 6, -6, -5, -7], [0.45, 3, 5, 1, 1, 12, -7, 7, -5], [3.6, 3, 5, 1, 1, 12, -7, 7, -5], [3.9, 0, 0, 0, -1, 8, -15, -4, -7], [4.3, 0, 1, 0, 1, 6, -7, -5, -7], [4.6, 0, 0, 0, 0, 6, -6, -5, -7]]);
      if (turn) f.wrist = [12 + Math.round(2 * Math.sin(n * 6.28)), -8 + Math.round(3 * Math.cos(n * 6.28))];
      f.view = k < 3.7 ? 'side' : 'near'; f.gaze = 1; f.smile = k > 3.7; f.blink = turn && during(n, 0.42, 0.55);
      const [x, y] = at();
      return { front: (p) => { if (during(k, 0.35, 4)) props.kit(p, -9, -11, moon); if (!turn) return; p.line(x - 1, y + 1, x + 5, y - 3, '#1b1833', 3); p.line(x, y + 1, x + 5, y - 2, moon ? '#e6edf8' : '#d0b48a'); if (during(n, 0.35, 0.7)) for (let i = 0; i < 5; i++) p.r(x + 6 + Math.round(Math.cos(i * 1.3 + n * 9) * (n - 0.3) * 20), y - 3 + Math.round(Math.sin(i * 1.7 + n * 9) * (n - 0.3) * 14), 1, 1, i % 2 ? '#fffbe0' : moon ? '#8ff1ec' : '#ffb347'); }, over: ['wrist'] };
    }
    case 'tend': {
      keys([[0, 0, 0, 0, 0, 7, -8, -6, -8], [0.3, 1, 2, 1, 1, 12, -9, -6, -6], [0.55, 1, 3, 1, 1, 12, -5, -6, -5], [0.85, -1, 2, -1, 1, 7, -6, -12, -10], [1.1, -1, 3, -1, 1, 6, -5, -12, -5], [1.4, 0, 2, 0, 1, 11, -8, -10, -8], [1.65, 0, 3, 0, 1, 10, -5, -9, -5], [2, 0, 1, 0, 0, 10, -14, -6, -7], [2.4, 0, 0, 1, -1, 11, -21, -6, -8], [3, 0, 0, 1, -1, 11, -21, -6, -8], [3.3, 0, 0, 0, 0, 8, -10, -6, -8], [3.6, 0, 0, 0, 0, 7, -8, -6, -8]]);
      f.view = during(k, 2.1, 3.15) ? 'near' : 'away';
      const [x, y] = at(), lit = ease(k, 2, 2.4) * (1 - ease(k, 3, 3.3));
      if (on === 'check') return { front: k > 1.6 ? (p) => props.jar(p, x, y - 1, moon, 1, 0.3 + lit) : undefined, over: ['wrist'] };
      return { front: k > 1.8 ? (p) => props.spyglass(p, x, y, moon, false) : undefined, over: ['wrist'] };
    }

    // A look at how somebody is getting on. Whoever's work it is holds it up, and both look at it.
    case 'show': {
      const turned = k > 4.35, wall = tool === 'lettering' || tool === 'proof' || tool === 'pointer' || (a.place === 6 && tool === 'lens');
      if (wall) return points(a, f, moon, k, tool === 'lettering', doing.behind ?? false);
      // Out from their own eyes, level, and tipped to the other's; and back again to put in what was said.
      const out = ease(k, 0.45, 0.95) * (1 - ease(k, 3, 3.4)), x = 4 + Math.round(2 * out), y = -8 - Math.round(2 * out), rise = Math.round(3 - 5 * out), taps = during(k, 1.05, 1.9), adds = during(k, 3.45, 4.1);
      const tip = (i: number, j: number): [number, number] => held.onBoard(x, y, rise, i, j);
      keys([[0, 1, 1, 0, 1, 9, -10, 10, -4], [0.2, 0, 0, 0, 0, 9, -9, 10, -4], [0.36, 0, 1, 0, 1, 9, -9, 10, -4], [0.5, 0, 0, 0, 0, 9, -9, 10, -4], [0.95, 1, 0, 1, 0, 9, -11, 11, -5], [2, 1, 0, 1, 0, 9, -11, 11, -5], [2.2, 0, 0, 0, 0, 7, -7, 11, -5], [2.6, 1, 1, 1, 1, 7, -7, 11, -5], [2.95, 0, -1, 0, -1, 7, -7, 11, -5], [3.12, 0, 2, 0, 1, 7, -8, 10, -5], [3.4, 1, 1, 1, 1, 9, -11, 10, -4], [4.12, 1, 1, 1, 1, 9, -11, 10, -4], [4.3, 0, -1, 0, -1, 8, -10, 10, -4], [4.5, 0, 2, 0, 1, 8, -10, 10, -4], [4.7, 1, 1, 1, 1, 9, -10, 10, -4], [5.4, 1, 1, 1, 1, 9, -10, 10, -4]]);
      if (turned && doing.behind) f.flip = !f.flip;
      const n = Math.floor(k * 8) % 3, at_: [number, number] | undefined = taps ? tip(k < 1.45 ? 9 : 5, 3 + (during((k - 1.05) % 0.42, 0.14, 0.28) ? 2 : 0)) : adds ? tip(2, 6 - Math.round((k - 3.45) * 6) + (n === 1 ? 1 : 0)) : undefined;
      if (at_) write(f, at_);
      f.view = during(k, 0, 0.18) || during(k, 4.28, 4.45) ? 'forward' : 'near'; f.down = during(k, 0.5, 1.5) || during(k, 2.5, 2.9) || during(k, 3.3, 4.2) || turned; f.smile = k > 0.2 && !during(k, 2.3, 2.95); f.blink = during(k, 0.3, 0.42) || during(k, 1.46, 1.56) || during(k, 3.02, 3.12) || during(k, 4.2, 4.3);
      const [u, v] = eased(a, f), mark = moon ? '#ffb547' : '#e0323f', far = Math.round(3 * out);
      if (tool === 'flask' || tool === 'pole') {
        // Up between them, with the light through it for them both.
        const up = out, fx = 11 + Math.round(2 * up), fy = -7 - Math.round(7 * up); f.wrist = [fx, fy]; f.free = [5, -6]; f.down = out < 0.4; f.gaze = out > 0.5 ? -1 : 0;
        return { over: [], layers: { last: (p) => { props.flask(p, fx + 1, fy + 1, moon, moon ? '#5dffd2' : '#59e0b0', during(k, 1.2, 1.9) ? (Math.floor(k * 6) % 2 ? 1 : -1) : 0, 0.3 + 0.7 * up); grip(p, a.id, fx, fy, moon); } } };
      }
      if (tool === 'lens') {
        // On the open hand, held out, with the other over it.
        const px = 13 + far, py = -7 - Math.round(out); f.free = [px, py]; if (at_) f.wrist = [px - 2, py - 9 + (during((k - 1.05) % 0.42, 0.14, 0.28) ? 1 : 0)];
        return { over: [], layers: { mid: (p) => { grip(p, a.id, px, py, moon); held.find(p, px + 1, py - 2, moon, during(k, 1.5, 2.4) ? k * 0.8 % 1 : 0.7); }, last: (p) => { held.readingGlass(p, f.wrist[0] + 1, f.wrist[1] - 1, moon, 0); grip(p, a.id, ...f.wrist, moon); } } };
      }
      return { over: [], layers: { mid: (p) => {
        // A loose leaf, for somebody whose book stays on the desk.
        if (tool === 'ledger') { held.letter(p, x + 1, y, moon, rise, 1, 4); if (k > 3.45) p.r(x + 3, y - 4, 1, Math.min(4, 1 + Math.floor((k - 3.45) * 6)), mark); }
        // Up to their own eyes we have its cover, and it comes level for the other's.
        else if (tool === 'book') { if (out < 0.55) held.openBook(p, x + 1, y + 2, moon, Math.max(0, rise - 1), 0); else held.ledger(p, x, y, moon, 0, taps ? 2 : undefined, 12, rise); }
        else { const it = held.clipboard(p, x, y, moon, rise, 3, 0, ease(k, 0.5, 0.86) * (1 - ease(k, 3.04, 3.4))); if (k > 3.45) { it.mark(3, 6, mark, Math.min(5, 1 + Math.floor((k - 3.45) * 9))); it.mark(4, 6, mark, Math.min(5, Math.max(0, Math.floor((k - 3.7) * 12)))); } }
      }, last: (p) => { if (at_) { writing(p, a.id, [u, v], moon); return; } props.pencil(p, u, v, u + 2, v - 6, moon); grip(p, a.id, u, v, moon); } } };
    }
    case 'oversee': {
      const [mx, my] = mid, looks = during(k, 1.15, 2.95);
      // It stays in the hand on our side and goes up over what they both look at, and the other hand does the pointing.
      const up = ease(k, 0.5, 1) * (1 - ease(k, 4.4, 4.85));
      keys([[0, 0, 0, 0, 0, 7, -10, -6, -7], [0.35, 0, 2, 0, 1, 7, -9, -6, -7], [0.6, 0, -1, 0, -1, 8, -13, -6, -7], [1, 0, 0, 0, 0, 9, -17, -5, -7], [1.35, 1, 1, 1, 1, 9, -16, -4, -7], [1.8, 1, 1, 2, 1, 9, -16, -4, -7], [2.3, 1, 1, 1, 1, 9, -16, 2, -7], [2.5, 2, 1, 2, 1, 9, -16, mx + 2, my - 8], [2.62, 2, 1, 2, 1, 9, -16, mx + 3, my - 4], [2.74, 2, 1, 2, 1, 9, -16, mx + 2, my - 8], [2.88, 2, 1, 2, 1, 9, -16, mx + 3, my - 4], [2.98, 2, 1, 2, 1, 9, -16, mx + 3, my - 4], [3.2, 1, 0, 0, 0, 9, -17, 3, -7], [3.45, 0, 2, 0, 1, 9, -15, -5, -7], [3.65, 0, -1, 0, -1, 9, -18, -6, -7], [4.4, 0, 0, 0, 0, 9, -17, -6, -7], [4.7, 0, 2, 0, 1, 8, -11, -6, -7], [4.9, 0, 0, 0, 0, 7, -10, -6, -7], [5.4, 0, 0, 0, 0, 7, -10, -6, -7]]);
      // Down at it if it is held between them, and up past the other to what stands there.
      f.view = during(k, 1.3, 3.05) ? 'side' : 'near'; f.down = looks && !doing.high; f.gaze = looks && doing.high ? -1 : 0; f.smile = k > 3.1 || k < 1; f.blink = during(k, 1.95, 2.07) || during(k, 3.4, 3.55);
      if (doing.high && looks) { f.tilt = -1; if (during(k, 2.45, 2.95)) f.free = [mx + 1, my - 10 + (during(k, 2.62, 2.75) ? 2 : 0)]; }
      const falls = ease(k, 0.9, 1.4) * (1 - (moon ? ease(k, 3, 3.4) : ease(k, 4.35, 4.7))), ty = doing.high ? my - 6 : my;
      if (moon) {
        // The helper is sent ahead with a wave, and lights it for them both.
        const waves = ease(k, 0.12, 0.35) * (1 - ease(k, 0.7, 1.05)), far = ease(k, 0.2, 0.9) * (1 - ease(k, 3.2, 3.9)), x = Math.round(-17 + far * (mx + 17)), y = Math.round(-35 - far * 7);
        [f.wrist, f.free] = [during(k, 2.3, 3.2) ? f.free : [7, -8], [Math.round(-5 - 5 * waves), Math.round(-6 - 12 * waves)]];
        return { [far > 0.05 ? 'front' : 'behind']: (p: Pen) => props.helper(p, x, y, t, [0, ty + 40], falls), over: during(k, 2.4, 3) ? ['wrist'] : [] };
      }
      const [x, y] = eased(a, f), out = Math.round(8 - 7 * ease(k, 0, 0.3)), above = Math.round(-15 - 4 * up);
      return { front: (p) => props.crook(p, x, y, out, above, 0.7 * Math.sin(t * 4), 0.4 + 0.6 * falls, [mx, ty, falls]), over: during(k, 2.4, 3) ? ['free', 'wrist'] : ['wrist'] };
    }

    // A direction, from getting it out to handing it over.
    case 'ready':
      keys([[0, 0, 0, 0, 0, 7, -8, -5, -7], [0.35, 3, 2, 1, 1, 14, -10, 9, -8], [0.6, 3, 1, 1, 1, 13, -11, 8, -8], [0.85, 0, -1, 0, -1, 9, -15, -5, -7], [1.1, 0, 0, 0, 0, 9, -9, -5, -7]]);
      f.view = k < 0.7 ? 'side' : 'near'; f.gaze = k < 0.7 ? 1 : 0;
      { const [x, y] = at(); return k > 0.45 ? { front: (p) => props.roll(p, x, y, moon, -3), over: ['wrist'] } : undefined; }
    case 'direct': {
      // Out on the ground between them, and both of them down over it: the way is gone over with a finger, pointed out for real, and then it is theirs.
      const [ahead, below] = doing.reach ?? [24, 0], long = Math.min(22, Math.max(13, ahead - 5)), gx = Math.max(4, Math.round((ahead - long) / 2) + 1), gy = Math.round(below / 2) + (ahead < 18 ? 7 : 2);
      const open = ease(k, 0.55, 1) * (1 - ease(k, 3.8, 4.06)), drawn = ease(k, 1.35, 2.35), spot = (i: number, j: number): [number, number] => [gx + i + Math.round(4 * (j - 4) / 9), gy + 4 - j], roller = spot(Math.max(3, Math.round(long * open)), 4), [ex, ey] = spot(...held.wayOn(long, 1));
      keys([[0, 0, 0, 0, 0, 9, -9, -5, -7], [0.2, 0, 2, 0, 1, 9, -9, -5, -7], [0.32, 0, 0, 0, 0, 9, -10, 3, -8], [0.55, 2, 6, 1, 1, ...roller, 4, -1], [1.02, 4, 6, 1, 1, ...roller, 4, -1], [1.3, 3, 6, 0, 1, 8, -1, 4, -1], [2.35, 5, 6, 2, 1, ex, ey, 4, -1], [2.82, 5, 6, 2, 1, ex, ey, 4, -1], [2.98, 3, 3, 1, 0, 14, -10, 1, -4], [3.14, 1, 0, 0, -1, 12, -17, -4, -7], [3.24, 1, -1, 1, -1, 13, -21, -4, -7], [3.36, 1, -1, 1, -1, 12, -20, -4, -7], [3.54, 1, -1, 1, -1, 13, -21, -4, -7], [3.66, 2, 2, 1, 0, 16, -12, 1, -4], [3.8, 3, 6, 1, 1, ...roller, 4, -1], [4.06, 2, 6, 1, 1, ...roller, 4, -1], [4.16, 1, 3, 0, 0, 9, -6, 4, -4], [4.26, 0, 0, 0, 0, 9, -10, 3, -8], [4.38, 2, 0, 1, 0, ...mid, -4, -7], [4.5, 2, 0, 1, 0, ...mid, -4, -7], [4.75, 0, 2, 0, 1, 8, -8, -6, -8], [4.95, 0, 0, 0, -1, 7, -8, -6, -8], [5.2, 0, 0, 0, 0, 7, -8, -6, -8]]);
      if (during(k, 0.6, 1.02) || during(k, 3.8, 4.06)) f.wrist = [roller[0], roller[1] - 1];
      if (during(k, 1.35, 2.82)) { const [u, v] = spot(...held.wayOn(long, drawn)), tap = during(k, 2.45, 2.57) || during(k, 2.7, 2.82) ? 4 : 0; f.wrist = [u - 1, v - 1 - tap]; f.lift = tap ? 5 : 6; }
      const low = during(k, 0.45, 2.98) || during(k, 3.62, 4.12), up = during(k, 2.98, 3.62);
      f.points = during(k, 3.1, 3.58);
      f.view = low || up ? 'side' : 'near'; f.down = low; f.gaze = up ? -1 : 0; f.smile = k > 4.1 || k < 0.4; f.blink = during(k, 2.4, 2.48) || during(k, 3.6, 3.7);
      if (k >= 4.45) return { over: [], layers: {} };
      const [x, y] = at();
      if (during(k, 0.5, 4.07)) return { behind: (p) => held.chartDown(p, gx, gy, moon, long, open, drawn), front: (p) => { if (low) { grip(p, a.id, ...f.free, moon); grip(p, a.id, ...f.wrist, moon); } else if (f.points) finger(p, f.wrist, moon); }, over: [], layers: {} };
      return { over: ['wrist'], front: (p) => props.roll(p, x, y, moon, k > 4.1 ? 0 : -3), layers: {} };
    }
    case 'await':
      keys([[0, 1, 1, 0, 1, 7, -8, -4, -7], [0.3, 0, 1, 0, 0, 6, -7, -5, -7], [0.7, 0, 0, 0, -1, 6, -7, -6, -7], [1.1, 0, 1, 0, 1, 7, -8, -6, -7], [1.4, 0, 0, 0, 0, 7, -8, -5, -7]]);
      f.view = during(k, 0.42, 0.6) ? 'forward' : 'near'; f.down = k < 0.4; f.smile = k > 0.5;
      return { over: [], layers: stows(a, f, moon, k, tool) ?? {} };
    case 'briefed': {
      const [mx, my] = mid, ahead = doing.reach?.[0] ?? 24, touch = Math.min(15, Math.max(9, ahead - 13));
      keys([[0, 0, 0, 0, 0, 7, -8, -5, -7], [0.45, 0, 2, 0, 1, 7, -8, -5, -7], [0.7, 0, 0, 0, 0, 7, -8, -5, -7], [1.05, 0, 5, 0, 1, 7, -2, 3, -1], [1.7, 0, 5, 1, 1, 7, -2, 3, -1], [2.3, 0, 5, 0, 1, 7, -2, 3, -1], [2.55, 1, 5, 1, 1, touch, 1, 3, -1], [2.7, 1, 4, 1, 0, touch, -1, 3, -1], [2.85, 1, 5, 1, 1, touch, 1, 3, -1], [3.12, 0, 0, 0, -1, 6, -8, -5, -7], [3.7, 0, 0, 0, -1, 6, -8, -5, -7], [3.9, 0, 2, 0, 1, 7, -8, -4, -7], [4.12, 1, 0, 0, 0, 9, -9, -4, -7], [4.4, 2, 0, 1, 0, mx, my, -4, -7], [4.6, 0, -1, 0, -1, 9, -11, -5, -7], [4.76, 0, 2, 0, 1, 8, -9, -5, -7], [4.84, 0, 0, 0, 0, 8, -9, -5, -7], [5.08, -1, 2, 0, 1, -3, -8, -5, -7], [5.2, 0, 1, 0, 1, 3, -7, -6, -6]]);
      // Over the shoulder, to where it is pointed out.
      f.flip = during(k, 3.25, 3.75) !== f.flip; f.view = during(k, 0.95, 3) ? 'side' : during(k, 3.12, 3.3) || during(k, 3.65, 3.82) ? 'forward' : 'near';
      f.down = during(k, 0.75, 2.95); f.gaze = during(k, 3.25, 3.75) ? -1 : 0; f.smile = k > 3.8; f.blink = during(k, 1.9, 2.02) || during(k, 3.05, 3.15);
      const [x, y] = at(), low = during(k, 1, 2.95);
      // Behind them into the satchel with it, and to work.
      if (k >= 4.86) return { over: [], layers: k < 5.08 ? { under: (p) => props.roll(p, x - 1, y - Math.round(5 * ease(k, 4.86, 4.95)), moon, -2) } : {} };
      return k >= 4.42 ? { front: (p) => props.roll(p, x, y, moon, k < 4.6 ? 0 : -3), over: ['wrist'], layers: {} } : { over: low ? ['free', 'wrist'] : [], layers: {} };
    }

    // A report, from sealing it to laying it on the table.
    case 'finish': {
      // The work goes away and the report comes out. It lies on one hand, and the other comes down on the wax.
      keys([[0, 1, 1, 0, 1, 8, -9, 9, -3], [0.4, -1, 2, -1, 1, 5, -8, -4, -6], [0.52, -1, 2, -1, 1, 5, -8, 0, -4], [0.72, 1, 1, 1, 1, 7, -11, 11, -5], [0.9, 0, -1, 0, -1, 10, -20, 11, -5], [1.04, 2, 2, 1, 1, 10, -12, 11, -4], [1.24, 2, 2, 1, 1, 10, -12, 11, -4], [1.4, 0, 0, 0, 0, 9, -17, 11, -5], [1.56, 0, 0, 0, -1, 10, -6, 14, -7], [1.8, 1, 0, 0, 0, 10, -5, 14, -6]]);
      f.view = 'near'; f.down = k < 1.45; f.smile = k > 1.3; f.blink = during(k, 1.42, 1.52);
      const away = stows(a, f, moon, k, tool);
      if (away) return { over: [], layers: away };
      const [u, v] = eased(a, f), up = ease(k, 0.5, 0.72), x = Math.round(-3 + 8 * up), y = (during(k, 1.02, 1.27) ? -7 : -8) + Math.round(3 * (1 - up)), glint = during(k, 1.24, 1.56) ? (k - 1.24) / 0.32 : 0, stamps = during(k, 0.7, 1.46);
      return { over: [], layers: { [up < 0.5 ? 'under' : 'mid']: (p: Pen) => held.packetFlat(p, x, y, moon, 0, glint), last: (p) => { if (!stamps) return; p.r(u - 1, v + 1, 4, 5, '#1b1833'); p.r(u, v + 1, 2, 3, moon ? '#7e90b7' : '#c98d62'); p.r(u, v + 4, 2, 1, moon ? '#ffb547' : '#e0323f'); grip(p, a.id, u, v, moon); } } };
    }
    case 'expect':
      keys([[0, 1, 1, 0, 1, 9, -9, -4, -7], [0.3, 0, 0, 0, -1, 7, -8, -5, -7], [0.8, 0, 0, 0, 0, 7, -8, -6, -7], [1.2, 1, 0, 0, 0, 9, -9, -6, -7]]);
      f.view = k < 0.2 ? 'forward' : 'near'; f.smile = k > 0.6;
      return undefined;
    case 'hand': {
      const [mx, my] = mid;
      // It goes across level, lying on the hands, and then there is nothing to do but watch it read.
      keys([[0, 1, 0, 0, 0, 10, -5, 14, -6], [0.3, 0, 2, 0, 1, 10, -5, 14, -6], [0.5, 0, 0, 0, 0, 10, -5, 14, -6], [0.8, 3, 0, 1, 0, mx, my + 3, mx + 3, my + 2], [1, 3, 0, 1, 0, mx, my + 3, mx + 3, my + 2], [1.25, 0, 0, 0, 0, 8, -9, -4, -7], [1.6, 0, 0, 0, 0, 4, -7, -4, -7], [2, 0, 0, 0, 0, 4, -7, -4, -7], [2.2, 1, 0, 1, -1, 4, -7, -4, -7], [2.9, 1, 0, 1, -1, 4, -7, -4, -7], [3.05, 0, 0, 0, 0, 6, -8, -5, -7], [3.35, 0, 0, 0, 0, 6, -8, -5, -7], [3.5, 0, 2, 0, 1, 6, -8, -5, -7], [3.75, 0, -1, 0, -1, 10, -18, -5, -8], [4.05, 0, 0, 0, -1, 11, -18, -5, -8], [4.35, 0, 0, 0, 0, 6, -8, -6, -7], [4.8, 0, 0, 0, 0, 6, -7, -6, -7]]);
      f.view = 'near'; f.down = during(k, 0.5, 1) || during(k, 1.7, 2.1); f.smile = k > 1.1 && !during(k, 1.6, 2.7); f.blink = during(k, 2.1, 2.2) || during(k, 3.2, 3.32); f.foot = during(k, 1.75, 1.95) || during(k, 2.75, 2.95) ? 1 : 0;
      const u = ease(k, 0.5, 0.8), x = Math.round(5 + (mx - 10) * u), y = Math.round(-9 + (my + 9) * u);
      // Whichever of them is nearer to us has it drawn with them, so that the other is never in the way of it.
      return { over: [], layers: k < (dy > 0 ? 0 : 1) ? { mid: (p) => held.packetFlat(p, x, y, moon) } : {} };
    }
    case 'receive': {
      const [mx, my] = mid, turned = k > 3.75;
      keys([[0, 0, 0, 0, 0, 7, -8, -6, -7], [0.35, 0, 2, 0, 1, 8, -8, -6, -7], [0.65, 0, 0, 0, 0, 10, -8, 9, -7], [0.95, 3, 0, 1, 0, mx, my + 3, mx + 2, my + 2], [1.05, 3, 0, 1, 0, mx, my + 3, mx + 2, my + 2], [1.4, 0, 1, 0, 1, 9, -10, 11, -5], [1.55, 0, 1, 0, 1, 8, -11, 11, -5], [1.7, 0, 0, 0, 0, 11, -14, 11, -4], [1.95, 1, 1, 1, 1, 13, -5, 11, -3], [2.75, 1, 1, 0, 1, 13, -5, 11, -3], [2.9, 0, -1, 0, -1, 13, -5, 11, -4], [3.1, 0, 2, 0, 1, 13, -5, 11, -3], [3.3, 0, 0, 0, 0, 13, -5, 11, -4], [3.55, 0, 1, 0, 1, 10, -6, 11, -4], [3.8, 0, 0, 0, 0, 7, -7, 3, -7], [4.15, 4, 2, 1, 1, 19, -8, 8, -7], [4.4, 4, 2, 1, 1, 17, -9, 8, -7], [4.8, 0, 0, 0, 0, 8, -8, -4, -7]]);
      if (turned) f.flip = !f.flip;
      f.view = during(k, 3.65, 3.82) ? 'forward' : turned && k < 4.6 ? 'side' : 'near'; f.down = during(k, 0.85, 2.85) || during(k, 3.35, 3.65) || during(k, 3.85, 4.5); f.smile = k > 2.85 || k < 1; f.blink = during(k, 1.42, 1.52) || during(k, 2.84, 2.94) || during(k, 3.3, 3.4);
      // Their eyes go along each line of it.
      if (during(k, 2, 2.75)) f.turn = 1 - Math.floor((k - 2) * 5) % 2;
      const out = ease(k, 1.68, 1.95) * (1 - ease(k, 3.35, 3.6)), u = ease(k, 1.05, 1.4), over = turned ? Math.round(9 * ease(k, 3.8, 4.15)) : 0;
      if (!during(k, dy < 0 ? 0 : 1, 4.2)) return { over: [], layers: {} };
      const comes = ease(k, 0.5, 0.8), ahead = Math.max(6, Math.abs(dx) - 16), from = Math.max(dy - 9, my - 1);
      return { over: [], layers: { mid: (p) => {
        if (k < 1) held.packetFlat(p, Math.round(ahead + (mx - 5 - ahead) * comes), Math.round(from + (my - from) * comes), moon);
        else if (k < 1.6) held.packetFlat(p, Math.round(mx - 5 + (10 - mx) * u), Math.round(my + (-9 - my) * u), moon, 0, during(k, 1.42, 1.6) ? (k - 1.42) / 0.18 : 0);
        // Folded again, and with no seal on it any more.
        else if (f.view === 'forward') held.packetLevel(p, 0, -7, moon, true);
        else held.letter(p, 5 + over, -8 - (over > 4 ? 1 : 0), moon, 3, out, (k - 2) * 5.5);
      }, last: (p) => {
        // The seal comes away in two.
        if (during(k, 1.58, 1.9)) for (const side of [-1, 1]) p.r(11 + side * Math.round((k - 1.55) * 14), -12 + Math.round((k - 1.6) * (k - 1.6) * 90) - 2, 2, 2, moon ? '#ffb547' : '#e0323f');
        grip(p, a.id, ...f.wrist, moon);
      } } };
    }
    case 'leave':
      // On the table with nobody there, and a pat, so that it is seen.
      keys([[0, 0, 0, 0, 0, 6, -6, -6, -6], [0.4, 0, 1, 0, 1, 6, -6, -6, -6], [0.75, 0, 3, 0, 1, 6, -4, -6, -4], [0.95, 0, 2, 0, 1, 5, -7, -6, -7], [1.1, 0, 3, 0, 1, 4, -4, -6, -7], [1.25, 0, 2, 0, 1, 4, -7, -6, -7], [1.4, 0, 0, 0, -1, 6, -8, -6, -7], [1.8, 0, 0, 0, 0, 6, -7, -6, -7]]);
      f.view = 'forward'; f.down = k < 1.3; f.smile = k > 1.2; f.blink = during(k, 1.28, 1.4);
      return { over: [], layers: k < 0.8 ? { last: (p) => { held.packetLevel(p, 0, k < 0.45 ? -8 : -6, moon); grip(p, a.id, ...f.wrist, moon); grip(p, a.id, ...f.free, moon); } } : {} };
  }
}

/** Round to what stands behind them and back to whoever has come, with a hand going between the two. */
function points(a: Part, f: Frame, moon: boolean, k: number, paints: boolean, behind: boolean): Hands {
  const shows = during(k, 0.75, 2.35), adds = during(k, 3.35, 4.3), back = k > 4.8, n = Math.floor(k * 7) % 3;
  const list: readonly Key[] = [[0, 0, 0, 0, 0, 8, -8, -7, -7], [0.25, 0, 0, 0, 0, 7, -8, -7, -7], [0.4, 0, 2, 0, 1, 7, -8, -7, -7], [0.6, 0, 0, 0, 0, 7, -10, -7, -7], [0.95, 0, 0, 1, 0, 15, -17, -7, -7], [1.5, 1, 0, 1, 0, 17, -15, -7, -7], [2.2, 0, 0, 1, 0, 14, -13, -7, -7], [2.5, 0, 0, 0, 0, 7, -8, -7, -7], [2.95, 1, 0, 1, 0, 7, -8, -7, -7], [3.15, 0, 2, 0, 1, 7, -8, -7, -7], [3.35, 0, 0, 0, 0, 12, -13, -7, -7], [4.3, 1, 0, 0, 0, 15, -15, -7, -7], [4.55, 0, -1, 0, -1, 8, -10, -7, -7], [4.75, 0, 2, 0, 1, 8, -8, -7, -7], [5.4, 0, 0, 0, 0, 8, -8, -7, -7]];
  const [lean, lift, turn, tilt, wx, wy, fx, fy] = path(k, list); Object.assign(f, { lean, lift, turn, tilt }); f.wrist = [wx, wy]; f.free = [fx, fy];
  // Their work is on the far side of them from whoever came, or else beyond both.
  const to = shows || adds || back;
  if (to && behind) f.flip = !f.flip;
  if (shows && k > 1) f.wrist = [f.wrist[0], f.wrist[1] - (during((k - 1) % 0.5, 0.2, 0.34) ? 2 : 0)];
  if (adds) f.wrist = [f.wrist[0] - 1 + n, f.wrist[1] + (n === 1 ? 1 : 0)];
  f.armed = paints; f.view = to ? 'away' : during(k, 0.6, 0.76) || during(k, 2.35, 2.5) || during(k, 3.2, 3.36) || during(k, 4.3, 4.42) || during(k, 4.68, 4.8) ? 'forward' : 'near'; f.round = true; f.smile = k > 0.3 && !during(k, 2.45, 3); f.blink = during(k, 0.3, 0.42) || during(k, 3.02, 3.14);
  const [x, y] = eased(a, f), colour = moon ? '#86ffd8' : '#ffb547';
  return { over: [], layers: { last: (p) => { p.line(x, y, x + 3, y - 4, '#1b1833', 3); p.line(x, y, x + 3, y - 4, colour); if (paints) p.r(x + 3, y - 5, 2, 2, moon ? '#fff2cb' : '#8c3039'); grip(p, a.id, x, y, moon); } } };
}

/** The finger of a hand that points up and out. */
function finger(p: Pen, [x, y]: readonly [number, number], moon: boolean): void { p.r(x, y - 4, 4, 4, '#1b1833'); p.r(x + 1, y - 2, 1, 1, moon ? '#fff2cc' : '#ffb984'); p.r(x + 2, y - 3, 1, 1, moon ? '#fff2cc' : '#ffb984'); }

/** What they hold, round whatever draws them. */
export function withHands(p: Pen, a: Part, f: Frame, hands: Hands | undefined, moon: boolean, draw: () => void): void {
  if (hands?.behind) p.at(a.x, a.y, f.flip, () => hands.behind!(p));
  draw();
  if (hands && (hands.front || hands.over.length)) p.at(a.x, a.y, f.flip, () => {
    hands.front?.(p);
    for (const each of hands.over) grip(p, a.id, f[each][0], f[each][1], moon);
  });
}
