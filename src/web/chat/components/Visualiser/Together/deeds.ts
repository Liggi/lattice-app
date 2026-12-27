/** What people do besides standing at their work: on their way about, where they stop, and with one another. Words only, for the planner and the painter to share. */
import type { Gesture } from '@/utils/work-gestures';
import type { Belonging } from '../Belongings/kinds';
import type { Activity, Face } from '../Crew/actors';

/** What somebody has with them. The first two only ever stand for a real message, and nothing else looks like them. */
export type Thing = 'packet' | 'roll' | 'lamp' | 'sheet' | 'blank' | 'books' | 'crate' | 'jar' | 'filled' | 'spyglass' | 'kit'
  /** What a coordinator brings to the table: something they keep from the work, or a light for the first of the others to find it by. */
  | 'carving' | 'light';
export type Gait = 'stroll' | 'walk' | 'brisk';
/** Ticks to a step, at twelve ticks a second. */
export const PACES: Record<Gait, number> = { stroll: 5, walk: 4, brisk: 3 };
/** A stretch of a trip, from one of its steps on. */
export interface Leg { from: number; gait: Gait; holds?: Thing }

/** By themselves: what a place away from their own is for, and the breaks in the work at it. */
export type Errand = 'shelve' | 'hang' | 'rummage' | 'dip' | 'spy' | 'mend' | 'tend';
export type Pause = 'back' | 'stretch' | 'gaze' | 'rub';
/** The work itself with the pace up: finding the page, a bold stroke, a flask that turns, something seen far off. */
export type Burst = 'delve' | 'stroke' | 'test' | 'spot';
export type Deed = Errand | Pause | Burst
  /** Taking up what they are going off with, and putting down what they have come back with. */
  | 'gather' | 'settle' | 'engage'
  /** A look at how somebody is getting on, and showing it. */
  | 'oversee' | 'show'
  /** Giving a direction, seeing it coming, and taking it. */
  | 'ready' | 'direct' | 'await' | 'briefed'
  /** Bringing a report, and taking it. `leave` puts it on the table with nobody free to. */
  | 'finish' | 'hand' | 'expect' | 'receive' | 'leave'
  /** Setting down what stays, and what they do with a quiet moment. */
  | 'place' | 'habit'
  /** What really happened, as it is seen in their hands: see Deskwork. */
  | Gesture;

/** From one tick to another. */
export interface Doing {
  kind: Deed;
  from: number;
  to: number;
  face?: Face;
  /** Who with. */
  who?: number;
  /** What the other is working at, or what it is for. */
  on?: Activity;
  /** What they have in hand while they do it. */
  holds?: Thing;
  /** What of their own they do it with. */
  uses?: Belonging;
  /** What it was of is gone. */
  blank?: boolean;
  /** Where the other's work is from here. */
  toward?: Face;
}
/** The same as it is drawn: how long into it they are and how long it takes, in seconds. `reach` is from them to the other, with the other in front of them. */
export interface Deeds { kind: Deed; age: number; long: number; uses?: Belonging; blank?: boolean; on?: Activity; holds?: Thing; reach?: readonly [ahead: number, down: number]; /** The other is on the far side of them from their work, so they have turned round. */ behind?: boolean; /** What the other works at stands up past them, or is held up. */ high?: boolean }
