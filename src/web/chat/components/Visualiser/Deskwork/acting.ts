/** The web search, and what all five have in common. Drawn for somebody facing right, as everybody is before they are turned round. */
import { type Frame } from '../Crew/acting';
import type { Layout, Part } from '../Crew/actors';
import { grip } from '../Crew/crew';
import type { Hands } from '../Together/acting';
import { type Pen, light } from '../Quayside/paint';
import type { Gesture } from '@/utils/work-gestures';
import { LASTS } from '../Together/lasts';
import { needsStand } from './places';

import { ease, glass, ink, pose, snow } from './tools';
import { review, slack } from './readers';
import { fleet } from './fleet';

/** A little mechanical Earth. The map wraps round the spindle. Foreshorten
 * the two coasts as they drop over the edge instead of sliding a flat map. */
const coast = [
  '......................####....####...####...',
  '....########..##....###################.....',
  '..############....########################..',
  '.....######...........####.#######..####....',
  '......####...........####....####...##......',
  '......##.##........########...##...##.......',
  '.........##........########....##...........',
  '..........####......#####.......##.....#....',
  '........#######......####...........#####...',
  '.........#######......##............######..',
  '..........####........##...............#....',
  '..........###...............................',
  '.........##.................................',
];
function globe(p: Pen, t: number, moon: boolean): void {
  const { r, px, oval, line } = p;
  const metal = moon ? '#78f6ff' : '#ffcf64';
  const shift = 31 * ease(t, .72, 2.03) - 16 * ease(t, 2.58, 3.65) + 8 * ease(t, 3.87, 4.51);
  // A blue rim, two brass pivots and a sliver of reflected window light.
  oval(0, 0, 12, 12, ink); oval(0, 0, 11, 11, metal);
  oval(0, 0, 10, 10, ink); line(-4, 12, 5, -12, ink, 2);
  line(-5, 12, 5, -12, metal); r(4, -14, 4, 3, ink); r(5, -13, 2, 2, snow);
  oval(0, 0, 9, 9, '#438bef'); oval(-1, -1, 8, 8, '#2775c4');
  for (let y = -8; y <= 8; ++y) {
    const span = Math.sqrt(86 - y * y);
    const row = coast[Math.round((y + 8) * .75)];
    for (let x = -Math.floor(span); x <= span; ++x) {
      const longitude = Math.asin(x / span);
      const u = Math.floor(60 + longitude * 7 - shift + y * .22) % row.length;
      const sea = row[u] !== '#';
      const value = Math.sqrt(86 - y * y - x * x) - .38 * x - .6 * y;
      const tint = sea ? value < 3 ? '#284d91' : value < 8 ? '#197fca' : '#3ebbe7'
        : value < 4 ? '#18827c' : value < 8 ? '#33d498' : '#baff93';
      px(x, y, tint);
    }
  }
  r(-3, -8, 6, 1, '#cef8ff'); line(-7, -5, -5, -7, snow);
  r(-8, -4, 1, 3, '#9afaff'); px(6, 6, '#6efaff');
  r(-7, 7, 5, 1, '#c8fdff'); r(-2, 8, 5, 1, '#8aedff');
  r(-2, 11, 5, 3, ink); r(-1, 11, 3, 3, metal);
  r(-8, 14, 17, 2, ink); r(-7, 14, 15, 1, metal);
}

/** Out of the desk, a quick spin, follow it through a lens and wind it back
 * a little. Nothing leaves the desk when a search ends. */
function web(a: Part, f: Frame, moon: boolean, t: number): Hands {
  pose(f, t, [
    [0, 0, 0, 0, 0, 6, -7, -5, -7], [.3, 2, 2, 1, 1, 11, -10, 6, -7],
    [.68, 0, -1, 0, -1, 8, -9, 13, -21], [.93, 2, 0, 1, 0, 9, -13, 15, -14],
    [1.2, 0, 1, 0, 0, 10, -14, 10, -11], [1.54, 2, -1, 0, -1, 11, -18, 7, -10],
    [2.25, 3, -1, 0, -1, 15, -20, 8, -10], [2.58, 1, 0, -1, 0, 10, -15, 12, -12],
    [2.9, 1, -1, 1, -1, 9, -14, 13, -20], [3.19, 2, 0, 0, 0, 13, -14, 8, -10],
    [3.75, 3, 1, 1, 0, 15, -12, 10, -10], [4.09, 0, -1, 1, -1, 10, -17, 8, -9],
    [4.64, 1, -1, 1, -1, 12, -17, 7, -9], [4.9, 1, 0, 0, 0, 9, -11, 12, -13],
    [5.26, 2, 2, 1, 1, 11, -9, 10, -8], [5.6, 0, 0, 0, 0, 6, -7, -5, -7],
  ]);
  const up = ease(t, .25, .72) - ease(t, 4.8, 5.27);
  f.view = t > .57 && t < 4.86 ? 'side' : 'near';
  f.down = t < .54 || t > 4.95;
  f.gaze = f.down ? 1 : -1;
  f.foot = t > .58 && t < .91 || t > 2.67 && t < 3.04 ? 1 : 0;
  return { over: [], layers: {
    mid: p => {
      if (up === 0) return;
      p.g.save();
      p.g.beginPath(); p.g.rect(7, -48, 34, 39); p.g.clip();
      p.at(22, -25 + Math.round(29 * (1 - up)), false, () => globe(p, t, moon));
      p.g.restore();
    },
    last: p => {
      if (t > .73 && t < 5.07) {
        glass(p, ...f.wrist, 6, -7, moon);
        grip(p, a.id, ...f.wrist, moon);
      }
    },
  }, behind: p => light(p, 21, -21, 26, 26, '#5ddcff', .32 * up) };
}

/** What stands in front of somebody with no desk there: a small folding table, for what comes out of it to come from. `up` is how far it has been put up. */
function stand(p: Pen, moon: boolean, up: number): void {
  const { r, line, oval } = p, top = -Math.round(11 * up), half = Math.round(8 + 10 * up);
  if (up <= 0) return;
  oval(27, 1, 19, 3, '#140d3159');
  const [dark, mid, lit] = moon ? ['#33406c', '#6278a8', '#a9d7ea'] : ['#5c2f3d', '#94503f', '#e0925a'];
  for (const d of [-12, 12]) { line(27 + d, top + 4, 27 - d, 0, ink, 3); line(27 + d, top + 4, 27 - d, 0, mid); }
  r(27 - half, top, half * 2 + 1, 5, ink); r(28 - half, top + 1, half * 2 - 1, 3, dark); r(28 - half, top + 1, half * 2 - 1, 1, lit);
}

/** What somebody does with their hands for something that really happened. `t` is how far into it they are, in seconds. */
export function handwork(a: Part, f: Frame, layout: Layout, kind: Gesture, t: number): Hands {
  f.flip = a.face === 'left';
  f.blink = t < .12 || t > 2.31 && t < 2.45 || t > 4.75 && t < 4.86;
  f.smile = false;
  const { moon } = layout;
  const hands = kind === 'slack' ? slack(a, f, moon, t) : kind === 'pr' ? review(a, f, moon, t) : kind === 'web' ? web(a, f, moon, t) : fleet(a, f, layout, t, kind);
  if (!needsStand(a.place)) return hands;
  const { behind } = hands, up = ease(t, 0, .22) * (1 - ease(t, LASTS[kind] - .3, LASTS[kind]));
  return { ...hands, behind: (p) => { stand(p, moon, up); behind?.(p); } };
}
