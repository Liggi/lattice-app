import { lattice, lerp, ramp } from '../art/engine';
import { RIDE } from '../scene';
import type { Brush } from './brush';
import type { Surface } from './surface';
import { figure } from './people';
import { grass } from './terrain';

const ink = '#11112c',
  dark = '#242042',
  shade = '#43375e',
  lilac = '#746080';
const ochre = '#c98071';
const rail = '#b38183',
  gleam = '#ffd49a';

export function dock(b: Surface): void {
  // Freight hoist above the pad. Both slopes and cables are visible behind the fins.
  b.foot = 296;
  b.cast(222, 293, 3, 48);
  b.rect(ink, 219, 240, 6, 52);
  b.rect(lilac, 220, 242, 3, 50);
  b.rect(rail, 223, 243, 1, 49);
  for (let i = 0; i < 6; i++) b.line(dark, 220, 245 + 7 * i, 223, 250 + 7 * i);
  b.line(shade, 222, 248, 202, 257, 2, 2);
  b.line(lilac, 222, 237, 185, 250);
  b.rect(ink, 183, 250, 56, 6);
  b.rect(rail, 183, 250, 56);
  b.rect('#ae4e48', 186, 251, 49, 3);
  for (let i = 0; i < 7; i++) b.line(gleam, 186 + i * 7, 251, 188 + i * 7, 253);
  b.rect(ink, 233, 246, 7, 13);
  b.rect(lilac, 234, 247, 5, 11);
  b.lamp(222, 238, 7);
  b.lamp(183, 250, 5, true);
  b.wire([156, 256], [218, 243], 15);
  b.foot = 0;
  grass(b, 184, 281, 35, 2);
  b.foot = 390;
  b.stroke(
    shade,
    [
      [116, 328],
      [116, 330],
      [153, 330],
      [153, 342],
      [227, 342],
    ],
    3,
    2,
  );
  b.stroke(rail, [
    [116, 329],
    [116, 330],
    [153, 330],
    [153, 342],
    [227, 342],
  ]);
  b.stroke(
    shade,
    [
      [109, 329],
      [109, 335],
      [149, 335],
      [149, 346],
      [229, 346],
    ],
    2,
    2,
  );
  b.stroke('#84546b', [
    [110, 329],
    [110, 334],
    [149, 334],
    [149, 346],
    [229, 346],
  ]);
  for (let j = 0; j < 3; j++) {
    b.rect(ink, 160 + j * 17, 338, 4, 12);
    b.rect('#885670', 161 + j * 17, 338, 2, 11);
  }
  // Homes cut into the cliff, each with a ledge to stand on.
  b.foot = 390;
  for (const [x, y, w] of [[14, 340, 9], [30, 348, 7], [104, 342, 9], [168, 352, 9], [184, 339, 7], [207, 367, 6]]) {
    b.rect(ink, x - 1, y - 6, w + 2, 7);
    b.rect('#8a6480', x - 1, y - 7, w + 2);
    b.glowing('#5b7f98', b.grad(y - 5, 5, '#e07a3a', '#ffe28c'), x, y - 5, w, 5);
    b.rect('#3a2f52', x + (w >> 1), y - 5, 1, 5);
    b.rect('#c98a86', x - 2, y + 1, w + 4);
    b.rect(ink, x - 2, y + 2, w + 4);
    b.glow('#ff7a22', x + w / 2, y - 2, 10, 0.5);
    if (w > 7) grass(b, x, y + 2, 3, 1);
  }
  b.foot = 0;
}


export function stairs(b: Surface): void {
  // The short lift to the antenna terrace.
  b.poly(ink, [482, 274], [494, 274], [471, 313], [451, 327], [464, 306]);
  for (let i = 0; i < 15; i++) {
    b.rect(i % 3 === 0 ? rail : lilac, 482 - 2 * i, 275 + i * 3, 12);
    if (i % 4 === 0) b.lamp(481 - 2 * i, 275 + i * 3, 5);
  }
  b.wire([482, 270], [454, 310], 5);
  b.rect(ink, 452, 309, 2, 18);
  b.lamp(453, 309, 6, true);
  grass(b, 449, 320, 27, 2);
  for (let i = 0; i < 3; i++) {
    b.rect(ink, 475 + i * 16, 355, 11, 7);
    b.rect('#945655', 476 + i * 16, 355, 9, 6);
    b.rect('#e49466', 476 + i * 16, 355, 9);
    b.rect(gleam, 483 + i * 16, 357, 1, 3);
  }
}

/** Where the railway stands in front of the lake, for whatever goes behind or in front of it. */
const TRACK = 402;
const PIERS = [35, 114, 194, 272, 344, 435, 513, 582];
/** The lake's level under the arches. */
const LEVEL = 401;

export function viaduct(b: Surface): void {
  b.foot = TRACK;
  // Arches spring from pier to pier. We see a little of the underside of each.
  const ends = [PIERS[0] - 78, ...PIERS, PIERS[7] + 76];
  for (let n = 1; n < ends.length; n++) {
    const [l, r] = [ends[n - 1] + 6, ends[n] - 6];
    const half = (r - l) / 2,
      mid = (l + r) / 2;
    for (let x = Math.max(0, l); x <= Math.min(b.width - 1, r); x++) {
      const crown = Math.round(382 + 13 * (1 - Math.sqrt(Math.max(0, 1 - ((x - mid) / (half + 0.6)) ** 2))));
      b.rect('#141433', x, crown, 1, 3);
      b.rect(b.grad(379, 16, '#58476f', '#3b3258'), x, 379, 1, crown - 379);
      b.rect('#93758a', x, crown - 1);
      b.rect(ink, x, crown);
      // Joints between the ring stones.
      if ((x - Math.round(mid)) % 5 === 0) b.rect('#4a3c62', x, crown - 1);
    }
    b.rect('#c98a86', mid - 1, 380, 3, 2);
  }
  for (const x of PIERS) {
    const bottom = LEVEL + 1 + Math.round(lattice(x, 114) * 3);
    b.rect(ink, x - 7, 379, 15, bottom - 379);
    b.rect(b.grad(379, 24, '#6b5880', '#3f3560'), x - 5, 379, 11, bottom - 380);
    b.side = 0.8;
    b.rect('#a5808e', x + 3, 380, 2, bottom - 382);
    b.side = 0;
    b.rect('#3a3058', x - 5, 379, 3, bottom - 380);
    for (let y = 384; y < bottom - 3; y += 5) b.rect('#4a3c62', x - 5, y, 11);
    b.rect(ink, x - 10, bottom - 4, 21, 5);
    b.rect(lilac, x - 9, bottom - 4, 19);
    b.rect('#c98a86', x + 1, bottom - 4, 8);
    // Weed, where the water has been.
    for (let i = 0; i < 9; i++) b.rect(b.pick(['#1d5a62', '#2b7a78']), x + b.int(-9, 8), bottom - 1 - b.int(0, 1), 2);
  }
  b.rect(ink, 0, 372, 600, 8);
  b.rect('#e5af8b', 0, 372, 600);
  b.rect(shade, 0, 374, 600, 3);
  b.rect(lilac, 0, 374, 600);
  b.rect('#5b4a6f', 0, 378, 600);
  for (let i = 0; i < 600; i += 18) {
    b.rect(dark, i, 374, 4, 4);
    b.rect(rail, i, 374, 1, 3);
    if (i % 36 === 0) b.lamp(i + 8, 377, 5, i % 72 === 0);
  }
  mirror(b);
  // The halt below the garden.
  b.rect('#0d1437', 251, 368, 62, 5);
  b.rect(lilac, 251, 368, 62, 3);
  b.rect(gleam, 251, 370, 62);
  for (let i = 0; i < 12; i++) b.rect('#8d7898', 253 + i * 5, 369, 1);
  for (let j = 0; j < 10; j++) {
    const u = 276 + j * 0.52,
      v = 349 + j * 2;
    b.rect(ink, u, v, 14, 2);
    b.rect(rail, u, v, 14);
    if (j % 3 === 0) b.lamp(u - 1, v, 6);
  }
  for (const x of [251, 312]) {
    b.rect(ink, x, 352, 2, 16);
    b.rect(lilac, x + 1, 352, 1, 16);
    b.rect(ink, x - 1, 352, 4, 4);
    b.rect(gleam, x, 352, 2, 3);
    b.lamp(x, 353, 8);
  }
  // Two seats, and the board that says what is coming.
  for (const x of [258, 266]) {
    b.rect(ink, x, 363, 6, 1);
    b.rect('#a8614e', x, 364, 6, 1);
    b.rect(ink, x + 1, 365, 1, 3);
    b.rect(ink, x + 4, 365, 1, 3);
  }
  b.rect(ink, 297, 356, 11, 6);
  b.glowing('#2c4a62', '#62d8d8', 298, 357, 9, 1);
  b.glowing('#2c4a62', '#ffb45c', 298, 359, 6, 1);
  b.rect(ink, 302, 362, 1, 6);
  station(b);
  b.foot = 0;
}

/** The piers stand well clear of the bank, so the lake can't find their reflection from there. The arches over
 * them are left out of it: under a bridge that low there is only shade. */
function mirror({ width, height, bank }: Surface): void {
  for (const pier of PIERS)
    for (let y = LEVEL + 1; y < Math.min(height, LEVEL + 24); y++) for (let x = Math.max(0, pier - 7); x < Math.min(width, pier + 8); x++) bank[y * width + x] = LEVEL;
}

/** The old halt, for whoever lives in the cliff. */
function station(b: Surface): void {
  b.rect(ink, 26, 367, 92, 5);
  b.rect(lilac, 26, 367, 92, 3);
  b.rect(gleam, 26, 369, 92);
  // The waiting room.
  b.rect(ink, 44, 350, 42, 18);
  b.rect('#7a5d78', 45, 351, 40, 16);
  b.rect('#a5808e', 45, 351, 40, 1);
  b.rect('#54456c', 45, 364, 40, 3);
  for (let i = 0; i < 4; i++) {
    const x = 47 + i * 7;
    b.rect(ink, x - 1, 353, 7, 10);
    b.glowing('#3a4f70', '#ea7751', x, 354, 5, 8);
    b.glowing('#4c7390', '#ffe68f', x, 354, 5, 5);
    b.rect(ink, x + 2, 354, 1, 8);
    b.glow('#ff7228', x + 2, 359, 8, 0.6);
  }
  b.rect(ink, 76, 353, 7, 14);
  b.glowing('#5d5470', '#ffe9a6', 77, 354, 5, 13);
  b.rect(ochre, 79, 354, 1, 13);
  b.glow('#ff8a34', 79, 366, 12, 0.5, 0.6);
  // A canopy with a scalloped edge, on iron posts.
  b.poly(ink, [32, 351], [40, 344], [108, 344], [116, 351]);
  b.poly('#4f8a93', [34, 350], [41, 345], [107, 345], [114, 350]);
  b.poly('#2f6474', [34, 350], [37, 348], [111, 348], [114, 350]);
  b.rect('#a5dcd0', 41, 345, 67);
  for (let i = 0; i < 21; i++) b.rect(i % 2 ? '#ffe0b1' : '#f0894e', 33 + i * 4, 351, 4, 2 + (i % 2));
  for (const x of [36, 94, 111]) {
    b.rect(ink, x, 353, 2, 14);
    b.rect(lilac, x + 1, 353, 1, 14);
  }
  b.oval(ink, 101, 357, 4, 4);
  b.glowing('#d8c6bc', '#fff3cf', 99, 354, 5, 7);
  b.glowing('#d8c6bc', '#fff3cf', 98, 355, 7, 5);
  b.rect(ink, 101, 355, 1, 3);
  b.line(ink, 101, 357, 103, 358);
  b.glow('#ffb45c', 101, 357, 9, 0.4);
  b.rect(ink, 98, 363, 9, 1);
  b.rect('#a8614e', 98, 364, 9, 1);
  for (const x of [99, 105]) b.rect(ink, x, 365, 1, 3);
}

function car(b: Brush, x: number, front: boolean): void {
  b.push(x, 370);
  const nose = front ? -13 : -3;
  b.poly(ink, [nose, 0], [nose - 1, -4], [-2, -13], [29, -13], [31, -10], [31, 1]);
  b.poly('#d27351', [nose + 2, -2], [nose + 1, -4], [-1, -12], [28, -12], [30, -10], [30, -2]);
  b.poly('#f5ca96', [nose + 2, -5], [-1, -12], [28, -12], [30, -10], [30, -5]);
  b.rect('#fff0cb', 0, -12, 28);
  b.rect('#a53d38', nose + 2, -5, 29 - nose, 2);
  b.rect(ink, 0, -10, 30, 5);
  for (let i = 0; i < 6; i++) {
    b.glowing('#4c7390', i % 3 === 1 ? '#e08949' : '#ffca5e', i * 5 + 1, -9, 3, 3);
    if (i % 2) b.glow('#ff6627', i * 5 + 1, -8, 5);
  }
  b.rect(shade, 3, -14, 9, 2);
  b.rect(shade, 16, -14, 10, 2);
  b.rect('#413455', 5, -3, 14);
  if (front) {
    b.poly(ink, [-9, -6], [-3, -11], [2, -11], [0, -6]);
    b.line('#5291a9', -7, -7, -3, -10);
    b.lamp(-10, -4, 14);
    b.glow('#ff9b4b', -14, -3, 17, 0.55, 0.28);
  }
  b.pop();
}

export function train(b: Brush, t: number): void {
  b.foot = TRACK + 1;
  const x = t < 0 ? 367 : Math.round(lerp(625, 274, ramp(0, 6.6, t)) - ramp(10, RIDE, t) * 408);
  car(b, x, true);
  car(b, x + 34, false);
  b.rect('#5b4462', x + 31, 362, 2, 8);
  b.lamp(x + 63, 367, 5);
  if (t < 0) return;
  if (t > 6.4 && t < 10.2) {
    b.rect(ink, 284, 359, 7, 10);
    b.glowing('#5d5470', gleam, 285, 360, 5, 9);
    b.lamp(287, 364, 9);
  }
  if (t >= 6.8) {
    const y = lerp(368, 342, ramp(6.8, 12.7, t));
    const u = lerp(287, 285, ramp(6.8, 12.7, t));
    figure(b, u, y, '#ff7139');
    b.lamp(u + 4, y - 3, 8);
  }
}
