/**
 * What people carry. A sealed packet is a report and a ribboned roll is a
 * direction, and nothing else is red and cream or glows by itself, so that
 * either can be told from across the picture.
 */
import { light, type Pen } from '../Quayside/paint';
import type { Layout } from '../Crew/actors';
import type { Thing } from './deeds';
import { CASE } from './held';

const edge = '#1b1833', paper = '#fff2cb', shade = '#dfae7c', wax = '#e0323f', brass = '#ffb347', mint = '#86ffd8', cyan = '#58e9fa', amber = '#ffb547';
const steel = '#7e90b7', pale = '#e6edf8';

/** Sealed, or a case with its light on. */
export function packet(p: Pen, x: number, y: number, moon: boolean, glint = 0): void {
  p.at(x, y, false, () => {
    const { r, px, line } = p;
    r(-6, -6, 13, 10, edge);
    if (moon) {
      r(-5, -5, 11, 8, pale); r(-5, 1, 11, 2, steel); r(-5, -2, 11, 1, '#36577f');
      r(-3, -7, 7, 2, edge); r(-2, -6, 5, 1, steel);
      r(-1, -3, 3, 4, edge); r(-1, -2, 3, 2, amber); px(0, -2, '#fffbe0');
      light(p, 0, -1, 11, 10, amber, 0.5);
    } else {
      r(-5, -5, 11, 8, paper); r(-5, 2, 11, 1, shade); r(5, -5, 1, 8, shade);
      line(-5, -5, 0, -1, '#c98d62'); line(5, -5, 0, -1, '#c98d62');
      r(-1, -3, 4, 4, '#7d1c2e'); r(-1, -3, 3, 3, wax); px(-1, -3, '#ffa08a');
      light(p, 0, -1, 10, 9, '#ffcf80', 0.24);
    }
    if (glint > 0) { const d = Math.round(glint * 5) + 2; r(0, -1 - d, 1, 2, '#fffbe0'); r(0, d - 1, 1, 2, '#fffbe0'); r(-d, -1, 2, 1, '#fffbe0'); r(d, -1, 2, 1, '#fffbe0'); }
  });
}
/** Lying on the table, with its seal or its light still on it unless somebody has opened it. It is aslant as the table is, with its near edge to us. */
export function packetFlat(p: Pen, x: number, y: number, moon: boolean, opened: boolean): void {
  p.at(x, y, false, () => {
    const { r, px } = p, faces = moon ? [CASE[0], CASE[1], CASE[1], CASE[1]] : ['#fff8dc', paper, paper, paper], over = [2, 1, 1, 0];
    // What it lies on is darker beside it and under it.
    r(-4, 3, 13, 1, moon ? '#06203cbb' : '#3a1734aa'); r(-3, 4, 10, 1, moon ? '#06203c66' : '#3a173455');
    for (let i = 0; i < 4; i++) r(-6 + over[i], -3 + i, 13, 3, edge);
    r(-6, 1, 13, 2, edge);
    for (let i = 0; i < 4; i++) r(-5 + over[i], -2 + i, 11, 1, faces[i]);
    r(-5, 2, 11, 1, moon ? CASE[3] : shade);
    if (opened) { r(-4, 0, 10, 1, moon ? '#17597a' : '#c98d62'); return; }
    if (moon) { r(0, -1, 3, 2, edge); r(1, -1, 2, 1, mint); px(1, -1, '#ffffff'); light(p, 1, 0, 9, 7, amber, 0.4); }
    else { px(-2, -2, '#c98d62'); px(-1, -1, '#c98d62'); px(6, -2, '#c98d62'); px(4, -1, '#c98d62'); r(1, -1, 2, 2, wax); px(1, -1, '#ffa08a'); }
  });
}
/** Reports that nobody has seen to yet, on the coordinator's end of the table. Three is a pile. */
export function tray(p: Pen, { moon, phone, stations }: Layout, pile: readonly boolean[]): void {
  const [x, y] = stations[0], d = phone ? -1 : 1;
  pile.slice(-3).forEach((opened, i) => packetFlat(p, x + d * 21 + d * (i % 2), y - (moon ? 10 : 8) - i * 3, moon, opened));
}

/** Rolled up in one hand, leaning back on the shoulder. The Moon's is a tube. */
export function roll(p: Pen, x: number, y: number, moon: boolean, tilt = 3): void {
  p.at(x, y, false, () => {
    const { r, line, px } = p;
    if (moon) {
      // A tube, with its bands alight.
      const lean = (v: number): number => -Math.round(tilt * (3 - v) / 14);
      line(-1, 4, -1 - tilt, -11, edge, 5); line(0, 3, -tilt, -10, '#4d5f8c', 3); line(0, 3, -tilt, -10, '#a9b8d8', 1);
      for (const [v, c] of [[-10, pale], [-7, amber], [-6, amber], [2, pale]] as const) r(lean(v), v, 3, 1, c);
      light(p, lean(-6) + 1, -6, 7, 6, amber, 0.35);
      return;
    }
    line(-2, 3, -2 - tilt, -11, edge, 6);
    line(-1, 3, -1 - tilt, -10, shade, 4); line(-1, 3, -1 - tilt, -10, paper, 3);
    line(-1 - tilt, -11, 2 - tilt, -11, '#c98d62');
    const at = -Math.round(tilt / 3);
    r(at - 2, -4, 6, 3, '#7d1c2e'); r(at - 1, -4, 4, 2, wax); px(at - 1, -4, '#ffa08a');
    r(at + 3, -3, 2, 4, wax); r(at + 4, 0, 1, 2, '#7d1c2e');
    light(p, -1, -4, 9, 11, '#ffcf80', 0.2);
  });
}
/** A sheet of the work, held by its top corners. */
export function sheet(p: Pen, x: number, y: number, moon: boolean, blank: boolean): void {
  p.at(x, y, false, () => {
    const { r } = p;
    r(-7, -1, 15, 13, edge);
    if (moon) {
      r(-6, 0, 13, 11, blank ? '#1b3352' : '#174f6b'); r(-6, 0, 13, 1, blank ? '#4c6f96' : '#8ff1ec');
      if (!blank) for (let i = 0; i < 11; i++) { const h = Math.round(4 + 2 * Math.sin(i * 0.7)); r(i - 5, 10 - h, 1, 1, cyan); r(i - 5, 11 - h, 1, h - 1, '#1f7f9c'); }
    } else {
      r(-6, 0, 13, 11, blank ? '#f1d6a4' : '#ffe6a7'); r(-6, 10, 13, 1, shade);
      if (!blank) { for (let i = 0; i < 9; i++) { const a = Math.round(1 + Math.sin(i * 0.7) * 2 + i * 0.3); r(a, i + 1, 6 - a, 1, '#82c5bb'); r(a, i + 1, 1, 1, '#3d7983'); } r(-5, 2, 4, 1, '#9e5350'); r(-5, 4, 3, 1, '#d8935e'); }
    }
  });
}
/** Up on the line, where it was left. `shows` is how much of it there still is. */
export function hung(p: Pen, x: number, y: number, moon: boolean, shows: number): void {
  p.g.save(); p.g.globalAlpha = shows;
  sheet(p, x, y - 25, moon, false);
  p.r(x - 5, y - 27, 2, 3, moon ? amber : wax); p.r(x + 4, y - 27, 2, 3, moon ? amber : wax);
  p.g.restore();
}
/** Books, or the Moon's data bricks, in a stack against the chest. */
export function books(p: Pen, x: number, y: number, moon: boolean, n = 3): void {
  p.at(x, y, false, () => {
    const { r } = p, covers = moon ? ['#3f6fa3', '#5b4b9a', '#2b8a86'] : ['#80354b', '#2f6d88', '#b85445'];
    for (let i = 0; i < n; i++) {
      const a = i % 2, b = 1 - i * 4;
      r(-6 + a, b - 3, 12, 5, edge); r(-5 + a, b - 2, 10, 3, covers[i % 3]);
      if (moon) { r(-4 + a, b - 1, 5, 1, '#0f2440'); r(3 + a, b - 1, 1, 1, mint); } else { r(-4 + a, b, 9, 1, '#f6d398'); r(-3 + a, b - 2, 2, 1, '#ffb572'); }
    }
  });
}
export function box(p: Pen, x: number, y: number, moon: boolean): void {
  p.at(x, y, false, () => {
    const { r } = p;
    r(-8, -7, 17, 12, edge);
    if (moon) { r(-7, -6, 15, 10, '#8b9cc4'); r(-7, -6, 15, 2, pale); r(-7, 1, 15, 3, '#55658f'); r(-4, -3, 9, 2, '#2a3c62'); r(-6, -3, 1, 2, mint); r(6, -3, 1, 2, amber); }
    else { r(-7, -6, 15, 10, '#9c5845'); r(-7, -6, 15, 1, '#f39a61'); r(-7, -2, 15, 1, '#5a3040'); r(-7, 1, 15, 1, '#c87a52'); r(-5, -9, 5, 4, edge); r(-4, -8, 3, 3, '#4c9a78'); r(1, -8, 5, 3, edge); r(2, -7, 3, 2, brass); }
  });
}
/** Empty, or with something in it to hold up to the light. */
export function jar(p: Pen, x: number, y: number, moon: boolean, full: number, lit = 0): void {
  p.at(x, y, false, () => {
    const { r, px } = p, h = Math.round(5 * full), fill = moon ? '#33d9c4' : '#4fb7a4';
    r(-3, -8, 8, 11, edge); r(-2, -7, 6, 9, moon ? '#29456b' : '#5b5a72');
    if (h) { r(-2, 2 - h, 6, h, fill); r(-2, 2 - h, 6, 1, '#d6fff2'); px(0, 1 - Math.floor(h / 2), '#d6fff2'); }
    r(-2, -9, 6, 2, moon ? pale : '#c98d62'); px(-1, -5, '#ffffff'); px(-1, -4, '#dff');
    if (lit) light(p, 1, -2, 6 + 8 * lit, 6 + 8 * lit, mint, 0.55 * lit);
  });
}
/** Something being tried, in a colour that says how it is going. `slosh` tips it to one side. */
export function flask(p: Pen, x: number, y: number, moon: boolean, fill: string, slosh: number, lit: number): void {
  if (lit > 0) light(p, x + 1, y - 4, 10 + 5 * lit, 10 + 5 * lit, fill, 0.6 * lit);
  p.at(x, y, false, () => {
    const { r, px } = p;
    r(-1, -13, 5, 6, edge); r(0, -12, 3, 6, moon ? '#36577f' : '#6b6480'); r(-1, -13, 5, 1, moon ? pale : '#ffd98a');
    for (let i = 0; i < 7; i++) r(-1 - i, -8 + i, 5 + i * 2, 4, edge);
    r(-6, 1, 15, 1, edge);
    for (let i = 0; i < 7; i++) { const w = 3 + i * 2 - (i > 4 ? 1 : 0); r(-i, -7 + i, w, 1, i < 2 ? (moon ? '#36577f' : '#6b6480') : fill); }
    r(-1 - (slosh > 0 ? 2 : 1), -5, 6, 1, '#ffffff'); r(slosh > 0 ? 3 : -2, -6, 2, 1, fill);
    r(-3, -2, 1, 2, '#ffffff'); px(0, -11, '#ffffff'); px(4, -2, '#ffffff');
  });
}
/** To write with, from the hand to its point. */
export function pencil(p: Pen, x: number, y: number, tx: number, ty: number, moon: boolean): void {
  p.line(x - 1, y - 1, tx - 1, ty - 1, edge, 3); p.line(x, y, tx, ty, moon ? mint : amber); p.r(tx, ty - 1, 2, 2, moon ? paper : '#8c3039');
  if (moon) light(p, tx, ty, 8, 7, '#44e1de', 0.5);
}
/** Along the arm, or up at the eye. */
export function spyglass(p: Pen, x: number, y: number, moon: boolean, up: boolean, reach = 1): void {
  p.at(x, y, false, () => {
    const { r, px, line } = p;
    if (up) {
      const w = 6 + Math.round(6 * reach);
      r(-3, -3, w + 4, 6, edge); r(w - 1, -4, 5, 8, edge);
      r(-2, -2, w, 3, moon ? steel : '#b8653f'); r(-2, -2, w, 1, moon ? pale : '#ffd98a'); r(w - 1, -3, 3, 5, moon ? pale : brass); px(w + 1, -1, '#bffcff'); px(w + 1, 0, cyan);
      if (moon) light(p, w + 4, -1, 9, 7, cyan, 0.5);
      return;
    }
    line(-4, 3, 4, -4, edge, 5); line(-3, 3, 4, -3, moon ? steel : '#b8653f', 3); line(-3, 2, 4, -4, moon ? pale : '#ffd98a'); r(4, -6, 3, 3, moon ? cyan : brass);
  });
}
/** A bag of tools, by the handle. */
export function kit(p: Pen, x: number, y: number, moon: boolean): void {
  p.at(x, y, false, () => {
    const { r, line } = p;
    line(-4, 4, -2, -1, edge, 2); line(4, 4, 2, -1, edge, 2); r(-2, -1, 5, 2, edge); r(-1, 0, 3, 1, moon ? amber : brass);
    r(-7, 3, 15, 9, edge); r(-6, 4, 13, 7, moon ? '#d9803a' : '#5d6a72'); r(-6, 4, 13, 1, moon ? '#ffd08a' : '#a9bcbc'); r(-6, 8, 13, 1, moon ? '#96502c' : '#3d4858'); r(-1, 6, 3, 3, moon ? pale : brass);
  });
}

/** The lantern taken round of an evening, swinging as they go. `up` is for looking at something by it, and `on` where that is from the hand and how well lit. */
export function lantern(p: Pen, x: number, y: number, swing: number, up = 0, on?: readonly [number, number, number]): void {
  if (on && on[2] > 0) light(p, x + on[0], y + on[1], 16, 13, '#ffb14a', 0.42 * on[2]);
  p.at(x + Math.round(swing), y, false, () => {
    const { r, line } = p;
    line(-2, 2, 0, -1, edge); line(2, 2, 0, -1, edge);
    r(-4, 2, 9, 11, edge); r(-3, 3, 7, 1, '#c95131'); r(-3, 11, 7, 1, '#843339');
    r(-2, 4, 5, 7, '#ff9a2a'); r(-1, 5, 3, 5, '#ffd75a'); r(0, 6, 1, 3, '#fffbe0'); r(-3, 4, 1, 7, '#b74528'); r(3, 4, 1, 7, '#b74528');
    light(p, 0, 7, 24 + 6 * up, 20 + 5 * up, '#ff7a1c', 0.5 + 0.2 * up); light(p, 0, 7, 9, 9, '#ffb41e', 0.7);
  });
}
/** It hangs from the end of a crook, so that it can be held up over something with the hand kept low. `x` and `y` are the hand, `ahead` and `above` where the end of it is from there, and `on` what is looked at by it. */
export function crook(p: Pen, x: number, y: number, ahead: number, above: number, swing: number, up = 0, on?: readonly [number, number, number]): void {
  const { line, r } = p, u = x + ahead, v = y + above, foot = Math.round(-ahead * 0.35);
  if (on && on[2] > 0) light(p, on[0], on[1], 16, 13, '#ffb14a', 0.42 * on[2]);
  line(x + foot - 1, y + 5, u - 1, v - 1, edge, 3); r(u - 1, v - 3, 7, 4, edge);
  line(x + foot, y + 5, u, v, '#8a4b3d'); line(x, y - 1, u, v, '#c98d62'); r(u, v - 2, 5, 1, '#c98d62'); r(u + 4, v - 1, 1, 1, brass);
  lantern(p, u + 4, v, swing, up);
}
/** What the Moon has instead: a small helper that keeps beside them and lights what they look at. `aim` is where its beam goes, from itself. */
export function helper(p: Pen, x: number, y: number, t: number, aim?: readonly [number, number], keen = 0): void {
  const bob = Math.round(1.4 * Math.sin(t * 2.6));
  if (aim && keen > 0) {
    p.g.save(); p.g.globalAlpha = 0.34 * keen; p.g.globalCompositeOperation = 'screen';
    p.poly('#5ff0ff', x + 1, y + bob + 1, x + aim[0] - 9, y + aim[1], x + aim[0] + 9, y + aim[1], x + 3, y + bob - 1);
    p.g.restore();
    light(p, x + aim[0], y + aim[1], 14, 7, '#7df6ff', 0.6 * keen);
  }
  p.at(x, y + bob, false, () => {
    const { r, px } = p;
    p.oval(0, 0, 5, 5, edge); r(-1, -8, 3, 4, edge); r(0, -8, 1, 3, steel); px(0, -9, Math.floor(t * 2) % 2 ? amber : '#a8602a');
    p.oval(0, 0, 4, 4, steel); p.oval(0, -1, 4, 3, pale); r(-7, -1, 3, 3, edge); r(5, -1, 3, 3, edge); r(-6, 0, 2, 1, steel); r(5, 0, 2, 1, steel);
    r(-1, -2, 5, 4, edge); r(0, -1, 3, 2, cyan); px(1, -1, '#ffffff');
    light(p, 1, 0, 11, 10, '#35dcff', 0.5);
  });
}

/** By name, for whoever is only carrying it. */
export function thing(p: Pen, kind: Thing, x: number, y: number, moon: boolean, t: number, swing: number): void {
  if (kind === 'packet') packet(p, x, y, moon);
  else if (kind === 'roll') roll(p, x, y, moon);
  else if (kind === 'sheet' || kind === 'blank') sheet(p, x, y, moon, kind === 'blank');
  // Two of them stay under the chin. A third would be over the face.
  else if (kind === 'books') books(p, x, y + 1, moon, 2);
  else if (kind === 'crate') box(p, x, y, moon);
  else if (kind === 'jar' || kind === 'filled') jar(p, x, y, moon, kind === 'filled' ? 1 : 0, kind === 'filled' ? 0.4 : 0);
  else if (kind === 'spyglass') spyglass(p, x, y, moon, false);
  else if (kind === 'kit') kit(p, x, y, moon);
  else if (moon) helper(p, x, y, t);
  else lantern(p, x, y, swing);
}
