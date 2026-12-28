/** Where there is room for what somebody takes out in front of them, and the way a courier goes from there. For the planner and the painter to share. */
import type { Face, Layout } from '../Crew/actors';
import { machineAt } from '../Jobs/places';
import type { Ground } from '../Walking/ground';
import { plan } from '../Quayside/places';
import type { Sent } from '@/utils/work-gestures';

/** How far into it whatever they are sending leaves their hands, in seconds. */
export const RELEASES: Record<Sent, number> = { handoff: 2.57, reply: 5.65 };

/** The coordinator's table and the ledger's desk are there already. */
export const needsStand = (place: number): boolean => place !== 0 && place !== 1;

/** What they take out reaches this far in front of them, in picture pixels, and somebody standing past it takes up this much more. */
const REACH = 46, HALF = 11;
/** The drawing goes on this far past the ground and still shows on a phone. */
const EDGE = 8;
/** Its telescope is drawn over whatever is held up behind it. */
const TELESCOPE = 9;
/**
 * The way they face for it: to their work, unless there is more in the way
 * there than behind them. Past the edge of the ground, or behind the machine
 * or the telescope, it would never be seen. Somebody else is only there some
 * of the time. It is taller than they are, so it hides whoever stands a little
 * further back.
 */
export function sideFor({ spots, moon, phone, near, map }: Pick<Ground, 'spots' | 'moon' | 'phone' | 'near' | 'map'>, place: number): Face {
  const [x, y, work] = spots[place], { width } = plan(phone), [mx, my] = machineAt(moon, phone, map);
  const inTheWay = (side: Face): number => {
    const d = side === 'right' ? 1 : -1, end = x + d * REACH, ahead = (at: number, half: number): boolean => (at - x) * d > 0 && (at - x) * d < REACH + half;
    const lost = end < -EDGE || end > width + EDGE || (place === TELESCOPE && side === work) || (!near && my >= y && my - y < 40 && ahead(mx, 17));
    return (lost ? 2 : 0) + Number(spots.some(([a, b], i) => i !== place && i < 13 && ahead(a, HALF) && b - y > -44 && b - y < 24));
  };
  const other = work === 'right' ? 'left' : 'right';
  // Neither of the two that have a table is ever turned from it.
  return needsStand(place) && inTheWay(other) < inTheWay(work) ? other : work;
}

/** Whether what two of them take out would be drawn over each other, going by the same reach and height as `sideFor`. */
export function wouldOverlap(ground: Parameters<typeof sideFor>[0], one: number, two: number): boolean {
  const span = (place: number): [number, number, number] => {
    const [x, y] = ground.spots[place];
    return sideFor(ground, place) === 'right' ? [x - HALF, x + REACH, y] : [x - REACH, x + HALF, y];
  };
  const [from, to, y] = span(one), [a, b, c] = span(two);
  return from < b && a < to && Math.abs(y - c) < 44;
}

/** How far up a courier climbs and how far it goes to be out of the picture, from somebody's feet. */
export interface Route { high: number; far: number }
/** Level with the ridge, over whatever stands in between, from wherever they are. */
const RIDGE = { harbour: { phone: 59, desktop: 37 }, moon: { phone: 46, desktop: 15 } };
export function routeFrom({ moon, phone }: Pick<Layout, 'moon' | 'phone'>, x: number, y: number, flip: boolean): Route {
  const { width, padX } = plan(phone);
  return { high: Math.max(40, y - 31 - RIDGE[moon ? 'moon' : 'harbour'][phone ? 'phone' : 'desktop']), far: (flip ? x : width - x) + padX + 10 };
}
