/**
 * Where a conversation is, in the harbour and on the Moon alike: a land and
 * its weather, something very large that lives there, and which of the crew
 * its people look like. A project is given its place once and keeps it. Its
 * workers' own chats are corners of the same place, and somebody with no
 * project has a small animal for company.
 */
import { PLACES } from './worker-stations.js';

/** The land and its weather, whichever world it is in. */
export type Country = 'maple' | 'snow' | 'rain' | 'meadow' | 'lantern' | 'dawn';
/** Something very large that lives there. */
export type Dweller = 'fox' | 'owl' | 'whale' | 'tortoise' | 'octopus' | 'crane';
/** Close to its face, the whole of it, or half way between, each from either side. All of them have its head in, so that nobody has to know it by its feathers. */
export type View = 0 | 1 | 2 | 3 | 4 | 5;
/** Who it is to look at, how the animal is seen behind them, and the place whose tools they work with. `alone` is somebody with no project, whose own animal is a small one. */
export interface Near { look: number; view: View; kit: number; alone?: boolean }

/** What a conversation is given, and keeps. */
export interface Given {
  country: Country;
  dweller: Dweller;
  /** Who each of the thirteen looks like is turned round by this much, so that two projects don't have the same people. */
  crew: number;
}
export interface Place extends Given {
  /** Only one person's own corner of it. */
  near?: Near;
  /** It was somebody's camp before it was a project, and their tent is still there. Absent for every other place. */
  camp?: true;
  /** Seen on a short, narrow screen, which has little sky over the people. What lives there is drawn small enough to be whole in it. */
  low?: boolean;
}

/** The same place always has the same key, whatever order its parts came in. */
export const keyOf = (place?: Place): string => (place ? JSON.stringify([place.country, place.dweller, place.crew, place.near && [place.near.look, place.near.view, place.near.kit, place.near.alone], ...(place.camp ? ['camp'] : []), ...(place.low ? ['low'] : [])]) : '');

/** Which of the thirteen somebody here looks like. `who` is 0 for whoever the conversation is with, and a worker's look for the others. */
export const personIn = ({ crew, near }: Place, who: number): number => ((near && who === 0 ? near.look : who) + crew) % 13;

/** Each animal and the land it is at home in. The first projects get these. */
const HOMES: readonly (readonly [Dweller, Country])[] = [['fox', 'maple'], ['owl', 'snow'], ['whale', 'rain'], ['tortoise', 'meadow'], ['octopus', 'lantern'], ['crane', 'dawn']];
/** Three apart, so that the people two projects have in common are at different work. */
const CREWS = Array.from({ length: 13 }, (_, i) => (i * 3) % 13);
/** Twice as many projects as were written to on the busiest of the 28 days up to 24 December 2026. */
const RECENT = 24;

/**
 * What to give a new conversation, going by the `others` with the one used
 * nearest to it in time first. The animal is what somebody knows a place by,
 * so it is the one seen longest ago. Then of the lands that one hasn't lately
 * been in, it has the one seen longest ago, and so with the crew, unless `own`
 * says who it is with: somebody known from before looks as they did.
 */
export function placeFor(others: readonly Given[], own?: number): Given {
  const since = (is: (place: Given) => boolean): number => { const at = others.findIndex(is); return at < 0 ? others.length : at; };
  const longest = <T>(from: readonly T[], by: (it: T) => number): T => from.reduce((best, it) => (by(it) > by(best) ? it : best));
  const [dweller, home] = longest(HOMES, ([it]) => since((place) => place.dweller === it));
  const lands = [home, ...HOMES.map(([, country]) => country).filter((country) => country !== home)];
  const free = lands.filter((country) => !others.slice(0, RECENT).some((place) => place.dweller === dweller && place.country === country));
  // Six animals can't have been in all six lands among so few, but more projects than that may come at once.
  const country = longest(free.length ? free : lands, (it) => since((place) => (free.length === 0 && place.dweller !== dweller ? false : place.country === it)));
  return { country, dweller, crew: own ?? longest(CREWS, (it) => since((place) => place.crew === it)) };
}

/** The places whose tools there is a bench for, and which of them goes with each look. No two workers have both the same bench and the same view of the animal. */
const BENCHES = [1, 5, 9, 11, 7, 2] as const;
const BENCH: Readonly<Record<(typeof PLACES)[number], (typeof BENCHES)[number]>> = { 1: 1, 5: 5, 9: 9, 3: 11, 7: 7, 12: 5, 4: 2, 8: 9, 11: 11, 2: 2, 6: 5, 10: 7 };

/** A worker's own corner of its project's place. It goes only by who the worker is drawn as, which it keeps for as long as it is in the project. */
export function workersPlace({ country, dweller, crew }: Given, look: number): Place {
  const at = PLACES.findIndex((place) => place === look);
  return { country, dweller, crew, near: { look, view: (at % 6) as View, kit: BENCH[PLACES[at]] } };
}
/** The corner of somebody with no project. */
export const ownPlace = (given: Given): Place => ({ ...given, near: { look: 0, view: 0, kit: BENCHES[given.crew % BENCHES.length], alone: true } });
