/**
 * Plans a whole walk before anyone sets off: which way, where each foot falls,
 * and when, so that it is clear of everyone from the first step to the last.
 * Whoever sets off later fits round those already walking. Nobody ever has to
 * be pushed aside, because nobody stops where another has to pass.
 */
import type { Doing, Leg } from '../Together/deeds';
import type { Point } from './ground';
import { APART, findWay, near, type Chart } from './route';

/** What walks are planned in, to the second. The scene is usually drawn more often. */
export const TICKS = 15;
/** One step, foot to foot. Nearly four a second is a brisk walk for legs this short. */
export const STEP = 4;
/** How far a step goes across the picture. It is less up and down it, because the ground is seen at a slant. */
const STRIDE = 13;
/** The furthest a step goes when it is also a step to one side. Past this the legs look stretched. */
const REACH = 16;
/** Someone who stops for others leaves them this much more room than it takes to pass. */
const COURTESY = 1.35;
const SLANT = 1.3;
/** On steps a foot goes to each tread, or to every other one where they are shallow. */
const TREAD = { quay: 6, moon: 8 };

export interface Trip {
  from: Point;
  to: Point;
  /** Where the body is at the end of each step. The first is where it starts. */
  at: Point[];
  /** The tick each step begins, and one more for the end of the last. */
  begins: number[];
  /** When they start to move, and when they are there. */
  leaves: number;
  arrives: number;
  /** Ticks spent standing on the way, and before setting off beyond what it takes to get ready. */
  stood: number;
  held: number;
  /** Who they are making way for at each stop, by the step it comes before, or what they have come there to do. */
  stops: Stop[];
  /** How they go and what they have with them, from the step it begins on. */
  legs?: readonly Leg[];
}
export interface Stop { before: number; from: number; to: number; for: number; doing?: Doing }
/** Someone already on the scene: where they are now and where they are going. */
export interface Walker { who: number; at: Point; trip: Trip | null }

const smooth = (u: number): number => u * u * (3 - 2 * u);
/** Where the body is part of the way through a step. The first after a stand eases in and the last before one eases out. */
function along([ax, ay]: Point, [bx, by]: Point, u: number, first: boolean, last: boolean): Point {
  const v = first && last ? smooth(u) : first ? u ** 1.6 : last ? 1 - (1 - u) ** 1.6 : u;
  return [ax + (bx - ax) * v, ay + (by - ay) * v];
}
/** When a step ends: as the next begins, or as they stop. */
const endOf = ({ begins, stops }: Trip, step: number): number => stops.find(({ before }) => before === step + 1)?.from ?? begins[step + 1];
/** Which step a trip is on, and how far through it. Null while they stand. */
export function stepAt(trip: Trip, tick: number): { step: number; u: number } | null {
  if (tick < trip.leaves || tick >= trip.arrives) return null;
  let step = trip.begins.length - 2;
  while (step > 0 && trip.begins[step] > tick) step--;
  const u = (tick - trip.begins[step]) / (endOf(trip, step) - trip.begins[step]);
  return u >= 1 ? null : { step, u };
}
export function bodyAt(trip: Trip, tick: number): Point {
  if (tick <= trip.leaves) return trip.from;
  if (tick >= trip.arrives) return trip.to;
  let step = trip.begins.length - 2;
  while (step > 0 && trip.begins[step] > tick) step--;
  const stands = (k: number): boolean => k === 0 || k === trip.at.length - 1 || trip.stops.some(({ before }) => before === k);
  return along(trip.at[step], trip.at[step + 1], Math.min(1, (tick - trip.begins[step]) / (endOf(trip, step) - trip.begins[step])), stands(step), stands(step + 1));
}
export const whereIs = ({ at, trip }: Walker, tick: number): Point => trip ? bodyAt(trip, tick) : at;

/** Straight lines between corners, as somebody would walk who can see where they are going. */
function pull(way: readonly Point[], clear: (x: number, y: number) => boolean): Point[] {
  const sees = ([ax, ay]: Point, [bx, by]: Point): boolean => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay));
    for (let i = 1; i < n; i++) if (!clear(ax + (bx - ax) * i / n, ay + (by - ay) * i / n)) return false;
    return true;
  };
  // The first and last bits may run over what stands at a place, so they stay as they are.
  const out: Point[] = [way[0]];
  let i = 1;
  while (i < way.length - 1) {
    out.push(way[i]);
    let j = way.length - 2;
    while (j > i + 1 && !sees(way[i], way[j])) j--;
    if (j <= i) break;
    i = j;
  }
  if (out[out.length - 1] !== way[way.length - 2]) out.push(way[way.length - 2]);
  out.push(way[way.length - 1]);
  return out.filter(([x, y], k) => k === 0 || Math.hypot(x - out[k - 1][0], y - out[k - 1][1]) > 0.5);
}

/** Close enough together to bend: a corner is walked round, not turned on. */
function bend(way: readonly Point[], clear: (x: number, y: number) => boolean): Point[] {
  const fine: Point[] = [];
  for (let i = 0; i < way.length - 1; i++) {
    const [ax, ay] = way[i], [bx, by] = way[i + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 3));
    for (let k = 0; k < n; k++) fine.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n]);
  }
  fine.push(way[way.length - 1]);
  let line = fine;
  for (let round = 0; round < 5; round++) line = line.map((p, i): Point => {
    if (i === 0 || i === line.length - 1) return p;
    const x = (line[i - 1][0] + 2 * p[0] + line[i + 1][0]) / 4, y = (line[i - 1][1] + 2 * p[1] + line[i + 1][1]) / 4;
    return clear(x, y) || !clear(p[0], p[1]) ? [x, y] : p;
  });
  return line;
}

/** How far over each lane is, from the walker's right to their left, and what a step in it costs beside one in the first. Everyone keeps right, so most people who meet simply pass. */
const LANES: readonly (readonly [side: number, cost: number])[] = [[2, 1.6], [1.5, 0.8], [1, 0], [0.5, 0.3], [0, 0.6], [-0.5, 1], [-1, 1.4], [-1.5, 2], [-2, 3]];
/** The one everybody starts in, and the middle of the way. */
const [RIGHT, MIDDLE] = [2, 4];

/** The same line moved over to one side, by as much as there is room for. */
function keepTo(side: number, line: readonly Point[], clear: (x: number, y: number) => boolean): Point[] {
  if (!side) return [...line];
  const [wide, deep] = [APART.x * 0.55 * side, APART.y * 0.55 * side];
  const normals = line.map((_, i): Point => {
    const [ax, ay] = line[Math.max(0, i - 3)], [bx, by] = line[Math.min(line.length - 1, i + 3)], d = Math.hypot(bx - ax, by - ay) || 1;
    return [-(by - ay) / d, (bx - ax) / d];
  });
  let room = line.map(([x, y], i) => {
    const ends = Math.min(1, i / 10, (line.length - 1 - i) / 10);
    for (let k = 10; k > 0; k--) if (clear(x + normals[i][0] * wide * k / 10 * ends, y + normals[i][1] * deep * k / 10 * ends)) return k / 10 * ends;
    return 0;
  });
  // Drift over gradually, and never further than any point nearby allows.
  room = room.map((_, i) => Math.min(...room.slice(Math.max(0, i - 2), i + 3)));
  for (let round = 0; round < 6; round++) room = room.map((k, i) => i === 0 || i === room.length - 1 ? k : Math.min(k, (room[i - 1] + k + room[i + 1]) / 3 + 0.02));
  return line.map(([x, y], i): Point => [x + normals[i][0] * wide * room[i], y + normals[i][1] * deep * room[i]]);
}

/** One way from place to place: where each step ends, in every lane. */
export interface Way { steps: number; at: readonly (readonly Point[])[]; /** Where there is no stopping, and where there is. */ shut: readonly boolean[]; stop: readonly boolean[] }

/** Splits the line into whole steps, shorter on a stair. */
function footfalls(chart: Chart, line: readonly Point[], lanes: readonly (readonly Point[])[]): Way {
  const tread = chart.ground.moon ? TREAD.moon : TREAD.quay;
  const paces = [0];
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i], on = chart.narrowAt((ax + bx) / 2, (ay + by) / 2);
    const stair = on > 0 && chart.ground.narrows[on - 1].kind === 'steps';
    // Round the outside of a corner is further, so it takes more steps.
    paces.push(paces[i - 1] + Math.max(...[RIGHT, MIDDLE].map((lane) => { const dx = lanes[lane][i][0] - lanes[lane][i - 1][0], dy = lanes[lane][i][1] - lanes[lane][i - 1][1]; return stair ? Math.hypot(dx, dy) / tread : Math.hypot(dx, dy * SLANT) / STRIDE; })));
  }
  const total = paces[paces.length - 1], steps = Math.max(2, Math.round(total)), at: Point[][] = lanes.map(() => []);
  for (let k = 0, i = 0; k <= steps; k++) {
    const want = total * k / steps;
    while (i < paces.length - 2 && paces[i + 1] < want) i++;
    const u = paces[i + 1] === paces[i] ? 0 : (want - paces[i]) / (paces[i + 1] - paces[i]);
    lanes.forEach((lane, j) => at[j].push([lane[i][0] + (lane[i + 1][0] - lane[i][0]) * u, lane[i][1] + (lane[i + 1][1] - lane[i][1]) * u]));
  }
  const shut = at[MIDDLE].map(([x, y]) => chart.narrowAt(x, y) > 0);
  return { steps, at, shut, stop: shut.map((is, k) => !is && k > 0 && shut.slice(k + 1, k + 4).includes(true)) };
}

/**
 * How to get from one place to another past everyone who may be standing at
 * theirs: straight there, and by way of anywhere there is to stand aside. The
 * same for the same places every time.
 */
export function waysTo(chart: Chart, from: Point, to: Point, others: readonly Point[]): Way[] {
  const clear = (x: number, y: number): boolean => chart.canStand(x, y) && !others.some(([a, b]) => near(x, y, a, b));
  const lineTo = (a: Point, b: Point): Point[] | null => { const way = findWay(chart, a, b, others); return way && bend(pull(way, clear), clear); };
  const lanes = (line: readonly Point[]): Way => footfalls(chart, line, LANES.map(([side]) => keepTo(side, line, clear)));
  const line = lineTo(from, to);
  if (!line) return [];
  const out = [lanes(line)];
  for (const { aside } of chart.ground.narrows.filter(({ area }) => line.some(([x, y]) => chart.narrowAt(x, y) > 0 && chart.ground.narrows[chart.narrowAt(x, y) - 1].area === area))) for (const bay of aside) {
    const there = lineTo(from, bay), on = lineTo(bay, to);
    // Not past the place they would be waiting to go through.
    if (!there || !on || there.some(([x, y]) => chart.narrowAt(x, y) > 0)) continue;
    const [a, b] = [lanes(there), lanes(on)];
    out.push({ steps: a.steps + b.steps, at: a.at.map((lane, i) => [...lane, ...b.at[i].slice(1)]), shut: [...a.shut, ...b.shut.slice(1)], stop: [...a.shut, ...b.shut.slice(1)].map((_, k) => k === a.steps) });
  }
  return out;
}
/** A step or two at the same place, back from the work or up to it. */
export const stepAcross = (chart: Chart, from: Point, to: Point): Way[] => [footfalls(chart, [from, to], LANES.map(() => [from, to]))];

/** Longest anyone is planned ahead for: well over the slowest walk with everyone else's to wait out first. */
const HORIZON = TICKS * 90;
/** Longest anyone is asked to stand aside on the way. Past this they are better off setting out later. */
const PATIENCE = TICKS * 3;
interface Moment { cost: number; step: number; lane: number; tick: number; came: Moment | null; waited: number; /** Whether they have already stopped for the narrow stretch ahead. One stop is enough: with no room they stay at work. */ rested: boolean }

/**
 * The soonest clear way through everyone else's plans. Someone who can't go yet
 * works on where they are. The one place to stop is at the foot or the top of a
 * narrow stretch, for somebody already coming through it, and not for long.
 */
function soonest({ steps, at, shut, stop }: Way, others: readonly Walker[], ready: number, pace: number, horizon: number): { trip: Trip; cost: number } | null {
  // A whole number of ticks on from `ready`, which may itself fall between two.
  const last = ready + Math.ceil(Math.max(0, ...others.map(({ trip }) => (trip?.arrives ?? 0) - ready))) + 1, known = new Map<number, boolean>();
  // Where everyone else will be, tick by tick, until the last of them has arrived.
  const [xs, ys] = [new Float32Array(others.length * (last - ready + 1)), new Float32Array(others.length * (last - ready + 1))];
  for (let t = ready; t <= last; t++) others.forEach((other, i) => { const [x, y] = whereIs(other, t), j = (t - ready) * others.length + i; xs[j] = x; ys[j] = y; });
  /** Who would be too close to someone standing here then. */
  const closeTo = (x: number, y: number, tick: number, room = 1): number => {
    const from = (Math.min(tick, last) - ready) * others.length;
    for (let i = 0; i < others.length; i++) if (near(x, y, xs[from + i], ys[from + i], room)) return i;
    return -1;
  };
  const key = (step: number, lane: number, tick: number): number => (step * LANES.length + lane) * 4096 + tick - ready;
  const isClear = (step: number, lane: number, next: number, tick: number, first: boolean, last: boolean): boolean => {
    const k = (key(step, lane, tick) * LANES.length + next) * 4 + (first ? 2 : 0) + (last ? 1 : 0);
    let found = known.get(k);
    if (found === undefined) {
      found = true;
      for (let i = 1; i <= pace && found; i++) found = closeTo(...along(at[lane][step], at[next][step + 1], i / pace, first, last), tick + i) < 0;
      known.set(k, found);
    }
    return found;
  };
  // Cheapest first, counting the steps still to go.
  const queue: Moment[][] = [], seen = new Set<number>();
  const add = (moment: Moment): void => { (queue[Math.round((moment.cost + (steps - moment.step) * pace) * 4)] ??= []).push(moment); };
  let end: Moment | null = null;
  add({ cost: 0, step: 0, lane: RIGHT, tick: ready, came: null, waited: 0, rested: false });
  search: for (let i = 0; i < queue.length; i++) for (const here of queue[i] ?? []) {
    const { step, lane, tick, cost, rested } = here, is = key(step, lane, tick) * 2 + (rested ? 1 : 0);
    if (seen.has(is)) continue;
    seen.add(is);
    const [x, y] = at[lane][step];
    if (step === steps) {
      // Somebody may still be due to pass here, or to leave.
      let clear = true;
      for (let t = tick; t <= last && clear; t++) clear = closeTo(x, y, t) < 0;
      if (!clear) continue;
      end = here;
      break search;
    }
    for (let next = Math.max(0, lane - 1); next <= Math.min(LANES.length - 1, lane + 1); next++) {
      const [bx, by] = at[next][step + 1];
      if (next !== lane && Math.hypot(bx - x, (by - y) * SLANT) > REACH) continue;
      if (isClear(step, lane, next, tick, step === 0 || here.waited > 0, step === steps - 1)) add({ cost: cost + pace + LANES[next][1] + (next === lane ? 0 : 0.5), step: step + 1, lane: next, tick: tick + pace, came: here, waited: 0, rested: rested && !shut[step] });
    }
    // Once everybody else has stopped, waiting longer changes nothing.
    if (tick - ready > horizon || tick > last) continue;
    if (step === 0) add({ cost: cost + 2, step, lane, tick: tick + 2, came: null, waited: here.waited + 2, rested });
    else if (stop[step] && !rested && isClear(step - 1, here.came!.lane, lane, tick - pace, step === 1 || here.came!.waited > 0, true)) {
      for (let wait = 2; wait <= PATIENCE && closeTo(x, y, tick + wait - 1, COURTESY) < 0 && closeTo(x, y, tick + wait, COURTESY) < 0; wait += 2) if (wait >= 8) add({ cost: cost + 2 + wait * 0.8, step, lane, tick: tick + wait, came: here, waited: wait, rested: true });
    }
  }
  if (!end) return null;
  const chain: Moment[] = [];
  for (let moment: Moment | null = end; moment; moment = moment.came) chain.unshift(moment);
  const begins: number[] = [], body: Point[] = [], stops: Trip['stops'] = [];
  let held = 0, stood = 0;
  for (const { step, lane, tick, waited } of chain) {
    // A stop ends on the step it began on, so the later of the two is when they go on.
    begins[step] = tick;
    body[step] = at[lane][step];
    if (!waited) continue;
    if (step === 0) held = waited;
    else {
      stood += waited;
      // Whoever is nearest of those on the move.
      const middle = tick - waited / 2, far = (other: Walker): number => { const [x, y] = whereIs(other, middle); return Math.hypot(x - body[step][0], (y - body[step][1]) * SLANT); };
      const met = others.filter(({ trip }) => trip && trip.leaves < middle && trip.arrives > middle).sort((a, b) => far(a) - far(b))[0];
      stops.push({ before: step, from: tick - waited, to: tick, for: met?.who ?? -1 });
    }
  }
  return { cost: end.cost, trip: { from: body[0], to: body[steps], at: body, begins, leaves: begins[0], arrives: end.tick, held, stood, stops } };
}

/** The best of the ways there. One that goes aside is only any good if it is for somebody. `horizon` is how long they would put up with, for somebody who can as well try again later. */
export function schedule(ways: readonly Way[], others: readonly Walker[], ready: number, pace = STEP, horizon = HORIZON): Trip | null {
  let best: ReturnType<typeof soonest> = null;
  // Somebody is staying where this ends, so there is no use in looking.
  if (ways.length > 0) { const [x, y] = ways[0].at[RIGHT][ways[0].steps]; if (others.some((other) => near(x, y, ...whereIs(other, Infinity)))) return null; }
  for (const way of ways) {
    const found = soonest(way, others, ready, pace, horizon);
    if (found && (!best || found.cost < best.cost) && (way === ways[0] || found.trip.stood)) best = found;
  }
  return best?.trip ?? null;
}

/** Off a boat first, or out of a door, and then on without a stop. */
export function prepend(off: readonly Point[], trip: Trip): Trip {
  const leaves = trip.leaves - off.length * STEP;
  return {
    ...trip, from: off[0], at: [...off, ...trip.at], begins: [...off.map((_, i) => leaves + i * STEP), ...trip.begins], leaves,
    stops: trip.stops.map((stop) => ({ ...stop, before: stop.before + off.length })),
    legs: trip.legs?.map((leg) => ({ ...leg, from: leg.from + off.length })),
  };
}
/** One trip and then another from where it ends, with a stop there for `who`, or for something to do. */
export function andThen(first: Trip, second: Trip, who: number, doing?: Doing): Trip {
  const n = first.at.length - 1, stops = second.stops.map((stop) => ({ ...stop, before: stop.before + n }));
  return {
    from: first.from, to: second.to, at: [...first.at, ...second.at.slice(1)], begins: [...first.begins.slice(0, n), ...second.begins],
    leaves: first.leaves, arrives: second.arrives, held: first.held, stood: first.stood + second.stood,
    stops: [...first.stops, { before: n, from: first.arrives, to: second.leaves, for: who, doing }, ...stops],
    legs: first.legs || second.legs ? [...first.legs ?? [], ...(second.legs ?? [{ from: 0, gait: 'walk' as const }]).map((leg) => ({ ...leg, from: leg.from + n }))] : undefined,
  };
}
/** As much of a trip as there is up to the end of one of its steps. */
export function cutAt(trip: Trip, steps: number): Trip {
  const arrives = endOf(trip, steps - 1);
  return { ...trip, to: trip.at[steps], at: trip.at.slice(0, steps + 1), begins: [...trip.begins.slice(0, steps), arrives], arrives, stops: trip.stops.filter(({ before }) => before < steps) };
}
