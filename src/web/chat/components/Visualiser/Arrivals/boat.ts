/** The packet boat. It sits low, and its near side is drawn over whoever is in it. */
import { clamp, lamp, lattice, light, type Pen } from '../Quayside/paint';
import { hullAt, plankAt, underway, type Ride } from './ride';

const ink = '#16142f', bone = '#fff0be', red = '#b03537';
/** Half its length. */
const HALF = 55;
/** The plank's middle, the edge of the quay it lies on, and where it leaves the deck. */
/** Beside the quay it lies the other way round. */
const turned = ({ phone, lived }: Ride): boolean => phone && lived === true;
const PLANK = { phone: { x: 88, quay: 348, deck: 364 }, desktop: { x: 194, quay: 270, deck: 298 } };
/** The lamps on the way down to the water, which answer the one at the table. */
const ANSWERING = { phone: [[64, 265], [80, 333]], desktop: [[227, 246], [125, 250]] } as const;

/** Everything of it there is to see at `sec`. `riders` draws whoever is still in it. */
export function paintBoat(p: Pen, ride: Ride, sec: number, riders: () => void): void {
  const size = ride.phone ? 'phone' : 'desktop', at = hullAt(ride, sec);
  if (!ride.leaving) ANSWERING[size].forEach(([x, y], i) => {
    const u = clamp((sec - ride.signal - 0.74 - i * 0.25) / 0.76), on = Math.sin(Math.PI * u);
    if (u === 0 || u === 1) return;
    light(p, x, y, 28, 29, '#ff962d', 0.84 * on);
    light(p, x, y, 9, 9, '#ffffab', 0.87 * on);
    light(p, x, y + 20, 24, 7, '#ffa24c', 0.48 * on);
  });
  if (!at) return;
  p.at(...at, turned(ride), () => far(p, sec, underway(ride, sec), 1 - Math.abs(sec - ride.docks + 0.65) * 2.4));
  if (turned(ride)) gangway(p, plankAt(ride, sec)); else plank(p, PLANK[size], plankAt(ride, sec));
  riders();
  p.at(...at, turned(ride), () => near(p));
}

/** Run out from the deck to the edge of the quay, where it drops the last little bit. */
function plank({ r, px }: Pen, { x, quay, deck }: { x: number; quay: number; deck: number }, out: number): void {
  const length = Math.round((deck - quay) * out), y = deck - length - (out > 0.2 && out < 1 ? 1 : 0);
  if (length < 2) return;
  if (out === 1) r(x - 8, y + 3, 19, length - 5, '#0c143866');
  r(x - 9, y - 1, 19, length + 2, ink);
  for (let i = 0; i < length; i++) {
    r(x - 8, y + i, 17, 1, ['#ffc47c', '#a2624e', '#5e3242', '#372237'][(i + deck - y) % 4]);
    for (const d of [-7, 7]) px(x + d, y + i, i % 4 ? '#ec9e5d' : bone);
  }
}

/** The same from its bow to the side of the quay. */
function gangway({ r, px }: Pen, out: number): void {
  const from = 58, length = Math.round(26 * out), y = 326 - (out > 0.2 && out < 1 ? 1 : 0);
  if (length < 2) return;
  if (out === 1) r(from + 4, y + 9, length - 6, 3, '#0c143866');
  r(from - 1, y - 1, length + 2, 11, ink);
  for (let i = 0; i < length; i++) {
    r(from + i, y, 1, 8, ['#ffc47c', '#a2624e', '#5e3242', '#372237'][i % 4]);
    for (const d of [0, 7]) px(from + i, y + d, i % 4 ? '#ec9e5d' : bone);
  }
}

function far(p: Pen, t: number, speed: number, signal: number): void {
  const { r, line, oval, px, g, poly } = p, w = HALF;
  // The wake widens at speed, and warm shards of light drift back from the lantern.
  for (let i = 0; i < 96; i++) {
    const u = (i / 96 + t * 0.83) % 1, d = lattice(i, 31), side = i % 3 ? 1 : -1;
    const a = -w + u * (2 * w + 45 * speed) + d * 4, b = 7 + side * (3 + u * (10 + speed * 9) + d * 5) + (a > w ? 0.38 * (a - w) : 0);
    g.globalAlpha = (0.29 + speed * 0.67) * (1 - u * u) * (0.4 + d * 0.6);
    r(a, b, 1 + 3 * d, 1, i % 3 ? '#b6f6ea' : '#5998af');
  }
  g.globalAlpha = 1;
  light(p, -w + 5, 18, 21, 19, '#ff7930', 0.38);
  for (let i = 0; i < 15; i++) {
    const n = lattice(i, 3);
    r(-w + 1 + 6 * Math.sin(t * 3 + i * 1.3) + i * 0.3, 11 + i * 1.5, n * 9 + 1, 1, n > 0.61 ? '#ffd277bb' : '#ff935888');
  }
  oval(0, 6, w + 1, 12, '#0c1438b5');
  oval(0, 10, w - 5, 7, '#171d37b3');
  poly(ink, -w - 5, -3, -w + 17, -12, w - 10, -12, w + 2, -5, w, 9, w - 10, 14, -w + 10, 14);
  poly('#9e5345', -w - 3, -2, -w + 17, -11, w - 10, -11, w, -5, w - 1, 5, -w + 13, 7);
  poly('#341c37', -w, -2, -w + 17, -9, w - 11, -9, w - 2, -5, w - 2, 6, -w + 13, 7);
  poly('#844046', -w + 8, 0, -w + 17, -5, w - 11, -5, w - 3, 0, w - 3, 6, -w + 13, 7);
  r(-w + 17, -11, 2 * w - 26, 1, '#ffc678');
  line(-w - 3, -3, -w + 17, -11, '#ffc678');
  for (let i = -w + 22; i < w - 13; i += 15) { r(i, -7, 4, 14, ink); r(i, -7, 3, 12, '#e7894a'); r(i, -7, 1, 12, '#ffbd69'); }
  // The stern carries a small wheelhouse, a striped stack, and a pennant in the slipstream.
  const f = w - 15;
  for (let i = 0; i < 18; i++) {
    const u = (i / 18 + t * 1.28) % 1;
    g.globalAlpha = (1 - u) * 0.4;
    oval(f + 8 + (5 + speed * 23) * u + 3 * Math.sin(7 * u + t * 2), -28 - u * 16, 1 + u * 4, 1 + u * 3, '#e3c6c8');
  }
  g.globalAlpha = 1;
  r(f + 4, -27, 8, 19, ink); r(f + 5, -26, 6, 15, red); r(f + 5, -24, 6, 4, bone); r(f + 5, -19, 2, 8, '#ff8655');
  r(f + 3, -29, 10, 3, ink); r(f + 4, -28, 8, 1, '#54618a');
  r(f - 7, -18, 21, 23, ink); r(f - 6, -17, 18, 21, '#814048');
  r(f - 6, -17, 17, 11, '#ffb862'); r(f - 5, -15, 15, 8, ink);
  for (const d of [-4, 3]) { r(f + d, -14, 5, 6, '#ff9f41'); r(f + d, -14, 4, 4, bone); px(f + d + 4, -8, '#c55532'); }
  r(f - 9, -21, 25, 5, ink); r(f - 8, -20, 23, 3, '#dd4334'); r(f - 6, -20, 19, 1, '#ff9655');
  light(p, f + 1, -12, 15, 14, '#ff7c2b', 0.38);
  r(f - 3, -37, 2, 17, ink); r(f - 3, -36, 1, 14, '#ffc380');
  const wind = Math.round(Math.sin(t * 8) * 2);
  poly(ink, f - 2, -37, f + 12, -35 + wind, f - 2, -29);
  poly('#fa583b', f - 2, -36, f + 9, -35 + wind, f - 2, -30); r(f, -35, 2, 3, bone);
  r(-w + 3, -10, 3, 11, ink); lamp(p, -w + 4, -9);
  if (signal > 0) light(p, -w + 4, -14, 20, 20, '#ffb62c', signal);
  if (speed > 0.3) for (let i = 0; i < 13; i++) {
    const a = (t * 2 + i / 13) % 1;
    r(-w + a * 17, 4 - 5 * Math.sin(a * Math.PI) + (i % 4), 2, 1, '#c9fffe');
  }
}

function near({ r, line, poly, px, oval }: Pen): void {
  const w = HALF;
  poly(ink, -w - 5, -4, -w + 15, 1, w + 2, 1, w - 3, 10, w - 12, 16, -w + 12, 16);
  poly('#0e4657', -w - 2, -2, -w + 14, 2, w, 2, w - 5, 10, w - 13, 14, -w + 13, 14);
  poly('#2a9394', -w, -1, -w + 14, 2, w, 2, w - 3, 6, -w + 10, 7);
  line(-w - 3, -3, -w + 13, 2, bone); r(-w + 13, 2, w * 2 - 13, 1, bone);
  r(-w + 12, 4, w * 2 - 14, 1, '#89ddc5'); r(-w + 13, 12, w * 2 - 23, 1, '#d24f39');
  for (let j = -w + 19; j < w - 6; j += 11) { r(j, 7, 4, 4, ink); r(j + 1, 8, 2, 2, '#ffbe59'); }
  oval(w - 16, 4, 6, 6, ink); oval(w - 16, 4, 5, 5, bone); oval(w - 16, 4, 3, 3, red);
  r(w - 18, 2, 5, 5, ink); r(w - 17, 1, 3, 1, red); r(w - 17, 8, 3, 2, red);
  for (let j = 0; j < 5; j++) px(w - 18 + j, 1, red);
  r(-w + 13, 15, w * 2 - 22, 1, '#9afff05f');
}
