/** The shuttle in the air and on its way down, and the door it opens once it is on the ground. */
import type { Layout } from '../Crew/actors';
import { shade } from '../Crew/weather';
import { paintDoor } from '../Orbit/hatch';
import { padAt, shipFor } from '../Orbit/shuttle';
import { portFor } from '../Orbit/spaceport';
import { lattice, light, studio, type Pen } from '../Quayside/paint';
import { SETTLES, doorAt, ease, flightAt, type Ride } from './ride';

const cold = '#49efee', frost = '#eaffff';

/** The ship by itself, cut out of the ground it stands on and so in the very light it has there. */
const ships = new Map<boolean, Pen>();
function shipOf(layout: Layout): Pen {
  let ship = ships.get(layout.phone);
  if (!ship) {
    const { p, padX, padY } = studio(layout.phone), { x, y, left, top } = padAt(layout.phone);
    p.g.drawImage(portFor(layout.phone).ground, -padX, -padY);
    shade(p, layout);
    ships.set(layout.phone, ship = shipFor(layout.phone));
    ship.g.globalCompositeOperation = 'source-in';
    ship.g.drawImage(p.canvas, -(padX + x + left), -(padY + y + top));
    ship.g.globalCompositeOperation = 'source-over';
  }
  return ship;
}

/** What there is to see of it at `sec` beyond the parked one, over the pad with that or, until it has landed, over the empty one. `riders` draws whoever is still in it. */
export function paintShuttle(p: Pen, layout: Layout, ride: Ride, sec: number, riders: () => void): void {
  const { phone, signal, docks } = ride, ship = shipOf(layout), { x, y, k, left, top, middle } = padAt(phone), { g, oval, r, px, poly } = p;
  const at = flightAt(ride, sec), landed = sec - docks;
  // The pad answers the signal outward in pairs, and goes back to its own lights once they are down.
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, on = ease((sec - signal - 0.1 - Math.abs(i - 6) * 0.07) / 0.12) * (1 - ease((landed - 0.2) / 0.5));
    if (on === 0) continue;
    const bx = x + (76 * k - 3) * Math.cos(a), by = y - 2 + (33 * k - 2) * Math.sin(a);
    light(p, bx, by, 15, 12, cold, 0.8 * on); r(bx - 2, by, 5, 2, cold); px(bx, by, frost);
  }
  if (!at) return;
  const sx = Math.round(x + at.x), sy = Math.round(y + at.y), jets = [[-33, -9], [29, 17]] as const;
  if (!at.standing) {
    // The same shade it stands in, smaller and further off the higher it goes.
    const near = (1 - at.high) ** 1.4;
    if (near > 0.04) {
      oval(x - 6 + at.high * 27, y + 2, 55 * k * near, 22 * k * near, '#09143282');
      oval(x - 10 + at.high * 23, y + 3, 46 * k * near, 16 * k * near, '#090e2794');
    }
  }
  for (const [dx, dy] of jets) {
    const jx = sx + dx * k, jy = sy + dy * k, long = Math.round((20 + Math.sin(sec * 35) * 3) * at.power * Math.min(1, 0.35 + at.high * 5));
    if (at.power > 0) light(p, x + dx * k, y + dy * k, 42, 11, '#3af5ff', at.power * (1 - at.high) * 0.9);
    if (long < 2) continue;
    light(p, jx, jy, 25 * k, 41 * k, '#17e8ff', at.power * 0.85);
    poly('#46ffff76', jx - 8 * k, jy, jx + 8 * k, jy, jx + 4 * k, jy + long * 0.75, jx, jy + long + 3, jx - 5 * k, jy + long * 0.75);
    poly('#f5ffffee', jx - 5 * k, jy, jx + 5 * k, jy, jx, jy + long * 0.89);
  }
  if (!at.standing) {
    p.add(ship, sx + left, sy + top);
    fans(p, sx, sy, k, sec, 2.4 + at.power * 9, 0.3 + at.power * 0.6);
    light(p, sx + 45 * k, sy - 22 * k, 11, 11, '#ff394a', Math.max(0, Math.sin(sec * 4)) ** 9);
  }
  // What it blows off the pad goes out along the ground.
  if (!ride.parked) for (let i = 0; i < 56; i++) {
    const u = (landed + 0.3 - lattice(i, 11) * 0.31) / 0.85;
    if (u < 0 || u > 1) continue;
    g.globalAlpha = 0.45 * (1 - u) * Math.sin(Math.PI * Math.sqrt(u));
    oval(x + (i % 2 ? -1 : 1) * k * (22 + u * (21 + lattice(i, 23) * 31)), y + 6 + k * (lattice(i, 15) * 11 - 10 * u * u), 3 + 9 * u, 2 + 5 * u, i % 3 ? '#aceafb' : '#ffefcc');
  }
  g.globalAlpha = 1;
  if (landed < SETTLES) return;
  const mx = x + left + middle.x, my = y + top + middle.y;
  p.at(mx, my, false, () => paintDoor(p, phone, doorAt(ride, sec), ship, middle, () => { g.translate(-mx, -my); riders(); }));
}

function fans(p: Pen, sx: number, sy: number, k: number, sec: number, fast: number, bright: number): void {
  for (const [dx, dy] of [[-33, -40], [29, -4]]) {
    const x = sx + dx * k, y = sy + dy * k;
    for (let i = 0; i < 4; i++) {
      const a = sec * fast + i * Math.PI / 2;
      p.line(x + Math.cos(a) * 2 * k, y + Math.sin(a) * k, x + Math.cos(a) * 6 * k, y + Math.sin(a) * 3 * k, '#9cfafa99');
    }
    light(p, x, y, 16 * k, 10 * k, cold, bright);
    p.r(x - 1, y, 3, 1, frost);
  }
}
