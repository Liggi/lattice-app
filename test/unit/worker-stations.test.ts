import { describe, expect, it } from 'vitest';
import type { Activity } from '../../src/utils/work-activity';
import { follow, PLACES, PLACES_FOR, seat, type Post, type Step } from '../../src/utils/worker-stations';

const S = 1000;
const crew = (count: number, at = 0): { worker: string; turn: number; at: number }[] => Array.from({ length: count }, (_, turn) => ({ worker: `w${turn}`, turn, at }));
const placeOf = (posts: readonly Post[], worker = 'w0'): number => posts.find((post) => post.worker === worker)!.place;
/** One step every five seconds. */
const work = (worker: string, activity: Activity, from: number, to: number): Step[] =>
  Array.from({ length: Math.floor((to - from) / 5) + 1 }, (_, i) => ({ worker, at: (from + i * 5) * S, activity }));

describe('seat', () => {
  it('spreads a team out, and leaves the rest where they are when somebody goes or comes', () => {
    const team = seat([], crew(5));
    expect(team.map((post) => post.place)).toEqual([1, 5, 9, 3, 7]);
    const later = seat(team, crew(6, 9 * S).filter(({ worker }) => worker !== 'w2'));
    expect(later.filter((post) => post.here).map((post) => [post.worker, post.place])).toEqual([['w0', 1], ['w1', 5], ['w3', 3], ['w4', 7], ['w5', 12]]);
  });

  it('starts somebody new at a free place when somebody has moved to theirs', () => {
    const [first] = seat([], crew(1));
    const both = seat([{ ...first, place: 5 }], crew(2, 100 * S));
    expect(both.map(({ look, place }) => [look, place])).toEqual([[1, 5], [5, 9]]);
  });

  it('gives somebody who comes back their own look and place', () => {
    const gone = seat(follow(seat([], crew(2)), work('w0', 'make', 0, 110), 110 * S).posts, crew(2, 120 * S).slice(1));
    const back = seat(gone, crew(2, 200 * S));
    expect(back[0]).toMatchObject({ look: 1, place: 7, here: true });
  });
});

describe('follow', () => {
  it('moves somebody whose work has changed for long enough, and nobody for less', () => {
    const team = seat([], crew(1));
    const brief = [...work('w0', 'read', 0, 60), ...work('w0', 'make', 65, 100), ...work('w0', 'read', 105, 200)];
    expect(placeOf(follow(team, brief, 200 * S).posts)).toBe(1);
    const lasting = [...work('w0', 'read', 0, 60), ...work('w0', 'make', 65, 160)];
    expect(placeOf(follow(team, lasting, 159 * S).posts)).toBe(1);
    expect(PLACES_FOR.make).toContain(placeOf(follow(team, lasting, 161 * S).posts));
  });

  it('leaves somebody where they are when their turn ends first', () => {
    const steps: Step[] = [...work('w0', 'make', 60, 90), { worker: 'w0', at: 95 * S, activity: null }];
    expect(placeOf(follow(seat([], crew(1)), steps, 500 * S).posts)).toBe(1);
  });

  it('has them wait for a place that suits, and go when one comes free', () => {
    const team = seat([], crew(6)), making = ['w1', 'w4', 'w5'].flatMap((worker) => work(worker, 'make', 0, 400));
    const steps = [...making, ...work('w0', 'make', 0, 400)].sort((a, b) => a.at - b.at);
    const { posts, next } = follow(team, steps, 400 * S);
    expect([placeOf(posts), next]).toEqual([1, null]);
    const { posts: later } = follow(seat(posts, crew(6, 401 * S).filter(({ worker }) => worker !== 'w4')), [], 402 * S);
    expect(placeOf(later)).toBe(7);
  });

  it('comes to the same places however often anybody looks', () => {
    let seed = 7;
    const random = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const kinds: Activity[] = ['read', 'make', 'check', 'look'];
    for (let round = 0; round < 40; round++) {
      const team = seat([], crew(2 + Math.floor(random() * 11)));
      const steps = team.flatMap(({ worker }) => {
        const mine: Step[] = [];
        for (let at = random() * 60; at < 1800;) { const activity = random() < 0.15 ? null : kinds[Math.floor(random() * 4)], until = at + random() * 200; for (; at < until; at += 2 + random() * 9) mine.push({ worker, at: Math.round(at * S), activity }); }
        return mine.filter(({ at }) => at <= 1800 * S);
      }).sort((a, b) => a.at - b.at);
      const once = follow(team, steps, 1800 * S).posts;
      let posts = team, from = 0;
      for (let to = random() * 90; from < 1800; to += random() * 90) {
        const now = Math.min(1800, to) * S;
        ({ posts } = follow(posts, steps.filter(({ at }) => at > from * S && at <= now), now));
        from = now / S;
      }
      expect(posts).toEqual(once);
      const taken = once.map((post) => post.place);
      expect(new Set(taken).size).toBe(taken.length);
      expect(taken.every((place) => (PLACES as readonly number[]).includes(place))).toBe(true);
    }
  });
});
