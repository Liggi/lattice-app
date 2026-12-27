import { type Frame, path, clamp01 } from '../Crew/acting';
import { type Pen } from '../Quayside/paint';

export const ink = '#16162f', snow = '#fffee3', coin = '#ffbc54', copper = '#a35334';
export const ease = (t: number, a: number, b: number): number => {
  const u = clamp01((t - a) / (b - a));
  return u * u * (3 - 2 * u);
};
type Pose = readonly [at: number, lean: number, lift: number, turn: number, tilt: number, handX: number, handY: number, offX: number, offY: number];
export function pose(f: Frame, t: number, keys: Pose[]): void {
  const [lean, lift, turn, tilt, x, y, u, v] = path(t, keys);
  Object.assign(f, { lean, lift, turn, tilt, wrist: [x, y], free: [u, v] });
}

export function glass(p: Pen, x: number, y: number, dx: number, dy: number, moon: boolean): void {
  const { line, oval, r, px } = p;
  const u = x + dx, v = y + dy;
  line(x - 1, y - 1, u - 1, v - 1, ink, 4);
  line(x, y, u, v, moon ? '#3b889f' : copper, 2);
  line(x, y, u, v, moon ? '#98ffff' : coin);
  oval(u, v, 6, 6, ink); oval(u, v, 5, 5, moon ? '#96ffff' : coin);
  oval(u, v, 4, 4, '#192441'); oval(u, v, 3, 3, '#80ebffa8');
  r(u - 3, v - 1, 1, 2, snow); r(u - 2, v - 2, 2, 1, snow);
  px(u + 2, v + 1, '#b3f6ff');
}
