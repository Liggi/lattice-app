/** Where one of them meets what it is on: the shade under one that lies on the ground, and the water round one that swims. */
import { wearing } from '../Elsewhere/dress';
import { lattice, mix, rgb, shadow } from '../Quayside/paint';
import type { RGB } from '../../Landscape/art/types';
import type { Pen } from '../Quayside/surface';

export interface Span { from: number; to: number }
const solid = ({ g, w }: Pen, y: number, rows: number): Uint8ClampedArray => g.getImageData(0, y, w, rows).data;

/** The lowest row with any of it in. */
export function bottomOf(it: Pen): number {
  const { data } = it.g.getImageData(0, 0, it.w, it.h);
  for (let i = data.length - 1; i > 0; i -= 4) if (data[i]) return Math.floor((i >> 2) / it.w);
  return 0;
}
/** From its first pixel to its last in these rows. */
export function spanAt(it: Pen, top: number, bottom: number): Span {
  const from = Math.max(0, top), data = solid(it, from, Math.max(1, bottom - from + 1));
  let first = it.w, last = -1;
  for (let i = 3; i < data.length; i += 4) if (data[i]) { const x = (i >> 2) % it.w; first = Math.min(first, x); last = Math.max(last, x); }
  return { from: first, to: last };
}

/** It is darkest right under them, and lies a little to the right, as every other shadow here does. */
export function shade(p: Pen, { from, to, base }: Span & { base: number }): void {
  // One long leg still has all of a bird above it.
  const half = Math.max((to - from) / 2, p.w * .11), x = (from + to) / 2;
  p.oval(x + 3, base, half + 5, 5, shadow); p.oval(x + 1, base, half + 1, 3, shadow);
}

const rows = new WeakMap<Pen, Map<number, Span>>();
/** What is under the water goes, and the water closes round the rest: an even line along it, its likeness broken up below, and ripples going out from both ends. */
export function wake(p: Pen, it: Pen, surface: number, dy: number, sec: number | null, moon: boolean): void {
  const { g, w, h, r } = p, t = sec ?? 0, dress = wearing();
  let known = rows.get(it);
  if (!known) rows.set(it, known = new Map<number, Span>());
  let span = known.get(surface - dy);
  if (!span) known.set(surface - dy, span = spanAt(it, surface - dy - 1, surface - dy - 1));
  const { from, to } = span;
  g.clearRect(0, surface, w, h - surface);
  if (to < from) return;
  const channel = dress?.moon?.channel, stream = dress?.water?.stream, white: RGB = [236, 255, 250];
  const [deep, foam, lit] = moon && channel ? [rgb(channel[0]), rgb(mix(channel[1], white, .72)), rgb(mix(channel[1], white, .34))]
    : [stream?.[0] ?? '#19314f', rgb([206, 240, 232]), stream?.[5] ?? '#539b98'];
  for (let j = 0; j < 6; j++) {
    const inset = 2 + j * 3, slide = Math.round(Math.sin(t * 1.8 + j * 1.3) * (j > 1 ? 1 : 0));
    g.globalAlpha = .62 - j * .09; r(from + inset, surface + j, Math.max(0, to - from - inset * 2), 1, deep);
    g.globalAlpha = .42 - j * .06; g.drawImage(it.canvas, 0, surface - dy - 2 - j * 2, w, 1, slide, surface + j, w, 1);
  }
  g.globalAlpha = 1;
  // It never quite lies still, but it is one line from the nose to the tail.
  for (let x = from - 2; x <= to + 3; x++) {
    const up = Math.sin(x * .21 + t * 1.4) > .55 ? 1 : 0;
    r(x, surface - up, 1, 1, foam); if (lattice(x >> 2, 7) > .4) r(x, surface - up + 1, 1, 1, lit);
  }
  // What it pushes aside at the nose and leaves behind the tail.
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    const u = (t * .16 + i / 4) % 1, out = 2 + u * 11, long = 3 + u * 6;
    g.globalAlpha = Math.sin(Math.PI * Math.min(1, u + .18)) * .85;
    r(side < 0 ? from - out - long * .4 : to + out - long * .6, surface + Math.round(u * 3), long, 1, i % 2 ? lit : foam);
  }
  g.globalAlpha = 1;
}
