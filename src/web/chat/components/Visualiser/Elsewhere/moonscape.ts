/** What there is beyond the decks in each country on the Moon: the same hour and the same colours as its harbour has. */
import type { RGB } from '../../Landscape/art/types';
import { grove } from '../Orbit/gardens';
import { planet, type Skin } from '../Orbit/sky';
import { lattice, light, mix, noise, random, type Studio } from '../Quayside/paint';
import { hills, peaks, sky, stars } from './backdrops';
import { paperLantern } from './lands';
import type { Country } from '@/utils/project-places';

const RUST: Skin = { ink: [58, 22, 48], dusk: [150, 54, 56], ocean: [206, 90, 52], ice: [255, 190, 118], cream: [255, 236, 184], salmon: [255, 160, 90], lavender: [236, 140, 92], blush: [230, 90, 70], halo: '#ff9a5a' };
const FROST: Skin = { ink: [44, 60, 124], dusk: [104, 130, 196], ocean: [142, 176, 224], ice: [226, 240, 252], cream: [255, 255, 255], salmon: [214, 230, 250], lavender: [190, 208, 242], blush: [150, 176, 230], halo: '#a8ccff' };
const GREEN: Skin = { ink: [84, 156, 190], dusk: [92, 176, 128], ocean: [84, 170, 214], ice: [240, 252, 250], cream: [255, 255, 246], salmon: [214, 244, 226], lavender: [160, 216, 150], blush: [156, 214, 226], halo: '#ffffff', ringed: false };
const ROSE: Skin = { ink: [66, 24, 96], dusk: [168, 60, 156], ocean: [214, 84, 156], ice: [255, 190, 226], cream: [255, 236, 228], salmon: [255, 150, 176], lavender: [214, 140, 236], blush: [190, 70, 190], halo: '#ff7ac8' };

/** A bright cloud of gas, thicker in some places than others. */
function nebula({ p, padX, padY }: Studio, x: number, y: number, w: number, h: number, colours: readonly [RGB, RGB], seed: number): void {
  for (let j = -h; j < h; j += 2) for (let i = -w; i < w; i += 2) {
    const far = Math.hypot(i / w, j / h), n = noise((x + i) / 37 + seed, (y + j) / 15) * .6 + noise((x + i) / 12, (y + j) / 6 + seed) * .4, a = (1 - far) * 1.7 * (n - .3);
    if (a <= .04 || x + i < -padX || y + j < -padY) continue;
    const [r, g, b] = mix(colours[0], colours[1], Math.min(1, n * n * 2.2));
    p.g.globalAlpha = Math.min(.8, Math.round(a * 7) / 7); p.r(x + i, y + j, 2, 2, `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`);
  }
  p.g.globalAlpha = 1;
}

export function aloft(s: Studio, country: Country): void {
  const { p, phone, padX, padY, width } = s, top = -padY, from = -padX, to = p.w - padX;
  if (country === 'maple') {
    sky(s, [[top, [24, 14, 42]], [-34, [58, 22, 60]], [20, [128, 40, 62]], [66, [240, 130, 84]]], 145); stars(s, phone ? 90 : 300, phone ? -8 : -30);
    planet(s, phone ? 176 : 366, phone ? 14 : -22, phone ? 40 : 66, RUST);
    hills(s, 74, phone ? 34 : 52, 78, .2, ['#d8644e', '#963848', '#7c2c44'], 3.1, 145); hills(s, 90, phone ? 30 : 44, 52, .2, ['#b84a44', '#74283e', '#5e2038'], 7.4, 145); hills(s, 104, phone ? 22 : 30, 34, .3, ['#8c343c', '#4e1e36', '#401830'], 1.7, 145);
  } else if (country === 'snow') {
    sky(s, [[top, [12, 16, 54]], [-20, [26, 40, 104]], [40, [84, 112, 184]], [74, [168, 190, 230]]], 145); stars(s, phone ? 220 : 640, 34);
    for (let x = from; x < to; x += 2) { const y = (phone ? -52 : -104) + Math.sin(x / 41) * 12 + Math.sin(x / 17) * 5, h = 26 + noise(x / 13, 8) * 46; for (let j = 0; j < h; j += 2) { p.g.globalAlpha = .5 * (1 - j / h) * (.4 + noise(x / 7, 3) * .8); p.r(x, y + j, 2, 2, j < h * .5 ? '#7dffce' : '#7fb8ff'); } } p.g.globalAlpha = 1;
    planet(s, phone ? 192 : 408, phone ? 0 : -46, phone ? 17 : 30, FROST);
    peaks(s, 82, phone ? 66 : 116, 56, ['#a9bce4', '#6579b4', '#5063a0', '#f4f9ff', '#a4b8e2'], 3.4, 125); peaks(s, 98, phone ? 40 : 62, 34, ['#9db4e0', '#54679f', '#43558f', '#e8f1fc', '#92a8da'], 9.1, 125);
  } else if (country === 'rain') {
    sky(s, [[top, [6, 14, 36]], [-16, [10, 34, 62]], [44, [22, 80, 100]], [78, [70, 160, 158]]], 145); stars(s, phone ? 260 : 760, 44);
    nebula(s, phone ? 104 : 236, phone ? 0 : -26, phone ? 140 : 330, phone ? 60 : 104, [[20, 104, 128], [128, 240, 214]], 2); nebula(s, phone ? 200 : 470, phone ? -34 : -80, phone ? 60 : 130, phone ? 28 : 46, [[56, 70, 150], [150, 190, 255]], 6);
    hills(s, 84, phone ? 34 : 60, 24, .7, ['#3a8c94', '#1c5866', '#144656'], 5.7, 145); hills(s, 100, phone ? 26 : 38, 19, .7, ['#226a74', '#103e50', '#0b3042'], 2.2, 145);
  } else if (country === 'meadow') {
    sky(s, [[top, [74, 150, 206]], [-28, [118, 200, 226]], [30, [196, 236, 230]], [66, [255, 248, 216]]], 145);
    planet(s, phone ? 186 : 398, phone ? 6 : -42, phone ? 31 : 60, GREEN); p.oval(phone ? 28 : 40, phone ? -38 : -92, phone ? 6 : 10, phone ? 6 : 10, '#f4fcf4'); p.oval((phone ? 28 : 40) + 3, (phone ? -38 : -92) + 2, phone ? 5 : 9, phone ? 5 : 9, '#9cd4e0');
    hills(s, 78, phone ? 34 : 58, 62, .2, ['#c8eac8', '#98d0b4', '#7cbca4'], 6.3, 145); hills(s, 92, phone ? 30 : 44, 41, .1, ['#cdec8e', '#94cf74', '#6fb468'], 1.8, 145);
    // Small glasshouses, out among the hills.
    for (const [x, y, w] of phone ? [[150, 80, 9], [172, 86, 13], [128, 86, 7]] : [[340, 84, 13], [372, 88, 20], [410, 82, 10], [534, 84, 16], [18, 84, 12]]) { for (let i = -w; i <= w; i++) { const h = Math.sqrt(w * w - i * i) * .85; p.r(x + i, y - h, 1, h, i < 0 ? '#c8f4ee' : '#8cd0d4'); p.r(x + i, y - h, 1, 1, '#ffffff'); if (i % 4 === 0) p.r(x + i, y - h, 1, h, '#eafff8'); } p.r(x - w - 1, y, w * 2 + 3, 2, '#e6e0cc'); }
  } else if (country === 'lantern') {
    sky(s, [[top, [18, 8, 46]], [-24, [58, 20, 96]], [34, [156, 44, 136]], [70, [255, 128, 156]]], 145); stars(s, phone ? 160 : 480, 20);
    planet(s, phone ? 182 : 390, phone ? 4 : -40, phone ? 27 : 50, ROSE);
    hills(s, 80, phone ? 34 : 60, 34, .6, ['#d85a9c', '#8c2c7c', '#6c2070'], 4.4, 145); hills(s, 96, phone ? 28 : 40, 24, .6, ['#9c3a88', '#521c62', '#3e1452'], 8.2, 145);
    const R = random(61);
    for (let i = 0; i < (phone ? 9 : 26); i++) { const y = top + 20 + R() * (padY + (phone ? 24 : 30)), k = 3 + R() * 4; paperLantern(p, from + 14 + R() * (p.w - 28), y, k, [['#ffb43c', '#ffe08a', '#fffbe0'], ['#ff4a8a', '#ff9cba', '#fff0e8'], ['#c060ff', '#e4b0ff', '#fff0ff']][i % 3] as [string, string, string], .42); }
  } else {
    sky(s, [[top, [146, 128, 200]], [-30, [226, 154, 192]], [14, [255, 188, 168]], [58, [255, 232, 176]]], 145);
    // A ring seen from inside it, from one side of the sky to the other.
    for (let x = from; x < to; x++) { const u = (x - width * .3) / width, y = (phone ? -46 : -104) + u * u * (phone ? 74 : 120) + u * 22; for (const [d, h, c, a] of [[0, 1, '#fff6dc', .8], [1, 3, '#ffe4d0', .55], [5, 1, '#fff2d4', .7], [7, 5, '#ffdcc8', .4], [13, 2, '#ffe8cc', .5]] as const) { p.g.globalAlpha = a; p.r(x, y + d, 1, h, c); } } p.g.globalAlpha = 1;
    const [x, y, k] = phone ? [74, 14, 27] : [158, -34, 48];
    light(p, x, y, k * 5, k * 4, '#fff0c0', .5); p.oval(x, y, k, k, '#fff8dc'); p.oval(x, y, k - 2, k - 2, '#fffef4');
    hills(s, 82, phone ? 30 : 50, 68, .2, ['#ffc4ac', '#eca4a4', '#d8909c'], 4.4, 145); hills(s, 98, phone ? 26 : 36, 38, .2, ['#f0ac9c', '#d08a90', '#b87684'], 8.8, 145);
  }
}
/** Plants along the back of the deck, so that whoever is lying there is behind them. */
export function edging(s: Studio): void {
  const { p, phone } = s, [n, step, y] = phone ? [10, 15, 117] : [15, 21.5, 121];
  for (let i = 0; i < n; i++) { const x = (phone ? -14 : -8) + i * step + lattice(i, 5) * 7; if (x < (phone ? 124 : 318)) grove(p, x, y + lattice(i, 7) * 3, (phone ? 6 : 8) + lattice(i, 9) * 4, i % 3); }
}
