import type { Point } from './brush';
import {
  alloy, cargo, chalk, dome, drum, fire, glasshouse, mast, ochre, outline, paint, pane, pave, post, steel, tank, terrace, tower, vault, windows,
} from './roofs';
import type { Surface } from './surface';
import { coralTree, grass } from './terrain';

/* ---- Projects: the arrivals hall, its pad and the crew's houses ---- */

function arrivals(b: Surface, x: number, y: number, count: number): void {
  b.push(x, y);
  mast(b, 35, -28, 32);
  drum(b, 0, -1, 43, 26, 8);
  b.foot = 300;
  windows(b, -24, -11, 5, 6, 8, 3, Math.min(5, count));
  windows(b, 26, -12, 5, 6, 8, 3, Math.max(1, count - 3));
  dome(b, 0, -27, 33, 28);
  b.foot = 300;
  // Entrance with striped copper awning and the ramp down to the departure apron.
  b.rect(outline, -9, -11, 18, 17);
  b.rect(ochre, -8, -10, 16, 15);
  b.rect(steel, -7, -10, 14, 15);
  b.glowing('#7d6a86', '#fff9b5', -5, -10, 10, 15);
  b.glowing('#5b4a6c', '#ffd17b', 0, -9, 1, 14);
  b.poly(outline, [-8, -18], [8, -18], [13, -12], [11, -9], [-12, -9], [-13, -12]);
  b.poly('#f47b32', [-8, -17], [8, -17], [11, -12], [-11, -12]);
  b.rect('#ffc482', -8, -17, 16);
  b.rect('#a34232', -11, -12, 23, 2);
  for (const dx of [-5, -2]) b.line(chalk, dx, -17, dx - 2, -13);
  b.glow('#ff7722', 0, 1, 22, 0.62);
  b.foot = 0;
  b.level = 1;
  for (let j = 0; j < 4; j++) {
    b.rect(steel, -8 - j, 5 + j * 2, 17 + j * 2, 2);
    b.rect(j < 3 ? chalk : paint, -8 - j, 5 + j * 2, 17 + j * 2);
  }
  b.level = 0;
  b.glow('#ff821b', 0, 13, 23, 0.47, 0.42);
  b.pop();
}

function shuttle(b: Surface, x: number, y: number): void {
  b.push(x, y);
  b.foot = y + 2;
  b.oval('#0c0e25bc', 0, 2, 24, 6);
  for (const u of [6, 17]) {
    b.poly(outline, [u - 3, -13], [u - 2, -22], [u + 6, -26], [u + 5, -12]);
    b.poly('#df5326', [u - 2, -14], [u - 1, -21], [u + 5, -24], [u + 4, -13]);
    b.line(chalk, u - 1, -20, u + 4, -22, 1, 2);
  }
  b.poly(outline, [-22, -4], [-17, -14], [-4, -20], [12, -20], [24, -14], [26, -8], [21, 0], [7, 2], [-10, 1], [-17, 3], [-24, 0]);
  b.poly('#a63827', [-22, -5], [-6, -16], [21, -15], [24, -10], [21, -2], [6, 1], [-10, -2], [-17, 2], [-22, 0]);
  b.poly('#ff8a31', [-22, -6], [-15, -13], [-3, -19], [11, -19], [23, -14], [18, -7], [-12, 0], [-21, -2]);
  b.poly(chalk, [-3, -18], [2, -19], [12, -11], [7, -10]);
  b.poly(outline, [-18, -6], [-12, -15], [-4, -16], [1, -12], [-4, -7], [-12, -4]);
  b.poly('#185581', [-16, -6], [-11, -14], [-4, -15], [-1, -12], [-5, -8], [-12, -5]);
  b.stroke('#6bdeed', [[-14, -10], [-10, -14], [-5, -14]]);
  b.line(steel, -12, -13, -8, -7);
  b.line('#fff0b6', -19, -3, -13, -2);
  b.poly('#f46c27', [-5, -6], [8, -13], [19, -10], [13, 1], [5, 1]);
  b.poly('#fff1d0', [0, -9], [5, -11], [12, -4], [9, -1]);
  // Seams and rivets.
  b.line('#c64a24', -14, 1, 4, -1);
  b.line('#d95a26', 14, -14, 20, -9);
  for (let i = 0; i < 4; i++) b.rect('#a63827', -9 + i * 4, -3 - (i >> 1));
  for (const [u, v] of [[-9, -18], [14, -3]]) {
    b.oval(outline, u, v, 7, 4);
    b.oval(fire, u, v - 1, 6, 3);
    b.oval(steel, u, v - 1, 5, 2);
    b.oval('#11879c', u, v - 1, 3, 1);
    b.lamp(u, v - 1, 4, true);
  }
  b.rect(steel, 9, -16, 6, 3);
  b.line('#ffd594', 5, -19, 12, -18);
  b.lamp(-20, -2, 5);
  b.foot = 0;
  b.pop();
}

function apron(b: Surface, x: number, y: number): void {
  b.cast(x, y - 5, 24, 16, 0.3);
  b.foot = y + 9;
  b.oval(outline, x, y, 35, 11);
  for (let j = 0; j < 3; j++) b.oval(j === 1 ? alloy : steel, x, y - j * 2, 34, 9);
  b.foot = 0;
  b.level = 1;
  b.oval('#b48983', x, y - 4, 30, 8);
  b.oval('#4a4364', x, y - 4, 28, 7);
  for (let i = 0; i < 16; i++) {
    const t = (2 * Math.PI * i) / 16;
    if (i % 2) b.rect('#d9a262', x + 24 * Math.cos(t) - 1, y - 4 + 5.6 * Math.sin(t), 3, 1);
  }
  b.level = 0;
  for (let i = 0; i < 10; i++) {
    const t = (2 * Math.PI * i) / 10;
    b.lamp(x + 32 * Math.cos(t), y - 4 + 9 * Math.sin(t), 4, i % 2 === 0);
  }
  shuttle(b, x, y - 5);
}

export function spaceport(b: Surface, n: number): void {
  grass(b, 0, 268, 179, 5);
  coralTree(b, 11, 285, 35);
  coralTree(b, 160, 279, 27, true);
  coralTree(b, 73, 275, 24, true);
  pave(b, '#836179', [97, 288], [142, 288], [166, 300], [160, 316], [70, 316], [72, 302]);
  tower(b, 33, 288, 43);
  b.wire([36, 226], [84, 246], 8);
  glasshouse(b, 45, 291, 28, n > 2);
  arrivals(b, 119, 281, n);
  grass(b, 137, 295, 19, 2);
  grass(b, 76, 297, 17, 2);
  apron(b, 192, 306);
  b.wire([69, 279], [102, 292], 5, 6);
  b.wire([135, 287], [164, 280], 6, 6);
  cargo(b, 209, 297, 3);
  cargo(b, 152, 320, 2);
  for (const [x, y] of [[92, 313], [146, 311]]) post(b, x, y);
  terrace(b, 3, 321, [
    { w: 12, h: 17, hue: '#c8876f', trim: '#3aa9b0', on: n > 0 },
    { w: 11, h: 23, hue: '#d9b08c', trim: '#ea6538', on: n > 3 },
    { w: 13, h: 19, hue: '#5f8d99', trim: '#ffc482', on: n > 1 },
    { w: 11, h: 25, hue: '#b9707b', trim: '#3aa9b0', on: n > 4 },
    { w: 12, h: 16, hue: '#d6a27c', trim: '#ce516b', on: n > 5 },
  ]);
  vault(b, 77, 322, 8, 9, 6, '#4f8a93', n > 6);
  coralTree(b, 91, 327, 17);
  grass(b, -4, 328, 78, 2);
  grass(b, 138, 326, 47, 2, 1);
  grass(b, 197, 326, 22, 2);
  // The line of lights along the drop.
  b.wire([93, 318], [138, 319], 3, 6);
}

/* ---- Today: the observatory ---- */

/** Where the telescope turns, and where the spring leaves the hanging garden. */
export const PIVOT: Point = [361, 137];
export const SPRING: Point = [353, 210];

export function observatory(b: Surface): void {
  // Struts carry the deck out over the rock.
  b.foot = 200;
  for (const [u, v, w] of [[332, 339, 337], [386, 379, 381]]) {
    b.line(outline, u, 161, w, 178, 3, 1);
    b.line(ochre, u, 161, v, 172);
  }
  b.rect(outline, 328, 157, 63, 6);
  b.rect('#54456c', 329, 160, 61, 2);
  b.rect('#f09c70', 328, 157, 63);
  b.rect('#1b2147', 329, 158, 61, 2);
  for (let i = 0; i < 11; i++) b.rect('#8c6a80', 331 + i * 6, 160, 1, 2);
  for (let i = 0; i < 7; i++) b.lamp(334 + i * 9, 159, 4);
  drum(b, 361, 153, 18, 14, 3);
  b.foot = 200;
  windows(b, 362, 147, 5, 6, 5, 2);
  // A copper-banded dome, open to the sky down one side. The telescope moves, so it is drawn with whatever else does.
  const [cx, cy] = PIVOT;
  for (let v = 0; v <= 15; v++) {
    const w = Math.round(16 * Math.sqrt(1 - (v / 15.4) ** 2));
    b.rect(outline, cx - w - 1, cy + 3 - v, 2 * w + 3, 1);
    for (let i = -w; i <= w; i++) {
      const p = i / 16,
        lit = p * 0.5 + v / 22 + (((i + v) & 1) - 0.5) * 0.06;
      b.side = p;
      b.rect(lit > 0.78 ? '#fff6d8' : lit > 0.42 ? '#ffdcae' : lit > 0.08 ? '#dda08a' : lit > -0.22 ? '#a77a8b' : '#77618a', cx + i, cy + 3 - v);
    }
    if (v < 13) {
      const slit = 4 - Math.floor(v / 5);
      b.side = 0;
      b.rect('#241d45', cx + 1 - Math.floor(slit / 2), cy + 2 - v, slit + 1);
    }
  }
  b.side = 0;
  for (const i of [-11, -6, 8, 13]) b.line('#8f6f8488', cx + i, cy + 2, cx + i * 0.5, cy - 11 + Math.abs(i) * 0.25);
  b.rect(outline, cx - 18, cy + 3, 37, 4);
  b.rect(chalk, cx - 17, cy + 3, 35, 1);
  b.rect('#f07345', cx - 17, cy + 4, 35, 1);
  b.rect('#a34232', cx - 17, cy + 5, 35, 1);
  b.glow('#ff9440', cx + 2, cy - 3, 11, 0.32);
  b.rect(outline, 358, 147, 7, 10);
  b.glowing('#6d6484', '#ffffd7', 359, 148, 5, 9);
  b.rect(ochre, 361, 148, 1, 9);
  b.glow('#ff8a34', 361, 155, 11, 0.4);
  // The keeper's lodge, against the west wall.
  b.rect(outline, 332, 146, 12, 11);
  b.rect('#c08c84', 333, 148, 10, 9);
  b.rect('#7a6184', 333, 148, 3, 9);
  b.poly(outline, [331, 147], [335, 142], [344, 142], [345, 147]);
  b.poly('#4f8a93', [333, 146], [336, 143], [343, 143], [344, 146]);
  b.rect('#a5dcd0', 336, 143, 7);
  pane(b, 337, 150, 4, 3);
  mast(b, 334, 145, 17);
  b.foot = 200;
  // The stair winds down from the deck to the garden, cut into the rock.
  const flights: Point[] = [[381, 162], [381, 166], [352, 180], [352, 183], [377, 196], [377, 203]];
  b.stroke('#171a3a', flights, 4, 3);
  for (let n = 1; n < flights.length; n++) {
    const [[x1, y1], [x2, y2]] = [flights[n - 1], flights[n]];
    for (let i = 0; i <= Math.abs(x2 - x1) + Math.abs(y2 - y1) * 0.2; i += 2) {
      const t = i / Math.max(1, Math.abs(x2 - x1) + Math.abs(y2 - y1) * 0.2);
      b.rect(i % 4 ? alloy : '#a5808a', x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 4);
    }
  }
  for (const [x, y] of [[383, 165], [367, 171], [353, 180], [364, 188], [378, 197]]) b.lamp(x, y, 6);
  // The hanging garden, on a ledge with a cloister behind it.
  b.rect('#1a1c40', 322, 193, 71, 12);
  for (let i = 0; i < 9; i++) {
    const x = 324 + i * 8;
    b.rect('#8a6480', x, 194, 2, 10);
    b.rect('#c98a86', x + 1, 194, 1, 10);
    if (i === 8) continue;
    b.rect('#8a6480', x + 2, 194, 6, 1);
    b.rect('#8a6480', x + 2, 195, 1, 1);
    b.rect('#8a6480', x + 7, 195, 1, 1);
    if (i !== 3) b.glowing('#2e2c55', b.grad(195, 9, '#c95542', '#ffcf7a'), x + 3, 197, 4, 7);
    b.glow('#ff7424', x + 5, 201, 7, 0.26);
  }
  b.rect(outline, 320, 191, 75, 3);
  b.rect('#fbae8c', 320, 191, 75);
  b.rect('#625378', 321, 192, 73);
  b.foot = 211;
  b.rect('#3b3560', 314, 204, 86, 6);
  b.rect('#7d6480', 314, 204, 86, 1);
  // The spring runs out through the fourth arch.
  b.rect('#12143a', 348, 197, 11, 13);
  for (const x of [346, 358]) {
    b.rect(outline, x, 201, 3, 10);
    b.rect('#8a6480', x, 202, 3, 8);
    b.rect('#c98a86', x, 201, 3, 1);
  }
  coralTree(b, 317, 206, 19, true);
  coralTree(b, 398, 206, 17, true);
  coralTree(b, 334, 206, 12);
  grass(b, 312, 210, 29, 2);
  grass(b, 366, 210, 34, 2);
  b.foot = 230;
  // Vines, some with a light in them.
  for (let i = 0; i < 30; i++) {
    const x = i < 15 ? b.int(308, 343) : b.int(364, 407),
      long = b.int(4, 19);
    b.rect('#103453', x, 212, 1, long);
    b.rect(i % 2 ? '#2b7a78' : '#135569', x, 212, 1, long - 2);
    if (i % 3 === 0) b.rect('#83b889', x, 212 + long - 3, 1, 2);
    if (i % 7 === 0) b.lamp(x, 212 + long, 5, true);
  }
  hamlet(b);
  b.foot = 0;
}

/** Fishers and gardeners, on the foot of the rock where the boats come in. */
function hamlet(b: Surface): void {
  const huts: [x: number, y: number, w: number, h: number, hue: string][] = [
    [291, 246, 7, 6, '#8d5a86'], [299, 241, 8, 8, '#b9707b'], [309, 237, 7, 7, '#5f8d99'], [318, 243, 9, 8, '#c8876f'], [304, 252, 9, 7, '#d9a57c'],
    [289, 255, 8, 6, '#5f7fa0'], [316, 254, 8, 6, '#a5647c'], [327, 253, 9, 8, '#c08c84'], [379, 250, 8, 7, '#8d6a92'], [389, 254, 9, 6, '#c8876f'], [399, 252, 7, 7, '#5f8d99'],
  ];
  for (const [x, y, w, h, hue] of huts) {
    b.foot = y;
    b.rect(outline, x - 1, y - h - 1, w + 2, h + 1);
    b.rect(hue, x, y - h + 2, w, h - 2);
    b.rect('#3a335a', x, y - h + 2, 2, h - 2);
    b.poly(outline, [x - 2, y - h + 2], [x + 1, y - h - 3], [x + w - 1, y - h - 3], [x + w + 2, y - h + 2]);
    b.poly(ochre, [x - 1, y - h + 1], [x + 1, y - h - 2], [x + w - 1, y - h - 2], [x + w + 1, y - h + 1]);
    b.rect(chalk, x + 1, y - h - 3, w - 2);
    b.glowing('#4b6a86', '#ffd885', x + 2, y - 4, 2, 2);
    if (w > 7) b.glowing('#4b6a86', '#ffb45c', x + w - 3, y - 4, 2, 2);
    b.glow('#ff7424', x + w / 2, y - 3, 8, 0.3);
  }
  // A jetty on piles, with a lamp at the end of it.
  b.foot = 260;
  b.rect(outline, 285, 257, 33, 3);
  b.rect('#a87f86', 285, 257, 33);
  for (let i = 0; i < 6; i++) b.rect(outline, 286 + i * 6, 259, 1, 4);
  b.rect(outline, 285, 250, 1, 8);
  b.lamp(285, 249, 8);
}

/* ---- Priority inbox: the receiver, and the yard where the post lands ---- */

/** Where the carriers set down. */
export const YARD: Point = [565, 270];

export function receiver(b: Surface, n: number): void {
  grass(b, 492, 246, 102, 3);
  pave(b, '#7a5d78', [503, 262], [588, 262], [600, 269], [600, 275], [497, 273]);
  vault(b, 574, 260, 8, 9, 7, '#c8876f', n > 1);
  vault(b, 592, 263, 9, 10, 7, '#4f8a93', n > 2);
  mast(b, 583, 250, 30);
  drum(b, 528, 263, 31, 15, 5);
  b.foot = 268;
  windows(b, 528, 257, 9, 6, 5, 3, Math.min(9, n + 1));
  b.foot = 266;
  b.poly(outline, [515, 248], [522, 228], [542, 217], [553, 248]);
  b.poly(alloy, [519, 248], [524, 233], [542, 225], [551, 248]);
  b.poly(steel, [526, 248], [535, 222], [546, 248]);
  for (let i = 0; i < 4; i++) b.line('#8b7a98', 522 + i, 244 - i * 5, 549 - i * 2, 244 - i * 5);
  b.rect(ochre, 541, 237, 4, 13);
  b.rect(chalk, 544, 239, 2, 11);
  b.rect(outline, 515, 247, 38, 3);
  b.rect(paint, 514, 246, 40);
  b.glow('#ff6736', 533, 246, 21, 0.35, 0.66);
  // The dish is a paraboloid, pointed up and to the left.
  for (let v = 16; v >= 0; v--) {
    const a = 31 * Math.sqrt(1 - v / 17);
    const x = 527 + v * 0.52,
      y = 220 + v * 0.85;
    const c = v === 16 ? outline : v > 11 ? steel : v > 8 ? '#b45644' : v > 6 ? fire : v > 2 ? '#b48c8d' : chalk;
    b.line(c, x - a * 0.85, y + a * 0.52, x + a * 0.85, y - a * 0.52, 2, 3);
  }
  for (let u = -31; u <= 31; u++) {
    const h = 6 * Math.sqrt(1 - (u / 31) ** 2);
    const x = 527 + 0.85 * u,
      y = 220 - 0.52 * u;
    b.line(outline, x - h * 0.52, y - h * 0.85, x + h * 0.52, y + h * 0.85, 2, 2);
    // Panels, lit across the bowl from the far rim.
    const c = u % 8 === 0 ? '#79728b' : u > 12 ? '#2c2b4c' : u > -8 ? steel : '#4b4869';
    b.line(c, x - h * 0.43, y - h * 0.69, x + h * 0.43, y + h * 0.7, 2, 1);
    b.rect('#ffe0bc', x + 0.52 * h, y + 0.85 * h, 2);
    b.rect(paint, x - 0.52 * h, y - 0.85 * h, 2);
  }
  for (const [x, y] of [[504, 232], [526, 223], [547, 207]]) b.line('#291a43', 514, 201, x, y);
  b.line(chalk, 515, 202, 527, 221);
  b.oval(outline, 514, 201, 4, 3);
  b.rect(fire, 511, 199, 6, 3);
  if (n) b.lamp(513, 199, 12);
  b.wire([555, 249], [581, 224], 7);
  // The sign over the yard: an envelope, lit from behind.
  b.foot = 275;
  b.push(37, 0);
  for (const x of [499, 511]) b.rect(outline, x, 262, 1, 12);
  b.rect(outline, 497, 254, 17, 11);
  b.glowing('#e2b99a', '#ffe9bd', 498, 255, 15, 9);
  b.line('#c4603f', 498, 255, 505, 260);
  b.line('#c4603f', 512, 255, 505, 260);
  b.rect('#a34232', 498, 263, 15);
  b.glow('#ff8a3a', 505, 260, 15, 0.42);
  b.pop();
  // The yard. What has come in and not been opened stands along its edge.
  const [px, py] = YARD;
  b.foot = 0;
  b.level = 1;
  b.oval('#2c2850', px, py, 11, 3);
  b.oval('#d9a262', px, py, 10, 3);
  b.oval('#4a4364', px, py, 8, 2);
  b.rect('#ffe0b1', px - 3, py, 7, 1);
  b.level = 0;
  for (let i = 0; i < Math.min(n, 6); i++) {
    const x = 532 + i * 5 - (i > 2 ? 13 : 0),
      y = i > 2 ? 270 : 273;
    b.foot = y;
    b.rect(outline, x - 1, y - 5, 6, 5);
    b.rect('#e0a878', x, y - 4, 4, 3);
    b.rect('#fff0cd', x, y - 4, 4, 1);
    b.rect(i % 2 ? '#3aa9b0' : '#ce516b', x + 1, y - 4, 1, 3);
  }
  post(b, 552, 273, true);
  post(b, 579, 273, true);
  coralTree(b, 488, 268, 17, true);
  grass(b, 478, 271, 17, 2);
  grass(b, 584, 274, 17, 2);
}

/* ---- Sessions: the garden dome and its camp ---- */

/** Where the fire burns. */
export const HEARTH: Point = [286, 338];

function pod(b: Surface, x: number, y: number, i: number): void {
  const colour = ['#ea6538', '#3aa9b0', '#eab06b', '#ce516b'][i % 4],
    pale = ['#ffd9a0', '#c8f0de', '#fff0cd', '#ffc9b0'][i % 4];
  b.cast(x, y, 9, 11, 0.3);
  b.oval('#0d1532b3', x, y + 1, 12, 3);
  b.foot = y + 1;
  b.oval(outline, x, y - 5, 10, 9);
  // Stretched cloth in gores, over a hoop.
  for (let v = 0; v <= 8; v++) {
    const w = Math.round(9 * Math.sqrt(1 - (v / 8.6) ** 2));
    for (let u = -w; u <= w; u++) {
      const gore = Math.floor(((u / Math.max(1, w)) * 0.92 + 1) * 2.5);
      const lit = u / 9 + v / 9;
      b.side = u / 9;
      b.rect(gore % 2 ? (lit > 0.5 ? '#fff6dc' : pale) : lit > 0.8 ? pale : colour, x + u, y - 6 - v);
    }
  }
  b.side = 0;
  b.rect('#833e66', x - 9, y - 6, 19);
  b.rect(steel, x - 9, y - 5, 19, 6);
  b.rect('#54466a', x - 8, y - 5, 17, 5);
  b.rect('#fbc196', x - 9, y - 7, 19);
  b.rect('#d89175', x - 8, y, 17);
  // Two windows, or a stovepipe and one.
  b.glowing('#4b6a86', '#ffd885', x - 7, y - 4, 4, 3);
  if (i % 3) b.glowing('#4b6a86', '#ffd885', x + 4, y - 4, 4, 3);
  else {
    b.rect(outline, x + 5, y - 16, 3, 7);
    b.rect(alloy, x + 6, y - 15, 1, 6);
    b.rect(chalk, x + 5, y - 17, 3);
    b.rect('#c4603f', x + 4, y - 3, 4, 3);
    b.rect('#83b889', x + 4, y - 4, 4, 1);
  }
  b.glowing('#6a4f62', '#ffe8a3', x - 1, y - 5, 3, 6);
  b.glow('#ff6c20', x, y - 3, 12, 0.47);
  b.glow('#ff7a22', x, y + 3, 10, 0.34, 0.4);
  b.foot = 0;
}

export function gardenCamp(b: Surface, n: number): void {
  grass(b, 233, 303, 95, 3);
  coralTree(b, 235, 325, 27, true);
  coralTree(b, 329, 312, 24);
  coralTree(b, 342, 321, 13, true);
  pave(b, '#6d5474', [276, 320], [297, 320], [312, 333], [306, 344], [294, 348], [279, 348], [264, 343], [260, 333]);
  drum(b, 286, 317, 32, 10, 5);
  dome(b, 286, 308, 29, 23, true);
  b.foot = 323;
  b.rect(outline, 278, 311, 16, 13);
  b.rect('#c36743', 279, 310, 14, 12);
  b.glowing('#6f6178', '#ffd384', 281, 313, 10, 9);
  b.rect('#8b4d51', 285, 313, 2, 9);
  b.rect(chalk, 278, 311, 16);
  b.glow('#ff9015', 286, 320, 13, 0.61);
  b.foot = 0;
  b.level = 1;
  for (let i = 0; i < 4; i++) {
    b.rect(paint, 280 - i, 322 + 2 * i, 12 + 2 * i);
    b.rect(steel, 280 - i, 323 + 2 * i, 12 + 2 * i);
  }
  b.level = 0;
  const beds = [[243, 326], [321, 326], [264, 331], [341, 333], [228, 340], [310, 345], [251, 346], [211, 334], [329, 349]];
  for (const [i, [x, y]] of beds.entries()) {
    if (i < n) pod(b, x, y, i);
    else grass(b, x - 8, y, 16, 2);
  }
  grass(b, 219, 350, 42, 2);
  grass(b, 336, 345, 9, 2);
  grass(b, 311, 353, 14, 2, 1);
  // A ring of stones, and logs to sit on.
  const [hx, hy] = HEARTH;
  b.foot = hy;
  b.oval(outline, hx, hy, 8, 3);
  for (let i = 0; i < 9; i++) {
    const t = (i / 9) * 2 * Math.PI;
    b.rect(i % 2 ? '#8a7590' : '#b98d90', hx + 7 * Math.cos(t) - 1, hy + 2.4 * Math.sin(t), 2, 2);
  }
  b.oval('#3b1f3c', hx, hy, 5, 1);
  b.glow('#ff7226', hx, hy, 34, 0.58, 0.42);
  for (const [x, y] of [[272, 341], [297, 341]]) {
    b.foot = y;
    b.rect(outline, x - 1, y - 3, 9, 4);
    b.rect('#a8614e', x, y - 2, 7, 2);
    b.rect('#e0a878', x, y - 2, 7, 1);
  }
  b.foot = 0;
  b.wire([247, 313], [264, 310], 4, 6);
  b.wire([310, 310], [330, 304], 6, 6);
  b.wire([252, 317], [279, 326], 5, 7);
  b.wire([293, 326], [319, 316], 5, 7);
}

/* ---- Jobs: the power station ---- */

/** The middle of the turbine, and the mouths of the two stacks. */
export const WHEEL: Point = [544, 346];
export const STACKS: Point[] = [[481, 291], [510, 282]];

export function powerStation(b: Surface, n: number): void {
  // Two coolant loops and a covered loading dock.
  grass(b, 482, 315, 103, 4);
  for (const [i, [x, top]] of STACKS.entries()) {
    const y = top + 2;
    b.cast(x, 345, 7, 52);
    b.foot = 340;
    b.rect(outline, x - 7, y, 15, 56);
    for (let u = -5; u < 6; u++) {
      b.side = u / 6;
      b.rect(u < -3 ? '#7d6684' : u < 1 ? '#ae838b' : u < 4 ? '#e9ad89' : '#ffd9ac', x + u, y, 1, 52);
      for (let k = 0; k < 3; k++) b.rect(u < -3 ? '#83303f' : u < 1 ? '#ad3d3c' : u < 4 ? '#ff7734' : '#ffa45c', x + u, y + 5 + k * 12 + (Math.abs(u) > 3 ? 0 : 1), 1, 5);
    }
    b.side = 0;
    // Hoops, a ladder and a warning light.
    b.rect('#5b4a6a', x - 5, y + 40, 11, 1);
    for (let k = 0; k < 17; k++) b.rect('#5b4a6a', x - 2 + i, y + 3 + k * 3, 2, 1);
    b.rect(steel, x - 8, y - 2, 17, 4);
    b.rect('#fff2c4', x - 7, y - 2, 15);
    b.rect('#241d45', x - 5, y - 3, 11, 1);
    b.lamp(x + 7, y - 3);
  }
  tank(b, 570, 335, 12, '#ea6538');
  tank(b, 594, 341, 10, '#3aa9b0');
  // Pipes from the tanks to the shed.
  b.foot = 336;
  b.stroke(outline, [[529, 322], [548, 322], [548, 316], [560, 316]], 1, 4);
  b.stroke(ochre, [[529, 323], [549, 323], [549, 317], [560, 317]], 1, 2);
  b.stroke(chalk, [[529, 323], [548, 323], [548, 317], [560, 317]]);
  b.cast(492, 356, 37, 28);
  b.foot = 358;
  b.rect(outline, 456, 327, 73, 32);
  b.rect(alloy, 458, 328, 71, 26);
  b.rect(b.grad(329, 24, '#dba07e', '#a8707a'), 458, 329, 70, 24);
  for (let i = 0; i < 40; i++) b.rect(b.pick(['#e9b48c88', '#8d5a6e66']), b.int(458, 524), b.int(338, 351), b.int(2, 4), 1);
  b.rect(steel, 458, 331, 70, 7);
  b.rect(ochre, 458, 350, 70, 2);
  windows(b, 494, 338, 11, 6, 8, 0, Math.min(11, 3 + n * 2));
  for (let i = 0; i < 3; i++) {
    const x = 453 + i * 25;
    b.poly(outline, [x, 329], [x + 17, 311], [x + 25, 311], [x + 25, 329]);
    b.poly('#476282', [x + 3, 328], [x + 18, 312], [x + 24, 312], [x + 24, 328]);
    b.poly('#5f86a0', [x + 9, 322], [x + 18, 312], [x + 24, 312], [x + 24, 317]);
    for (let j = 0; j < 3; j++) b.line('#7ecede', x + 5 + j * 6, 327, x + 18 + j * 2, 313);
    b.line(chalk, x + 1, 328, x + 17, 311);
    b.rect(ochre, x + 17, 311, 8, 2);
    b.glow('#ffab5a', x + 17, 322, 10, 0.22);
  }
  b.rect(chalk, 453, 329, 77, 2);
  for (let i = 0; i < 4; i++) {
    b.rect(steel, 458 + i * 18, 331, 2, 23);
    if (i < n) b.lamp(464 + i * 18, 334, 7, true);
  }
  // A door big enough for a truck, standing open while there is work on.
  b.rect(outline, 463, 340, 13, 17);
  if (n) {
    b.glowing('#5d4a62', b.grad(341, 16, '#e07a3a', '#ffe6a0'), 464, 341, 11, 16);
    b.glow('#ff8a34', 469, 356, 17, 0.5, 0.5);
  } else b.rect('#574a68', 464, 341, 11, 16);
  b.rect('#8d5a6e', 464, 341, 11, 3);
  b.rect(steel, 464, 342, 11, 1);
  // The frame of the turbine. What turns inside it is drawn as it turns.
  const [wx, wy] = WHEEL;
  b.cast(wx, 362, 15, 34, 0.2);
  b.foot = 365;
  b.poly(outline, [wx - 15, 366], [wx - 8, 350], [wx + 9, 350], [wx + 16, 366]);
  b.poly(alloy, [wx - 13, 365], [wx - 7, 352], [wx + 8, 352], [wx + 14, 365]);
  b.oval(outline, wx, wy, 19);
  b.oval(ochre, wx, wy, 18);
  for (let i = 0; i < 40; i++) {
    const t = (i / 40) * 2 * Math.PI;
    b.rect(Math.cos(t) - Math.sin(t) > 0.5 ? '#ffd0a0' : Math.cos(t) - Math.sin(t) < -0.6 ? '#8d5568' : '#dd9a80', wx + 17 * Math.cos(t), wy + 17 * Math.sin(t), 2, 2);
  }
  b.oval(steel, wx, wy, 15);
  b.oval('#1b2544', wx, wy, 14);
  if (n) b.glow('#29babe', wx, wy, 22, 0.42);
  vault(b, 588, 366, 9, 10, 7, '#8d6a92', n > 2);
  mast(b, 572, 352, 31);
  b.wire([553, 328], [571, 323], 4);
  cargo(b, 480, 364, 3);
  post(b, 503, 366);
  post(b, 455, 362);
  grass(b, 440, 364, 14, 2);
  grass(b, 566, 370, 9, 2);
}
