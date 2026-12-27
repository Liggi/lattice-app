/** The study lamp, and what is drawn beside a hint once it is open. All of them are drawn here, a pixel at a time. */
import type { HintPicture } from '@/types/study-hint';
import type { Pen } from '../Visualiser/Quayside/surface';

export const LAMP = { w: 22, h: 22 }, PICTURE = { w: 36, h: 40 };

const SHADE = ['     dd    ', '   ddtgd   ', '  dtttggd  ', ' dttttgggd ', ' dtttgggggd', ' dgtgggggdd', ' dgggggdbbw', ' dgggdbbww ', ' dgdbbww   ', ' dbbww     ', '  ww       '];
/** The green lamp over the notebook. Its outline is darker on paper than on the page. */
export function lamp({ g, r }: Pen, onPaper: boolean): void {
  const outline = onPaper ? '#563040' : '#844c3b', copper = '#d98c50', brass = '#ffd584';
  const shade: Record<string, string> = { d: onPaper ? '#14434a' : '#116464', t: '#51d6b4', g: '#18a393', b: '#ffb249', w: '#fff1a9' };
  r(2, 17, 11, 3, outline); r(3, 17, 9, 2, copper); r(4, 17, 7, 1, brass);
  for (let i = 0; i < 10; i++) { const x = 3 + Math.floor(i * .36); r(x, 7 + i, 3, 1, outline); r(x + 1, 7 + i, 1, 1, brass); }
  for (let i = 0; i < 8; i++) { const y = 7 - Math.floor(i * .6); r(3 + i, y, 1, 3, outline); r(3 + i, y, 1, 1, brass); }
  r(2, 6, 4, 4, outline); r(3, 6, 2, 3, copper); r(3, 7, 2, 1, '#ffe0a1');
  const glow = g.createRadialGradient(15, 12, .4, 15, 12, 8);
  glow.addColorStop(0, '#ffd561cc');
  glow.addColorStop(1, '#ffc94700');
  g.fillStyle = glow;
  g.fillRect(7, 4, 15, 17);
  r(13, 9, 5, 4, '#f89433'); r(14, 10, 3, 3, '#fff799');
  SHADE.forEach((row, y) => [...row].forEach((each, x) => { if (each !== ' ') r(9 + x, 1 + y, 1, 1, shade[each]); }));
}

const OUT = '#21142a', WOOD = '#a4543c', LIT = '#d98753', DEEP = '#74363a', BRASS = '#f2be62', GLINT = '#fff3c0', CREAM = '#fff0cf', FOLD = '#dcbf92', TEAL = '#348e96', PALE = '#8ce6d9', RED = '#e5503a', LEAF = '#4fae62', MOSS = '#2c7349', INK = '#3a2433';

/** What each stands on, as faint as the ground under it. */
function ground({ g, r }: Pen, x: number, w: number): void {
  g.globalAlpha = .35;
  r(x, 37, w, 2, '#0d0716');
  g.globalAlpha = 1;
}

/** Each is about as wide as it is tall and stands at the foot of its 36 by 40. */
export const PICTURES: Readonly<Record<HintPicture, (pen: Pen) => void>> = {
  /** A box camera on three legs, whose lens is an eye. */
  camera(p) {
    const { r, line, oval, px } = p, x = 17, b = 27;
    ground(p, 5, 25);
    for (const i of [1, 0, 2]) {
      const from = x + (i - 1) * 5, to = x + (i - 1) * 9;
      line(from, b, to, 35, OUT, 3); line(from + 1, b, to + 1, 35, i === 1 ? DEEP : LIT); r(to, 35, 3, 2, BRASS);
    }
    line(6, 16, 2, 21, OUT, 2); line(2, 21, 4, 26, OUT, 2); px(3, 22, BRASS);
    r(6, 11, 23, 17, OUT); r(7, 12, 21, 15, WOOD); r(7, 12, 21, 2, LIT); r(7, 25, 21, 2, DEEP); r(26, 14, 2, 11, DEEP); r(9, 15, 17, 9, INK);
    for (const u of [7, 26]) for (const v of [12, 25]) r(u, v, 2, 2, BRASS);
    r(12, 7, 9, 5, OUT); r(13, 8, 7, 3, WOOD); r(13, 8, 7, 1, LIT); r(8, 9, 3, 2, RED); px(8, 9, '#ff9a7a');
    line(25, 11, 27, 7, BRASS); oval(28, 5, 4, 4, OUT); oval(28, 5, 3, 3, '#b9c8d2'); oval(28, 5, 1, 1, '#fffbe6');
    oval(x, 20, 8, 8, OUT); oval(x, 20, 7, 7, BRASS); px(13, 15, GLINT); px(12, 16, GLINT); oval(x, 20, 6, 6, '#120d20'); oval(x, 20, 5, 5, '#2b2558');
    oval(18, 20, 4, 4, '#2b6473'); oval(18, 20, 3, 3, TEAL); r(16, 21, 5, 1, PALE); r(16, 22, 5, 1, PALE); r(17, 23, 3, 1, PALE);
    r(17, 19, 3, 3, '#0d0918'); r(15, 17, 2, 2, '#ffffff'); px(20, 22, '#ffffff');
  },
  /** A bound notebook with a ribbon, and a pencil across it. */
  notebook(p) {
    const { r, line, px } = p;
    ground(p, 4, 28);
    r(5, 5, 24, 33, OUT); r(6, 6, 22, 31, MOSS); r(6, 6, 22, 1, LEAF); r(6, 6, 4, 31, '#1d4f3c'); r(9, 6, 1, 31, OUT);
    r(26, 8, 2, 29, CREAM); r(7, 35, 21, 2, CREAM); r(8, 36, 20, 1, FOLD); r(27, 9, 1, 27, FOLD);
    r(13, 11, 10, 8, OUT); r(14, 12, 8, 6, CREAM); r(15, 14, 6, 1, WOOD); r(15, 16, 4, 1, WOOD);
    r(21, 35, 3, 5, OUT); r(22, 35, 1, 4, RED);
    line(14, 31, 29, 16, OUT, 4); line(15, 31, 29, 17, BRASS, 2); line(16, 32, 30, 18, '#c98735');
    r(29, 14, 4, 4, OUT); r(30, 15, 2, 2, '#ef8a80'); r(12, 32, 4, 3, OUT); r(14, 32, 2, 2, CREAM); px(13, 34, INK);
  },
  /** A folded map with a way marked on it. */
  map(p) {
    const { r, line, oval, poly, px } = p;
    ground(p, 2, 32);
    poly(OUT, 1, 12, 12, 8, 23, 12, 35, 8, 35, 34, 23, 38, 12, 34, 1, 38);
    poly(CREAM, 2, 13, 12, 9, 12, 33, 2, 36); poly(FOLD, 13, 9, 22, 13, 22, 36, 13, 33); poly(CREAM, 23, 13, 34, 9, 34, 33, 23, 36);
    poly('#a9d39a', 2, 26, 7, 23, 12, 27, 12, 33, 2, 36); poly('#7fb483', 13, 28, 17, 31, 17, 34, 13, 33);
    poly('#83c9d6', 23, 13, 34, 9, 34, 17, 28, 20, 23, 17); poly('#64a9b9', 18, 12, 22, 13, 22, 17, 19, 15);
    for (const [x, y] of [[5, 30], [7, 28], [9, 26], [11, 25], [14, 26], [16, 28], [18, 29], [20, 28], [23, 27], [25, 25]]) r(x, y, 1, 1, RED);
    line(3, 32, 5, 34, DEEP); line(5, 32, 3, 34, DEEP);
    oval(27, 14, 5, 5, OUT); poly(OUT, 23, 17, 32, 17, 28, 25, 27, 25); oval(27, 14, 4, 4, RED); poly(RED, 24, 17, 31, 17, 28, 23, 27, 23); oval(27, 14, 1, 1, CREAM); px(25, 12, '#ffb49a');
  },
  /** A table wireless with its aerial up. */
  radio(p) {
    const { r, line, oval, px } = p;
    ground(p, 2, 32);
    line(25, 14, 32, 2, OUT, 2); line(25, 13, 32, 1, '#b9c8d2'); r(31, 0, 3, 3, OUT); px(32, 1, GLINT);
    r(2, 13, 32, 24, OUT); r(3, 14, 30, 22, WOOD); r(3, 14, 30, 2, LIT); r(3, 33, 30, 3, DEEP); r(5, 36, 4, 2, OUT); r(27, 36, 4, 2, OUT);
    oval(12, 24, 7, 7, OUT); oval(12, 24, 6, 6, FOLD);
    for (let y = 19; y <= 29; y += 2) r(8, y, 9, 1, WOOD);
    r(21, 18, 11, 7, OUT); r(22, 19, 9, 5, '#ffcf73'); r(22, 19, 9, 1, GLINT);
    for (let x = 23; x < 31; x += 2) r(x, 22, 1, 2, DEEP);
    r(27, 19, 1, 5, RED);
    for (const x of [23, 29]) { oval(x, 29, 2, 2, OUT); oval(x, 29, 1, 1, BRASS); px(x - 1, 28, GLINT); }
  },
  /** A pair of scales, one side a little lower. */
  scales(p) {
    const { r, line, oval, poly, px } = p;
    ground(p, 8, 20);
    r(9, 34, 18, 4, OUT); r(10, 35, 16, 2, WOOD); r(10, 35, 16, 1, LIT); r(16, 7, 4, 28, OUT); r(17, 8, 2, 27, BRASS); r(17, 8, 1, 27, GLINT);
    line(5, 12, 30, 8, OUT, 3); line(5, 13, 30, 9, BRASS); oval(18, 6, 3, 3, OUT); oval(18, 6, 2, 2, BRASS); px(17, 5, GLINT);
    for (const [x, y] of [[6, 14], [30, 10]]) {
      line(x, y, x - 5, y + 12, OUT); line(x, y, x + 5, y + 12, OUT);
      poly(OUT, x - 7, y + 12, x + 7, y + 12, x + 4, y + 17, x - 4, y + 17); r(x - 5, y + 13, 11, 1, GLINT); r(x - 4, y + 14, 9, 1, BRASS); r(x - 3, y + 15, 7, 1, '#c98735');
    }
    r(3, 21, 7, 5, OUT); r(4, 22, 5, 4, TEAL); r(4, 22, 5, 1, PALE); oval(30, 20, 2, 2, OUT); oval(30, 20, 1, 1, RED);
  },
  /** Two dice, as they fell. */
  dice(p) {
    const { r, poly, oval } = p;
    ground(p, 3, 31);
    poly(OUT, 13, 2, 24, 7, 24, 20, 13, 25, 2, 20, 2, 7);
    poly(CREAM, 13, 3, 23, 8, 13, 12, 3, 8); poly('#f3d9ad', 3, 9, 12, 13, 12, 23, 3, 19); poly(FOLD, 14, 13, 23, 9, 23, 19, 14, 23);
    r(12, 7, 3, 2, RED); for (const [x, y] of [[5, 12], [9, 19], [7, 16]]) r(x, y, 2, 2, INK); for (const [x, y] of [[16, 15], [20, 18]]) r(x, y, 2, 2, INK);
    r(16, 18, 18, 20, OUT); r(17, 19, 16, 18, '#d9493a'); r(17, 19, 16, 2, '#ff8f72'); r(31, 21, 2, 16, '#a5322f'); r(17, 35, 16, 2, '#a5322f');
    for (const [x, y] of [[20, 24], [28, 24], [24, 28], [20, 32], [28, 32]]) oval(x, y, 1, 1, CREAM);
  },
  /** An alarm clock on two feet. */
  clock(p) {
    const { r, line, oval, px } = p;
    ground(p, 5, 26);
    line(9, 32, 6, 36, OUT, 3); line(26, 32, 29, 36, OUT, 3);
    for (const x of [9, 26]) { oval(x, 8, 5, 4, OUT); oval(x, 8, 4, 3, BRASS); r(x - 2, 6, 2, 1, GLINT); }
    r(16, 3, 4, 6, OUT); r(17, 4, 2, 5, BRASS);
    oval(18, 22, 14, 14, OUT); oval(18, 22, 13, 13, TEAL); oval(18, 22, 12, 12, '#2d6370'); oval(18, 22, 10, 10, CREAM);
    for (const [x, y] of [[18, 13], [27, 22], [18, 31], [9, 22]]) r(x, y, 1, 1, DEEP);
    line(18, 22, 18, 15, INK, 2); line(18, 22, 23, 25, INK, 2); r(18, 22, 2, 2, RED); px(9, 14, PALE); px(8, 15, PALE); px(10, 13, PALE);
  },
  /** A plant with its first leaves. */
  seedling(p) {
    const { r, line, oval, poly } = p;
    ground(p, 7, 22);
    line(17, 24, 18, 12, OUT, 4); line(18, 24, 19, 12, LEAF, 2);
    oval(10, 11, 8, 5, OUT); oval(10, 11, 7, 4, LEAF); r(6, 9, 7, 1, '#9bdc82'); line(6, 12, 17, 13, MOSS);
    oval(26, 8, 8, 5, OUT); oval(26, 8, 7, 4, LEAF); r(23, 6, 7, 1, '#9bdc82'); line(19, 11, 30, 8, MOSS);
    poly(OUT, 8, 26, 28, 26, 25, 38, 11, 38); poly(WOOD, 9, 27, 27, 27, 24, 37, 12, 37); poly(DEEP, 23, 27, 27, 27, 24, 37, 21, 37);
    r(6, 23, 25, 6, OUT); r(7, 24, 23, 4, LIT); r(7, 24, 23, 1, '#f2ab78'); r(26, 25, 4, 3, WOOD);
  },
};
