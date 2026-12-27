/** The shuttle in the air and on its way down, and the door it opens once it is on the ground. */
import type { Layout } from '../Crew/actors';
import { shade } from '../Crew/weather';
import { paintDoor } from '../Orbit/hatch';
import { padAt, shipFor } from '../Orbit/shuttle';
import { wearing } from '../Elsewhere/dress';
import { evening } from '../Orbit/evening';
import { clamp, lattice, light, studio, surface, type Pen } from '../Quayside/paint';
import { doorAt, ease, flightAt, liftsAt, type Flight, type Ride } from './ride';

const cold = '#49efee', frost = '#eaffff';

/** How many times larger a part is made before it is turned, and how far apart the turned pictures are, in degrees. */
const FINER = 8, STEP = 2;
/** What is turned goes round a point this far over where it stands. */
const PIVOT = -14;
interface Turning { whole: Pen; fine: Uint32Array; at: Map<number, Pen> }
interface Ship { hull: Turning; legs: Turning }

const alike = (a: number, b: number): boolean => {
  if (a === b) return true;
  if ((a >>> 24) < 128 || (b >>> 24) < 128) return (a >>> 24) < 128 && (b >>> 24) < 128;
  return Math.abs((a & 255) - (b & 255)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)) < 40;
};
/** Twice as large, with its slanting edges carried on between the pixels rather than each pixel made a block. */
function twice(from: Uint32Array, w: number, h: number): Uint32Array {
  const to = new Uint32Array(w * h * 4), at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : from[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = at(x, y), b = at(x, y - 1), d = at(x - 1, y), f = at(x + 1, y), n = at(x, y + 1), i = (y * 2 * w + x) * 2, cut = !alike(b, n) && !alike(d, f);
    to[i] = cut && alike(d, b) ? d : e; to[i + 1] = cut && alike(b, f) ? f : e;
    to[i + 2 * w] = cut && alike(d, n) ? d : e; to[i + 2 * w + 1] = cut && alike(n, f) ? f : e;
  }
  return to;
}
/** A part of the ship in the very light it has on its pad. */
function lit(layout: Layout, part: 'hull' | 'legs'): Turning {
  const { phone } = layout, s = studio(phone), { p, padX, padY } = s, { x, y, left, top } = padAt(phone), whole = shipFor(phone, part);
  p.add(whole, x + left, y + top);
  evening(s);
  shade(p, layout);
  whole.g.globalCompositeOperation = 'source-in';
  whole.g.drawImage(p.canvas, -(padX + x + left), -(padY + y + top));
  whole.g.globalCompositeOperation = 'source-over';
  let fine: Uint32Array = new Uint32Array(whole.g.getImageData(0, 0, whole.w, whole.h).data.buffer);
  for (let n = 1; n < FINER; n *= 2) fine = twice(fine, whole.w * n, whole.h * n);
  return { whole, fine, at: new Map() };
}
/** One for each size and land. */
const ships = new Map<string, Ship>();
function shipOf(layout: Layout): Ship {
  const key = `${layout.phone} ${wearing()?.key}`;
  let ship = ships.get(key);
  if (!ship) {
    if (ships.size > 3) ships.delete(ships.keys().next().value!);
    ships.set(key, ship = { hull: lit(layout, 'hull'), legs: lit(layout, 'legs') });
  }
  return ship;
}
/** Has the ship ready before it is first called, so that nothing waits for it then. */
export const makeShuttleFly = (layout: Layout): void => { shipOf(layout); };

/** A part of the ship turned about its middle, as whole pixels of its own colours. Its corner is half of its width from there. */
function turnedTo(part: Turning, turn: number, middle: { x: number; y: number }, k: number): Pen {
  const n = Math.round(turn / STEP), known = part.at.get(n);
  if (known) return known;
  // Level, it is the very picture that stands on the pad.
  const { whole: { w, h }, whole, fine } = part, side = Math.ceil(Math.hypot(w, h) / 2) * 2, it = surface(side, side), image = new ImageData(side, side), to = new Uint32Array(image.data.buffer);
  const a = n * STEP * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), wide = w * FINER;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const dx = x - side / 2 + 0.5, dy = y - side / 2 + 0.5;
    const u = Math.floor((middle.x + dx * c + dy * s) * FINER), v = Math.floor((middle.y + Math.round(PIVOT * k) - dx * s + dy * c) * FINER);
    if (u >= 0 && v >= 0 && u < wide && v < h * FINER) to[y * side + x] = fine[v * wide + u];
  }
  it.g.putImageData(image, 0, 0);
  if (n === 0) { it.g.clearRect(0, 0, side, side); it.g.drawImage(whole.canvas, side / 2 - middle.x, side / 2 - middle.y - Math.round(PIVOT * k)); }
  part.at.set(n, it);
  return it;
}

/** What its engines blow off the pad: it goes out along the ground, low and wide, or all `one` way. */
function dust({ g, oval }: Pen, x: number, y: number, k: number, age: number, seed: number, { n, long, one }: { n: number; long: number; one?: number }): void {
  for (let i = 0; i < n; i++) {
    const u = (age - lattice(i, seed) * long) / 1.05;
    if (u <= 0 || u >= 1) continue;
    const a = lattice(i, seed + 6) * Math.PI * 2, far = (20 + 62 * (1 - (1 - u) ** 2.2) * (0.6 + 0.4 * lattice(i, 23))) * k, out = one ?? 0;
    g.globalAlpha = 0.42 * (1 - u) ** 1.3 * Math.min(1, u * 9);
    const size = 1.5 + 6 * u * (0.6 + 0.4 * lattice(i, 5));
    oval(x + (out ? out * (14 + far * 1.15) : Math.cos(a) * far), y + 5 * k + Math.sin(a) * far * (out ? 0.12 : 0.42) - 7 * u * u, size * 1.5, size * 0.7, i % 3 ? '#bfe6f2' : '#ffe9c9');
  }
  g.globalAlpha = 1;
}
/** The flowers beside the pad lose a few petals to it. */
function petals(p: Pen, phone: boolean, age: number, seed: number): void {
  const [bx, by, wide] = phone ? [124, 114, 34] : [316, 108, 44], colours = wearing()?.blooms ?? ['#ff9f7c', '#ffd2a0', '#ffcf85', '#7fe0d2'];
  for (let i = 0; i < 16; i++) {
    const u = (age - lattice(i, seed) * 0.7) / 1.5;
    if (u <= 0 || u >= 1) continue;
    p.g.globalAlpha = Math.min(1, (1 - u) * 2.4);
    const x = bx - wide * lattice(i, seed + 2) - (16 + 34 * lattice(i, seed + 3)) * (1 - (1 - u) ** 2), y = by - (11 + 13 * lattice(i, seed + 4)) * Math.sin(Math.PI * u ** 0.8) + 7 * u + 1.5 * Math.sin(u * 14 + i);
    p.r(x, y, Math.sin(u * 19 + i) > 0 ? 2 : 1, 1, colours[i % colours.length]);
  }
  p.g.globalAlpha = 1;
}

/** Everything of it there is to see at `sec`, over the empty pad. It is one ship, drawn one way, from when it comes into sight until it is out of it, so that nothing changes hands as it touches down or lifts off. `riders` draws whoever is still in it. */
export function paintShuttle(p: Pen, layout: Layout, ride: Ride, sec: number, riders: () => void): void {
  const { phone, signal, docks } = ride, ship = shipOf(layout), { x, y, k, left, top, middle } = padAt(phone), { g, r, px } = p;
  const at = flightAt(ride, sec), landed = sec - docks, up = sec - liftsAt(ride);
  // The pad answers the signal outward in pairs, and goes back to its own lights once they are down. They come on again to see it off.
  for (let i = 0; i < 12; i++) {
    const late = Math.abs(i - 6) * 0.07, a = i * Math.PI / 6;
    const on = Math.max(ease((sec - signal - 0.1 - late) / 0.12) * (1 - ease((landed - 0.2) / 0.5)), ease((up + 0.5 - late) / 0.12) * (1 - ease((up - 2.4) / 0.6)));
    if (on === 0) continue;
    const bx = x + (76 * k - 3) * Math.cos(a), by = y - 2 + (33 * k - 2) * Math.sin(a);
    light(p, bx, by, 15, 12, cold, 0.8 * on); r(bx - 2, by, 5, 2, cold); px(bx, by, frost);
  }
  if (!at) return;
  // Everything loose near the pad feels it come down and go up, and then the push it leaves with.
  const low = (age: number, seed: number): void => { dust(p, x, y, k, age, seed, { n: 58, long: 0.9 }); petals(p, phone, age, seed); };
  shadow(p, at, x, y, k, phone);
  low(landed + 0.85, 11);
  low(up - 0.12, 37);
  dust(p, x, y, k, up - 2.35, 53, { n: 22, long: 0.35, one: 1 });
  const mx = x + left + middle.x, my = y + top + middle.y;
  fly(p, ship, at, mx, my, k, middle, sec);
  if (!at.standing) return;
  p.at(mx, my, false, () => paintDoor(p, phone, doorAt(ride, sec), standing(ship), middle, () => { g.translate(-mx, -my); riders(); }));
}

/** The whole of it, for the door to be cut from. */
const stood = new WeakMap<Ship, Pen>();
function standing(ship: Ship): Pen {
  let it = stood.get(ship);
  if (!it) { stood.set(ship, it = surface(ship.hull.whole.w, ship.hull.whole.h)); it.add(ship.legs.whole); it.add(ship.hull.whole); }
  return it;
}

/** How far over the pad it is, in its own heights, for what reaches the ground from it. */
const overPad = ({ x, y }: Flight, k: number): number => clamp(1 + (y - Math.abs(x) * 0.8) / (110 * k));
function shadow(p: Pen, at: Flight, x: number, y: number, k: number, phone: boolean): void {
  const near = overPad(at, k), { g, oval } = p;
  if (near < 0.05) return;
  // The same shade it stands in, smaller and fainter the higher it is.
  const small = 0.55 + 0.45 * near, sx = x + at.x * 0.7;
  g.globalAlpha = near;
  oval(sx - 6, y + 2, 55 * k * small, 22 * k * small, '#09143282');
  oval(sx - 10, y + 3, 46 * k * small, 16 * k * small, '#090e2794');
  g.globalAlpha = 1;
  // Its engines light the pad under it, wherever they point.
  if (at.aim < 0.6) light(p, sx, y + 2, (phone ? 58 : 80), (phone ? 22 : 30), '#3af5ff', 0.75 * at.lift * near * (1 - Math.abs(at.aim)));
}

/** A flame from (`x`, `y`) towards `a`, in whole pixels: a hot heart in a cooler sheath, coming to a point. */
function flame(p: Pen, x: number, y: number, a: number, long: number, wide: number): void {
  if (long < 2) return;
  const c = Math.cos(a), s = Math.sin(a), at = (along: number, across: number): [number, number] => [x + c * along - s * across, y + s * along + c * across];
  light(p, x + c * long * 0.3, y + s * long * 0.3, wide * 2.4 + Math.abs(c) * long * 0.6, wide * 2.4 + Math.abs(s) * long * 0.6, '#17e8ff', 0.75);
  p.poly('#35dcf2a0', ...at(0, -wide), ...at(long * 0.45, -wide * 0.62), ...at(long, 0), ...at(long * 0.45, wide * 0.62), ...at(0, wide));
  p.poly('#f1ffff', ...at(0, -wide * 0.58), ...at(long * 0.6, 0), ...at(0, wide * 0.58));
}

/** The ship, from (`x`, `y`), where its middle is when it stands. It keeps its size and its shape, and only turns. */
function fly(p: Pen, ship: Ship, at: Flight, x: number, y: number, k: number, middle: { x: number; y: number }, sec: number): void {
  const { g } = p, turn = Math.round(at.turn / STEP) * STEP * Math.PI / 180, c = Math.cos(turn), s = Math.sin(turn);
  const cx = Math.round(x + at.x), rises = -Math.round(at.y), cy = y - rises + Math.round(PIVOT * k), runs = Math.max(0.35, clamp(at.lift * 4));
  /** Somewhere on the ship, from where its middle stands. */
  const on = (dx: number, dy: number): [number, number] => [cx + (dx * c - (dy - PIVOT) * s) * k, cy + (dx * s + (dy - PIVOT) * c) * k];
  const flicker = Math.sin(sec * 41) + 0.6 * Math.sin(sec * 67), down = Math.PI / 2, back = -0.34;
  // Round from down to straight back along the ship, or forward against the way it is going.
  const points = turn + (at.aim > 0 ? down + (back - down) * at.aim : down - at.aim * 1.5);
  // With the pad under them there is little room for them.
  const room = at.aim > 0.3 ? 1 : clamp(0.3 + (Math.abs(at.y) + Math.abs(at.x)) / (24 * k));
  for (const [dx, dy] of [[-33, -11], [29, 19]] as const) flame(p, ...on(dx, dy), points, (36 + 3 * flicker) * at.lift * room * k, 9 * k);
  flame(p, ...on(50, -20), turn + back, (50 + 4 * flicker) * at.thrust * k, 8.5 * k);
  const put = (part: Turning, lower: number): void => { const it = turnedTo(part, at.turn, middle, k); g.drawImage(it.canvas, Math.round(cx - it.w / 2 - s * lower), Math.round(cy - it.h / 2 + c * lower)); };
  // On the ground they stay where they are while the hull goes up and down on them. In the air they hang, and go up into it.
  if (at.legs > 0) put(ship.legs, Math.min(rises, 2) * at.legs - (1 - at.legs) * 17 * k);
  put(ship.hull, 0);
  for (const [dx, dy] of [[-33, -28], [29, 8]] as const) fan(p, ...on(dx, dy), k, sec * 9, (0.3 + at.lift * 0.5) * runs, turn, runs);
  light(p, ...on(45, -10), 11, 11, '#ff394a', Math.max(0, Math.sin(sec * 4)) ** 9);
}

function fan(p: Pen, x: number, y: number, k: number, round: number, bright: number, turn: number, runs: number): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  p.g.globalAlpha = runs;
  for (let i = 0; i < 4; i++) {
    const a = round + i * Math.PI / 2, u = Math.cos(a), v = Math.sin(a) / 2;
    p.line(x + (u * c - v * s) * 2 * k, y + (u * s + v * c) * 2 * k, x + (u * c - v * s) * 6 * k, y + (u * s + v * c) * 6 * k, '#9cfafa99');
  }
  p.r(x - 1, y, 3, 1, frost);
  p.g.globalAlpha = 1;
  light(p, x, y, 16 * k, 10 * k, cold, bright);
}
