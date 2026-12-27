import type { Pen } from '../Quayside/paint';
import { isSeated, type Part } from './actors';

// The colours of the arrow over their head (thoughts.ts), with an edge that shows on bright paving.
const harbour = { '#': '#1c1531', b: '#e2873d', o: '#ffd65e', '*': '#ffffd1' };
const moonlight = { '#': '#131936', b: '#2688ac', o: '#51deef', '*': '#c1ffff' };

/** The right half of the ring, from the middle of their shadow outwards. The left half mirrors it. */
const RING = [
  '########',
  'bbbbbbb####',
  '#######boo###',
  '       ###ooo##',
  '          ##o**#',
  '           ##**#',
  '          ##**o#',
  '        ##***o#',
  '########***oo#',
  '***********##',
  '********###',
  '########',
].flatMap((half, row) => [...([...half.slice(1)].reverse().join('') + half).matchAll(/([^ ])\1*/g)]
  .map(({ 0: run, 1: ink, index }) => ({ x: index - half.length + 1, y: row - 5, width: run.length, ink: ink as keyof typeof harbour })));

/**
 * The ring at the feet of whoever has their card open. It is on the ground, so it
 * goes over their shadow and under their boots. It is around where the boots stand,
 * which is a pixel over for somebody who is drawn the other way round.
 */
export function footmark(p: Pen, { x, y, place }: Part, flip: boolean, moon: boolean): void {
  const colours = moon ? moonlight : harbour, left = flip ? x - 1 : x, middle = y + (isSeated(place) ? 2 : 0);
  for (const run of RING) p.r(left + run.x, middle + run.y, run.width, 1, colours[run.ink]);
}
