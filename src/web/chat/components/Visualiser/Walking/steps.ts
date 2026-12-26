/** How somebody on the way somewhere is drawn: which side of them shows, and where their feet are. */
import type { Face, Step } from '../Crew/actors';
import type { Point } from './ground';
import type { Trip } from './trip';

export interface View { view: NonNullable<Step['view']>; face: Face }
/** How much more of one direction than the other it takes to turn someone. */
const VIEW_HOLD = 1.5;
/** As far from under the body as a foot can be. */
const LEG = 8;
const smooth = (n: number): number => { const u = Math.min(1, Math.max(0, n)); return u * u * (3 - 2 * u); };

/** Which side of them shows on each step. It takes a clear change of direction to turn them, so a bend doesn't make anyone flicker. */
export function viewsOf(trip: Trip): View[] {
  const out: View[] = [];
  for (let i = 0; i < trip.at.length - 1; i++) {
    const [ax, ay] = trip.at[Math.max(0, i - 1)], [bx, by] = trip.at[Math.min(trip.at.length - 1, i + 2)];
    const dx = bx - ax, dy = (by - ay) * 1.2, last = out[i - 1];
    const sideways = last?.view === 'side' || last?.view === 'near' ? Math.abs(dx) * VIEW_HOLD > Math.abs(dy) : Math.abs(dx) > Math.abs(dy) * VIEW_HOLD;
    const face: Face = Math.abs(dx) < 3 && last ? last.face : dx < 0 ? 'left' : 'right';
    out.push({ view: sideways ? dy > Math.abs(dx) * 0.45 ? 'near' : 'side' : dy < 0 ? 'away' : 'forward', face });
  }
  return out;
}

/** The planted foot stays on its own pixel until the other has passed it. */
export function stepFor(trip: Trip, { step, u }: { step: number; u: number }, [x, y]: Point, view: Step['view']): Step {
  const count = trip.at.length - 1;
  const starts = (k: number): boolean => k === 0 || trip.stops.some(({ before }) => before === k);
  // Each foot comes down half a step ahead of the body, except to set off from and to stop at.
  const print = (k: number): Point => {
    if (k < 0) return trip.at[0];
    if (k >= count) return trip.at[count];
    if (starts(k)) return trip.at[k];
    return [(trip.at[k][0] + trip.at[k + 1][0]) / 2, (trip.at[k][1] + trip.at[k + 1][1]) / 2];
  };
  const [px, py] = print(step), [ax, ay] = starts(step) ? trip.at[step] : print(step - 1), ahead = step + 1 >= count || starts(step + 1) ? trip.at[step + 1] : print(step + 1);
  // From a standstill the foot leaves with the body, not ahead of it.
  const swing = starts(step) ? u ** 1.4 : smooth(u), lead = step % 2 ? -1 : 1;
  // Setting off, the body gets a whole step ahead of the foot it left. The heel comes with it once the leg is straight.
  const from = (fx: number, fy: number): Point => { const dx = Math.round(fx) - Math.round(x), dy = Math.round(fy) - Math.round(y), far = Math.hypot(dx, dy * 1.2), k = Math.min(1, LEG / (far || 1)); return [Math.round(dx * k), Math.round(dy * k)]; };
  const planted = from(px, py), moving = from(ax + (ahead[0] - ax) * swing, ay + (ahead[1] - ay) * swing);
  return { lead, rise: Math.round(Math.sin(Math.PI * u) * 3), view, feet: lead === 1 ? [moving, planted] : [planted, moving] };
}
