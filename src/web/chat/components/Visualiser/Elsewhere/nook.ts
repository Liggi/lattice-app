/**
 * One person's own corner of a project's place, seen from nearer. The ground,
 * the light and whoever lives there are the project's, so near that only one
 * part of the giant fits. The person, what they work at and the things round
 * it are theirs.
 */
import type { Station } from '../Crew/actors';
import { bed } from '../Orbit/gardens';
import { desk as portDesk, display, readingRack, scan } from '../Orbit/furnish';
import { cargo, cell } from '../Orbit/apron';
import { deck, guide } from '../Orbit/quarry';
import { grove } from '../Orbit/gardens';
import { blooms, ivy, pot, tree, tuft } from '../Quayside/garden';
import { paving, wall } from '../Quayside/harbour';
import { barrel, crate, lamp, lattice, light, type Pen, type Studio } from '../Quayside/paint';
import { pathBoard, rug } from '../Quayside/residents';
import { copies, desk, easel, seat, shelf } from '../Quayside/work';
import { paperLantern } from './lands';
import type { Near } from '@/utils/project-places';
import { stump } from '../Camp/carving';
import { camp, flame } from '../Camp/tent';
import { CAMP } from '../Camp/places';

/** Where they stand, and what the view opens on. */
export const CLOSE = {
  phone: { x: 108, y: 204, left: 39, top: -16, width: 150, height: 285 },
  desktop: { x: 262, y: 196, left: 131, top: -36, width: 290, height: 270 },
} as const;
const AWAY: Station = [-2000, -2000, 'right'];
/** Everybody else's place is out of sight. The person is at the one that has their tools. */
export function nearStations(phone: boolean, { kit }: Near): Station[] {
  const { x, y } = CLOSE[phone ? 'phone' : 'desktop'];
  return Array.from({ length: 13 }, (_, place) => (place === kit ? [x + (kit === 9 ? 18 : -6), y, kit === 9 || kit === 2 ? 'left' : 'right'] : AWAY));
}
/** The kettle, which is on while a job of theirs runs: on a stove, or over the fire at a camp. */
export function stove(phone: boolean, alone = false): { x: number; y: number } {
  if (alone) { const [x, y] = CAMP[phone ? 'phone' : 'desktop'].fire; return { x, y }; }
  return phone ? { x: 160, y: 190 } : { x: 350, y: 182 };
}
/** A rug and a kettle for each of the thirteen, so that nobody in one project has another's. */
const HUES: readonly (readonly [edge: string, field: string, inner: string])[] = [
  ['#e8a060', '#8e3546', '#752f4b'], ['#7fd0c4', '#1f6a70', '#1a5460'], ['#ffd878', '#a06a24', '#80501f'], ['#d89ae0', '#66348a', '#4e276e'], ['#9cc8ff', '#2c4f98', '#23407e'],
  ['#f4e6c4', '#6c7898', '#505c80'], ['#b8f0c0', '#2f7a62', '#25624f'], ['#c4dc78', '#4a7034', '#3a5a2a'], ['#ffc0d0', '#b04a72', '#903a60'], ['#ffb090', '#b03a34', '#8e2c30'],
  ['#a8b0ff', '#3a3480', '#2c2866'], ['#ffa850', '#2c2a3c', '#201e2e'], ['#fff0a0', '#c08a2c', '#a07022'],
];

/** `front` draws only what stands before whoever lives at the back. */
export function nook(s: Studio, near: Near, moon: boolean, front = false): void {
  const { p, phone, padX } = s, { r } = p, { x, y } = CLOSE[phone ? 'phone' : 'desktop'], { look, kit, alone } = near, from = -padX, wide = p.w;
  const back = 122, edge = phone ? 262 : 252, spot = nearStations(phone, near)[kit];
  if (!front) {
    if (moon) deck(p, from - 20, back - 14, wide + 40, edge - back + 14, 6, 20, true);
    else { paving(p, from, back - 14, wide, edge - back + 14, true); wall(p, from, edge, wide, 22); for (let i = 0; i < wide / 34; i++) ivy(p, from + i * 34 + lattice(i, look) * 16, edge - 2, 10 + lattice(i, 3) * 10, 16); }
  }
  // The edge of the ground, in front of the giant.
  for (let i = 0; i * 11 < wide; i++) {
    const a = from + i * 11 + lattice(i, 5) * 6, b = back + lattice(i, 7) * 4;
    if (moon) grove(p, a, b + 1, 7 + lattice(i, 9) * 5, i % 3);
    else { tuft(p, a, b, 7 + lattice(i, 9) * 6, lattice(i, 3) > .7 ? 2 : 0); if (i % 3 === 1) blooms(p, a - 5, b + 4, 14, i % 2 === 0); }
  }
  const [sx, sy] = spot, hue = HUES[look];
  if (alone) camp(p, phone, moon, front);
  if (!front) {
    const w = kit === 9 ? 62 : 70, a = kit === 9 ? sx - 46 : kit === 2 ? sx - 42 : sx - 16;
    if (moon) { p.oval(a + w / 2, sy - 2, w * .62, 13, '#1d1c3a'); p.oval(a + w / 2, sy - 3, w * .62 - 1, 12, hue[0]); p.oval(a + w / 2, sy - 3, w * .62 - 3, 10, hue[1]); p.oval(a + w / 2, sy - 3, w * .62 - 6, 8, hue[2]); }
    else rug(p, a, sy - 15, w, hue);
  }
  furniture(p, moon, sx, sy, kit);
  if (alone) { if (!front) { const [a, b] = CAMP[phone ? 'phone' : 'desktop'].stump; stump(p, a, b, moon); }
    return;
  }
  // What they keep about them.
  const L = phone ? 52 : 160, M = phone ? 176 : 372;
  if (moon) {
    guide(p, x - (phone ? 46 : 66), y + 6, 16); guide(p, x + (phone ? 66 : 104), y - 22, 12);
    if (look % 2) { cargo(p, L - 4, y - 28, look % 3 === 0); cell(p, L + 13, y - 31); } else bed(p, L - 22, y - 26, 32, look % 4 === 0);
    if (look % 3 === 0) { cargo(p, M + 4, y + 30, true); cargo(p, M - 14, y + 36); } else bed(p, M - 18, y + 38, 36, true, true);
    if (!phone) { bed(p, 118, y + 34, 44, false, true); cell(p, 400, y - 34); grove(p, 424, y + 6, 20, 1); grove(p, 122, y - 18, 18, 0); }
  } else {
    lamp(p, x - (phone ? 46 : 66), y + 6, 19); lamp(p, x + (phone ? 66 : 104), y - 24, 15);
    if (look % 2) { barrel(p, L - 2, y - 30); crate(p, L + 15, y - 33); } else { pot(p, L - 6, y - 32, true); pot(p, L + 7, y - 35); }
    if (look % 3 === 0) { crate(p, M + 2, y + 32); barrel(p, M - 14, y + 38); } else { pot(p, M, y + 32, true); tuft(p, M - 12, y + 40, 9, 0); blooms(p, M - 20, y + 42, 16, look % 2 === 0); }
    if (look % 3 === 1) copies(p, L - 6, y + 44, 3); else if (look % 3 === 2) seat(p, L - 2, y + 48);
    if (!phone) { crate(p, 402, y - 34); barrel(p, 388, y - 30); tree(p, 424, y - 6, 24, 2); tree(p, 112, y - 14, 26, 0); seat(p, 210, y + 40); tuft(p, 150, y + 44, 12, 0); blooms(p, 146, y + 46, 22, true); }
  }
  const at = stove(phone);
  p.oval(at.x, at.y, 9, 3, '#17153377'); r(at.x - 6, at.y - 11, 13, 11, '#1a1730'); r(at.x - 5, at.y - 10, 11, 9, moon ? '#56688c' : '#5a4654'); r(at.x - 5, at.y - 10, 11, 1, moon ? '#a8bcd4' : '#a88078'); r(at.x - 3, at.y - 7, 7, 4, '#2a1a2c');
  p.oval(at.x, at.y - 14, 5, 4, '#1a1730'); p.oval(at.x, at.y - 14, 4, 3, hue[0]); r(at.x - 2, at.y - 18, 4, 2, '#1a1730'); r(at.x + 4, at.y - 16, 3, 2, '#1a1730'); r(at.x - 3, at.y - 16, 3, 1, '#fff0d0');
  if (!moon && look % 5 === 3) paperLantern(p, x + (phone ? 66 : 104), y - 14, 5, ['#ff4a8a', '#ff9cba', '#fff0e8'], .3);
}

function furniture(p: Pen, moon: boolean, x: number, y: number, kit: number): void {
  if (moon) {
    if (kit === 1) portDesk(p, x + 23, y + 1, 28, 'ledger');
    else if (kit === 5) display(p, x + 21, y, 24, true);
    else if (kit === 7) portDesk(p, x + 27, y, 36, 'ink');
    else if (kit === 11) scan(p, x + 22, y - 1);
    else if (kit === 2) { readingRack(p, x - 42, y - 4, 35); portDesk(p, x + 26, y + 2, 28, 'ink'); }
    return;
  }
  if (kit === 1) desk(p, x + 21, y + 1, 28, 'read');
  else if (kit === 5) easel(p, x + 19, y + 1);
  else if (kit === 7) desk(p, x + 27, y - 1, 36, 'chart');
  else if (kit === 11) pathBoard(p, x, y);
  else if (kit === 2) { shelf(p, x - 44, y - 5, 34); desk(p, x + 25, y + 1, 28, 'read'); }
}
/** Steam from the kettle, and its fire, while a job of theirs runs. */
export function simmer({ p, phone }: Studio, running: boolean, sec: number | null, { near, moon }: { near?: Near; moon: boolean }): void {
  if (near?.alone) { const { x, y } = stove(phone, true); flame(p, x, y, sec ?? 1, moon, running); return; }
  if (!running) return;
  const { x, y } = stove(phone), t = sec ?? 1;
  p.r(x - 2, y - 6, 5, 2, '#ff8a30'); p.r(x - 1, y - 6, 2, 1, '#ffe08a'); light(p, x, y - 4, 18, 12, '#ff7a28', .5 + .12 * Math.sin(t * 7));
  for (let i = 0; i < 8; i++) { const u = (t * .32 + i / 8) % 1; p.g.globalAlpha = .55 * Math.sin(u * Math.PI); p.oval(x + 7 + Math.sin(u * 7 + i) * 3 + u * 5, y - 18 - u * 24, 1 + u * 4, 1 + u * 3, '#e8eef4'); }
  p.g.globalAlpha = 1;
}
