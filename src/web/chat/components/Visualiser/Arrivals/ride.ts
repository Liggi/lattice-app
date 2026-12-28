/**
 * The boat or the shuttle that brings whoever has just been sent out, and when
 * everything about it happens, in seconds on the scene's own clock. It is only
 * for show: the work began before it set off. Nothing here draws.
 */
import type { PackMap } from '../Packs/pack';
import type { Point } from '../Walking/ground';

/** Where a ride comes in, in picture pixels at the feet. */
interface Berth {
  /** The way off it: the last footings in the cabin or on the deck, the steps or the plank, and the first on firm ground. */
  off: readonly Point[];
  shore: Point;
  /** How many of those are still inside, or behind the boat's side. */
  inside: number;
  /** Where whoever the conversation is with stands to meet somebody, and where they come to. */
  welcome: Point;
  met: Point;
  /** Where a newcomer stops for a word at the table. */
  desk: Point;
}
/** Which drawing it comes into. In the phone's harbour with something large at the back of it, it comes to the side of the quay rather than the front, which a question covers. */
type Shore = 'phone' | 'cove' | 'desktop';
interface Where { phone: boolean; lived?: boolean; map?: PackMap }
const shoreOf = ({ phone, lived }: Where): Shore => (!phone ? 'desktop' : lived ? 'cove' : 'phone');
const BERTHS: Record<'harbour' | 'moon', Partial<Record<Shore, Berth>> & Record<'phone' | 'desktop', Berth>> = {
  harbour: {
    phone: { off: [[99, 368], [90, 361], [88, 351]], inside: 1, shore: [88, 341], welcome: [119, 305], met: [89, 315], desk: [93, 230] },
    cove: { off: [[52, 332], [62, 331], [72, 330], [82, 329]], inside: 1, shore: [92, 328], welcome: [119, 305], met: [90, 313], desk: [93, 230] },
    desktop: { off: [[195, 301], [194, 291], [194, 282], [194, 273]], inside: 1, shore: [194, 264], welcome: [148, 224], met: [118, 236], desk: [185, 212] },
  },
  moon: {
    phone: { off: [[187, 109], [176, 109], [166, 109], [165, 112], [165, 119], [165, 127]], inside: 3, shore: [165, 136], welcome: [128, 126], met: [164, 150], desk: [160, 232] },
    desktop: { off: [[473, 103], [462, 103], [451, 103], [450, 107], [450, 114], [450, 123], [450, 132], [450, 141]], inside: 3, shore: [450, 149], welcome: [307, 166], met: [350, 158], desk: [281, 161] },
  },
};
export const berthOf = (it: Where & { moon: boolean }): Berth => { if (it.map) return it.map.arrive; const all = BERTHS[it.moon ? 'moon' : 'harbour']; return all[shoreOf(it)] ?? all.phone; };

/** The boat's middle once it is alongside, and where they sit from there, the nearest to the plank first. */
/** The water goes on further on the desktop, so it takes the boat longer to be out of the picture. */
const AWAY = { phone: 1, cove: 1, desktop: 1.36 } as const;
const MOORED = { phone: [125, 368], cove: [19, 332], desktop: [183, 302] } as const;
const SEATS = { phone: [-26, -4, 18], cove: [22, 1, -14], desktop: [12, -10, -32] } as const;
/** How far off it is when it is first and last seen, and how much that is up or down. The way back is backwards from the cove. */
const COURSE = { phone: { from: [164, 19], to: [-250, 52] }, cove: { from: [-132, 9], to: [-140, 10] }, desktop: { from: [175, 175], to: [-280, 118] } } as const;
/** All of that for one of them. */
const courseOf = (it: Where): { moored: Point; seats: readonly number[]; from: Point; to: Point; away: number } => {
  const shore = shoreOf(it);
  return it.map ? { ...it.map.arrive, away: 1 } : { moored: MOORED[shore], seats: SEATS[shore], ...COURSE[shore], away: AWAY[shore] };
};
/** Between one and the next on the way off, so that nobody treads on anybody. */
export const APART_SECONDS = 1;
/** How long the signal takes, what the two of them have to say, and how long whoever welcomes them goes on. */
export const SIGNAL = { harbour: 2.52, moon: 1.67 };
export const GREETING = { guest: 1.55, host: 2.02 };
/** The boat from out of sight to alongside, and the plank down. By `seen` anyone in it can be made out. */
const BOAT = { comes: 0.35, seen: 0.7, docks: 2.35, plank: 0.55, plankUp: 0.4, leaves: 2.2 };
/** The shuttle from far off to the ground, its door, and from the ground to far off again. It is long enough in the air to look up and see it. */
const SHUTTLE = { comes: 0.6, docks: 4.7, door: 1.4, shuts: 1.2, leaves: 4.2 };
/**
 * Its way through the air, from its pad: where it comes from and goes to, out
 * of the picture, the bend on the way, and `over`, how high it hangs over the
 * pad. It faces left, so it comes from the right and goes off to the left, and
 * it is as large all the way as it is on the ground.
 */
const AIR = {
  phone: { over: 48, comes: [[152, -122], [44, -58]], goes: [[-50, -112], [-330, -165]] },
  desktop: { over: 66, comes: [[340, -190], [92, -82]], goes: [[-90, -150], [-740, -250]] },
} as const;
/** How long its legs take to give and come back under it. */
export const SETTLES = 0.42;

export interface Ride {
  moon: boolean;
  phone: boolean;
  lived?: boolean;
  map?: PackMap;
  /** It comes for somebody who is done, and nobody has signalled to it. */
  leaving?: boolean;
  /** When the signal is given. Everything else follows from it. */
  signal: number;
  /** When the signal is over, and everyone on it knows where they are going. */
  told: number;
  /** When to look again for a way for whoever had none. */
  again?: number;
  /** Alongside, or on the ground. */
  docks: number;
  /** The first anyone can set foot on the way off. */
  ready: number;
  /** When the last of them is off it or on it, and when nothing is left to see of it. */
  clear: number;
  over: number;
  /** Until when the shuttle keeps its door open for those who are getting on. */
  boarded?: number;
  /** Who it brings or takes, in the order they go. */
  aboard: { who: number; joined: number; leaves: number }[];
}

export function rideAt({ moon, phone, lived, map }: Where & { moon: boolean }, signal: number): Ride {
  const docks = signal + (moon ? SHUTTLE : BOAT).docks, ready = docks + (moon ? SHUTTLE.door : BOAT.plank);
  return { moon, phone, lived, map, signal, told: signal + SIGNAL[moon ? 'moon' : 'harbour'], docks, ready, clear: Infinity, over: Infinity, aboard: [] };
}
/** The last of them is off at `at`, unless somebody is still getting on. */
export const clearAt = (ride: Ride, at: number): void => { ride.clear = Math.max(at, ride.boarded ?? 0); ride.over = ride.clear + (ride.moon ? SHUTTLE.shuts + SHUTTLE.leaves : BOAT.plankUp + BOAT.leaves * courseOf(ride).away); };
/** When the shuttle's engines take it up. */
export const liftsAt = ({ clear }: Ride): number => clear + SHUTTLE.shuts;

const clamp = (n: number): number => Math.min(1, Math.max(0, n));
export const ease = (n: number): number => clamp(n) ** 2 * (3 - 2 * clamp(n));

/** Where the boat's middle is, or null while there is none to see. */
export function hullAt(ride: Ride, sec: number): Point | null {
  const { phone, signal, docks, clear } = ride, { moored, from, to, away } = courseOf(ride);
  const out = Math.max(0, (sec - clear - BOAT.plankUp) / BOAT.leaves);
  if (sec < signal + BOAT.comes || out >= away) return null;
  const [x, y] = moored, since = sec - docks;
  const left = 1 - clamp((sec - signal - BOAT.comes) / (docks - signal - BOAT.comes)), far = phone ? left ** 2.35 : left ** 1.8 + 0.55 * left ** 5;
  // It rides up as it comes alongside, and never lies quite still.
  const nudge = 2.8 * Math.sin(9 * since) * Math.exp(-5 * Math.abs(since));
  return [
    Math.round(x + from[0] * far + to[0] * out ** 1.72),
    Math.round(y + from[1] * far + to[1] * out ** 1.5 + 0.9 * Math.sin(sec * 4.2) + nudge),
  ];
}
/** Which seat is whose. Whoever gets on first goes through to the far one. */
function seatOf({ aboard, leaving }: Ride, who: number): number {
  const i = aboard.findIndex((each) => each.who === who) % 3;
  return leaving ? 2 - i : i;
}
/** The way off for somebody, from where they sit or stand in it. */
export function footings(ride: Ride, who: number): Point[] {
  const { off } = berthOf(ride), { moored, seats } = courseOf(ride);
  if (ride.moon) return [...off];
  const i = seatOf(ride, who), [door, y] = off[0], from = moored[0] + seats[i], n = Math.ceil(Math.abs(from - door) / 11);
  return [...Array.from({ length: n }, (_, k): Point => [from + (door - from) * k / n, y]), ...off];
}
/** How fast it is going, from 0 to 1. */
export const underway = ({ signal, docks, clear }: Ride, sec: number): number => clamp((docks - sec) * 1.6) * clamp((sec - signal) * 4) + clamp((sec - clear - BOAT.plankUp) * 1.3);
/** How far the plank has been run out to the quay. */
export const plankAt = ({ docks, clear }: Ride, sec: number): number => ease((sec - docks - 0.12) / (BOAT.plank - 0.16)) * (1 - ease((sec - clear) / BOAT.plankUp));

/** Where somebody is in the boat, and how far down out of sight behind its side. Whoever joins late, or finds no room, gets up when there is some. */
export function seatAt(ride: Ride, who: number, sec: number): { at: Point; low: number } | null {
  const hull = hullAt(ride, sec), { seats } = courseOf(ride), i = ride.aboard.findIndex((each) => each.who === who), { joined } = ride.aboard[i], before = ride.aboard[i - seats.length];
  const since = Math.max(joined > ride.signal + BOAT.seen ? Math.max(joined, ride.docks) : -Infinity, before ? before.leaves + 0.5 : -Infinity);
  return !hull || sec < since ? null : { at: [hull[0] + seats[seatOf(ride, who)], hull[1]], low: 1 - ease((sec - since) / 0.4) };
}

/**
 * `x` and `y` are where its hull is from where it stands, and `turn` how far
 * its nose is up from there, in degrees. `lift` is what the engines on its
 * wings give and `aim` which way: down at 0, straight back at 1, and forward
 * below 0, to slow it. `thrust` is the engine at its tail. `legs` are out at 1
 * and up in the hull at 0. `standing` is quite still on the pad.
 */
export interface Flight { x: number; y: number; turn: number; lift: number; aim: number; thrust: number; legs: number; standing: boolean }
const STANDING: Flight = { x: 0, y: 0, turn: 0, lift: 0, aim: 0, thrust: 0, legs: 1, standing: true };
const curve = (s: number, a: Point, b: Point, c: Point): Point => [0, 1].map((i) => (1 - s) ** 2 * a[i] + 2 * s * (1 - s) * b[i] + s * s * c[i]) as unknown as Point;
/** From 0 to 1 between two moments, gently at both ends. */
const between = (sec: number, from: number, to: number): number => ease((sec - from) / (to - from));

/** Off the pad: the engines take its weight, it rises, hangs there for a moment while its engines swing round, sinks back a little on them, and goes. */
function goesOff(phone: boolean, t: number): Flight {
  const { over, goes: [bend, end] } = AIR[phone ? 'phone' : 'desktop'], away = clamp((t - 2.2) / (SHUTTLE.leaves - 2.2));
  // It pushes harder the longer it goes.
  const s = away ** 2.1, [x, y] = curve(s, [0, -over], bend, end), gathers = Math.sin(Math.PI * clamp((t - 1.85) / 0.62)) * (1 - away);
  return {
    // The hull comes up on its legs before they leave the ground.
    x: x + 3.5 * gathers, y: y + over * (1 - between(t, 0.42, 1.75)) - 2 * between(t, 0.2, 0.5) * (1 - between(t, 0.5, 0.9)) + 2.5 * gathers,
    turn: 34 * between(t, 1.95, 2.95),
    lift: between(t, 0, 0.35) * (1 - 0.25 * between(t, 1.4, 1.75)), aim: between(t, 1.9, 2.45), thrust: between(t, 2.1, 2.35),
    legs: 1 - between(t, 1.3, 1.85), standing: false,
  };
}
/** Down onto it: fast until it brings its nose up and its engines round against the way it is going, a little past the pad and back, and then its whole weight down. */
function comesDown(phone: boolean, t: number, long: number): Flight {
  const { over, comes: [from, bend] } = AIR[phone ? 'phone' : 'desktop'], q = clamp(t / 2.25), past = Math.sin(Math.PI * clamp((t - 1.75) / 1.1)) * (phone ? 4 : 7);
  const [x, y] = curve(1 - (1 - q) ** 2, from, bend, [0, -over]), down = clamp((t - 2.6) / (long - 2.6));
  return {
    // It gathers way as it drops, and is slowed again just over the pad.
    x: x - past, y: y + over * (0.7 * ease(down) + 0.3 * down ** 2) - 0.4 * past,
    turn: 21 * between(t, 0.65, 1.35) * (1 - between(t, 1.75, 2.55)) - 3 * between(t, 2.15, 2.6) * (1 - between(t, 2.6, 3.05)),
    lift: 0.55 + 0.45 * between(t, 0.7, 1.1) * (1 - between(t, 2, 2.6)) + 0.4 * between(t, long - 0.75, long - 0.3),
    aim: 0.8 * (1 - between(t, 0.45, 0.95)) - 0.5 * between(t, 0.8, 1.2) * (1 - between(t, 1.8, 2.5)), thrust: 1 - between(t, 0.35, 0.65),
    legs: between(t, 1.7, 2.35), standing: false,
  };
}
/** Where the shuttle is from its pad, or null while it is out of sight. */
export function flightAt(ride: Ride, sec: number): Flight | null {
  const { phone, signal, docks } = ride, since = sec - docks, up = sec - liftsAt(ride), begins = signal + SHUTTLE.comes;
  if (up >= 0) return up < SHUTTLE.leaves ? goesOff(phone, up) : null;
  if (since >= SETTLES) return STANDING;
  if (since < 0) return sec < begins ? null : comesDown(phone, sec - begins, docks - begins);
  // Its hull sinks on its legs and comes back up.
  const v = since / SETTLES;
  return { ...STANDING, y: Math.round((phone ? 5 : 7) * Math.exp(-2.6 * v) * Math.sin(Math.PI * v)), lift: 1 - ease(since / 0.22), standing: false };
}
/** It settles on its legs before anything opens. Then the window goes up, the steps come down, and it lights the way. */
export function doorAt({ docks, clear }: Ride, sec: number): { lit: number; top: number; bottom: number; steps: number } {
  const t = sec - docks, out = sec - clear;
  if (out > 0) return { lit: 1 - ease((out - 0.95) / 0.2), top: 1 - clamp((out - 0.5) / 0.45), bottom: 1 - clamp((out - 0.3) / 0.45), steps: 1 - clamp(out / 0.3) };
  return { lit: ease((t - SETTLES) / 0.12), top: clamp((t - 0.56) / 0.46), bottom: clamp((t - 0.74) / 0.42), steps: clamp((t - 1.12) / 0.28) };
}
