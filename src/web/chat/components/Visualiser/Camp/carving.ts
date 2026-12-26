/**
 * What somebody keeps from their work: a small painted carving of whatever
 * lives where they are. It is the same size on a stump, in two hands and on
 * the shared table.
 */
import { ink, light, shadow, type Pen } from '../Quayside/paint';
import type { Dweller } from '@/utils/project-places';

const ANIMALS: Record<Dweller, (p: Pen) => void> = {
  fox: ({ r, oval, px, poly }) => {
    oval(1, -5, 6, 4, ink); oval(1, -5, 5, 3, '#f0742e'); r(-2, -8, 6, 1, '#ffb25e'); r(1, -3, 6, 2, ink); r(1, -3, 5, 1, '#ffe9cc');
    poly(ink, -7, -13, -4, -11, -1, -14, 1, -7, -4, -4, -8, -7); poly('#f0742e', -6, -11, -4, -10, -1, -12, 0, -8, -4, -5, -7, -8);
    r(-6, -7, 5, 2, '#fff0dc'); px(-4, -6, ink); px(-6, -8, ink); px(-2, -8, ink); px(-6, -11, '#ffb25e');
  },
  owl: ({ r, oval, px }) => {
    oval(0, -8, 5, 7, ink); oval(0, -8, 4, 6, '#8a94c8'); oval(1, -5, 2, 3, '#e8effc'); r(-4, -15, 2, 3, ink); r(3, -15, 2, 3, ink);
    r(-3, -12, 3, 3, '#fff8e0'); r(1, -12, 3, 3, '#fff8e0'); px(-2, -11, ink); px(2, -11, ink); px(0, -9, '#ffb347'); r(-4, -8, 1, 4, '#5a659c'); px(-1, -5, '#8a94c8'); px(1, -3, '#8a94c8');
  },
  whale: ({ r, oval, px, line }) => {
    oval(-2, -6, 6, 5, ink); oval(-2, -6, 5, 4, '#3f7fb4'); oval(-3, -4, 4, 2, '#d8f0f4'); r(-5, -9, 5, 1, '#8cd0e4');
    line(3, -5, 6, -9, ink, 4); line(4, -5, 6, -8, '#3f7fb4', 2); r(3, -13, 8, 3, ink); r(4, -12, 2, 2, '#5fa4cc'); r(8, -12, 2, 2, '#5fa4cc'); px(-5, -6, ink); px(-2, -12, '#c8f6ff'); px(-3, -14, '#c8f6ff'); px(-1, -14, '#c8f6ff');
  },
  tortoise: ({ r, oval, px }) => {
    r(-5, -4, 3, 3, ink); r(3, -4, 3, 3, ink); r(-4, -3, 1, 2, '#c4b070'); r(4, -3, 1, 2, '#c4b070');
    oval(1, -7, 6, 5, ink); oval(1, -7, 5, 4, '#4f9a5a'); r(-2, -10, 5, 1, '#a8e080'); r(-3, -6, 9, 1, '#2f6a48'); r(0, -9, 1, 5, '#2f6a48'); r(3, -9, 1, 5, '#2f6a48');
    oval(-6, -6, 3, 3, ink); oval(-6, -6, 2, 2, '#d8c884'); px(-7, -7, ink);
  },
  octopus: ({ r, oval, px }) => {
    for (const x of [-6, -3, 0, 3, 6]) { r(x - 1, -5, 3, 4, ink); r(x, -5, 1, 3, '#c85a9c'); }
    oval(0, -9, 6, 5, ink); oval(0, -9, 5, 4, '#e07ab4'); r(-3, -12, 4, 1, '#ffd0e8'); r(-3, -8, 2, 2, '#fff8e8'); r(2, -8, 2, 2, '#fff8e8'); px(-2, -7, ink); px(2, -7, ink); px(4, -11, '#a03c84');
  },
  crane: ({ r, oval, px, line }) => {
    line(0, -4, 0, -1, ink); line(2, -4, 2, -1, ink); oval(1, -6, 5, 3, ink); oval(1, -6, 4, 2, '#fffaf0'); r(3, -6, 4, 2, '#3a3450');
    line(-2, -7, -4, -13, ink, 3); line(-1, -7, -3, -13, '#fffaf0'); r(-5, -16, 4, 4, ink); r(-4, -15, 3, 2, '#fffaf0'); r(-4, -16, 3, 1, '#e8404a'); r(-8, -14, 4, 1, '#d8a040'); px(-3, -14, ink);
  },
};

export function carving(p: Pen, x: number, y: number, animal: Dweller, moon: boolean): void {
  p.at(x, y, false, () => {
    ANIMALS[animal](p);
    p.r(-6, -2, 13, 4, ink); p.r(-5, -1, 11, 2, moon ? '#7e90b7' : '#a5573f'); p.r(-5, -1, 11, 1, moon ? '#e6edf8' : '#f3a660');
    light(p, 0, -7, 11, 11, '#ffc070', .22);
  });
}
/** Where it stands at a camp. It is there from the start, and somewhere to sit until then. */
export function stump(p: Pen, x: number, y: number, moon: boolean): void {
  const { r, oval } = p;
  oval(x + 1, y, 13, 4, shadow);
  if (moon) { r(x - 9, y - 11, 19, 12, ink); r(x - 8, y - 10, 17, 10, '#55658f'); r(x - 8, y - 10, 17, 3, '#c9d4ea'); r(x - 5, y - 5, 11, 1, '#66fff2'); return; }
  r(x - 9, y - 9, 19, 9, ink); oval(x, y, 9, 2, ink); r(x - 8, y - 8, 17, 8, '#6e3d44'); r(x - 8, y - 8, 5, 8, '#8f5347'); for (const a of [-5, -1, 4]) r(x + a, y - 6, 1, 6, '#472a3a');
  oval(x, y - 9, 9, 4, ink); oval(x, y - 9, 8, 3, '#d59a68'); oval(x, y - 9, 5, 2, '#b87650'); oval(x, y - 9, 4, 1, '#e8b47c');
}

/** A lantern that somebody has set down for the others to find the table by. */
export function beacon(p: Pen, x: number, y: number, lit: number, moon: boolean): void {
  p.at(x, y, false, () => {
    const { r } = p, brass = moon ? '#a9b8d8' : '#c98246';
    r(-4, -11, 9, 12, ink); r(-5, -1, 11, 2, ink); r(-3, -14, 7, 3, ink); r(-1, -17, 3, 3, ink); r(0, -16, 1, 1, brass);
    r(-2, -13, 5, 2, brass); r(-4, 0, 9, 1, brass); r(-3, -10, 7, 9, lit > .3 ? '#e8742c' : '#3a3450'); r(-2, -9, 5, 7, lit > .3 ? '#ffb84c' : '#57506e'); if (lit > .3) r(-1, -7, 3, 5, '#fff6c8');
    if (lit > 0) { light(p, 0, -6, 38, 26, '#ff9a3c', .42 * lit); light(p, 0, -6, 11, 11, '#ffd68a', .75 * lit); }
  });
}
