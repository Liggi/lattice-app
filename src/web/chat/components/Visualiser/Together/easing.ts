/**
 * Hands and heads go from where they are to where they are wanted, however
 * suddenly that changes: somebody spoken to in the middle of a line lifts
 * their hand off it, and it isn't simply somewhere else. What anybody does is
 * drawn slower than this lets them, so it only shows between one thing and
 * another.
 */
import type { Frame } from '../Crew/acting';
import type { Part } from '../Crew/actors';

/** In pixels a second: an arm's length takes a tenth of one. */
const HAND = 165, BODY = 44, HEAD = 34;
/** After longer than this unseen, they are where they are. */
const LAPSE = 0.3;
interface Held { t: number; step: number; flip: boolean; was: number[]; is: number[] }
const kept = new Map<number, Held>();
let now = 0;
export const setTime = (t: number): void => { now = t; };

const goes = (from: number, to: number, far: number): number => (Math.abs(to - from) <= far ? to : from + Math.sign(to - from) * far);
/** Holds them to that, once what they are at is known, and says where the hand on our side is. */
export function eased(a: Part, f: Frame): readonly [number, number] {
  const to = [...f.wrist, ...f.free, f.lean, f.lift, f.turn, f.tilt];
  let k = kept.get(a.id);
  if (!k || now < k.t || now - k.t > LAPSE) kept.set(a.id, k = { t: now, step: 0, flip: f.flip, was: to, is: to });
  else if (now > k.t) Object.assign(k, { step: now - k.t, t: now, was: k.is });
  if (k.step === 0) { k.is = to; return f.wrist; }
  // Turned round, they start with their hands where those were.
  const was = f.flip === k.flip ? k.was : k.was.map((n, i) => (i === 0 || i === 2 || i === 4 || i === 6 ? -n : n));
  const hand = (i: number): [number, number] => { const [dx, dy] = [to[i] - was[i], to[i + 1] - was[i + 1]], far = Math.hypot(dx, dy), u = far === 0 ? 1 : Math.min(1, HAND * k.step / far); return [was[i] + dx * u, was[i + 1] + dy * u]; };
  const is = [...hand(0), ...hand(2), goes(was[4], to[4], BODY * k.step), goes(was[5], to[5], BODY * k.step), goes(was[6], to[6], HEAD * k.step), goes(was[7], to[7], HEAD * k.step)];
  if (f.flip !== k.flip) { k.was = was; k.flip = f.flip; }
  k.is = is;
  const n = is.map(Math.round);
  f.wrist = [n[0], n[1]]; f.free = [n[2], n[3]];
  Object.assign(f, { lean: n[4], lift: n[5], turn: n[6], tilt: n[7] });
  return f.wrist;
}
