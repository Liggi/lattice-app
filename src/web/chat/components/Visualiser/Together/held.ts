/**
 * Flat things, as whoever has them would hold them. Each has a side that is
 * meant to be seen and is turned to the eyes it is meant for, so what we get
 * is how it looks from here: from above and aslant when they face along the
 * picture, and its back when they face us.
 *
 * `x` and `y` are the middle of the end next to whoever holds it, with where
 * they face to the right. Lines of writing run away from us, as they would
 * for somebody reading along the picture.
 */
import type { Pen } from '../Quayside/paint';

const edge = '#1b1833', paper = '#fff2cb', cream = '#ffe6a2', shade = '#dfae7c', board = '#8a4b3d', wood = '#c98d62', wax = '#e0323f', mint = '#86ffd8', cyan = '#58e9fa', amber = '#ffb547';
const steel = '#7e90b7', pale = '#e6edf8', glass = '#1f5a7c';
/** The Moon's report is the one warm thing among the white suits: its lid where the light falls, its lid, its side, and under it. */
export const CASE = ['#ffe9a0', '#ffc24d', '#e0862c', '#93481f'] as const;

interface Shape {
  /** From the end next to them to the far end. */
  long: number;
  /** From our side of it to the other. */
  wide: number;
  /** How much higher the far end is. Below nothing, it is tipped to somebody opposite. */
  rise: number;
  /** How far the other side is along from ours, which is how far round to us they stand. */
  slant?: number;
  /** What it is made of, by how far across it is from our side. */
  face: string | ((across: number) => string);
  /** The edge we see under it. */
  rim: string;
}
export interface Flat { /** One spot on it, or a line across it from there. */ mark: (along: number, across: number, colour: string, n?: number) => void; at: (along: number, across: number) => [number, number] }
/** A flat thing with an outline, and what to put on it. */
export function flat(p: Pen, x: number, y: number, { long, wide, rise, slant = 2, face, rim }: Shape): Flat {
  const { r } = p, half = Math.floor(wide / 2), up = (i: number): number => Math.round(rise * i / (long - 1)), over = (j: number): number => Math.round(slant * (j - half) / wide);
  const at = (i: number, j: number): [number, number] => [x + i + over(j), y + half - up(i) - j];
  const runs: [from: number, to: number][] = [];
  for (let i = 0; i < long; i++) if (i === 0 || up(i) !== up(i - 1)) runs.push([i, i + 1]); else runs[runs.length - 1][1] = i + 1;
  for (const [a, b] of runs) for (let j = 0; j < wide; j++) { const [u, v] = at(a, j); r(u - 1, v - 1, b - a + 2, j ? 3 : 4, edge); }
  for (const [a, b] of runs) {
    for (let j = 0; j < wide; j++) { const [u, v] = at(a, j); r(u, v, b - a, 1, typeof face === 'string' ? face : face(j)); }
    const [u, v] = at(a, 0); r(u, v + 1, b - a, 1, rim);
  }
  return { at, mark: (i, j, colour, n = 1) => { for (let k = 0; k < n; k++) { const [u, v] = at(i, j - k); r(u, v, 1, 1, colour); } } };
}

/** How far aslant a board lies, and where one spot on it comes: `along` from its near end and `across` from our side. */
const LEANS = 2;
export const onBoard = (x: number, y: number, rise: number, along: number, across: number): [number, number] => [x + along + Math.round(LEANS * (across - 4) / 9), y + 4 - Math.round(rise * along / 13) - across];
/** To write on, with a clip at the far end. `lines` of it are written, and `turn` is how far a full sheet is over the top. `round` is how far it is turned on the hand, still flat, to be the right way up for somebody opposite. */
export function clipboard(p: Pen, x: number, y: number, moon: boolean, rise: number, lines: number, turn = 0, round = 0): Flat {
  if (round > 0.25 && round < 0.75) {
    // Half way round it lies across them, with the clip beyond.
    const it = flat(p, x + 1, y, { long: 10, wide: 11, rise: Math.round(rise * 0.7), slant: LEANS, face: moon ? steel : '#a85c42', rim: moon ? '#4d5f8c' : '#653341' });
    for (let i = 1; i < 9; i++) it.mark(i, 8, moon ? glass : paper, 8);
    for (let k = 0; k < 4 && k < lines; k++) for (let i = 2; i < 7 - k % 2; i++) it.mark(i, 7 - k * 2, moon ? '#8ff1ec' : '#a86a50');
    for (let i = 0; i < 10; i++) it.mark(i, 10, moon ? pale : wood);
    for (let i = 3; i < 7; i++) it.mark(i, 9, moon ? mint : amber, 2);
    return it;
  }
  if (round >= 0.75) {
    // The clip is at their own end now, and the writing runs the other's way.
    const it = flat(p, x, y, { long: 14, wide: 9, rise, slant: LEANS, face: moon ? steel : '#a85c42', rim: moon ? '#4d5f8c' : '#653341' });
    for (let i = 2; i < 13; i++) it.mark(i, 7, moon ? glass : paper, 7);
    for (let j = 0; j < 9; j++) it.mark(0, j, moon ? pale : wood);
    it.mark(1, 6, moon ? mint : amber, 5); it.mark(2, 5, moon ? mint : amber, 3); { const [u, v] = it.at(0, 5); p.r(u, v - 1, 1, 3, moon ? '#d9fff2' : '#fff0a8'); }
    for (let k = 0; k < 4; k++) { const n = Math.round(Math.min(1, Math.max(0, lines - k)) * [5, 4, 5, 3][k]); if (n) it.mark(4 + k * 2, 1 + n, moon ? '#8ff1ec' : '#a86a50', n); }
    return it;
  }
  const wood_ = moon ? steel : '#a85c42', it = flat(p, x, y, { long: 14, wide: 9, rise, slant: LEANS, face: wood_, rim: moon ? '#4d5f8c' : '#653341' }), ink = moon ? '#8ff1ec' : '#a86a50', sheet = moon ? glass : paper;
  for (let i = 1; i < 12; i++) it.mark(i, 7, i === 1 ? (moon ? '#2b7796' : cream) : sheet, 7);
  for (let j = 0; j < 9; j++) it.mark(13, j, moon ? pale : wood);
  // The clip, and what of it stands up off the board.
  it.mark(12, 6, moon ? mint : amber, 5); it.mark(11, 5, moon ? mint : amber, 3); { const [u, v] = it.at(13, 5); p.r(u, v - 1, 1, 3, moon ? '#d9fff2' : '#fff0a8'); }
  for (let k = 0; k < 4; k++) { const n = Math.round(Math.min(1, Math.max(0, lines - k)) * [5, 4, 5, 3][k]); if (n) it.mark(9 - k * 2, 6, ink, n); }
  if (turn > 0 && turn < 1) {
    // The sheet comes up from the near end and goes over the clip.
    flap(p, it, 11, 1, 7, 11, turn, moon ? '#2b7796' : '#fffbe0');
  }
  return it;
}
/** The back of one, held up in front of somebody who faces us. `x` and `y` are its middle. */
export function clipboardBack(p: Pen, x: number, y: number, moon: boolean): void {
  const { r } = p;
  // What they are writing on stands up over the top of it, with the clip across the two.
  r(x - 6, y - 8, 13, 4, edge); r(x - 5, y - 7, 11, 2, moon ? cyan : paper);
  r(x - 7, y - 5, 15, 11, edge); r(x - 6, y - 4, 13, 9, moon ? steel : board); r(x - 6, y - 4, 13, 1, moon ? pale : wood); r(x + 6, y - 3, 1, 8, moon ? '#a9b8d8' : '#a4604a'); r(x - 6, y + 4, 13, 1, moon ? '#4d5f8c' : '#653341');
  r(x - 2, y - 9, 5, 6, edge); r(x - 1, y - 8, 3, 4, moon ? mint : amber); r(x - 1, y - 8, 3, 1, moon ? '#d9fff2' : '#fff0a8');
  if (moon) { r(x - 1, y, 3, 2, '#36577f'); r(x, y, 1, 1, cyan); } else { r(x - 4, y - 1, 9, 1, '#75402f'); r(x - 3, y + 2, 6, 1, '#75402f'); }
}
/** Either of them on the way round between somebody's side and their front, with the outside of it aslant to us. `x` and `y` are its edge next to them. */
export function comingRound(p: Pen, x: number, y: number, moon: boolean, what: 'board' | 'book'): void {
  const { r, poly } = p, [cover, light, dark, page] = moon ? [steel, pale, '#4d5f8c', cyan] : what === 'board' ? [board, wood, '#653341', paper] : ['#ae4e3c', '#e07a55', '#742f38', cream], h = what === 'board' ? 8 : 7;
  poly(edge, x - 1, y - 2, x + 9, y - 5, x + 9, y + h - 3, x - 1, y + h + 1); poly(cover, x, y - 1, x + 8, y - 4, x + 8, y + h - 4, x, y + h);
  for (let i = 0; i < 8; i++) { const v = y - 1 - Math.round(i * 3 / 8); r(x + i, v - 1, 1, 1, page); r(x + i, v, 1, 1, light); r(x + i, v + h, 1, 1, dark); }
  if (what === 'board') r(x + 4, y - 4, 2, 1, moon ? mint : amber);
}
/** Down at the side, in the hand, seen along its edge. `x` and `y` are the hand. */
export function atSide(p: Pen, x: number, y: number, moon: boolean, what: 'board' | 'book'): void {
  const { r, poly } = p, [cover, light, page] = what === 'board' ? (moon ? [steel, pale, cyan] : [board, wood, paper]) : moon ? [steel, pale, cyan] : ['#ae4e3c', '#e07a55', cream], h = what === 'board' ? 12 : 9;
  poly(edge, x - 2, y - 3, x + 3, y - 4, x + 5, y + h - 4, x, y + h - 2); poly(cover, x - 1, y - 2, x + 2, y - 3, x + 4, y + h - 5, x + 1, y + h - 4);
  r(x + 1, y - 2, 1, h - 3, light); r(x - 1, y - 1, 1, h - 4, page);
}

/** The same out in the hand, and above it with the arm up. */
export function inHand(p: Pen, x: number, y: number, moon: boolean, what: 'board' | 'book', up: boolean): void {
  if (!up) { atSide(p, x, y, moon, what); return; }
  const [cover, light, page] = what === 'board' ? (moon ? [steel, pale, cyan] : [board, wood, paper]) : moon ? [steel, pale, cyan] : ['#ae4e3c', '#e07a55', cream], tall = what === 'board' ? 12 : 9;
  p.poly(edge, x - 2, y + 2, x + 2, y + 2, x + 1, y - tall, x - 4, y - tall + 1); p.poly(cover, x - 1, y + 1, x + 1, y + 1, x, y - tall + 1, x - 3, y - tall + 2); p.r(x - 1, y - tall + 2, 1, tall, light); p.line(x + 1, y, x, y - tall + 2, page);
}
/** Under the arm on our side, with the end of it showing in front and behind. */
export function tucked(p: Pen, moon: boolean, what: 'board' | 'book'): void {
  const [cover, light, page] = what === 'board' ? (moon ? [steel, pale, cyan] : [board, wood, paper]) : moon ? [steel, pale, cyan] : ['#ae4e3c', '#e07a55', cream], n = what === 'board' ? 7 : 5;
  p.poly(edge, -n - 1, -8, n, -10, n + 1, -5, -n, -3); p.poly(cover, -n, -7, n - 1, -9, n, -6, -n + 1, -4); p.line(-n, -7, n - 1, -9, light); p.line(-n + 1, -5, n, -7, page);
}
/** A small book from the back, for what has been seen. */
export function notesBack(p: Pen, x: number, y: number, moon: boolean): void {
  p.r(x - 5, y - 4, 11, 8, edge); p.r(x - 4, y - 3, 9, 6, moon ? '#36577f' : '#2f6d88'); p.r(x - 4, y - 3, 9, 1, moon ? pale : '#6fb0c4'); p.r(x - 3, y - 4, 7, 1, moon ? cyan : cream); p.r(x + 3, y - 3, 1, 6, moon ? mint : '#e0323f');
}

/** A ledger, open on a desk with the spine running away from whoever reads it. It is low and well aslant, so that it lies there instead of standing up to us. `turn` is how far a leaf is over, from our side to the other. With a `rise` it is a book held out for somebody. */
export function ledger(p: Pen, x: number, y: number, moon: boolean, turn: number, mark?: number, long = 13, rise?: number): Flat {
  const it = flat(p, x, y, { long, wide: 8, rise: rise ?? 0, slant: rise === undefined ? 5 : 2, face: (j) => (moon ? ['#2a86a4', '#1d6a8a', '#1d6a8a', '#17597a', '#0f2c49', '#17597a', '#1d6a8a', '#1d6a8a'] : [paper, '#fff9df', paper, cream, '#874440', '#ffd986', cream, '#ffd986'])[j], rim: moon ? pale : '#ae4e3c' }), ink = moon ? '#4fc4dc' : '#e3b078';
  for (let k = 0; k < Math.floor((long - 3) / 2); k++) { const i = long - 2 - k * 2; it.mark(i, 7, k === mark ? wax : ink, [2, 2, 1, 2, 2][k]); it.mark(i, 3, k === mark ? wax : ink, [2, 3, 2, 3, 2][k]); }
  if (turn > 0 && turn < 1) leaf(p, it.at(1, 4), it.at(long - 1, 4), moon, turn, 5);
  return it;
}
/** A leaf on its way over, standing up off the spine between two points. */
function leaf(p: Pen, [ax, ay]: [number, number], [bx, by]: [number, number], moon: boolean, turn: number, wide: number): void {
  const swing = turn * Math.PI, v = Math.round(Math.cos(swing) * wide * 0.7 - Math.sin(swing) * wide);
  p.poly(edge, ax - 1, ay, bx + 1, by, bx + 1, by + v - 1, ax - 1, ay + v - 1); p.poly(moon ? '#5fdcf0' : '#fffcdd', ax, ay, bx, by, bx, by + v, ax, ay + v);
}
/** Open in the hand and up to the eyes of whoever reads it, so that we have the outside of the cover next to us, and over it only the tops of the pages. The spine is at the far end. */
export function openBook(p: Pen, x: number, y: number, moon: boolean, rise: number, turn: number, mark?: number, long = 10): void {
  const { r } = p, [cover, light, dark, near_, far] = moon ? [steel, pale, '#4d5f8c', '#b8fbff', cyan] : ['#c04f3c', '#ee8a5e', '#742f38', paper, '#ffd986'];
  const up = (i: number): number => Math.round(rise * i / (long - 1)), at = (i: number, j: number): [number, number] => [x + i + Math.floor(j / 4), y - up(i) - j];
  const across = [dark, cover, cover, cover, cover, light, near_, far, far], there = (i: number, j: number): boolean => j < 7 || i > 0 && i < long - (j > 7 ? 2 : 1);
  if (turn > 0 && turn < 1) leaf(p, at(1, 6), at(long - 2, 6), moon, 0.25 + turn * 0.6, 6);
  for (let i = 0; i < long; i++) for (let j = 0; j < 9; j++) if (there(i, j)) { const [a, b] = at(i, j); r(a - 1, b - 1, 3, 3, edge); }
  for (let i = 0; i < long; i++) for (let j = 0; j < 9; j++) if (there(i, j)) { const [a, b] = at(i, j); r(a, b, 1, 1, i === long - 1 && j ? (j < 6 ? dark : cover) : i === long - 2 && j && j < 6 ? light : across[j]); }
  for (const i of [3, 6]) { const [a, b] = at(i, 8); r(a, b, 1, 1, i === 6 && mark !== undefined ? (moon ? amber : wax) : moon ? '#2b7796' : '#c98d62'); }
  { const [a, b] = at(3, 4); r(a, b, 3, 1, moon ? mint : '#ffcf7a'); r(a + 1, b + 1, 1, 1, moon ? mint : '#ffcf7a'); }
}
/** Both covers, from in front of somebody reading. `x` and `y` are its middle. */
export function openBookBack(p: Pen, x: number, y: number, moon: boolean, turn = 0): void {
  const { r, line } = p, [cover, light, dark] = moon ? [steel, pale, '#4d5f8c'] : ['#ae4e3c', '#e07a55', '#742f38'];
  if (turn > 0 && turn < 1) { const u = Math.round(Math.cos(turn * Math.PI) * -6), v = Math.round(Math.sin(turn * Math.PI) * 5); line(x, y - 4, x + u, y - 4 - v, edge, 3); line(x, y - 4, x + u, y - 4 - v, moon ? cyan : '#fffbe0'); }
  // The far edges of the pages, over the covers.
  r(x - 7, y - 5, 15, 2, edge); r(x - 6, y - 5, 6, 1, moon ? cyan : cream); r(x + 1, y - 5, 6, 1, moon ? cyan : paper);
  r(x - 8, y - 4, 17, 9, edge); r(x - 7, y - 4, 7, 7, cover); r(x + 1, y - 4, 7, 7, cover); r(x - 7, y - 4, 7, 1, light); r(x + 1, y - 4, 7, 1, light); r(x + 7, y - 3, 1, 6, light); r(x, y - 3, 1, 8, dark); r(x - 7, y + 3, 15, 1, dark);
  if (moon) r(x + 3, y - 1, 2, 2, mint); else { r(x + 2, y - 1, 4, 1, '#ffb572'); r(x + 3, y + 1, 2, 1, '#ffb572'); }
}

/** A sheet of the work, flat on both hands so that nothing runs. */
export function sheetFlat(p: Pen, x: number, y: number, moon: boolean, blank: boolean, rise = 0, long = 14, wide = 9): Flat {
  const it = flat(p, x, y, { long, wide, rise, face: moon ? (blank ? '#1b3352' : '#174f6b') : blank ? '#f1d6a4' : '#ffe6a7', rim: moon ? '#8ff1ec' : shade });
  if (!blank) coast(it, long, wide, moon);
  return it;
}
/** The piece itself: land on the near side and water on the far one, whichever way it lies. */
function coast(it: Flat, long: number, wide: number, moon: boolean): void {
  for (let i = 1; i < long - 1; i++) { const shore = Math.round(wide * 0.52 + 1.6 * Math.sin(i * 0.75)); it.mark(i, wide - 1, moon ? '#2fb3c4' : '#82c5bb', wide - shore); it.mark(i, shore, moon ? '#c9fff6' : '#3d7983'); }
  it.mark(long - 3, 2, moon ? amber : '#9e5350', 2); it.mark(long - 5, 2, moon ? cyan : '#d8935e', 2);
}
/** A chart rolled out on the ground between two people. `x` is the end next to whoever has it and `y` the middle of it, `long` how much there is, `open` how far it is out and `drawn` how much of the way is on it. */
export function chartDown(p: Pen, x: number, y: number, moon: boolean, long: number, open: number, drawn: number): Flat {
  const { r } = p, n = Math.max(3, Math.round(long * open)), wide = 9, lay = { wide, rise: 0, slant: 4 };
  r(x - 3, y + 6, n + 5, 2, '#140d3166');
  const it = flat(p, x, y, { ...lay, long: n, face: moon ? '#17617f' : '#ffe6a7', rim: moon ? '#5fdcf0' : shade });
  coast(it, n, wide, moon);
  const step = stepOn(long);
  for (let i = 0; i < 8; i++) { const u = 3 + Math.round(i * step); if (drawn * 8 > i && u < n - 2) for (const at of [u, u + 1]) it.mark(at, WAY[i], moon ? amber : '#cf3a34', 1); }
  if (drawn >= 1 && n > long - 3) { const [u, v] = it.at(3 + Math.round(8 * step), 6); r(u - 1, v - 2, 4, 4, edge); r(u, v - 1, 2, 2, moon ? amber : wax); r(u, v - 1, 1, 1, '#fffbe0'); }
  // What is still rolled up at each end, with the round end of it towards us.
  for (const [end, thick] of [[-2, 3], [n - 1, 3 + Math.round(2 * (1 - open))]] as const) {
    for (let j = 0; j < wide; j++) { const [u, v] = it.at(end, j); r(u - 1, v - 1, thick + 2, 3, edge); }
    for (let j = 0; j < wide; j++) { const [u, v] = it.at(end, j); r(u, v, thick, 1, moon ? steel : '#ffce78'); r(u + 1, v, 1, 1, moon ? pale : '#fff5d4'); }
    const [u, v] = it.at(end, 0); r(u - 1, v, thick + 2, 3, edge); r(u, v, thick, 2, moon ? cyan : '#c98d62'); r(u + 1, v, 1, 1, moon ? pale : '#fff5d4');
  }
  return it;
}
/** How far across it each bit of the way is. */
const WAY = [2, 2, 3, 3, 4, 5, 5, 6];
/** It stops short of the far end, so that whoever shows it need not reach across the other. */
const stepOn = (long: number): number => (long - 6) * 0.7 / 8;
/** Where on it a finger is, `drawn` of the way along. */
export const wayOn = (long: number, drawn: number): [along: number, across: number] => { const i = Math.min(7.99, Math.max(0, drawn * 8)); return [3 + Math.round(i * stepOn(long)), WAY[Math.floor(i)]]; };

/** Sealed, lying on the hand. The Moon's is a case with its light on. */
export function packetFlat(p: Pen, x: number, y: number, moon: boolean, rise = 0, glint = 0, opened = false): void {
  const it = flat(p, x, y, { long: 12, wide: 7, rise, face: moon ? (j) => CASE[j > 5 ? 0 : j > 1 ? 1 : 2] : (j) => (j > 5 ? '#fff8dc' : paper), rim: moon ? CASE[3] : shade }), [cx, cy] = it.at(5, 3);
  // With nothing to hold it shut any more, there is a gap along the fold.
  if (opened) { for (let i = 1; i < 11; i++) it.mark(i, 2, moon ? '#17597a' : wood); return; }
  if (moon) { p.r(cx - 1, cy - 1, 4, 3, edge); p.r(cx, cy - 1, 2, 2, mint); p.r(cx, cy - 1, 1, 1, '#ffffff'); }
  else { for (let k = 0; k < 4; k++) { it.mark(1 + k, 6 - Math.round(k * 0.8), wood); it.mark(10 - k, 6 - Math.round(k * 0.8), wood); } p.r(cx - 1, cy - 1, 4, 3, '#7d1c2e'); p.r(cx - 1, cy - 1, 3, 2, wax); p.r(cx - 1, cy - 1, 1, 1, '#ffa08a'); }
  if (glint > 0) { const d = Math.round(glint * 5) + 2; for (const [u, v, w, h] of [[0, -d, 1, 2], [0, d - 1, 1, 2], [-d - 1, 0, 2, 1], [d + 1, 0, 2, 1]]) p.r(cx + u, cy + v, w, h, '#fffbe0'); }
}
/** The same from in front of whoever has it, or from behind them: the top of it, and the edge next to us. `x` and `y` are its middle. */
export function packetLevel(p: Pen, x: number, y: number, moon: boolean, opened = false): void {
  const { r } = p;
  r(x - 6, y - 3, 13, 1, edge); r(x - 7, y - 2, 15, 6, edge); r(x - 5, y - 2, 11, 1, moon ? CASE[0] : '#fffbe0'); r(x - 6, y - 1, 13, 2, moon ? CASE[1] : paper); r(x - 6, y + 1, 13, 2, moon ? CASE[2] : shade); r(x - 6, y + 2, 13, 1, moon ? CASE[3] : '#b98660');
  if (opened) { r(x - 5, y, 11, 1, moon ? '#17597a' : wood); return; }
  r(x - 1, y - 2, 4, 2, moon ? mint : wax); r(x - 1, y - 2, 1, 1, moon ? '#ffffff' : '#ffa08a'); r(x - 1, y, 4, 1, moon ? edge : '#7d1c2e');
}
export function sheetLevel(p: Pen, x: number, y: number, moon: boolean, blank: boolean): void {
  const { r } = p, top = moon ? (blank ? '#1b3352' : '#174f6b') : blank ? '#f1d6a4' : '#ffe6a7';
  r(x - 7, y - 3, 15, 1, edge); r(x - 9, y - 2, 19, 5, edge); r(x - 7, y - 2, 15, 1, top); r(x - 8, y - 1, 17, 2, top); r(x - 8, y + 1, 17, 1, moon ? '#8ff1ec' : shade);
  if (!blank) { r(x + 1, y - 2, 6, 1, moon ? '#2fb3c4' : '#82c5bb'); r(x + 2, y - 1, 6, 2, moon ? '#2fb3c4' : '#82c5bb'); r(x, y - 2, 1, 1, '#3d7983'); r(x + 1, y - 1, 1, 2, '#3d7983'); }
}
/** The same thing opened, low in the hands of whoever it is for and tipped to their eyes: what was the outside is the frame of it. `out` is how far the top leaf is over, away from them. */
export function letter(p: Pen, x: number, y: number, moon: boolean, rise: number, out: number, read: number): void {
  if (out < 0.03) { packetFlat(p, x, y, moon, 0, 0, true); return; }
  const long = 12 + Math.round(out), wide = 7 + Math.round(2 * out), top = wide - 1, it = flat(p, x, y, { long, wide, rise: Math.round(rise * out), face: moon ? (j) => (j === 0 ? CASE[2] : j === top ? CASE[0] : '#2b84a2') : (j) => (j === top ? '#fff8dc' : paper), rim: moon ? CASE[3] : shade });
  for (const i of [0, long - 1]) it.mark(i, top, moon ? CASE[1] : i ? '#fffbe0' : cream, wide);
  for (let k = 0; k < 4; k++) it.mark(long - 3 - k * 2, top - 1, read > k ? (moon ? '#d6fff4' : '#b9785a') : moon ? '#4fb0c8' : '#ecd0a0', [5, 4, 5, 3][k]);
  if (out < 0.97) flap(p, it, long - 1, 1, top - 1, 11, out, moon ? CASE[1] : '#fffbe0');
}
/** A leaf that is fixed along one end of something flat, on its way over from lying on it to lying beyond it. */
function flap(p: Pen, it: Flat, i: number, from: number, to: number, long: number, turn: number, face: string): void {
  const lift = Math.round(long * 0.8 * Math.sin(turn * Math.PI)), reach = Math.round(long * Math.cos(turn * Math.PI)), [ax, ay] = it.at(i, from), [bx, by] = it.at(i, to);
  p.poly(edge, ax, ay + 1, ax - reach - 1, ay - lift + 1, bx - reach - 1, by - lift - 1, bx, by - 1); p.poly(face, ax, ay, ax - reach, ay - lift, bx - reach, by - lift, bx, by);
}

/** A reading glass, on edge to us because they look through it. `x` and `y` are the hand, and `lean` tips it. */
export function readingGlass(p: Pen, x: number, y: number, moon: boolean, lean = 1): void {
  const { r, line } = p, ring = moon ? pale : '#ffb347';
  line(x - 1, y, x + lean - 1, y - 3, edge, 3); line(x, y, x + lean, y - 3, moon ? steel : wood);
  const u = x + lean;
  r(u - 1, y - 12, 4, 9, edge); r(u - 2, y - 10, 6, 5, edge); r(u, y - 11, 2, 7, ring); r(u - 1, y - 10, 4, 5, ring); r(u, y - 10, 2, 5, '#8ff1ec'); r(u, y - 10, 1, 2, '#ffffff'); r(u + 1, y - 7, 1, 2, '#3aa7c4');
}
/** Something small that wants a closer look: a stamped shell, or a chip of the Moon. `turn` shows another side of it. */
export function find(p: Pen, x: number, y: number, moon: boolean, turn: number): void {
  const { r } = p, k = Math.floor(turn * 3) % 3;
  r(x - 4, y - 6, 9, 7, edge); r(x - 3, y - 7, 7, 9, edge);
  if (moon) { r(x - 3, y - 5, 7, 5, '#8a7bd0'); r(x - 2, y - 6, 5, 7, '#8a7bd0'); r(x - 2 + k, y - 6, 3, 3, '#d5c8ff'); r(x + 2 - k, y - 2, 2, 2, '#5a4a9a'); r(x - 1 + k, y - 3, 1, 1, mint); }
  else { r(x - 3, y - 5, 7, 5, '#f3b48a'); r(x - 2, y - 6, 5, 7, '#f3b48a'); for (let i = 0; i < 3; i++) r(x - 2 + ((i * 2 + k) % 6), y - 6 + (i % 2), 1, 5, '#b8644f'); r(x - 1 + k, y - 6, 2, 1, '#fff2cb'); }
}
