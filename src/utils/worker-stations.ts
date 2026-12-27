/**
 * Which place each worker is at in the harbour and on the Moon. Both have the
 * same twelve in every size of drawing, so a place is only a number here.
 *
 * A worker starts at a place of its own and goes to one that suits its work
 * once a new kind has gone on for a while. This follows from the times of the
 * steps it took, not from anybody watching: whoever looks next, on whatever
 * screen, finds it where the work since then has put it.
 */
import { workerIsWorking, type WorkerCardState } from '../types/worker-events.js';
import type { Activity } from './work-activity.js';
import type { Gestured } from './work-gestures.js';

/** The workers' places, in the order they fill, so a small team is spread around the place. 0 is the coordinator's. */
export const PLACES = [1, 5, 9, 3, 7, 12, 4, 8, 11, 2, 6, 10] as const;

/** The places for each kind of work, best first. Directing and comparing are done wherever someone is. */
export const PLACES_FOR: Partial<Record<Activity, readonly number[]>> = {
  read: [1, 4, 2], look: [9, 8, 2], make: [7, 12, 5], check: [3, 11, 10, 6, 5],
};

/**
 * An edit has a look or two before it and a check after it, and nobody should
 * be sent to and fro for those. Over 98 hours of 361 real workers' logs, going
 * at once for every change was 21 walks an hour each. This makes it 6.
 */
export const PACE = {
  /** How long a new kind of work goes on before anyone goes anywhere for it. */
  lasts: 90_000,
  /** How long anyone is at a place before they leave it again. */
  stays: 60_000,
};

export interface Station {
  /** Who they are to look at. It is theirs for as long as they are in the project. */
  look: number;
  place: number;
  /**
   * What its steps add up to, which is why it is there. The line on its card
   * says what that is for, and often opens with another kind: testing the
   * composer is a lot of reading. Null between turns.
   */
  doing: Activity | null;
  /** The last thing it did that shows in its hands, if the server has seen one since it started. A page shows only what happened while it watched. */
  gesture?: Gestured;
}

/** Who there is room for, and their turn in the order they were all sent out: those working come first and then the latest. `workers` is all of them, archived ones included. */
export function shown(workers: readonly WorkerCardState[]): { worker: WorkerCardState; turn: number }[] {
  const here = workers.map((worker, turn) => ({ worker, turn })).filter(({ worker }) => !worker.archived);
  return here.length <= PLACES.length ? here : [...here]
    .sort((a, b) => Number(workerIsWorking(b.worker)) - Number(workerIsWorking(a.worker)) || b.worker.since - a.worker.since)
    .slice(0, PLACES.length)
    .sort((a, b) => a.turn - b.turn);
}

/** A worker's station and what it takes to work out the next one. Times are in milliseconds. */
export interface Post extends Station {
  worker: string;
  /** Whether they are in the picture. Somebody who isn't leaves their place to others. */
  here: boolean;
  /** When they came to this place. */
  since: number;
  /** Their last step's kind. Null between turns. */
  step: Activity | null;
  doingSince: number;
  /** The last of their events this has taken in. */
  seq: number;
}

/** One thing a worker did. `null` starts or ends a turn. */
export interface Step { worker: string; at: number; activity: Activity | null }

const suits = (place: number, activity: Activity): boolean => PLACES_FOR[activity]?.includes(place) ?? true;

/**
 * Gives a place to everyone in `workers` who has none, and takes it back from
 * the rest. `turn` is a worker's turn in the order they were all sent out,
 * which says where it starts. Somebody who comes back gets their own place and
 * look again, if nobody else has them. `own` is the look of somebody known from
 * before, who gets it on the same terms.
 */
export function seat(posts: readonly Post[], workers: readonly { worker: string; turn: number; at: number; own?: number }[]): Post[] {
  const wanted = new Set(workers.map(({ worker }) => worker));
  const next = new Map(posts.map((post) => [post.worker, { ...post, here: post.here && wanted.has(post.worker) }]));
  const here = (): Post[] => [...next.values()].filter((post) => post.here);
  // Anybody can start anywhere, so whoever has a look to keep chooses first.
  for (const { worker, turn, at, own: known } of [...workers].sort((a, b) => Number(b.own !== undefined) - Number(a.own !== undefined))) {
    const old = next.get(worker);
    if (old?.here) continue;
    const first = (taken: ReadonlySet<number>, own: number | undefined): number => {
      if (own !== undefined && !taken.has(own)) return own;
      let i = turn % PLACES.length;
      while (taken.has(PLACES[i])) i = (i + 1) % PLACES.length;
      return PLACES[i];
    };
    const look = first(new Set(here().map((post) => post.look)), old?.look ?? known);
    const place = first(new Set(here().map((post) => post.place)), old?.place ?? look);
    next.set(worker, old
      ? { ...old, look, place, here: true, since: place === old.place ? old.since : at }
      : { worker, look, place, here: true, since: at, step: null, doing: null, doingSince: at, seq: 0 });
  }
  return [...next.values()];
}

/** When they are due to go somewhere else, or never as things stand. */
function due(post: Post): number {
  if (!post.here || !post.doing || suits(post.place, post.doing)) return Infinity;
  return Math.max(post.doingSince + PACE.lasts, post.since + PACE.stays);
}

/**
 * Goes through what the workers did, oldest first, up to `now`. Two who want
 * the same place get it in the order they were due. With nowhere free that
 * suits, they do the work where they are, and go when a place comes free.
 */
export function follow(posts: readonly Post[], steps: readonly Step[], now: number): { posts: Post[]; next: number | null } {
  const all = posts.map((post) => ({ ...post })), of = new Map(all.map((post) => [post.worker, post]));
  const goingTo = (post: Post): number | undefined => {
    const good = PLACES_FOR[post.doing!]!;
    return (good.includes(post.look) ? [post.look, ...good] : good).find((place) => !all.some((other) => other.here && other.place === place));
  };
  const firstDue = (): { post: Post; at: number; to: number } | null => {
    let first: { post: Post; at: number; to: number } | null = null;
    for (const post of all) {
      const at = Math.max(due(post), clock);
      if (at === Infinity || (first && at >= first.at)) continue;
      const to = goingTo(post);
      if (to !== undefined) first = { post, at, to };
    }
    return first;
  };
  let clock = -Infinity;
  for (let i = 0; ;) {
    const step = steps[i], going = firstDue();
    if (going && going.at <= Math.min(step?.at ?? now, now)) {
      Object.assign(going.post, { place: going.to, since: going.at });
      clock = going.at;
      continue;
    }
    if (!step) return { posts: all, next: going?.at ?? null };
    i++;
    clock = Math.max(clock, step.at);
    const post = of.get(step.worker);
    if (!post) continue;
    const { activity } = step;
    // The bubble's own rule: a kind counts from its second step in a row.
    const doing = activity === null ? null : activity === post.step || activity === 'direct' ? activity : post.doing;
    if (doing !== post.doing) Object.assign(post, { doing, doingSince: step.at });
    post.step = activity;
  }
}
