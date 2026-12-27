/** Handing something on to be done elsewhere, and answering what comes back. */
import type { Frame } from '../Crew/acting';
import type { Layout, Part } from '../Crew/actors';
import type { Sent } from '@/utils/work-gestures';
import { grip } from '../Crew/crew';
import { light, type Pen } from '../Quayside/paint';
import type { Hands } from '../Together/acting';
import { cargo, courier, type Cargo } from './courier';
import { RELEASES, routeFrom, type Route } from './places';
import { coin, ease, ink, pose, snow } from './tools';

/** How long the courier takes to come or to go. */
const COMES = 1.97, GOES = 2.38;

/** From in front of them to out of the picture: up first, clear of their head and what is over it, and then away over the ridge. A question comes in by the same way, backwards. */
function crossing({ high, far }: Route, moon: boolean, u: number): [number, number] {
  const run = 29 * ease(u, 0, .55) + (far - 29) * u ** 2.6;
  return [Math.round(23 + run), Math.round(-31 - high * ease(u, 0, .52) - 13 * u + (moon ? 2 : 4) * Math.sin(12 * u))];
}

/** Where the courier is before it goes, and whether it is in the air. Null until there is one. */
function courierAt(kind: Sent, moon: boolean, route: Route, t: number): { at: [number, number]; flying: boolean; waits: number; along: number } | null {
  const reply = kind === 'reply';
  if (!reply && t <= .44) return null;
  if (reply && t <= COMES) { const along = 1 - t / COMES; return { at: crossing(route, moon, along), flying: true, waits: 0, along }; }
  // In both stories the courier waits on the same rail before take-off.
  const waits = reply ? ease(t, 2.32, 2.85) - ease(t, 4.69, 5.38) : 1 - ease(t, 1.44, 2.22), bob = moon ? Math.sin(5 * t) : Math.sin(15 * t);
  return { at: [Math.round(23 + waits * (reply ? 13 : 9)), Math.round(-31 + waits * 13 + (1 - waits) * bob + 2 * Math.sin(Math.PI * waits))], flying: waits < .87, waits, along: 0 };
}

/**
 * A courier on its way out with what it was given. It is no longer in anybody's
 * hands, so it goes on whatever they do next. `early` is how far into the story
 * it had to leave, if they were called away before they let go of it.
 */
export interface Flight { x: number; y: number; flip: boolean; kind: Sent; age: number; early?: number }
export const FLIES = GOES;
export function paintFlight(p: Pen, layout: Layout, { x, y, flip, kind, age, early }: Flight): void {
  const u = age / GOES, { moon } = layout, route = routeFrom(layout, x, y, flip);
  if (u < 0 || u > 1) return;
  let [bx, by] = crossing(route, moon, u);
  const from = early === undefined ? null : courierAt(kind, moon, route, early);
  if (from) { const still = 1 - ease(age, 0, .45); bx += Math.round((from.at[0] - 23) * still); by += Math.round((from.at[1] + 31) * still); }
  p.at(x, y, flip, () => {
    p.at(bx, by, false, () => courier(p, moon, RELEASES[kind] + age, true, false, .65 + .35 * Math.cos(u * 7), 0));
    p.at(bx, by + 12, false, () => cargo(p, kind === 'reply' ? 'answer' : 'parcel'));
  });
}
/** Whether there is a courier to leave early yet. */
export const hasCourier = (kind: Sent, t: number): boolean => kind === 'reply' || t > .44;

function writing(p: Pen, moon: boolean, t: number): void {
  const { r, line } = p;
  const width = Math.round(7 + 3 * (ease(t, 2.64, 2.9) - ease(t, 4.4, 4.7)));
  r(-width, -6, width * 2 + 1, 13, ink);
  r(1 - width, -5, width * 2 - 1, 11, moon ? '#dbfaff' : '#ffefc9');
  r(1 - width, 4, width * 2 - 1, 2, moon ? '#98deeb' : '#efa164');
  r(1 - width, -5, width * 2 - 1, 1, snow);
  r(5, -4, 3, 3, '#ec6b6e'); r(5, -4, 2, 1, '#ffb684');
  r(-5, -3, 8, 1, '#ac6062');
  if (t > 3.22) line(-6, 0, -6 + Math.round(11 * ease(t, 3.22, 3.65)), 0, '#255b86');
  if (t > 3.85) line(-6, 2, -6 + Math.round(8 * ease(t, 3.85, 4.16)), 2, '#255b86');
}

function quill(p: Pen, a: Part, f: Frame, moon: boolean): void {
  const { line } = p;
  const [x, y] = f.wrist;
  line(x - 4, y - 9, x + 3, y + 2, ink, 3);
  line(x - 3, y - 8, x + 4, y + 3, moon ? '#8afcff' : coin);
  if (!moon) {
    line(x - 5, y - 11, x - 2, y - 5, ink, 4);
    line(x - 4, y - 10, x - 1, y - 5, snow, 2);
    line(x - 3, y - 8, x, y - 5, '#ffba69');
  }
  grip(p, a.id, x, y, moon);
}

/** Two distinct events. A handoff ends with empty hands. A question from
 * courier gets a letter of its own, a pause to write, then an outward leg. */
export function fleet(a: Part, f: Frame, layout: Layout, t: number, kind: Sent): Hands {
  const reply = kind === 'reply', release = RELEASES[kind], { moon } = layout;
  const outbound = t >= release, there = courierAt(kind, moon, routeFrom(layout, a.x, a.y, a.face === 'left'), t);
  const { at: [bx, by], flying, waits, along } = there ?? { at: [23, -31] as const, flying: false, waits: 1, along: 0 };
  const loaded = ease(t, release - .77, release - .24);
  const left = t < release - .33;
  const taking = ease(t, 2.31, 2.66);
  // The letter lies low on the table, clear of the face over it and of the courier beyond.
  const low = reply ? ease(t, 2.31, 2.66) - ease(t, 4.68, 5.11) : 0;
  const read = reply && t >= 2.65 && t < 4.7;
  const answering = reply && t >= 3.05 && t < 4.43;
  const lifting = ease(t, release - 1.42, release - .77);
  const attending = reply && t < 2.05 || outbound;
  let what: Cargo = reply ? 'letter' : 'parcel';
  let mailX: number, mailY: number;
  if (reply && t < 2.65) {
    mailX = Math.round(bx + (15 - bx) * taking);
    mailY = Math.round(by + 12 + (-26 - by) * taking + 4 * low);
    mailX += Math.round(2 * low);
  } else {
    what = reply ? 'answer' : 'parcel';
    mailX = Math.round(15 + 2 * low + 3 * lifting + (bx - 18) * loaded);
    mailY = Math.round(-14 + 4 * low - 5 * lifting + (by + 31) * loaded);
  }
  if (outbound) {
    pose(f, t - release, [
      [0, 1, -1, 1, -1, 15, -18, 9, -10], [.28, 3, -2, 1, -1, 15, -22, 8, -11],
      [.61, 0, 0, 0, -1, 11, -14, -3, -7], [.86, 0, -1, 0, -1, 7, -21, -5, -7],
      [1.78, 1, -1, 1, -1, 8, -21, -5, -7], [2.04, 0, 0, 0, -1, 8, -14, -5, -7],
      [2.37, 0, 0, 0, 0, 6, -7, -5, -7],
    ]);
    f.foot = t - release < .36 ? 1 : 0;
  } else if (reply) {
    pose(f, t, [
      [0, 0, 0, 0, 0, 6, -7, -5, -7], [.34, 0, -1, 1, -1, 7, -20, -4, -7],
      [1.04, 2, -1, 1, -1, 9, -21, -5, -8], [1.62, 1, 0, 0, -1, 10, -14, 5, -8],
      [1.96, 2, -1, 1, -1, 15, -18, 10, -11], [2.25, 2, 1, 0, 0, 15, -17, 9, -11],
      [2.72, 0, 2, 0, 1, 10, -12, 8, -10], [3.02, 1, 1, 0, 1, 11, -12, 8, -10],
      [3.22, 0, 1, -1, 1, 6, -17, 9, -10], [3.63, 3, 2, 1, 1, 16, -17, 9, -10],
      [3.85, 1, 1, -1, 1, 6, -15, 9, -10], [4.16, 2, 2, 1, 1, 14, -15, 9, -10],
      [4.43, 0, -1, 0, -1, 7, -18, 9, -10], [4.68, 2, 2, 1, 1, 12, -12, 9, -10],
      [5.11, 1, 0, 1, -1, 13, -17, 9, -10], [5.65, 1, -1, 1, -1, 15, -18, 9, -10],
    ]);
    f.wrist[0] += Math.round(2 * low); f.wrist[1] += Math.round(4 * low);
    if (answering) f.wrist[1] += Math.round(Math.sin(t * 41));
  } else {
    pose(f, t, [
      [0, 0, 0, 0, 0, 6, -7, -5, -7], [.32, 2, 2, 1, 1, 13, -11, 6, -9],
      [.59, 1, 2, 0, 1, 10, -12, 9, -10], [.78, 2, 1, 1, 0, 15, -15, 9, -10],
      [1.05, 1, 2, 0, 1, 10, -12, 9, -10], [1.36, 2, 1, 1, 0, 13, -14, 8, -10],
      [1.83, 1, -1, 1, -1, 13, -18, 9, -11], [2.26, 2, -1, 1, -1, 15, -18, 9, -11],
      [2.57, 1, -1, 1, -1, 15, -18, 9, -10],
    ]);
  }
  f.view = attending || loaded > .01 || reply && t >= 3.13 && t < 4.33 ? 'side' : 'near';
  f.down = !attending && lifting < .5 && t > (reply ? 2.5 : 0);
  f.gaze = f.down ? 1 : -1;
  f.points = attending;
  if (outbound && t > release + 2.02) { f.view = 'near'; f.gaze = 0; }

  return { over: [], layers: {}, behind: p => {
    // A projecting edge for the feet beside the ledger.
    p.r(17, -11, 21, 4, ink); p.r(17, -10, 20, 1, moon ? '#7becff' : coin);
    p.r(18, -9, 19, 1, moon ? '#4887a2' : '#8b3a3a');
    if (there && !outbound && along < .3) light(p, 24, -17, 25, 20, '#a58bff', .29);
  }, front: p => {
    // From here it is a flight of its own.
    if (outbound) { if (t < release + .08) grip(p, a.id, ...f.wrist, moon); return; }
    if (there) {
      const head = waits > .8 && (reply ? t > 3.15 && t < 4.3 : t > .8) ? 2 : 0;
      const rise = reply ? 1 : ease(t, .44, .79);
      p.at(bx, by + Math.round(16 * (1 - rise)), false, () => {
        if (rise < 1) { p.g.beginPath(); p.g.rect(-25, -23, 50, 14 + 17 * rise); p.g.clip(); }
        courier(p, moon, t, flying, left, .65 + .35 * Math.cos(along * 7), head);
      });
    }
    if (!reply && t <= .32) return;
    p.at(mailX, mailY, false, () => {
      if (read) writing(p, moon, t);
      else cargo(p, what);
    });
    if (answering) quill(p, a, f, moon);
    else if (along < .04) grip(p, a.id, ...f.wrist, moon);
  } };
}
