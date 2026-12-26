import { expect, it, vi } from 'vitest';
import type { JobProgress } from '../../src/services/sessions/job-progress';
import { change, engaged, idle as idleAt, justEnded, key, station } from '../../src/web/chat/components/Visualiser/Jobs/station';
import { leverAt, machineAt } from '../../src/web/chat/components/Visualiser/Jobs/places';
import { clearFlight, deliveredAt } from '../../src/web/chat/components/Visualiser/Jobs/return';
import { createCompany } from '../../src/web/chat/components/Visualiser/Together/company';
import { hauntsOf } from '../../src/web/chat/components/Visualiser/Together/haunts';
import { groundFor } from '../../src/web/chat/components/Visualiser/Walking/ground';
import { chartOf } from '../../src/web/chat/components/Visualiser/Walking/route';
import type { Place } from '../../src/utils/project-places';

const run = (session: string, changes: Partial<JobProgress> = {}): JobProgress => ({
  session, label: 'Map', startedAt: 21, startDone: 0, movedAt: 21, reportedAt: 21, done: 32, total: 48, ...changes,
});

it('has only what ended since somebody began to watch, and was running until then', () => {
  const watched = new Set([key(run('A'))]);
  const before = run('A', { startedAt: 20, finishedAt: 22 }), other = run('B', { finishedAt: 31 });
  const done = run('A', { finishedAt: 25 }), failed = run('A', { stopped: 'Exit code 1', reportedAt: 25 });
  expect(justEnded(watched, [], 21)).toEqual([]);
  expect(justEnded(watched, [before, other, run('A')], 21)).toEqual([]);
  expect(justEnded(watched, [before, other, done], 21)).toEqual([done]);
  expect(justEnded(watched, [failed], 21)).toEqual([failed]);
  // It ended while the page was hidden, and the page has only now heard.
  expect(justEnded(watched, [done], 26)).toEqual([]);
  expect(justEnded(watched, [failed], 26)).toEqual([]);
});

for (const world of ['harbour', 'moon'] as const) {
  const one = { ...run('A'), who: 1, moving: true, trouble: false };
  const other = { ...one, session: 'B', who: 2 };
  const result = { ...one, finishedAt: 33 };
  const idle = idleAt(world, true);
  const live = station(world, true, [one], [], 20);
  const ended = station(world, true, [], [result], 20);

  it(world + ' shows how far along only what knows its total, and whose it is only when it is one person’s', () => {
    expect(live).toMatchObject({ owner: 1, count: 1, share: 32/48, moving: true, start: { who: 1 } });
    const waiting = station(world, true, [{ ...one, total: 0, moving: false }], [], 20);
    expect(waiting).toMatchObject({ share: undefined, moving: false, start: undefined });
    const busy = Array.from({ length: 20 }, (_, i) => ({ ...one, startedAt: i+21 }));
    expect(station(world, true, busy, [], 20)).toMatchObject({ owner: 1, count: 20, share: undefined, start: undefined });
    expect(station(world, true, [one, other], [], 20)).toMatchObject({ owner: undefined, count: 2, share: undefined });
    expect(station(world, true, [], [result, { ...other, stopped: 'Error' }], 20).result)
      .toMatchObject({ stopped: true, who: undefined });
  });

  it(world + ' plays out no start or end from before it was watched, or with less motion', () => {
    const cast = { ground: groundFor(world === 'moon', true), loadPress: vi.fn(() => 4), leavePress: vi.fn() };
    for (const since of [22, null]) {
      expect(change(cast, idle, station(world, true, [one], [], since), 1, true)?.switchAt).toBeUndefined();
    }
    expect(change(cast, undefined, live, 1, true)?.switchAt).toBeUndefined();
    expect(change(cast, idle, live, 1, false)?.switchAt).toBeUndefined();
    expect(change(cast, undefined, ended, 1, true)?.resultAt).toBeUndefined();
    expect(change(cast, live, ended, 1, false)?.resultAt).toBeUndefined();
    expect(cast.loadPress).not.toHaveBeenCalled();
    const started = change(cast, idle, live, 1, true)!;
    expect([3.99,4].map(sec => engaged(started, sec))).toEqual([false,true]);
    const two = change(cast, started, station(world, true, [one, other], [], 20), 2, true)!;
    expect(engaged(two, 2)).toBeTruthy();
    expect(cast.leavePress).toHaveBeenCalledWith(1, 2);
    expect(change(cast, two, live, 3, true)?.switchAt).toBeUndefined();
    expect(cast.loadPress).toHaveBeenCalledOnce();
  });

  const company = () => {
    const cast = createCompany(groundFor(world === 'moon', true, { country: 'maple', dweller: 'fox', crew: 0 }));
    cast.update([{ who: 0, place: 0, bearing: 'waiting', free: true },
      { who: 1, place: 1, bearing: 'working', activity: 'read' }], 0, true, true);
    return cast;
  };

  it(world + ' turns back without touching the lever if it is over first', () => {
    for (const end of [.45, 1.1]) {
      const cast = company();
      const at = (t: number) => cast.parts(t).find(p => p.id === 1)!;
      const home = at(.08);
      const started = change(cast, idle, live, .1, true)!;
      expect(started.switchAt).toBeGreaterThan(end);
      at(end);
      expect(change(cast, started, ended, end, true)?.resultAt).toBeUndefined();
      for (let t = end; t < 5; t += .08) {
        const owner = at(t);
        expect(owner.doing?.kind).not.toBe('engage');
        if (end < 1) expect(owner.place).toBe(1);
      }
      expect(at(5)).toMatchObject({ x: home.x, y: home.y, place: 1 });
    }
  });

  it(world + ' is started by hand, runs on while its owner is back at work, and sends one result home', () => {
    const cast = company();
    const at = (t: number) => cast.parts(t).find(p => p.id === 1)!;
    const home = at(.08);
    const started = change(cast, idle, live, .1, true)!;
    const when = started.switchAt!;
    expect(when).toBeGreaterThan(1);
    let carried = false;
    for (let sec = .1; sec < when; sec += .05) {
      const worker = at(sec);
      if (worker.step && worker.holds === 'sheet') carried = true;
    }
    expect(carried).toBe(true);
    const owner = at(when);
    expect([owner.x, owner.y]).toEqual(leverAt(world === 'moon', true));
    expect(owner.doing?.kind).toBe('engage');
    const later = when + 5;
    const back = at(later);
    expect(back).toMatchObject({ x: home.x, y: home.y, place: 1 });
    const more = station(world, true, [{ ...one, done: 36 }], [], 20);
    const current = change(cast, started, more, later, true)!;
    expect(current).toMatchObject({ stepAt: later, switchAt: when, share: .75 });
    const finish = later + 1;
    const arrival = change(cast, current, ended, finish, true)!;
    expect(change(cast, arrival, ended, finish+1, true)?.resultAt).toEqual(finish);
    expect([0,2.5,4].map(offset => deliveredAt(arrival, finish+offset))).toEqual([undefined,1,undefined]);
    expect(clearFlight(arrival, world === 'moon', [back])).toBe(true);
    expect(clearFlight(arrival, world === 'moon', [])).toBe(false);
    expect(clearFlight(arrival, world === 'moon', [{ ...back, unheard: true }])).toBe(false);
    expect(clearFlight(arrival, world === 'moon', Array(7).fill(back))).toBe(false);
  });
}

it('whoever is in the middle of something of their own finishes it before they go to the lever', () => {
  let waited = 0;
  for (let sec = 5; sec < 100; sec += 5) {
    const cast = createCompany(groundFor(false, true)), them = () => cast.parts(sec).find(({ id }) => id === 1)!;
    cast.update([{ who: 0, place: 0, bearing: 'waiting', free: true }, { who: 1, place: 1, bearing: 'working', activity: 'read' }], 0, true, true);
    for (let t = 0; t < sec; t += 0.5) cast.parts(t);
    const before = them().doing?.kind, lever = leverAt(false, true), at = cast.loadPress(1, lever, 'right', sec);
    if (at === undefined) continue;
    expect(them().doing?.kind ?? 'gather').toBe(before ?? 'gather');
    if (before) waited++;
    expect(cast.parts(at).find(({ id }) => id === 1)).toMatchObject({ x: lever[0], y: lever[1], doing: { kind: 'engage' } });
  }
  expect(waited).toBeGreaterThan(0);
});

const lived: Place = { country: 'maple', dweller: 'fox', crew: 0 };
for (const moon of [false, true]) for (const phone of [false, true]) for (const place of [undefined, lived]) {
  const name = `${moon ? 'moon' : 'harbour'} ${phone ? 'phone' : 'desktop'}${place ? ', lived in' : ''}`;
  it(`${name}: anybody can get to the lever, over ground, and nobody goes through the machine`, () => {
    const ground = groundFor(moon, phone, place), chart = chartOf(ground), [x, y] = machineAt(moon, phone), lever = leverAt(moon, phone);
    const inIt = (a: number, b: number): boolean => Math.abs(a - x) < 20 && b > y - 11 && b < y + 3;
    expect(chart.canStand(...lever)).toBe(true);
    expect(hauntsOf(ground).filter(({ at }) => inIt(...at) || Math.abs(at[0] - x) < 28 && Math.abs(at[1] - y) < 8)).toEqual([]);
    for (let who = 0; who < 13; who++) {
      const cast = createCompany(ground);
      cast.update([...(who ? [{ who: 0, place: 0, bearing: 'waiting' as const, free: true }] : []), { who, place: who, bearing: 'working', activity: 'read' }], 0, true, true);
      cast.parts(0.08);
      const at = cast.loadPress(who, lever, 'right', 0.1);
      expect(at, `from place ${who}`).toBeDefined();
      for (let t = 0.1; t < at! + 12; t += 0.1) {
        const { x: a, y: b } = cast.parts(t).find(({ id }) => id === who)!;
        expect(inIt(a, b), `place ${who} at ${a},${b}`).toBe(false);
      }
    }
  });
}
