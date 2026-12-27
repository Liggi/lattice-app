/**
 * What there is behind the quay in each country, from the sky down to the edge
 * of the paving. `behind` comes before whatever lives there and `beside` after
 * it. The way the water comes down stays where it is, since the mill needs it.
 */
import type { RGB } from '../../Landscape/art/types';
import { blooms, ivy, pot, tree, tuft } from '../Quayside/garden';
import { falls, wall } from '../Quayside/harbour';
import { house } from '../Quayside/houses';
import { clamp, lamp, lattice, light, mix, noise, random, rgb, rope, type Pen, type Studio } from '../Quayside/paint';
import { wearing } from './dress';
import { paperLantern } from './lands';
import type { Country, Place } from '@/utils/project-places';

/** A sky from one colour to the next, dithered along its rows as the rest of the picture is. */
export function sky({ p, padX, padY }: Studio, stops: readonly (readonly [y: number, colour: RGB])[], to: number): void {
  const R = random(77);
  for (let y = -padY; y < to; y++) for (let x = -padX; x < p.w - padX;) {
    const len = 3 + Math.floor(R() * 13), at = y + (R() - .5) * 9 + (noise(x / 60, y / 9) - .5) * 14;
    let i = 0;
    while (i < stops.length - 2 && at > stops[i + 1][0]) i++;
    const [[a, from], [b, into]] = [stops[i], stops[i + 1]], t = clamp((at - a) / (b - a));
    p.r(x, y, len, 1, rgb(mix(from, into, Math.round(t * 7) / 7)));
    x += len;
  }
}
/** Rolling hills a long way off, lit along their tops. */
export function hills(s: Studio, foot: number, height: number, wide: number, rough: number, colours: readonly [lit: string, body: string, shade: string], seed: number, to: number): void {
  const { p, padX } = s;
  for (let x = -padX; x < p.w - padX; x++) {
    const y = Math.round(foot - height * (noise(x / wide + seed, seed) * .7 + noise(x / (wide * .37) + seed * 3, seed) * .3) - noise(x / 3.5, seed) * 3 * rough);
    p.r(x, y, 1, to - y, colours[1]);
    for (let j = 0; j < 9; j++) if (lattice(x + j * 7, y) > j / 9) p.r(x, y + j, 1, 1, colours[0]);
    for (let j = 12; j < to - y; j++) if (noise(x / 11, (y + j) / 4) > .62) p.r(x, y + j, 1, 1, colours[2]);
    p.r(x, y, 1, 1, colours[0]);
  }
}
/** Peaks, the tallest at the back. A ragged ridge comes down each towards whoever is looking, with the light to the left of it, and snow lies as far down as it holds. */
export function peaks(s: Studio, foot: number, height: number, wide: number, colours: readonly [lit: string, body: string, shade: string, snow: string, snowShade: string], seed: number, to: number): void {
  const { p, padX } = s;
  const all = Array.from({ length: Math.ceil(p.w / wide) + 2 }, (_, i) => ({ i, x: -padX + (i - .5 + (lattice(i, seed) - .5) * .8) * wide, h: height * (.42 + .58 * lattice(i, seed + 3)), run: .7 + lattice(i, seed + 6) * .35, lean: (lattice(i, seed + 8) - .35) * .5 }));
  for (const { i, x, h, run, lean } of all.sort((a, b) => b.h - a.h)) {
    const holds = h * (.4 + lattice(i, seed + 5) * .2);
    for (let d = 0; d < to - foot + h; d++) {
      const y = Math.round(foot - h + d), out = d * run, left = Math.round(x - out - noise(d / 4, i + seed) * 5 * Math.min(1, d / 9)), right = Math.round(x + out * 1.1 + noise(d / 4, i + seed + 40) * 5 * Math.min(1, d / 9)), ridge = Math.max(left, Math.min(right, Math.round(x + d * lean + (noise(d / 7, i + seed + 9) - .5) * Math.min(26, d * .7))));
      p.r(left, y, ridge - left, 1, colours[0]); p.r(ridge, y, right - ridge + 1, 1, colours[1]);
      for (let c = left; c <= right; c++) {
        const gully = noise((c - x) / 5 + d / 11, d / 13 + i), reach = holds * (.55 + noise((c - x) / 4.5, i + seed + 20) * 1.1);
        if (d < reach) p.r(c, y, 1, 1, c < ridge ? colours[3] : colours[4]);
        else if (gully > .66) p.r(c, y, 1, 1, c < ridge ? colours[1] : colours[2]);
        else if (gully < .24 && d < reach * 2.1) p.r(c, y, 1, 1, c < ridge ? colours[3] : colours[4]);
      }
      p.r(left, y, 1, 1, colours[3]);
    }
  }
}
export function stars(s: Studio, n: number, to: number): void {
  const R = random(311);
  for (let i = 0; i < n; i++) { const x = R() * s.p.w - s.padX, y = R() * (to + s.padY) - s.padY; s.p.px(x, y, R() > .7 ? '#ffffff' : '#c8d8ffa0'); if (R() < .05) { s.p.r(x - 1, y, 3, 1, '#dceaffb0'); s.p.r(x, y - 1, 1, 3, '#dceaffb0'); } }
}
/** A conifer: flat tiers, each with what has settled on it. */
export function fir(p: Pen, x: number, y: number, h: number, dark: string, body: string, lit: string, cap: string | null): void {
  const R = random(Math.abs(Math.round(x * 31 + y * 7)) + 3), tiers = Math.max(3, Math.round(h / 8));
  p.r(x - 1, y - 4, 3, 5, '#1a1630');
  for (let t = 0; t < tiers; t++) {
    const top = y - h + t * h * .82 / tiers, deep = h / tiers * 1.55, half = 2 + (t + 1) / tiers * h * .3;
    for (let j = 0; j < deep; j++) {
      const w = half * (j / deep) ** .8, left = Math.round(x - w - R() * 1.6), right = Math.round(x + w + R() * 1.6), b = Math.round(top + j);
      p.r(left - 1, b, right - left + 3, 1, dark); p.r(left, b, right - left + 1, 1, body); p.r(left, b, Math.max(1, (right - left) * .42), 1, lit);
      if (cap && j / deep < .62 - R() * .2) p.r(left + 1, b, Math.max(1, (right - left) * (j < 2 ? 1 : .78)), 1, cap);
    }
  }
}
/** Hanging strands of flowers. */
function strands(p: Pen, x: number, y: number, w: number, deep: number, colours: readonly string[], seed = 1): void {
  for (let i = 0; i < w; i += 2) {
    const len = deep * (.35 + .65 * lattice(i + x, seed));
    for (let j = 0; j < len; j++) { const u = j / len; if (lattice(i * 3 + x, j) < .16 + u * .35) continue; p.r(x + i + Math.round(Math.sin(j * .3 + i) * .7), y + j, u < .7 ? 2 : 1, 1, colours[Math.min(colours.length - 1, Math.floor(u * colours.length * .8 + lattice(i, j + x) * 1.6))]); }
  }
}
function reeds(p: Pen, x: number, y: number, w: number, high: number, colours: readonly string[]): void {
  for (let i = 0; i < w; i += 2) {
    const h = high * (.45 + .55 * lattice(i + x, y)), bend = (lattice(i + x, 3) - .4) * h * .35;
    p.line(x + i, y, x + i + bend, y - h, colours[Math.floor(lattice(i, x) * (colours.length - 1))]);
    if (lattice(i + x, 9) > .62) { p.r(x + i + bend - .5, y - h - 5, 2, 6, colours[colours.length - 1]); }
  }
}

/** The water above the falls, where trees come down to it on both sides. */
function stream(p: Pen, spout: { x: number; y: number; w: number }, up: number, colours: readonly string[], shine: string): void {
  for (let y = -up; y < spout.y; y++) {
    const u = (spout.y - y) / (spout.y + up), half = spout.w * (.5 - u * .3), mid = spout.x + spout.w / 2 + Math.sin(u * 4.2) * 15;
    for (let x = mid - half; x < mid + half;) { const len = 2 + lattice(Math.round(x), y) * 9; p.r(x, y, Math.min(len, mid + half - x), 1, lattice(Math.round(x) + 5, y * 3) > .95 ? shine : colours[Math.floor(noise(x / 9, y / 2.5) * colours.length * .99)]); x += len; }
    if (y % 9 === 0) for (const side of [-1, 1]) tuft(p, mid + side * (half + 5), y + 3, 7 + lattice(y, side + 3) * 5, side > 0 ? 0 : 3);
  }
}
/** The high ground the water comes over in open country, which has no wood to come out of. */
const BROWS: Partial<Record<Country, readonly [lit: string, body: string, shade: string]>> = {
  snow: ['#eef6ff', '#a9bce4', '#7f93c8'], rain: ['#2f7f86', '#1a5566', '#12425a'], meadow: ['#cdec8e', '#86c674', '#62a864'], dawn: ['#f0b0a0', '#c88292', '#ac6e8a'],
};
function brow({ p, phone }: Studio, spout: { x: number; y: number; w: number }, colours: readonly [lit: string, body: string, shade: string]): void {
  const mid = spout.x + spout.w / 2, wide = spout.w * (phone ? 1.9 : 1.85), high = phone ? 17 : 25, foot = 96;
  for (let x = Math.round(mid - wide); x < mid + wide; x++) {
    const u = Math.abs(x - mid) / wide, y = Math.round(foot - (foot - spout.y + high) * (1 - u ** 3.2) - (noise(x / 17, 6) - .5) * 8 - noise(x / 3.5, 2) * 2);
    if (y >= foot) continue;
    p.r(x, y, 1, foot - y, colours[1]);
    for (let j = 0; j < 11; j++) if (lattice(x + j * 7, y) > j / 11) p.r(x, y + j, 1, 1, colours[0]);
    for (let j = 11; j < foot - y; j++) if (noise(x / 9, (y + j) / 5) > .6) p.r(x, y + j, 1, 1, colours[2]);
  }
  const water = wearing()?.water?.stream ?? [], shine = wearing()?.falls?.lit[0] ?? '#d5fbf0';
  // Over the top of it, then widening to where it drops.
  for (let y = spout.y - high + 1; y < spout.y; y++) {
    const u = (spout.y - y) / high, half = spout.w * (.5 - u * .34), at = mid + Math.sin(u * 3.4) * spout.w * .16;
    p.r(at - half - 1, y, half * 2 + 2, 1, colours[2]);
    for (let x = at - half; x < at + half;) { const len = 2 + lattice(Math.round(x), y) * 8; p.r(x, y, Math.min(len, at + half - x), 1, lattice(Math.round(x) + 5, y * 3) > .9 ? shine : water[2 + Math.floor(noise(x / 9, y / 2.5) * 3.99)]); x += len; }
  }
}
/** From the foot of the falls to the stream, which the land would otherwise run across. */
function race(p: Pen, phone: boolean, from: number): void {
  const [x, w] = phone ? [152, 32] : [307, 76], to = 104, colours = wearing()?.water?.stream ?? [];
  for (let y = from; y < to; y++) {
    // As wide as the pool to begin with, and never quite straight.
    const out = 9 * (1 - (y - from) / (to - from)) ** 2, near = Math.round(x - out + (noise(y / 5, 3) - .5) * 6), far = Math.round(x + w + out + (noise(y / 6, 11) - .5) * 6);
    if (p.dry) { p.g.clearRect(near, y, far - near, 1); continue; }
    for (let a = near; a < far;) { const len = 2 + lattice(a, y) * 7; p.r(a, y, Math.min(len, far - a), 1, colours[1 + Math.floor(noise(a / 14, y / 4) * 3.99)]); a += Math.max(1, Math.round(len)); }
    // Where it runs along the land it is dark, with a little light on it here and there.
    p.r(near - 1, y, 2, 1, colours[0]); p.r(far - 1, y, 2, 1, colours[0]);
    if (lattice(y, 5) > .55) { p.r(near + 1, y, 2 + lattice(y, 6) * 4, 1, colours[5] ?? colours[3]); p.r(far - 5, y, 2 + lattice(y, 7) * 2, 1, colours[5] ?? colours[3]); }
  }
}
/** Where the water comes in, for each layout. */
const SPOUT = { phone: { x: 148, y: 20, w: 48, h: 43 }, desktop: { x: 312, y: 22, w: 62, h: 46 } };

/** `open` is whether the water comes down here. Seen from near, there are only trees and sky. */
export function behind(s: Studio, country: Country, open = true): void {
  const { p, phone, padX, padY } = s, { r } = p, from = -padX, to = p.w - padX, R = random(907), spout = SPOUT[phone ? 'phone' : 'desktop'];
  const across = (step: number, draw: (x: number, i: number) => void): void => { for (let x = from, i = 0; x < to; x += step, i++) draw(x + (lattice(i, 71) - .5) * step * .8, i); };
  const gully = (x: number, near = 0): boolean => open && x > spout.x - 8 - near && x < spout.x + spout.w + 8 + near;
  // It goes in before the trees do, so that they stand on it and in front of it.
  const high = (): void => { const rise = BROWS[country]; if (open && rise) brow(s, spout, rise); };
  // The paving starts well above where anybody walks, and the land covers it.
  const floor = 95, bank = (a: string, b: string): void => {
    // Without the water there is nothing to leave room for.
    for (const [x, w] of open ? [[from, spout.x - 1 - from], [spout.x + spout.w + 1, to - spout.x - spout.w]] : [[from, to - from]]) for (let y = 58; y < (x === from ? floor : floor + 7); y++) r(x, y, w, 1, y % 7 ? a : b);
  };
  if (country === 'maple') {
    r(from, -padY, p.w, padY + 92, '#1d1636');
    for (let y = -padY; y < 92; y += 15) across(19, (x, i) => { if (!gully(x, 8)) tree(p, x, y + lattice(i, y + 200) * 14, 15 + lattice(i, y + 300) * 13, y < 34 ? [1, 3, 1, 3, 0, 1, 3][Math.floor(lattice(i, y + 400) * 7)] : [1, 0, 3, 1, 2, 3, 5][Math.floor(lattice(i, y + 400) * 7)], -1); });
    light(p, phone ? 70 : 170, phone ? 8 : -30, phone ? 90 : 190, phone ? 46 : 74, '#ff8d4a', .3);
    // The stream comes down through the trees from further up.
    if (open) stream(p, spout, padY, ['#132844', '#1c3e58', '#2a5a6c', '#4a8a8c'], '#ffb070');
  } else if (country === 'snow') {
    sky(s, [[-padY, [24, 26, 74]], [-20, [48, 62, 134]], [26, [112, 134, 196]], [58, [186, 200, 232]]], 70); stars(s, phone ? 150 : 480, phone ? 6 : -4);
    // Green light over the peaks.
    for (let x = from; x < to; x += 2) { const y = (phone ? -44 : -88) + Math.sin(x / 41) * 9 + Math.sin(x / 17) * 4, h = 18 + noise(x / 13, 8) * 34; for (let j = 0; j < h; j += 2) { p.g.globalAlpha = .34 * (1 - j / h) * (.4 + noise(x / 7, 3) * .8); r(x, y + j, 2, 2, j < h * .5 ? '#7dffce' : '#7fb8ff'); } p.g.globalAlpha = 1; }
    peaks(s, 46, phone ? 62 : 118, 58, ['#a9bce4', '#6579b4', '#5063a0', '#f4f9ff', '#a4b8e2'], 3.4, 80); peaks(s, 62, phone ? 34 : 56, 37, ['#8ea4d4', '#4d609c', '#3f518c', '#dce8fa', '#8a9fd2'], 9.1, 84);
    bank('#c4d2ee', '#b2c2e4'); high();
    for (let row = 0; row < 3; row++) across(17 + row * 3, (x, i) => { if (!gully(x, 6)) fir(p, x, 64 + row * 13 + lattice(i, row) * 7, 26 + row * 7 + lattice(i, row + 5) * 12, '#141a38', ['#2f4a78', '#27406b', '#20355c'][row], ['#3f6090', '#365682', '#2c4a74'][row], ['#a9bfe4', '#cddcf4', '#eef6ff'][row]); });
  } else if (country === 'rain') {
    sky(s, [[-padY, [10, 20, 46]], [-24, [18, 46, 78]], [20, [34, 92, 112]], [60, [70, 144, 144]]], 74);
    for (let n = 0; n < (phone ? 26 : 70); n++) { const x = R() * p.w - padX, y = R() * (padY + 26) - padY, w = 18 + R() * 46; for (let j = 0; j < 7; j++) { p.g.globalAlpha = .3; p.oval(x + j * 5 - 14, y + (R() - .5) * 7, w * .4 * R() + 6, 3 + R() * 5, j % 3 ? '#1d4a68' : '#4a97a0'); } p.g.globalAlpha = 1; }
    light(p, phone ? 96 : 190, phone ? 8 : -24, phone ? 130 : 260, phone ? 56 : 96, '#7fe0cc', .55);
    hills(s, 58, phone ? 48 : 84, 47, .4, ['#2a6f7e', '#1c5268', '#153e56'], 5.7, 84); hills(s, 76, phone ? 34 : 52, 29, .3, ['#1f6470', '#154a5c', '#0f364a'], 2.2, 92); high();
    for (let y = 74; y < 96; y += 11) across(20, (x, i) => { if (!gully(x, 10)) tree(p, x, y + lattice(i, y) * 8, 13 + lattice(i, y + 9) * 11, [0, 1, 3, 5, 2][Math.floor(lattice(i, y + 2) * 5)], 0); });
  } else if (country === 'meadow') {
    sky(s, [[-padY, [92, 168, 226]], [-24, [132, 204, 238]], [24, [206, 238, 238]], [56, [255, 244, 214]]], 74);
    for (const [x, y, w] of phone ? [[36, -44, 40], [170, -28, 34], [96, -56, 24]] : [[60, -96, 70], [236, -72, 54], [430, -92, 78], [-90, -60, 60], [640, -56, 64], [330, -104, 34]]) for (let j = 0; j < 18; j++) { const u = lattice(j, x) * 2 - 1, v = lattice(j, y + 90); p.oval(x + u * w, y - v * w * .26 * (1 - u * u), 4 + v * w * .28, 3 + v * w * .16, j < 6 ? '#cfe6f0' : '#ffffff'); }
    hills(s, 48, phone ? 46 : 80, 66, .2, ['#b4e0c0', '#8cc8b4', '#74b4a8'], 6.3, 84); hills(s, 64, phone ? 36 : 56, 44, .1, ['#c0e48a', '#90cc74', '#6cb068'], 1.8, 92); hills(s, 80, phone ? 26 : 36, 31, .1, ['#d4ee90', '#a0d670', '#78bc62'], 7.7, 96); high();
    for (let y = 60; y < 92; y += 15) across(phone ? 31 : 38, (x, i) => { if (!gully(x, 9) && lattice(i, y) < .7) tree(p, x, y + lattice(i, y) * 9, 10 + lattice(i, y + 9) * 10, [2, 0, 4, 1, 2, 3][Math.floor(lattice(i, y + 2) * 6)], 1); });
  } else if (country === 'lantern') {
    r(from, -padY, p.w, padY + 92, '#1a0e36');
    for (let y = -padY; y < 90; y += 17) across(22, (x, i) => { if (!gully(x, 6)) tree(p, x, y + lattice(i, y + 200) * 14, 16 + lattice(i, y + 300) * 13, [3, 1, 0, 3, 1, 0, 5][Math.floor(lattice(i, y + 400) * 7)], -1); });
    for (let i = 0; i < (phone ? 7 : 20); i++) { const x = from + i * (phone ? 47 : 48) + lattice(i, 5) * 20, y = (phone ? -58 : -112) + lattice(i, 8) * (phone ? 40 : 96); tuft(p, x, y, 26, 2); tuft(p, x + 12, y + 3, 17, 4); strands(p, x - 25, y + 6, 52, 28 + lattice(i, 2) * 24, ['#7f3597', '#b558b4', '#e08cd0', '#ffc8ea', '#ffe8f8'], i); }
    if (open) stream(p, spout, padY, ['#1c1250', '#2c1f70', '#4a3494', '#8a6cc8'], '#ff9ad0');
    light(p, phone ? 96 : 190, phone ? 24 : 0, phone ? 110 : 220, phone ? 60 : 100, '#ff4aa0', .3);
  } else {
    sky(s, [[-padY, [150, 132, 200]], [-34, [230, 156, 190]], [4, [255, 186, 164]], [40, [255, 226, 166]]], 80);
    const sun = phone ? [74, 2, 27] : [158, -46, 48];
    light(p, sun[0], sun[1], sun[2] * 5, sun[2] * 4, '#fff0c0', .55); p.oval(sun[0], sun[1], sun[2], sun[2], '#fff8dc'); p.oval(sun[0], sun[1], sun[2] - 2, sun[2] - 2, '#fffef4');
    hills(s, 40, phone ? 34 : 56, 72, .2, ['#f0a8a8', '#d892a8', '#c484a4'], 4.4, 84); hills(s, 58, phone ? 26 : 42, 40, .2, ['#e09a98', '#c47e90', '#a86c88'], 8.8, 92); high();
    // Mist, in drifts of its own rather than in rows.
    for (let y = 46; y < 80; y += 4) for (let x = from; x < to; x += 9) { p.g.globalAlpha = .85 * Math.max(0, noise(x / 46, y / 9) - .38); r(x, y + (noise(x / 27, y) - .5) * 9, 16, 2 + lattice(y, 2) * 2, '#fff2dc'); p.g.globalAlpha = 1; }
    // The marsh: still water with tall grass at its edges.
    for (let y = 70; y < floor + 7; y++) for (let x = from; x < to; x += 6) if (!gully(x)) r(x, y, 6, 1, rgb(mix([222, 158, 168], [255, 230, 180], clamp(noise(x / 26, y / 3) * 1.3 - .1))));
    across(14, (x, i) => { if (!gully(x, 2)) reeds(p, x, 80 + lattice(i, 1) * 14, 16, 22 + lattice(i, 2) * 20, ['#a0667c', '#c4847c', '#dca47c', '#f4cc88', '#7a4a5c']); });
  }
  if (!open) return;
  if (country !== 'snow' && country !== 'dawn') {
    wall(p, phone ? 131 : 301, phone ? 20 : 22, phone ? 82 : 89, phone ? 46 : 48);
  } else for (let y = 18; y < 70; y++) { const half = spout.w * .62 + (y - 18) * .24; r(spout.x + spout.w / 2 - half + noise(3, y / 3) * 4, y, half * 2, 1, country === 'snow' ? ['#8496c8', '#94a8d2', '#a4b6dc'][Math.floor(noise(y / 5, 4) * 2.99)] : ['#c48a98', '#ce9398', '#d89c98'][Math.floor(noise(y / 5, 4) * 2.99)]); }
  race(p, phone, spout.y + spout.h);
  falls(p, spout.x, spout.y, spout.w, spout.h);
  for (const x of [spout.x - 5, spout.x + spout.w + 4]) { tuft(p, x, spout.y + 5, 12, country === 'maple' ? 2 : 0); if (country !== 'snow') ivy(p, x - 4, spout.y + 9, 10, 24); }
  if (country === 'snow') for (let i = 0; i < spout.w; i += 3) { const len = 9 + lattice(i, 2) * 26; for (let j = 0; j < len; j++) { const wide = j < len * .6 ? 3 : j < len - 3 ? 2 : 1; r(spout.x + i, spout.y + j, wide, 1, '#dcecfa'); if (wide > 1) r(spout.x + i + wide - 1, spout.y + j, 1, 1, j < 3 ? '#c4dcf0' : '#a4c6e6'); } }
}

/** What stands at the back of the quay, in front of whoever lies along the left of it. */
export function beside(s: Studio, place: Place, printing: boolean): void {
  const { p, phone, padX, width } = s, country = place.country;
  const leaf = country === 'maple' ? 2 : country === 'lantern' ? 2 : 0;
  if (phone) {
    house(p, 201, 114, 110, true, printing);
    for (let i = 0; i < 15; i++) { const x = -20 + i * 10.6 + lattice(i, 5) * 5; if (x < 146) { tuft(p, x, 97 + lattice(i, 7) * 3, 5 + lattice(i, 9) * 4, lattice(i, 3) > .72 ? leaf : 0); if (i % 3 === 1) blooms(p, x - 5, 100, 11, i % 2 === 0); } }
    tuft(p, 142, 83, 10, 0); blooms(p, 128, 85, 12, true);
  } else {
    house(p, 398, 119, 151, true, printing);
    for (let i = 0; i < 31; i++) { const x = -28 + i * 10.8 + lattice(i, 5) * 5; if (x < 300) { tuft(p, x, 110 + lattice(i, 7) * 3, 6 + lattice(i, 9) * 5, lattice(i, 3) > .72 ? leaf : 0); if (i % 3 === 1) blooms(p, x - 5, 113, 13, i % 2 === 0); } }
    lamp(p, 243, 116, 16); pot(p, 264, 119);
    tree(p, 554, 117, 42, 1); tuft(p, 537, 128, 12, 0); tuft(p, 411, 127, 8, 0); blooms(p, 405, 129, 12, false);
    if (padX && width) tree(p, 5, 128, 30, 0);
  }
  if (country === 'lantern' && place.dweller !== 'octopus') {
    // Nobody wants a string of lamps across their face, so there is only the one over the mill.
    const [ax, ay, bx, by, drop, n] = phone ? [104, -6, 236, 18, 20, 4] : [330, -14, 600, 0, 38, 8];
    rope(p, ax, ay, bx, by, drop);
    for (let i = 1; i <= n; i++) { const u = i / (n + 1); paperLantern(p, ax + (bx - ax) * u, ay + (by - ay) * u + 4 * drop * u * (1 - u) + 11, phone ? 6 : 8, i % 3 === 0 ? ['#ffb43c', '#ffe08a', '#fffbe0'] : i % 3 === 1 ? ['#ff4a8a', '#ff9cba', '#fff0e8'] : ['#c060ff', '#e4b0ff', '#fff0ff']); }
  }
}

/** What lies on the water in each country. */
export function afloat(s: Studio, country: Country): void {
  const { p, phone } = s, { r, oval, px } = p;
  const at: readonly (readonly [x: number, y: number, size: number])[] = phone ? [[18, 300, 8], [92, 374, 10], [140, 352, 7], [178, 384, 11], [28, 372, 9], [206, 356, 8], [118, 330, 6]]
    : [[330, 250, 8], [352, 292, 11], [300, 322, 10], [146, 322, 12], [212, 342, 14], [366, 346, 14], [270, 364, 16], [430, 352, 11], [330, 384, 15], [176, 388, 13], [420, 398, 15], [500, 384, 12], [240, 410, 15], [322, 214, 6]];
  at.forEach(([x, y, size], i) => {
    if (country === 'snow') { oval(x, y + 2, size, size * .42, '#22306a'); oval(x, y, size, size * .42, '#a9bfe6'); oval(x - 1, y - 1, size - 2, Math.max(1, size * .42 - 2), '#f0f7ff'); if (i % 2) { oval(x + size * 1.3, y + 3, size * .4, 2, '#c4d6f2'); r(x - size * .4, y - 1, size * .6, 1, '#c4d6f2'); } }
    else if (country === 'maple') for (let j = 0; j < size * 2.4; j++) { const a = x + (lattice(j, i + 3) - .5) * size * 5, b = y + (lattice(j, i + 9) - .5) * size * 1.2; r(a, b, 2, 1, ['#f0823a', '#d2502e', '#ffb94e', '#a93431'][j % 4]); }
    else if (country === 'meadow') for (let j = 0; j < 4; j++) { const a = x + (j - 1.5) * size * .8, b = y + (lattice(i, j) - .5) * size * .7, k = size * (.3 + lattice(j, i) * .25); oval(a, b + 1, k, k * .45, '#1f5f6a'); oval(a, b, k, k * .45, j % 2 ? '#6cc060' : '#8cd468'); r(a, b, k, 1, '#3f9a5a'); if (j === 1) { oval(a - 1, b - 2, 2.5, 1.5, '#ffd0dc'); px(a - 1, b - 2, '#fff4c0'); } }
    else if (country === 'lantern' && i % 2 === 0) { const c = ['#ff6a9a', '#ffb050', '#c878ff'][i % 3]; light(p, x, y, size * 3.4, size * 2.2, c, .5); r(x - 5, y - 1, 11, 3, '#3a1c50'); r(x - 4, y - 9, 9, 9, c); r(x - 2, y - 8, 5, 7, '#ffe8d0'); r(x - 4, y - 9, 9, 1, '#fff4e8'); for (let j = 0; j < 14; j++) r(x - 3 + (lattice(j, i) - .5) * 6, y + 3 + j, 3 + lattice(j, 4) * 3, 1, c + (j % 3 ? '70' : 'a0')); }
    else if (country === 'dawn') reeds(p, x - size, y + 3, size * 1.6, size * 1.4, ['#a0667c', '#c4847c', '#dca47c', '#7a4a5c']);
    else if (country === 'rain') { p.g.globalAlpha = .5; for (const k of [1, .55]) for (let a = 0; a < 6.28; a += .16) px(x + Math.cos(a) * size * 1.1 * k, y + Math.sin(a) * size * .42 * k, '#8fe0d8'); p.g.globalAlpha = 1; }
  });
}
