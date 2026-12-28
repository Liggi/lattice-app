/**
 * The people in a scene: how each of them stands, what the work puts in their
 * hands, and what it takes to draw them. Who goes where, and when, is in
 * Together/company.ts.
 */

import type { Activity as Known } from '@/utils/work-activity';
import type { Habit } from '@/types/character';
import type { Belonging } from '../Belongings/kinds';
import type { Dweller } from '@/utils/project-places';
import type { Deeds, Gait, Thing } from '../Together/deeds';
import type { PackMap } from '../Packs/pack';

/** The kinds of work that steps tell apart, and `work` for somebody in a turn whose steps don't say yet: before the first of them, or while a command runs that could be anything. */
export type Activity = Known | 'work';
/** `asking` has a question for the user. `unknown` can't be told, and is drawn faint and still. */
export type Bearing = 'working' | 'waiting' | 'asking' | 'resting' | 'unknown';
/** 0 is whoever the conversation is with, 1 to 12 its workers. */
export interface Person { place: number; bearing: Bearing; activity?: Activity }

export type Face = 'left' | 'right';
export type Station = readonly [x: number, y: number, face: Face];
export interface Layout { moon: boolean; phone: boolean; stations: readonly Station[]; /** A world of its own has its own places. */ map?: PackMap }

/** The tools that stand at one place each, and those anyone can hold. */
export type Tool = 'dividers' | 'folio' | 'ledger' | 'lettering' | 'proof' | 'draft' | 'telescope' | 'pole' | 'pointer'
  | 'book' | 'pad' | 'flask' | 'lens' | 'sandglass';
const FIXED: Partial<Record<number, Partial<Record<Activity, Tool>>>> = {
  0: { direct: 'dividers', weigh: 'folio' },
  1: { read: 'ledger', check: 'ledger' },
  5: { make: 'lettering', check: 'proof' },
  7: { make: 'draft' },
  9: { look: 'telescope' },
  10: { check: 'pole' },
  11: { check: 'pointer' },
};
const HELD: Partial<Record<Activity, Tool>> = { read: 'book', make: 'pad', check: 'flask', look: 'lens', work: 'pad' };
/** What the work calls for, from the place's own tools where they fit it. */
export function toolFor({ place, bearing, activity }: Person): Tool | undefined {
  if (bearing === 'waiting') return 'sandglass';
  if (bearing !== 'working' || !activity) return undefined;
  return FIXED[place]?.[activity] ?? HELD[activity];
}

/** The leading foot, how far it is off the ground, where both feet are from under the body, and which side of them shows. */
export interface Step { lead: number; rise: number; feet: readonly (readonly [number, number])[]; view: 'forward' | 'near' | 'side' | 'away' }
/** With the user: hearing what they say, reading what they have sent, or saying something to them. */
export type Talk = 'hear' | 'speak' | 'letter';
/** The part they have in somebody's arrival: a signal, the two halves of a greeting, a look out for a ride or from one. `age` is how long into it they are, in seconds. */
export interface Act { kind: 'lamp' | 'radio' | 'walkLamp' | 'look' | 'host' | 'guest' | 'ride' | Talk; age: number; direction?: Face; /** What they hold up to somebody they know. */ shows?: Belonging; /** They know one another. */ familiar?: boolean; /** Kept low, by someone with other things on hand. */ quiet?: boolean }
/** Someone as they are drawn in one frame. `id` is who they are, and `place` where they are: -1 on the way from one to another. */
export interface Part extends Person {
  id: number;
  /** Their card is open. */
  marked?: boolean;
  /** How far they are through putting away what they had in hand, from 0 to 1. */
  stowing?: number;
  /** The spots of their own that they are going to or have come from, which are in front of all that is there. */
  own?: readonly (readonly [x: number, y: number])[];
  /** Standing on the way, for somebody else to come past. */
  aside?: boolean;
  x: number;
  y: number;
  face: Face;
  step?: Step;
  tool?: Tool;
  /** How far their place is lit and laid out for work, from 0 to 1. */
  open: number;
  /** The seconds since this thought came up, and whether it took the place of another. */
  since: number;
  replaced: boolean;
  /** The seconds since a thought went with nothing in its place. */
  gone?: number;
  act?: Act;
  /** They have said something the user hasn't opened. */
  unheard?: boolean;
  /** Still in the boat or the shuttle, or on the way off it. `dim` is how dark it is where they are, and `low` how many pixels down they are behind the boat's side. */
  aboard?: { in: boolean; dim: number; low: number };
  /** Away from their place for a while. What is laid out there, whichever place it is, stays as it is. */
  back?: number;
  /** What they are doing besides standing at their work. */
  doing?: Deeds;
  /** What they are carrying, and how they walk with it. */
  holds?: Thing;
  gait?: Gait;
  /** How much of the piece they are making is there, from 0 to 1. All of it if this doesn't say. */
  grown?: number;
  /** How long they have been at the work since they last did anything else, in seconds, and how many things that has been. */
  clock?: number;
  beat?: number;
  /** They came back to it with nothing in their hands. */
  takes?: boolean;
  /** What they do with a quiet moment, and the animal that what they keep is a carving of. */
  habit?: Habit;
  /** What they have come to carry, which they wear. */
  carries?: readonly Belonging[];
  /** Somebody who has been here or worked with them before. */
  familiar?: boolean;
  animal?: Dweller;
  /** Where to answer their question while they are on their way back from that. */
  asksAt?: readonly [x: number, y: number];
}

const SEATED = 4;
export const isSeated = (id: number): boolean => id === SEATED;

/** The clock of a picture that doesn't move. */
export const STILL = 5.58;

type Spot = readonly [dx: number, dy: number];
const HERE: Spot = [0, 0];
/** Where those with room to step back from their work go when it is done. */
const OFF_DUTY: Partial<Record<number, { phone: Spot; desktop: Spot }>> = {
  0: { phone: [11, 15], desktop: [-18, 3] },
  1: { phone: HERE, desktop: [-10, 4] },
  5: { phone: [8, 14], desktop: [16, 13] },
  9: { phone: [14, -15], desktop: [21, 6] },
};
/** In front of what faces us, and to one side, so that they can see it and so can we, and close enough to a desk to reach over it. */
const BEFORE: Partial<Record<Tool, { phone: Spot; desktop: Spot }>> = {
  lettering: { phone: [4, 8], desktop: [4, 8] }, proof: { phone: [-5, 11], desktop: [-6, 8] }, pointer: { phone: [5, 4], desktop: [3, 9] }, ledger: { phone: [4, 1], desktop: [4, 1] },
};
/** The harbour's notices are right behind that place on a phone, so whoever reads them does it from their left, clear of the way past. */
const BESIDE_NOTICES: Spot = [-14, 4];

/** Where someone is from their place's own spot. */
export function standing(person: Person, phone: boolean, moon: boolean, map?: PackMap): Spot {
  // On the phone's Moon, the only way to place 10 goes through where the one at the telescope would step back to.
  if (moon && phone && person.place === 9) return HERE;
  const size = phone ? 'phone' : 'desktop';
  const tool = toolFor(person);
  // Clear of the easel, and of the telescope for anything but looking through it, so that what they hold shows.
  const aside = person.bearing === 'resting' || (person.bearing === 'waiting' && person.place === 5) || (person.place === 9 && tool !== 'telescope');
  if (aside && person.place === 9 && map?.aside) return map.aside;
  if (aside) return OFF_DUTY[person.place]?.[size] ?? HERE;
  if (!moon && !map && phone && person.place === 6 && tool === 'lens') return BESIDE_NOTICES;
  return (tool && BEFORE[tool]?.[size]) ?? HERE;
}
