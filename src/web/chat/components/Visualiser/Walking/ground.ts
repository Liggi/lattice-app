/**
 * Where people can put their feet in each of the four drawings, what stands in
 * the way, and where everybody's places are. All in picture pixels, at the
 * feet. Nothing here draws a picture: `draw` only says what each thing looks
 * like, so that someone behind it can be hidden by it.
 */
import { cargo, cell, crawler } from '../Orbit/apron';
import { desk as port_desk, display, readingRack, scan } from '../Orbit/furnish';
import { bed } from '../Orbit/gardens';
import { stations as portStations } from '../Orbit/places';
import { bridge as portBridge, guide, steps as portSteps } from '../Orbit/quarry';
import type { Station } from '../Crew/actors';
import { blooms, pot, tuft } from '../Quayside/garden';
import { bridge as quayBridge, stairs } from '../Quayside/harbour';
import { canopy } from '../Quayside/houses';
import { barrel, crate, lamp, post, type Pen } from '../Quayside/paint';
import { stations as quayStations } from '../Quayside/places';
import { pathBoard } from '../Quayside/residents';
import { desk, easel, rack, seat, shelf } from '../Quayside/work';
import { nearStations } from '../Elsewhere/nook';
import { machineAt, PLANKS } from '../Jobs/places';
import type { Place } from '@/utils/project-places';
import type { PackMap } from '../Packs/pack';
import { CAMP, tentAt } from '../Camp/places';
import { stump } from '../Camp/carving';
import { tent } from '../Camp/tent';

export type Point = readonly [x: number, y: number];
export type Poly = readonly Point[];
/** What it stands on, from back to front, and how it is drawn. */
export interface Thing { name: string; x0: number; x1: number; y0: number; y1: number; draw?: (p: Pen) => void }
/** A stretch with no room to stop on, how a foot falls there, and where to stand aside for somebody coming through it. */
export interface Narrow { name: string; area: Poly; kind: 'steps' | 'bridge'; aside: readonly Point[] }
export interface Ground {
  moon: boolean;
  phone: boolean;
  /** Something large lies along the back of it, in place of the clock house or the terminal and its door. */
  lived?: boolean;
  /** One person's own corner, where nobody goes anywhere. */
  near?: boolean;
  width: number;
  height: number;
  /** Any of these will do. They overlap where one leads to another. */
  floor: readonly Poly[];
  narrows: readonly Narrow[];
  things: readonly Thing[];
  /** Everybody's places, as the scene has them. */
  spots: readonly Station[];
  map?: PackMap;
}

const box = (x0: number, y0: number, x1: number, y1: number): Poly => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const thing = (name: string, x: number, y: number, half: number, deep: number, draw?: (p: Pen) => void): Thing => ({ name, x0: x - half, x1: x + half, y0: y - deep, y1: y, draw });

const aLamp = (x: number, y: number, tall: number): Thing => thing('lamp', x, y, 3, 2, (p) => lamp(p, x, y, tall));
const aPot = (x: number, y: number, pink = false): Thing => thing('pot', x, y, 5, 4, (p) => pot(p, x, y, pink));
const aBarrel = (x: number, y: number): Thing => thing('barrel', x, y, 7, 6, (p) => barrel(p, x, y));
const aCrate = (x: number, y: number): Thing => thing('crate', x, y, 8, 7, (p) => crate(p, x, y));
const aDesk = (x: number, y: number, w: number, kind: 'chart' | 'read'): Thing => thing('desk', x, y, w / 2, 9, (p) => desk(p, x, y, w, kind));
const aBoard = ([x, y]: Station): Thing => ({ name: 'path board', x0: x + 8, x1: x + 34, y0: y - 5, y1: y, draw: (p) => pathBoard(p, x, y) });
const aGuide = (x: number, y: number, tall = 11): Thing => thing('lamp', x, y, 3, 2, (p) => guide(p, x, y, tall));
const aCargo = (x: number, y: number): Thing => ({ name: 'cargo', x0: x - 10, x1: x + 11, y0: y - 8, y1: y + 2, draw: (p) => cargo(p, x, y) });
const aCell = (x: number, y: number): Thing => thing('cell', x, y, 7, 5, (p) => cell(p, x, y));
const aBed = (x: number, y: number, w: number): Thing => ({ name: 'flower bed', x0: x, x1: x + w, y0: y - 10, y1: y + 1, draw: (p) => bed(p, x, y, w) });
const aPortDesk = (x: number, y: number, w: number, kind: 'ledger' | 'ink' | 'empty'): Thing => thing('desk', x, y, w / 2, 10, (p) => port_desk(p, x, y, w, kind));
/** The table and the easel's sheet are drawn with their people, so only their feet count here. */
const legs = (name: string, x0: number, x1: number, y0: number, y1: number): Thing => ({ name, x0, x1, y0, y1 });

const aMachine = (moon: boolean, phone: boolean): Thing => { const [x, y] = machineAt(moon, phone); return legs('machine', x - 17, x + 17, y - 11, y); };

/** The near rail of either bridge, which hides the feet of whoever crosses. */
const quayRail = (x: number, y: number, w: number): Thing => ({ name: 'rail', x0: 0, x1: -1, y0: 0, y1: y + 24, draw: (p) => {
  p.g.save();
  p.g.beginPath();
  for (let i = -3; i < w + 4; i++) p.g.rect(x + i, y - Math.round(Math.sin(Math.PI * Math.min(w, Math.max(0, i)) / w) * 6) + 17, 1, 13);
  p.g.clip();
  quayBridge(p, x, y, w);
  p.g.restore();
} });
const portRail = (x: number, y: number, w: number): Thing => ({ name: 'rail', x0: 0, x1: -1, y0: 0, y1: y + 23, draw: (p) => {
  p.g.save();
  p.g.beginPath();
  for (let i = -4; i < w + 5; i++) p.g.rect(x + i, y - Math.round(5 * Math.sin(Math.PI * Math.min(w, Math.max(0, i)) / w)) + (i < 5 || i > w - 6 ? 8 : 20), 1, 24);
  p.g.clip();
  portBridge(p, x, y, w);
  p.g.restore();
} });
/** The two posts at the foot of the steps, which stand in front of whoever is on them. */
const posts = (x: number, y: number, w: number, tall: number, draw: (p: Pen) => void): Thing => ({ name: 'posts', x0: 0, x1: -1, y0: 0, y1: y, draw: (p) => {
  p.g.save();
  p.g.beginPath();
  for (const at of [x - 5, x + w - 3]) p.g.rect(at, y - tall, 9, tall);
  p.g.clip();
  draw(p);
  p.g.restore();
} });
const quayPosts = (x: number, y: number, w: number): Thing => posts(x, y + 30, w, 8, (p) => stairs(p, x, y, w, 5));
const portPosts = (x: number, y: number, w: number): Thing => posts(x, y + 26, w, 5, (p) => portSteps(p, x, y, w));
/** What is walked on between a bridge's two rails, following its arch. */
const arch = (x: number, w: number, rise: number, back: number, front: number, over = 9): Poly => {
  const at = (i: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, i))) * rise;
  const along = [-over / w, 0, .15, .3, .5, .7, .85, 1, 1 + over / w];
  return [...along.map((i): Point => [x + i * w, back - at(i)]), ...along.reverse().map((i): Point => [x + i * w, front - at(i)])];
};

function quayWide(lived: boolean): Ground {
  const at = quayStations(false);
  return {
    moon: false, phone: false, lived, width: 552, height: 336,
    floor: [
      box(12, 114, 298, 171), box(PLANKS.x0, PLANKS.y0 + 2, PLANKS.x1, PLANKS.y1), arch(302, 85, 6, 157, 167), box(391, 132, 545, 196), box(403, 190, 502, 250), box(353, 243, 447, 273),
      box(181, 165, 203, 214), [[78, 207], [272, 207], [272, 247], [233, 247], [233, 267], [44, 267], [44, 240], [78, 240]],
    ],
    narrows: [{ name: 'steps', kind: 'steps', area: box(178, 174, 206, 205), aside: [[222, 214], [160, 158]] }, { name: 'bridge', kind: 'bridge', area: box(300, 140, 389, 178), aside: [] }],
    things: [
      thing('shelves', 25, 145, 20, 10, (p) => shelf(p, 6, 144, 38)), aPot(30, 170, true), aLamp(66, 176, 17), aDesk(106, 150, 28, 'read'), aLamp(115, 137, 0),
      thing('bench', 182, 137, 10, 11, (p) => seat(p, 181, 137)), aPot(156, 176), aPot(168, 172), thing('bush', 48, 171, 9, 5, (p) => { tuft(p, 48, 170, 8, 0); blooms(p, 46, 170, 14, false); }),
      legs('plan table', 238, 279, 145, 159), aLamp(243, 116, 16), aPot(264, 119), aBarrel(283, 119), legs('garden', 288, 300, 105, 120),
      aMachine(false, false), quayRail(302, 150, 85), quayPosts(170, 175, 43),
      thing('bush', 411, 131, 9, 9, (p) => { tuft(p, 411, 127, 8, 0); blooms(p, 405, 129, 12, false); }), aBoard(at[11]),
      aBarrel(525, 150), aCrate(542, 148), aCrate(521, 165), aLamp(508, 202, 17), thing('flowers', 521, 201, 14, 6),
      legs('telescope', 415, 433, 221, 230), aCrate(487, 219), aBarrel(473, 220), aBarrel(480, 234), aLamp(493, 246, 10), thing('post', 402, 233, 3, 2, (p) => post(p, 402, 233, 11)), aLamp(351, 279, 13),
      { ...thing('stall', 38, 228, 33, 24, (p) => canopy(p, 6, 228, 64)) }, aCrate(39, 227), aBarrel(27, 235),
      thing('rack', 111, 217, 23, 7, (p) => rack(p, 91, 217, 40)), thing('easel', 78, 257, 10, 6, (p) => easel(p, 78, 256)), aDesk(181, 252, 36, 'chart'),
      aPot(107, 265), aLamp(125, 270, 15), aLamp(227, 269, 18), aBarrel(249, 220), aBarrel(264, 226), aCrate(247, 239),
    ],
    spots: at,
  };
}

function quayTall(lived: boolean): Ground {
  const at = quayStations(true);
  return {
    moon: false, phone: true, lived, width: 228, height: 392,
    floor: [
      box(8, 100, 143, 154), [[130, 146], [143, 146], [147, 156], [156, 158], [156, 168], [149, 167], [140, 155], [130, 154]], arch(149, 39, 6, 159, 169, 3), box(191, 140, 222, 196), box(166, 190, 222, 236), box(167, 230, 207, 349),
      box(83, 146, 97, 188), [[8, 208], [28, 183], [143, 183], [143, 264], [122, 264], [122, 312], [84, 312], [84, 271], [8, 271]], box(83, 310, 207, 349),
    ],
    narrows: [{ name: 'steps', kind: 'steps', area: box(79, 153, 101, 183), aside: [[117, 188]] }, { name: 'bridge', kind: 'bridge', area: box(147, 146, 188, 178), aside: [] }],
    things: [
      thing('shelves', 5, 120, 15, 10, (p) => shelf(p, -9, 119, 29)), aPot(12, 147, true), aLamp(30, 155, 13), aDesk(79, 142, 25, 'read'), thing('bench', 134, 138, 10, 11, (p) => seat(p, 133, 138)),
      legs('newel', 71, 72, 146, 151), legs('newel', 108, 109, 146, 151),
      aMachine(false, true), quayRail(147, 156, 41), quayPosts(72, 153, 34), aBoard(at[11]), aBarrel(226, 192), aBarrel(219, 219), aLamp(162, 276, 15), legs('telescope', 158, 176, 294, 303), thing('post', 211, 302, 3, 2, (p) => post(p, 211, 302)),
      aCrate(191, 339), aCrate(202, 346), aLamp(211, 350, 13), aLamp(80, 352, 15), thing('post', 124, 284, 3, 2, (p) => post(p, 124, 284, 7)), thing('post', 80, 284, 3, 2, (p) => post(p, 80, 284, 7)),
      thing('stall', 1, 205, 24, 20, (p) => canopy(p, -23, 205, 48)), thing('rack', 46, 202, 16, 7, (p) => rack(p, 32, 202, 29)), thing('easel', 49, 251, 10, 6, (p) => easel(p, 49, 250)),
      legs('plan table', 78, 118, 199, 213), aDesk(105, 258, 32, 'chart'), aPot(17, 267), aBarrel(55, 285), aLamp(64, 285, 16),
      thing('bush', 136, 280, 11, 13, (p) => { tuft(p, 135, 277, 9, 0); blooms(p, 132, 274, 13, false); }),
    ],
    spots: at,
  };
}

function portWide(lived: boolean): Ground {
  const at = portStations(false);
  return {
    moon: true, phone: false, lived, width: 552, height: 336,
    floor: [
      [[8, 128], [317, 128], [322, 184], [312, 196], [8, 196]], arch(323, 72, 5, 157, 167), [[394, 146], [532, 146], [532, 206], [543, 218], [543, 293], [370, 293], [358, 281], [358, 228], [372, 214], [394, 214]],
      box(166, 192, 184, 228), [[8, 224], [282, 224], [282, 274], [270, 290], [8, 290]],
    ],
    narrows: [{ name: 'steps', kind: 'steps', area: box(160, 197, 190, 224), aside: [[203, 230], [206, 180]] }, { name: 'bridge', kind: 'bridge', area: box(321, 140, 397, 178), aside: [] }],
    things: [
      thing('shelves', 18, 154, 18, 10, (p) => readingRack(p, 1, 153, 35)), aCargo(3, 168), aBed(12, 202, 41), aGuide(60, 183, 17), aPortDesk(101, 167, 28, 'ledger'), aGuide(118, 154, 12),
      thing('bench', 164, 150, 11, 11, (p) => port_bench(p, at[4])), aBed(197, 202, 20), aPortDesk(260, 186, 40, 'empty'), aBed(287, 199, 29), aGuide(284, 153, 15),
      legs('garden', 297, 330, 110, 130), portRail(323, 150, 72), portPosts(153, 198, 42),
      aMachine(true, false), aGuide(476, 175, 11), { ...thing('path screen', 520, 179, 11, 7, (p) => scan(p, 520, 178)) }, aGuide(539, 214, 17),
      aCargo(518, 231), aCargo(511, 240), aCargo(530, 246), { name: 'cart', x0: 490, x1: 535, y0: 257, y1: 275, draw: (p) => crawler(p, 512, 271) }, aCell(466, 250), aCell(479, 246), legs('cable', 451, 500, 252, 277),
      legs('telescope', 386, 404, 239, 248), aGuide(360, 286, 14), aGuide(457, 300, 11), aBed(461, 300, 53),
      thing('chart', 98, 225, 20, 7, (p) => display(p, 98, 224, 40)), thing('easel', 77, 267, 13, 6, (p) => display(p, 77, 266, 24, true)), aPortDesk(196, 278, 36, 'ink'),
      aCargo(252, 243), aCell(269, 236), aCargo(266, 249), aCargo(14, 264), aCargo(24, 279), aCell(6, 282), legs('garden', 0, 27, 218, 238), aGuide(46, 230, 15), aGuide(102, 291, 13),
      aBed(114, 296, 34), aBed(239, 295, 39), aGuide(238, 296, 13), aGuide(279, 276, 11),
    ],
    spots: at,
  };
}

/** With something large at the back, nobody walks where the phone's edge would cut them off, and there is room to pass the receiver on its near side. */
function portTall(lived: boolean): Ground {
  const at = portStations(true), left = lived ? 164 : 169, right = lived ? 213 : 222;
  return {
    moon: true, phone: true, lived, width: 228, height: 392,
    floor: [
      box(8, 125, 153, 180), box(150, 126, 175, 172), box(left, 134, right, 320), box(88, 176, 102, 212), [[8, 207], [141, 207], [141, 306], [131, 316], [8, 316]],
      arch(141, 30, 5, 229, 239), [[169, 310], [right, 310], [right, 361], [118, 361], [112, 354], [150, 350], [156, 320]],
    ],
    narrows: [{ name: 'steps', kind: 'steps', area: box(84, 182, 106, 208), aside: [[120, 214], [116, 157]] }, { name: 'bridge', kind: 'bridge', area: box(141, 216, 171, 250), aside: [] }],
    things: [
      thing('shelves', 5, 152, 17, 10, (p) => readingRack(p, -12, 151, 33)), aBed(1, 185, 36), aGuide(39, 168, 9), aPortDesk(73, 176, 28, 'ledger'), thing('bench', 133, 172, 11, 11, (p) => port_bench(p, at[4])), aBed(128, 192, 23), aGuide(158, 184, 12),
      aMachine(true, true), aCell(226, 194), thing('path screen', at[11][0] + 22, at[11][1], 11, 7, (p) => scan(p, at[11][0] + 22, at[11][1] - 1)), legs('garden', 222, 240, 240, 258), aCargo(228, 281),
      portRail(141, 222, 30), portPosts(78, 182, 34), legs('telescope', 166, 184, 306, 315), aCell(184, 347), aCargo(215, 353), legs('cable', 180, 208, 346, 356), aGuide(166, 360, 8),
      thing('chart', 23, 214, 20, 7, (p) => display(p, 23, 213, 40)), aGuide(15, 247, 10), thing('easel', at[5][0] + 21, at[5][1] + 1, 13, 6, (p) => display(p, at[5][0] + 21, at[5][1], 24, true)),
      aPortDesk(87, 249, 40, 'empty'), aPortDesk(at[7][0] + 27, at[7][1], 36, 'ink'), aCargo(40, 314), aGuide(55, 313, 5), aBed(2, 322, 43), legs('garden', -10, 14, 240, 262), legs('garden', -10, 20, 288, 314),
    ],
    spots: at,
  };
}

/** The Moon's bench, which furnish.ts draws in place. */
function port_bench(p: Pen, [x, y]: Station): void {
  p.r(x - 12, y - 15, 24, 11, '#171834');
  for (const a of [x - 11, x + 8]) p.r(a, y - 9, 4, 10, '#171834');
}

const aTent = (moon: boolean, phone: boolean): Thing => { const [x, y] = tentAt(moon, phone); return { name: 'tent', x0: x - 32, x1: x + 32, y0: y - 11, y1: y + 3, draw: (p) => tent(p, x, y, moon) }; };
/** What they work at in a camp, which they go round the near side of, and the stump for what they keep. */
function alone(moon: boolean, phone: boolean, [x, y, face]: Station): Thing[] {
  const [a, b] = CAMP[phone ? 'phone' : 'desktop'].stump, [x0, x1] = face === 'right' ? [x + 7, x + 38] : [x - 30, x - 7];
  return [{ name: 'work', x0, x1, y0: 0, y1: y + 3 }, { name: 'stump', x0: a - 9, x1: a + 10, y0: b - 6, y1: b, draw: (p) => stump(p, a, b, moon) }];
}
const made = new Map<string, Ground>();
const packed = new Map<PackMap, Ground>();
/** What is painted on a world of its own is drawn in its order with the people, so nothing here has a shape to hide them with. */
function groundOf(map: PackMap, phone: boolean): Ground {
  let it = packed.get(map);
  if (!it) {
    const [mx, my] = map.machine;
    packed.set(map, it = {
      moon: false, phone, map, width: phone ? 228 : 552, height: phone ? 392 : 336, floor: map.floor, narrows: map.narrows, spots: map.spots,
      things: [
        ...map.props.flatMap(({ name, foot }): Thing[] => (foot ? [{ name, x0: foot[0], y0: foot[1], x1: foot[2], y1: foot[3] }] : [])),
        ...map.blocks.map(([x0, y0, x1, y1]): Thing => legs('block', x0, x1, y0, y1)), legs('machine', mx - 17, mx + 17, my - 11, my),
      ],
    });
  }
  return it;
}
export function groundFor(moon: boolean, phone: boolean, place?: Place, map?: PackMap): Ground {
  if (map) return groundOf(map, phone);
  const near = place?.near, lived = place !== undefined;
  // Nobody goes anywhere in one person's own corner.
  if (near) return { ...groundFor(moon, phone), lived, near: true, narrows: [], things: near.alone ? alone(moon, phone, nearStations(phone, near)[near.kit]) : [], floor: [box(0, 122, phone ? 228 : 552, 252)], spots: nearStations(phone, near) };
  const key = `${moon} ${phone} ${lived} ${place?.camp ?? false}`;
  let it = made.get(key);
  if (!it) {
    it = moon ? phone ? portTall(lived) : portWide(lived) : phone ? quayTall(lived) : quayWide(lived);
    if (place?.camp) it = { ...it, things: [...it.things, aTent(moon, phone)] };
    made.set(key, it);
  }
  return it;
}
