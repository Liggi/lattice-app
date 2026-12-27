/**
 * The one thing a piece of work was about, on the deck at dusk, for the page
 * of the journal it is on. `settled` is whether it came right, and changes only
 * what can be out of place: a phone, a screen, a list and where a tap lands.
 */
import type { Picture } from '@/types/journal';

type Rect = (x: number, y: number, w: number, h: number, colour: string) => void;
type Line = (x1: number, y1: number, x2: number, y2: number, colour: string) => void;
type Circle = (x: number, y: number, radius: number, colour: string) => void;
interface Brush { r: Rect; circle: Circle; ray: Line; stepped: Rect }
type Draw = (brush: Brush, settled: boolean) => void;

export const WIDTH = 94, HEIGHT = 68;
const INK = '#11132f', AMBER = '#ffae54', CREAM = '#fff5bf', SEA = '#5fb6cd', TEAL = '#277792', PALE = '#e3fff9', PAPER = '#fff6c6', BRICK = '#c4534a', NIGHT = '#25607d', DIM = '#9fc4cc';
const MOON = { sky: ['#172a50', '#213766', '#304884', '#474e91', '#805393', '#c15d86', '#f58b70', '#ffb978', '#fcd493'], stars: '#c8e9ff', far: '#925687', near: '#4c427b', sea: '#1a3667', glints: ['#2b4878', '#4c6294', '#213e73'] };
const HARBOUR = { sky: ['#462538', '#5a2d42', '#77384c', '#9a4753', '#c05c56', '#de785b', '#f4966a', '#ffb67a', '#ffd59a'], stars: '#ffe3b8', far: '#a54d52', near: '#693448', sea: '#3c2a4c', glints: ['#5b3a58', '#7d4a60', '#4b3154'] };

function brush(p: CanvasRenderingContext2D): Brush {
  const r: Rect = (x, y, w, h, colour) => { p.fillStyle = colour; p.fillRect(Math.round(x), Math.round(y), w, h); };
  return {
    r,
    circle: (x, y, radius, colour) => { for (let j = -radius; j <= radius; j++) { const w = Math.floor(Math.sqrt(radius * radius - j * j)); r(x - w, y + j, 2 * w + 1, 1, colour); } },
    ray: (x1, y1, x2, y2, colour) => { const long = Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), 1); for (let i = 0; i <= long; i++) r(Math.round(x1 + (x2 - x1) * i / long), Math.round(y1 + (y2 - y1) * i / long), 1, 1, colour); },
    stepped: (x, y, w, h, colour) => { r(x + 2, y, w - 4, h, colour); r(x + 1, y + 1, w - 2, h - 2, colour); r(x, y + 2, w, h - 4, colour); },
  };
}

function evening({ r, circle }: Brush, moon: boolean): void {
  const { sky, stars, far: distant, near: nearer, sea, glints } = moon ? MOON : HARBOUR;
  sky.forEach((colour, i) => r(0, i * 5, 94, 5, colour));
  for (const [x, y] of [[7, 2], [24, 6], [38, 10], [30, 16], [85, 12], [76, 3], [86, 17], [91, 4], [42, 4], [15, 12], [22, 20], [83, 8], [61, 12], [43, 21]]) r(x, y, 1, 1, stars);
  r(34, 8, 1, 5, CREAM); r(33, 10, 3, 1, CREAM); r(88, 18, 1, 5, CREAM); r(87, 20, 3, 1, CREAM);
  r(23, 24, 19, 1, '#af6194'); r(29, 23, 4, 1, '#9665a3'); r(80, 25, 11, 1, '#9a6598');
  circle(39, 37, 6, '#ffe09b'); circle(39, 37, 5, '#fff8cd'); r(18, 35, 17, 1, '#ffa075'); r(33, 37, 4, 1, '#ffca77');
  for (let i = 0; i < 94; i++) {
    const far = 36 + Math.round(3 * Math.sin(i / 6) + Math.cos(3 * i / 6)), near = 41 + Math.round(3 * Math.sin((i - 12) / 5) + Math.sin(i / 2));
    r(i, far, 1, 45 - far, distant); r(i, near, 1, 45 - near, nearer);
  }
  r(0, 45, 94, 23, sea); r(0, 45, 94, 1, '#93658e'); r(0, 46, 94, 1, '#45538d');
  for (let i = 0; i < 78; i++) r((i * 31) % 94, 47 + (i * i * 7) % 21, 2 + (i % 5), 1, glints[i % 3]);
  for (let i = 0; i < 11; i++) r(39 + Math.round(Math.cos(i * 3) * 3) - 4, 45 + i, 7 - (i % 6), 1, i < 4 ? '#fbb98b' : '#af6688');
  for (const [x, h] of [[25, 5], [30, 4], [34, 3], [82, 5], [87, 6], [91, 5]]) { r(x, 45 - h, 5, h, '#292f59'); r(x, 45 - h - 1, 4, 1, '#664d73'); r(x + 1, 46 - h, 1, 1, '#ffdf96'); r(x + 3, 46 - h, 1, 1, '#fe9879'); }
  for (let i = 0; i < 3; i++) r(30 + i * 2, 58 - i, 62 - 2 * i, 1, '#182248');
  r(36, 57, 58, 2, '#875271'); r(36, 57, 58, 1, '#e28f71'); r(31, 59, 63, 1, '#543962'); r(29, 60, 65, 3, '#27264c'); r(31, 63, 63, 1, '#101e40');
  for (let i = 0; i < 9; i++) r(36 + i * 7, 57, 1, 3, '#53355a');
  for (const x of [34, 41, 81, 89]) { r(x, 56, 3, 10, INK); r(x, 56, 2, 7, '#46365f'); r(x, 55, 3, 1, '#e6a379'); r(x, 57, 2, 1, '#7d4b61'); }
}

/** A sheet or a screen, standing on the deck. */
function sheet({ stepped, r }: Brush, x: number, y: number, w: number, h: number, colour: string, edge: string): void {
  stepped(x - 1, y - 1, w + 2, h + 2, INK); stepped(x, y, w, h, edge); stepped(x, y, w, h - 2, colour); r(x + 2, y + 1, w - 4, 1, '#fffef0');
}
/** A letter, folded once, with a ribbon in it. */
function folded({ stepped, r }: Brush, x: number, y: number, lines = true): void {
  stepped(x - 1, y, 29, 31, INK); r(x, y + 1, 23, 28, '#c69268'); r(x + 3, y, 24, 29, '#6f3e59'); r(x + 2, y, 24, 28, '#ffd580'); r(x + 3, y + 1, 22, 25, PAPER); r(x + 4, y + 2, 2, 22, '#ffeab1'); r(x + 19, y, 3, 7, BRICK); r(x + 19, y + 5, 3, 2, '#ac3444');
  if (!lines) return;
  r(x + 7, y + 5, 9, 2, '#9c573f'); for (let i = 0; i < 3; i++) r(x + 7, y + 9 + 3 * i, i === 2 ? 9 : 14, 1, '#af7e5e'); r(x + 7, y + 20, 12, 2, '#eab373');
}
function hand({ r, ray }: Brush, x: number, y: number): void {
  for (let j = 0; j < 16; j++) { r(x, y + j, Math.min(j + 1, 11), 1, INK); if (j > 2 && j < 14) r(x + 1, y + j, Math.min(8, j - 1), 1, '#fffcef'); }
  ray(x + 1, y + 15, x + 9, y + 10, INK); r(x + 6, y + 11, 6, 6, INK); r(x + 7, y + 11, 3, 5, '#fffdf1'); r(x + 10, y + 15, 1, 2, '#fffdf1'); r(x + 1, y + 14, 3, 2, INK);
}

/** The clipboard a board is drawn as. */
function clipboard({ r, circle, stepped }: Brush): void {
  stepped(42, 10, 40, 49, INK);
  stepped(43, 11, 38, 46, '#853f43');
  stepped(43, 11, 38, 44, '#df7943');
  stepped(44, 11, 36, 42, '#ffd16d');
  r(45, 11, 11, 1, '#fff6bf');
  r(43, 14, 1, 8, '#fff6bf');
  r(46, 15, 32, 37, '#b95742');
  r(46, 14, 32, 36, '#ffe3a8');
  r(47, 14, 30, 35, '#fff9d2');
  r(48, 16, 2, 32, '#ffedb7');
  circle(62, 9, 5, INK);
  circle(62, 9, 4, '#196684');
  circle(62, 8, 3, '#69cde2');
  circle(62, 8, 2, INK);
  stepped(52, 10, 21, 8, INK);
  r(53, 11, 19, 5, '#196684');
  r(54, 11, 17, 3, '#69cde2');
  r(55, 11, 8, 1, '#d9fff2');
  r(54, 15, 17, 1, '#4296ba');
  r(53, 18, 19, 1, '#d79f65');
}

const DRAWN: Readonly<Record<Picture, Draw>> = {
  phone: (b, settled) => {
    const { r, stepped } = b, x = 47, w = 29, y = settled ? 16 : 26;
    stepped(x - 1, 6, w + 2, 53, INK); stepped(x, 6, w, 51, '#833d3f'); stepped(x, 6, w, 49, '#e98443'); stepped(x + 1, 6, w - 2, 47, '#ffcc6e'); stepped(x + 2, 7, w - 4, 46, '#895747');
    stepped(x + 2, 8, w - 4, 42, INK); r(x + 10, 8, 9, 1, '#957276'); r(x + 23, 8, 1, 1, '#bff5ec'); r(x + 12, 51, 5, 1, CREAM);
    r(x + 3, 10, w - 6, 38, '#d4efea');
    // The question before it goes up out of the way as this one comes to the top.
    if (!settled) { r(x + 3, 14, w - 6, 10, '#a6cfdb'); r(x + 5, 16, 15, 1, TEAL); r(x + 5, 18, 11, 1, TEAL); r(x + 5, 21, 5, 1, TEAL); r(x + 3, 23, 23, 1, '#6797b4'); }
    r(x + 5, y, 16, 2, '#283e64'); r(x + 5, y + 4, 12, 1, '#4d7290');
    for (let i = 0; i < 3; i++) {
      const v = y + 7 + i * 8, warm = i === 2;
      const seen = 48 - v;
      if (seen < 2) continue;
      if (seen < 7) { r(x + 5, v, 19, seen, warm ? '#ad523f' : '#20466b'); r(x + 6, v + 1, 17, Math.min(4, seen - 1), warm ? '#ffd070' : '#519aba'); continue; }
      stepped(x + 5, v, 19, 7, warm ? '#ad523f' : '#20466b'); r(x + 6, v + 1, 17, 4, warm ? '#ffd070' : '#519aba'); r(x + 6, v + 1, 5, 1, warm ? CREAM : '#80d9dc'); r(x + 8, v + 3, i === 1 ? 9 : 12, 1, warm ? '#7a3c34' : PALE);
    }
    r(x + 3, 10, w - 6, 4, NIGHT); r(x + 6, 11, 9, 2, '#f0fdeb'); r(x + 22, 11, 2, 2, SEA); r(x + 2, 48, w - 4, 2, INK);
    r(x + 1, 10, 1, 11, CREAM); r(x + 1, 27, 1, 4, CREAM); r(x + 4, 6, 7, 1, '#ffffbc');
  },
  screen: ({ r, circle, stepped }, settled) => {
    r(56, 45, 13, 11, INK);
    r(58, 46, 9, 9, '#935449');
    r(59, 48, 5, 6, '#df7943');
    r(59, 50, 1, 4, '#ffd16d');
    stepped(49, 53, 27, 6, INK);
    r(51, 54, 23, 3, '#853f43');
    r(51, 54, 23, 2, '#ffd16d');
    r(53, 54, 9, 1, '#fff6bf');

    stepped(38, 9, 49, 41, INK);
    stepped(39, 10, 47, 38, '#853f43');
    stepped(39, 10, 47, 36, '#df7943');
    stepped(40, 10, 45, 35, '#ffd16d');
    stepped(41, 11, 43, 33, INK);
    r(42, 10, 17, 1, '#fff6bf');
    r(39, 14, 1, 9, '#fff6bf');
    r(42, 12, 41, 31, '#253052');
    r(42, 12, 41, 2, '#1e2143');
    r(42, 43, 41, 1, INK);
    r(78, 45, 3, 1, '#d9fff2');

    // Use the same paper edges and three options at both scales.
    const x = settled ? 56 : 49, y = settled ? 19 : 12, q = settled ? 1 : 2;
    const px: Rect = (i, j, w, h, c) => { r(x + i * q, y + j * q, w * q, h * q, c); };
    px(0, 0, 13, 15, '#513452');
    px(0, 0, 13, 2, INK);
    px(1, 0, 5, 1, '#69cde2');
    px(10, 0, 2, 1, '#fff6bf');
    px(1, 2, 11, 12, '#fff6bf');
    px(1, 13, 11, 1, '#ffd16d');
    px(6, 14, 1, 1, '#ffd16d');
    px(2, 3, 9, 9, '#2d2443');
    px(3, 4, 6, 1, '#fff6bf');
    for (let i = 0; i < 3; i++) px(3, 6 + 2 * i, i === 1 ? 5 : 7, 1, i === 0 ? '#ffd16d' : '#a294a4');
    if (!settled) return;

    // The complete lower half, with the same amber lights as the world outside.
    r(56, 33, 13, 10, '#63344b');
    r(56, 33, 13, 1, '#ab6055');
    r(64, 33, 2, 7, '#287085');
    r(64, 36, 4, 1, '#69cde2');
    r(59, 34, 4, 3, INK);
    r(59, 34, 4, 1, '#ffd16d');
    r(60, 35, 2, 1, '#f2883a');
    for (const i of [57, 62, 67]) {
      r(i, 37, 2, 3, '#df7943');
      r(i, 37, 1, 1, '#fff6bf');
    }
    r(56, 40, 13, 3, INK);
    r(57, 41, 7, 1, '#9da2c9');
    r(66, 41, 2, 1, '#69cde2');
    r(45, 14, 5, 1, '#d9fff2');
    r(53, 14, 19, 1, '#7285b9');
    circle(57, 14, 2, '#69cde2');
    circle(57, 14, 1, '#d9fff2');
    r(75, 14, 5, 1, '#d9fff2');
    r(77, 12, 1, 5, '#d9fff2');
  },
  letter: (b) => { folded(b, 49, 25); },
  envelope: (b) => {
    const { r, stepped, circle } = b, x = 56, y = 31;
    folded(b, 45, 13); stepped(x, y, 25, 21, INK); stepped(x + 1, y + 2, 23, 17, '#376290'); stepped(x + 1, y + 1, 23, 15, '#60b2cd'); r(x + 3, y + 3, 19, 11, '#adf2ee');
    for (let i = 0; i < 9; i++) { r(x + 2 + i, y + 2 + i, 3, 1, '#376290'); r(x + 21 - i, y + 2 + i, 2, 1, '#376290'); }
    circle(x + 12, y + 11, 4, INK); circle(x + 12, y + 11, 3, '#ef8454'); circle(x + 12, y + 10, 2, CREAM);
  },
  bell: ({ r, circle, stepped, ray }) => {
    circle(61, 16, 6, INK); circle(61, 16, 4, AMBER); circle(61, 16, 2, '#354082'); circle(61, 49, 8, INK); circle(61, 49, 6, '#c56435'); circle(61, 49, 4, '#fda848');
    circle(61, 32, 16, INK); circle(61, 32, 14, '#ae533f'); circle(60, 31, 13, '#e88a45'); circle(59, 31, 12, '#ffd262'); r(45, 30, 33, 16, INK); r(47, 30, 29, 14, '#ae533f'); r(47, 30, 26, 14, '#e88a45'); r(47, 30, 23, 14, '#ffd262');
    r(49, 28, 4, 13, CREAM); r(50, 26, 4, 2, CREAM); r(52, 24, 3, 2, CREAM); r(46, 39, 31, 3, INK); r(47, 40, 28, 1, '#bb5441');
    stepped(40, 42, 43, 10, INK); stepped(42, 43, 39, 7, '#be5540'); stepped(42, 43, 39, 5, AMBER); r(45, 43, 32, 1, '#fff9af'); r(44, 45, 7, 2, CREAM);
    for (const side of [-1, 1]) { ray(61 + side * 18, 18, 61 + side * 22, 23, AMBER); ray(61 + side * 22, 23, 61 + side * 22, 30, AMBER); ray(61 + side * 23, 17, 61 + side * 26, 22, CREAM); }
  },
  stopwatch: ({ r, circle, stepped, ray }) => {
    circle(61, 34, 21, INK); circle(61, 33, 20, '#ac614b'); circle(61, 32, 19, AMBER); circle(61, 32, 17, '#fee4a5'); circle(61, 32, 16, INK); circle(61, 32, 15, '#eff9df');
    for (let i = 0; i < 12; i++) { const [c, n] = [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)]; ray(Math.round(61 + 12 * c), Math.round(32 + 12 * n), Math.round(61 + 14 * c), Math.round(32 + 14 * n), TEAL); }
    ray(61, 32, 70, 24, '#ae4048'); ray(61, 32, 54, 28, INK); circle(61, 32, 2, INK); circle(61, 32, 1, '#ffd380'); stepped(56, 5, 11, 7, INK); r(57, 6, 9, 4, AMBER); r(57, 6, 9, 1, '#fff4a8');
  },
  hourglass: ({ r, stepped }) => {
    stepped(47, 8, 29, 6, INK); r(48, 9, 27, 3, AMBER); r(48, 9, 27, 1, CREAM); stepped(47, 52, 29, 6, INK); r(48, 53, 27, 3, '#c56435'); r(48, 53, 27, 1, AMBER);
    for (let i = 0; i < 19; i++) { const w = Math.max(3, 21 - i); for (const y of [14 + i, 51 - i]) { r(61 - Math.floor(w / 2) - 1, y, w + 2, 1, INK); r(61 - Math.floor(w / 2), y, w, 1, '#c8f0ee'); } }
    for (let i = 0; i < 11; i++) { const w = 19 - i * 2 + (i > 6 ? 3 : 0); r(61 - Math.floor(w / 2), 51 - i, w, 1, i > 8 ? '#ffe09b' : '#f4a758'); }
    r(53, 16, 2, 5, '#fff'); r(49, 14, 1, 38, '#8f4a48'); r(73, 14, 1, 38, '#8f4a48');
  },
  drawers: (b) => {
    const { r, stepped } = b;
    stepped(46, 8, 35, 50, INK); r(48, 9, 31, 47, '#7c4152'); r(48, 9, 29, 46, '#b9694f'); r(48, 9, 29, 2, '#ffc078');
    for (let i = 0; i < 3; i++) {
      const y = 13 + i * 14, open = i !== 1;
      if (open) { r(50, y - 3, 23, 5, '#4d2941'); for (const [x, h] of [[52, 5], [57, 7], [63, 4], [68, 6]]) { r(x, y - h + 2, 5, h, PAPER); r(x + 1, y - h + 3, 3, 1, '#af7e5e'); } }
      r(50 - (open ? 2 : 0), y + (open ? 2 : 0), 25 + (open ? 4 : 0), 11, INK); r(51 - (open ? 2 : 0), y + 1 + (open ? 2 : 0), 23 + (open ? 4 : 0), 9, open ? '#ff9a5e' : '#4f9cbb'); r(51 - (open ? 2 : 0), y + 1 + (open ? 2 : 0), 23 + (open ? 4 : 0), 1, open ? '#ffe09b' : '#a9ecea');
      r(59, y + 5 + (open ? 2 : 0), 7, 2, INK); r(59, y + 4 + (open ? 2 : 0), 7, 1, CREAM);
    }
  },
  list: (b, settled) => {
    const { r, stepped } = b;
    sheet(b, 46, 7, 39, 49, '#dcf5f2', '#6fb1c4'); r(47, 8, 37, 10, NIGHT); r(50, 11, 14, 2, PALE); r(50, 14, 8, 1, SEA);
    for (let i = 0; i < 4; i++) { const v = 21 + i * 8; r(50, v, 4, 4, i < 2 ? AMBER : SEA); r(57, v, [21, 17, 22, 14][i], 1, '#283e64'); r(57, v + 3, [13, 19, 16, 10][i], 1, DIM); r(49, v + 6, 33, 1, '#b5dcdf'); }
    // One of them out of its place, or back in it.
    if (settled) { r(48, 27, 35, 8, '#ffe3a8'); r(50, 29, 4, 4, AMBER); r(57, 29, 17, 1, '#7a3c34'); r(57, 32, 19, 1, '#b98a5c'); return; }
    r(48, 27, 35, 8, '#b5dcdf'); stepped(56, 35, 33, 12, INK); stepped(57, 36, 31, 9, '#ffd070'); r(60, 38, 4, 4, '#ad523f'); r(67, 38, 15, 1, '#7a3c34'); r(67, 41, 11, 1, '#7a3c34');
  },
  ledger: (b) => {
    const { r, stepped } = b;
    stepped(41, 24, 49, 33, INK); r(42, 26, 47, 29, '#7c3b4b'); r(42, 26, 47, 2, '#c4604f');
    for (const x of [44, 66]) { r(x, 21, 21, 32, '#d9a873'); r(x, 20, 21, 31, PAPER); r(x, 20, 21, 1, '#fffef0'); }
    r(64, 20, 3, 33, '#b77f5e'); r(65, 20, 1, 33, '#6f3e59');
    // The same mark, again and again.
    for (let i = 0; i < 4; i++) { const y = 25 + i * 6; r(47, y, 14, 1, '#9c573f'); r(47, y + 2, 9, 1, '#cfa582'); for (let k = 0; k < [3, 1, 4, 2][i]; k++) { r(69 + k * 4, y - 1, 2, 4, BRICK); r(69 + k * 4, y - 1, 1, 1, '#f39a7a'); } }
  },
  taps: (b, settled) => {
    const { r, stepped, circle } = b, x = settled ? 49 : 69, y = settled ? 32 : 34;
    sheet(b, 44, 7, 44, 42, '#dcf5f2', '#6fb1c4'); r(70, 49, 6, 3, INK); r(71, 49, 4, 2, '#6fb1c4');
    r(49, 12, 27, 2, '#283e64'); r(49, 16, 20, 1, DIM); r(49, 19, 24, 1, DIM);
    if (!settled) { stepped(48, 33, 17, 9, '#20466b'); r(49, 34, 15, 6, '#519aba'); r(52, 37, 8, 1, PALE); }
    stepped(x - 1, y - 1, 18, 11, INK); r(x, y, 16, 8, '#ffd070'); r(x, y, 16, 1, CREAM); r(x, y + 8, 16, 1, '#ad523f'); r(x + 3, y + 4, 9, 1, '#7a3c34');
    // What it was meant for, or something else that was in the way.
    circle(55, 37, 6, '#fff'); circle(55, 37, 5, settled ? '#ffd070' : '#519aba'); hand(b, 55, 37);
  },
  questions: (b) => {
    const { r } = b;
    sheet(b, 47, 4, 36, 53, PAPER, '#e3a765'); r(51, 8, 24, 2, '#6f3e59'); r(51, 12, 27, 1, '#af7e5e'); r(51, 15, 19, 1, '#af7e5e');
    for (const [y, l, colour] of [[19, 12, TEAL], [31, 15, '#c06a34'], [43, 11, TEAL]] as const) { r(51, y, 28, 1, '#ecca92'); r(51, y + 3, l, 2, colour); r(51, y + 7, 25, 1, '#b99a78'); }
  },
  note: (b) => {
    const { r } = b;
    sheet(b, 46, 7, 38, 49, PAPER, '#e3a765'); r(48, 9, 34, 21, '#bfe9e6'); r(48, 29, 34, 1, '#6fb1c4');
    for (const x of [52, 58]) { r(x, 13, 4, 4, TEAL); r(x, 17, 2, 2, TEAL); }
    r(52, 22, 26, 2, '#283e64'); r(52, 26, 17, 1, '#4d7290'); for (const [y, w] of [[35, 24], [39, 27], [43, 19], [48, 11]]) r(52, y, w, 1, '#af7e5e');
  },
  nametag: (b) => {
    const { r, stepped, circle, ray } = b;
    r(63, 6, 3, 8, INK); r(64, 6, 1, 8, '#d98757'); ray(64, 13, 49, 24, INK); ray(65, 13, 81, 24, INK);
    stepped(43, 22, 44, 29, INK); stepped(44, 23, 42, 26, '#c69268'); stepped(44, 23, 42, 24, PAPER); r(47, 24, 36, 1, '#fffef0'); circle(49, 26, 1, INK); circle(81, 26, 1, INK);
    // A signature, and the line it is on.
    for (const [x, y] of [[51, 38], [52, 35], [53, 32], [54, 33], [55, 36], [56, 38], [57, 36], [58, 35], [59, 37], [60, 38], [61, 36], [62, 35], [63, 37], [64, 38], [65, 37], [66, 33], [67, 31], [68, 34], [69, 38], [70, 37], [71, 36], [72, 37], [73, 38], [74, 37], [75, 36], [76, 36]] as const) r(x, y, 1, 2, TEAL);
    r(49, 42, 31, 1, '#af7e5e');
  },
  board: (b) => {
    const { r, stepped } = b;
    clipboard(b);
    const waves = (x: number, y: number): void => { for (const row of [0, 3]) [1, 0, 0, 1, 1, 0, 0, 1, 1].forEach((down, i) => { r(x + i, y + row + down, 1, 2, '#d9fff2'); }); };
    stepped(48, 20, 12, 10, '#196684');
    waves(50, 22);
    r(62, 21, 12, 2, INK);
    r(62, 25, 9, 1, '#774f56');
    r(62, 27, 11, 1, '#a6765b');
    r(49, 32, 26, 3, '#ac977a');
    r(49, 32, 20, 3, '#196684');
    r(49, 32, 20, 1, '#69cde2');
    r(48, 36, 28, 1, '#d9b07d');
    stepped(48, 38, 28, 11, '#196684');
    waves(50, 40);
    r(62, 41, 12, 2, '#d9fff2');
    r(62, 45, 8, 1, '#69cde2');
  },
  signpost: ({ r }) => {
    r(62, 8, 5, 50, INK); r(63, 9, 3, 48, '#8f4a48'); r(63, 9, 1, 48, '#d98757');
    // One arm each way, with a point at the end of it.
    const arm = (y: number, right: boolean, colour: string, light: string): void => { for (let i = 0; i < 13; i++) { const tip = 6 - Math.abs(6 - i), x = right ? 52 : 46 - tip; r(x, y + i, 31 + tip, 1, INK); if (i > 0 && i < 12) r(x + 1, y + i, 29 + tip, 1, i === 1 ? light : i > 9 ? '#ad6a45' : colour); } };
    arm(13, true, '#ffd580', CREAM); r(57, 18, 19, 1, '#6f3e59'); r(57, 21, 12, 1, '#6f3e59');
    arm(30, false, '#f3a562', '#ffe0a3'); r(49, 35, 17, 1, '#6f3e59'); r(49, 38, 21, 1, '#6f3e59');
  },
  retry: ({ r }) => {
    // Round, and nearly back to where it began.
    const part = (from: number, to: number, end: number, colour: (across: number) => string): void => { for (let j = -to; j <= to; j++) for (let i = -to; i <= to; i++) { const far = Math.hypot(i, j), turn = (Math.atan2(i, -j) + 2 * Math.PI) % (2 * Math.PI); if (far >= from && far <= to && turn > .75 && turn < end) r(63 + i, 34 + j, 1, 1, colour(i + j)); } };
    part(11, 22, 6.3, () => INK); part(12.5, 20.5, 6.24, (across) => (across < -14 ? CREAM : across < 12 ? '#ffd070' : '#e88a45'));
    for (let i = 0; i < 13; i++) { r(62, 5 + i, 2 + i, 1, INK); r(62, 30 - i, 2 + i, 1, INK); if (i > 1) { r(63, 5 + i, i - 1, 1, '#ffd070'); r(63, 30 - i, i - 1, 1, '#e88a45'); } }
  },
  tray: (b) => {
    const { r, stepped } = b;
    for (const [x, y, colour] of [[50, 10, '#a9ecea'], [45, 17, '#ffe3a8'], [48, 24, PAPER]] as const) { r(x - 1, y - 1, 34, 26, INK); r(x, y, 32, 24, colour); r(x + 4, y + 3, 15, 1, '#7a5a60'); r(x + 4, y + 5, 22, 1, '#c9a287'); }
    stepped(39, 35, 50, 22, INK); r(41, 36, 46, 19, '#7c4152'); r(41, 36, 46, 15, '#b9694f'); r(41, 36, 46, 2, '#ffc078'); stepped(55, 42, 18, 6, INK); r(57, 43, 14, 3, '#6f3e59');
  },
  lens: (b) => {
    const { r, circle, ray } = b;
    sheet(b, 42, 6, 33, 48, PAPER, '#e3a765'); r(46, 11, 19, 2, '#9c573f'); for (let i = 0; i < 8; i++) r(46, 17 + i * 4, [24, 20, 25, 16, 23, 19, 24, 13][i], 1, '#cfa582');
    for (let d = 0; d < 6; d++) ray(73 + d, 42 - Math.floor(d / 2), 84 + d, 55 - Math.floor(d / 2), d === 0 || d === 5 ? INK : d < 3 ? '#d98757' : '#8f4a48');
    circle(66, 31, 14, INK); circle(66, 31, 13, '#ffc078'); circle(66, 31, 11, INK); circle(66, 31, 10, '#c9f2ee');
    r(58, 27, 15, 1, '#6797b4'); r(58, 37, 13, 1, '#6797b4'); r(62, 31, 5, 4, BRICK); r(62, 31, 5, 1, '#f39a7a'); r(60, 24, 3, 1, '#fff'); r(59, 25, 1, 2, '#fff');
  },
  scales: ({ r, circle, ray }) => {
    r(61, 11, 5, 44, INK); r(62, 12, 3, 42, '#e98443'); r(62, 12, 1, 42, '#ffe09b'); circle(63, 10, 4, INK); circle(63, 10, 3, '#ffd070');
    r(50, 53, 27, 5, INK); r(51, 54, 25, 3, '#c56435'); r(51, 54, 25, 1, '#ffd070');
    for (let d = 0; d < 4; d++) ray(44, 19 + d, 83, 13 + d, d === 0 || d === 3 ? INK : '#ffd070');
    for (const [x, y, colour] of [[45, 21, '#60b2cd'], [82, 15, '#ef8454']] as const) {
      ray(x, y, x - 7, y + 18, CREAM); ray(x, y, x + 7, y + 18, CREAM);
      r(x - 5, y + 10, 10, 9, INK); r(x - 4, y + 11, 8, 8, colour); r(x - 4, y + 11, 8, 1, PALE);
      for (let i = 0; i < 5; i++) { r(x - 9 + i, y + 18 + i, 19 - i * 2, 1, INK); if (i < 4) r(x - 8 + i, y + 18 + i, 17 - i * 2, 1, i ? '#e98443' : '#ffe09b'); }
    }
  },
  chart: (b) => {
    const { r } = b;
    sheet(b, 41, 8, 47, 48, '#eff9df', '#6fb1c4'); r(46, 12, 19, 2, '#283e64'); r(46, 16, 12, 1, DIM);
    for (let i = 0; i < 4; i++) r(47, 23 + i * 7, 36, 1, '#c5e0d9');
    [13, 22, 9, 18, 15].forEach((h, i) => { const x = 49 + i * 7, warm = i % 2 === 1; r(x, 50 - h, 5, h, INK); r(x + 1, 51 - h, 3, h - 1, warm ? AMBER : '#519aba'); r(x + 1, 51 - h, 3, 1, warm ? CREAM : '#a9ecea'); });
    r(46, 50, 38, 1, INK);
  },
  lock: ({ r, circle, stepped }) => {
    // The bow is open, with the sky through it.
    for (let j = -16; j < 8; j++) for (let i = -16; i <= 16; i++) { const far = j < 0 ? Math.hypot(i, j) : Math.abs(i); if (far > 7.5 && far < 15.5) r(63 + i, 22 + j, 1, 1, far < 8.7 || far > 14.3 ? INK : i + j < -4 ? '#e6f1fa' : '#9fb4d8'); }
    stepped(42, 29, 43, 29, INK); stepped(43, 30, 41, 27, '#b9594a'); stepped(43, 30, 41, 24, '#ffbd5c'); r(46, 31, 35, 2, CREAM); r(44, 34, 2, 15, '#ffe09b');
    circle(63, 40, 4, INK); r(61, 42, 5, 8, INK); r(62, 39, 2, 1, '#8f4a48');
  },
};

/** With none, or one from a later server that this page doesn't have, it is the evening and nothing more. */
export function drawPicture(ink: CanvasRenderingContext2D, picture: Picture | null, settled: boolean, moon: boolean): void {
  const pen = brush(ink);
  evening(pen, moon);
  if (picture !== null && Object.hasOwn(DRAWN, picture)) DRAWN[picture](pen, settled);
}
