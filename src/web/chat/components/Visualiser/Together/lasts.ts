import type { Deed } from './deeds';

/** How long each thing takes, in seconds. The acting is drawn to these. */
export const LASTS: Record<Deed, number> = {
  shelve: 3.4, hang: 3.2, rummage: 3, dip: 3.8, spy: 4.4, mend: 4.6, tend: 3.6,
  delve: 3.9, stroke: 3.8, test: 3.8, spot: 3.9,
  back: 3.4, stretch: 2.4, gaze: 2.8, rub: 1.6,
  gather: 0.9, settle: 0.8, engage: 2.05,
  oversee: 5.4, show: 5.4,
  ready: 1.1, direct: 5.2, await: 1.4, briefed: 5.2,
  place: 2.1, habit: 6,
  finish: 1.8, hand: 4.8, expect: 1.2, receive: 4.8, leave: 1.8,
};

/** How far into pulling the lever it catches, and the machine starts. */
export const CATCHES = 1.31;

/** How far into setting something down it is out of their hands. */
export const LANDS_AT = 0.95;

/** To put down what they have and look round before going to another place. */
export const PACKS = 0.87;
