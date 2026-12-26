/**
 * What stands on the stump or the table, in the painter. Something that has
 * just come is brought there once, by whoever the conversation is with, and
 * is simply there in every other picture.
 */
import type { Part } from '../Crew/actors';
import type { Bringing, Company } from '../Together/company';

export type Kept = Bringing['what'];
/** How long a lantern takes to go once somebody has come by its light, in seconds. */
const FADES = 1.2;

export interface Keeping {
  /** Takes in what is to stand there, and what is new. `goesOn` is for the same picture as before, `watched` for one somebody is looking at, and `still` for one that never moves. */
  update: (keeps: Kept | undefined, brings: Bringing | undefined, how: { goesOn: boolean; watched: boolean; still: boolean }) => void;
  /** Sets them off with it, as soon as the picture can move. */
  start: (company: Company, sec: number | null) => void;
  /** Whether whoever brings it has yet to set out, so that they aren't first seen where they are going. */
  waits: () => boolean;
  /** What stands there now, and how much of it shows. */
  stands: (company: Company, parts: readonly Part[], sec: number | null) => { what: Kept; shows: number } | undefined;
}

export function createKeeping(): Keeping {
  const played = new Set<string>();
  let keeps: Kept | undefined, due: Bringing | undefined;
  /** The lantern that is no longer wanted, and since when nothing has needed it. */
  let lantern: { from?: number } | undefined;
  return {
    update(next, brings, { goesOn, watched, still }) {
      // Looking away for a moment only holds it up.
      if (!goesOn || still) lantern = due = undefined;
      else if (keeps === 'light' && next !== 'light') lantern = {};
      if (next === 'light') lantern = undefined;
      keeps = next;
      if (still || !watched || !brings || played.has(brings.id)) return;
      played.add(brings.id);
      due = brings;
    },
    start(company, sec) {
      if (!due || sec === null) return;
      company.bring(due, sec);
      due = undefined;
    },
    waits: () => due !== undefined && due.how !== 'earned',
    stands(company, parts, sec) {
      const away = due !== undefined || (sec !== null && (company.bringing(sec) || parts.some(({ holds }) => holds !== undefined && holds === keeps)));
      if (keeps && !away) { lantern = undefined; return { what: keeps, shows: 1 }; }
      if (!lantern || sec === null) return undefined;
      // It burns until whoever is on the way has been met.
      if (keeps || company.ride(sec)) return { what: 'light', shows: 1 };
      lantern.from ??= sec;
      const shows = 1 - (sec - lantern.from) / FADES;
      if (shows > 0) return { what: 'light', shows };
      lantern = undefined;
      return undefined;
    },
  };
}
