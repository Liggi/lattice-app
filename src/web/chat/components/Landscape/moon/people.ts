import { clamp, lerp } from '../art/engine';
import type { Brush, Point } from './brush';
import { alloy, outline } from './roofs';

interface Pose {
  /** Which of the four steps of a stride this is, or none while standing. */
  stride?: number;
  left?: boolean;
  carrying?: boolean;
  seated?: boolean;
}

/** One of the crew: a striped helmet, a dark visor and a lit seal at the neck, even this far off. */
export function figure(b: Brush, x: number, y: number, c: string, pearl = false, { stride, left = false, carrying = false, seated = false }: Pose = {}): void {
  const shell = pearl ? '#f8dfc2' : c;
  const way = left ? -1 : 1;
  const at = (hue: string, u: number, v: number, w = 1, h = 1): void => b.rect(hue, left ? x - u - w + 1 : x + u, y + v, w, h);
  b.oval('#120f2c88', x - 1, y, 4, 1);
  const lift = stride === 1 || stride === 3 ? 1 : 0;
  b.push(0, seated ? 1 : -lift);
  at(outline, -2, -6, 5, seated ? 5 : 4);
  at(shell, -1, -5, 3, 3);
  at(c, 0, -5, 1, 2);
  at(alloy, 0, -2);
  at(outline, -3, -10, 7, 4);
  at(outline, -2, -11, 5, 6);
  at(shell, -2, -10, 5, 3);
  at(pearl ? c : '#fff0cd', 0, -10, 1, 3);
  at(outline, 0, -9, 3, 2);
  at('#337998', 1, -9);
  at('#73f8e2', -2, -8, 1, 2);
  at('#45b9ae', -2, -6, 5);
  if (carrying) {
    at(outline, 2, -6, 5, 4);
    at('#e0a878', 3, -5, 3, 2);
  }
  b.pop();
  if (seated) at(outline, 1, -1, 3, 1);
  else {
    // Legs pass each other twice in a stride.
    const [near, far] = stride === undefined ? [-1, 1] : [[-2, 2], [-1, 0], [1, -1], [0, 1]][stride % 4];
    b.rect(outline, x + far * way, y - 2, 1, 2);
    b.rect(shell, x + near * way, y - 2 - (lift ? 1 : 0), 1, 2 + (lift ? 1 : 0));
  }
}

/** A way someone walks: the places they pass through, and how long they stop at either end, in seconds. */
export interface Round {
  way: Point[];
  rest: [here: number, there: number];
  /** Pixels a second. */
  pace: number;
  /** How far into it they are when the picture opens, in seconds. */
  from: number;
}

/** Where someone is on their round, there and back. */
export function along({ way, rest, pace, from }: Round, seconds: number): { x: number; y: number; left: boolean; walking: boolean; back: boolean } {
  const legs = way.slice(1).map(([x, y], i) => Math.hypot(x - way[i][0], (y - way[i][1]) * 1.6));
  const whole = legs.reduce((a, b) => a + b, 0),
    trip = whole / pace;
  const t = (seconds + from) % (rest[0] + rest[1] + 2 * trip);
  const back = t >= rest[0] + trip;
  const gone = back ? whole - clamp((t - rest[0] - trip - rest[1]) / trip) * whole : clamp((t - rest[0]) / trip) * whole;
  let i = 0,
    left = gone;
  while (i < legs.length - 1 && left > legs[i]) left -= legs[i++];
  const n = clamp(left / legs[i]);
  const [a, b] = [way[i], way[i + 1]];
  return { x: lerp(a[0], b[0], n), y: lerp(a[1], b[1], n), left: b[0] < a[0] !== back, walking: gone > 0 && gone < whole, back };
}
