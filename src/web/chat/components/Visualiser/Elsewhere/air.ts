/**
 * What is in the air of each country: leaves, snow, rain, seeds, sparks and
 * mist. It crosses in front of everything, so there is little of it, it is
 * small, and none of it is ever the gold that somebody asking stands in.
 */
import { lattice, light, type Studio } from '../Quayside/paint';
import type { Country } from '@/utils/project-places';

export function air(country: Country, s: Studio, sec: number | null, moon = false): void {
  const { p, phone, padX, padY } = s, { r, px, g } = p, t = sec ?? 4, W = p.w, H = p.h, many = phone ? 1 : 2.4;
  /** Something that falls: where the nth of them is now, going round again when it leaves. */
  const fall = (i: number, down: number, across: number, sway: number): [x: number, y: number, u: number] => {
    const u = (t * down / H * (.7 + lattice(i, 3) * .6) + lattice(i, 1)) % 1, n = Math.floor(t * down / H * (.7 + lattice(i, 3) * .6) + lattice(i, 1));
    const x = ((lattice(i, 20 + n % 9) * W + t * across + Math.sin(t * (.7 + lattice(i, 5)) + i) * sway) % W + W) % W;
    return [x - padX, u * H - padY, u];
  };
  if (country === 'maple') for (let i = 0; i < 15 * many; i++) {
    const [x, y] = fall(i, 17, -9, 13), turn = Math.sin(t * 2.6 + i * 1.9), colour = moon ? ['#ff8a5c', '#ffbe7a', '#d8564a'][i % 3] : ['#ff9a48', '#e2582e', '#ffc862'][i % 3];
    r(x, y, turn > .3 ? 3 : 2, turn > -.4 ? 2 : 1, colour); if (turn > .3) px(x - 1, y + 1, colour);
  } else if (country === 'snow') for (let i = 0; i < 46 * many; i++) {
    const near = lattice(i, 9) > .82, [x, y] = fall(i, near ? 34 : 19, near ? -11 : -5, 7);
    r(x, y, near ? 2 : 1, near ? 2 : 1, near ? '#ffffffd8' : '#eef5ffb0');
  } else if (country === 'rain') {
    g.globalAlpha = .4;
    for (let i = 0; i < 60 * many; i++) { const [x, y] = fall(i, 390, -70, 0); r(x, y, 1, 7, '#a8e6e6'); r(x - 1, y + 7, 1, 4, '#a8e6e6'); }
    g.globalAlpha = 1;
  } else if (country === 'meadow') for (let i = 0; i < 13 * many; i++) {
    const [x, y] = fall(i, 9, 13, 12), seed = i % 3;
    if (seed) r(x, y, 2, Math.sin(t * 2 + i) > 0 ? 2 : 1, moon ? '#d8ffd0' : '#ffd0d8'); else { px(x, y, '#ffffff'); px(x, y + 1, '#ffffffa0'); px(x - 1, y - 1, '#ffffffc0'); px(x + 1, y - 1, '#ffffffc0'); }
  } else if (country === 'lantern') for (let i = 0; i < 17 * many; i++) {
    // Up, from the lamps, going out as they go.
    const [x, y, u] = fall(i, 15, 5, 10), up = H - padY * 2 - y;
    g.globalAlpha = Math.max(0, .95 - Math.abs(u - .45) * 1.9); r(x, up, 1 + i % 2, 1 + i % 2, i % 3 ? '#ff9ad4' : '#d8a8ff'); g.globalAlpha = 1;
  } else for (let i = 0; i < (phone ? 4 : 8); i++) {
    // Mist, lying in long bands that slide by one another.
    const y = (phone ? 86 : 92) + i * (phone ? 11 : 6) - (i % 3) * 13, w = 90 + lattice(i, 2) * 130, x = ((lattice(i, 1) * (W + w) + t * (3 + lattice(i, 4) * 4)) % (W + w)) - w - padX;
    g.globalAlpha = .13; for (let j = -2; j <= 2; j++) r(x + Math.abs(j) * 13, y + j * 2, w - Math.abs(j) * 26, 2, '#fff4e0'); g.globalAlpha = 1;
  }
  if (country === 'lantern' && sec !== null && !moon) light(p, phone ? 96 : 190, phone ? 60 : 50, 60, 40, '#ff5aa8', .05 + .03 * Math.sin(sec * 1.3));
}
