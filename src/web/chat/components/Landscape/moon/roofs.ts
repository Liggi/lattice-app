import { clamp, lattice, noise } from '../art/engine';
import { blend, type Point } from './brush';
import type { Surface } from './surface';

/** The parts the settlement is built from. */
export const outline = '#181533',
  steel = '#393758',
  alloy = '#676083',
  chalk = '#ffe0b1',
  ochre = '#c98071',
  paint = '#e7b097',
  fire = '#ff813d',
  gold = '#ffd176';

export function mast(b: Surface, x: number, y: number, h: number, cool = false): void {
  b.foot = y;
  b.cast(x, y, 1, h);
  b.rect(outline, x - 1, y - h, 3, h);
  b.rect(paint, x + 1, y - h + 2, 1, h - 2);
  b.rect(steel, x - 2, y - h + 6, 5, 2);
  b.rect(chalk, x - 2, y - h + 6, 5);
  b.rect(alloy, x - 2, y - 5, 5, 6);
  b.rect(steel, x - 3, y - 2, 7, 2);
  b.rect(cool ? '#4cfafa' : fire, x - 1, y - h - 2, 3, 3);
  b.lamp(x, y - h - 1, 11, cool);
  b.foot = 0;
}

/** A street lamp, low enough to light the ground under it. */
export function post(b: Surface, x: number, y: number, cool = false): void {
  b.foot = y;
  b.rect(outline, x, y - 9, 1, 10);
  b.rect(alloy, x - 1, y, 3);
  b.rect(outline, x - 1, y - 11, 3, 3);
  b.glowing(cool ? '#5d8797' : '#a98773', cool ? '#b6ffff' : '#fff4bc', x, y - 10, 1, 2);
  b.glow(cool ? '#29babe' : '#ff6719', x, y - 9, 8, 0.6);
  b.glow(cool ? '#1f8f9e' : '#ff7a2b', x, y + 1, 13, 0.36, 0.4);
  b.foot = 0;
}

/** Stone laid just now, and not yet jointed. */
const FRESH = 2;

/** A row of windows round a curve. */
export function windows(b: Surface, x: number, y: number, n: number, w: number, h: number, bend: number, occupied = n): void {
  for (let i = 0; i < n; i++) {
    const u = x + (i - n / 2) * w;
    const v = y - Math.round(bend * (((i + 0.5) / n) * 2 - 1) ** 2);
    b.rect(steel, u, v, w - 1, h + 2);
    const warm = (i * (n % 5 ? 5 : 3)) % n < occupied;
    b.rect(b.grad(v, h, '#392f52', '#3e6889'), u + 1, v + 1, w - 3, h);
    b.rect('#4596a9', u + 1, v + 2, w - 3, Math.max(1, h - 3));
    if (warm) {
      b.glowing('#3e6889', b.grad(v, h, '#c95542', gold), u + 1, v + 1, w - 3, h);
      b.glowing('#4596a9', '#ffe98a', u + 1, v + 2, w - 3, Math.max(1, h - 3));
    }
    if (w >= 6) b.glowing('#203958', warm ? '#cd6c40' : '#203958', u + Math.floor(w / 2) - 1, v + 1, 1, h);
    if (h > 4) b.glowing('#5b4a63', '#ab544a', u + 1, v + 2, w - 3);
    if (warm) b.glow('#ff6616', u + (w - 2) * 0.5, v + h / 2 + 1, h + 3, 0.54);
  }
}

/** One small window, with a sill. */
export function pane(b: Surface, x: number, y: number, w: number, h: number, on = true): void {
  b.rect(outline, x - 1, y - 1, w + 2, h + 2);
  if (on) {
    b.glowing('#5b9bb0', b.grad(y, h, '#f0894e', '#ffe28c'), x, y, w, h);
    b.glow('#ff6d1c', x + w / 2, y + h / 2, h + 5, 0.4);
  } else b.rect(b.grad(y, h, '#4a7f98', '#24456a'), x, y, w, h);
  b.rect('#9d7f8c', x - 1, y + h, w + 2);
}

/** A cylindrical building. The near edge of each band follows the floor ellipse. */
export function drum(b: Surface, x: number, y: number, r: number, h: number, rise: number): void {
  b.cast(x, y, r + 1, h + 6);
  b.oval('#0b1433aa', x - 2, y + 1, r + 4, rise + 2);
  b.foot = y + rise;
  for (let i = -r; i <= r; i++) {
    const p = i / r,
      v = Math.round(rise * Math.sqrt(1 - p * p));
    const cx = x + i,
      floor = y + v,
      roof = floor - h;
    const left = p < -0.64,
      right = p > 0.55;
    b.side = p;
    const shell = left ? '#706285' : right ? paint : p < -0.3 ? '#a5808a' : '#bf8f87';
    b.rect(outline, cx, roof, 1, h + 2);
    b.rect(shell, cx, roof + 1, 1, h - 3);
    b.rect(left ? steel : alloy, cx, floor - 4, 1, 3);
    b.rect(left ? alloy : paint, cx, floor - 4);
    b.rect(left ? steel : ochre, cx, roof + 2, 1, 3);
    b.rect(left ? alloy : chalk, cx, roof + 1);
    b.rect(left ? outline : steel, cx, roof + 4);
    // Panel joints, and streaks where the rain has run.
    if ((i + 120) % 7 === 0) b.rect('#58435a7a', cx, roof + 5, 1, h - 10);
    if (b.rand() < 0.3) b.rect('#ffd4a286', cx, roof + b.int(5, h - 4));
    if (lattice(cx, y) > 0.8 && h > 14) b.rect('#58435a4a', cx, roof + 5, 1, b.int(2, 5));
  }
  b.side = 0;
  b.oval(outline, x, y - h - 1, r + 1, rise + 1);
  b.oval(alloy, x, y - h - 1, r, rise);
  b.oval(b.grad(y - h - 1 - rise, rise * 2, '#fff1ca', '#dbb3a1', '#9d8394'), x + 1, y - h - 2, r - 2, rise);
  b.foot = 0;
}

export function dome(b: Surface, x: number, y: number, a: number, h: number, garden = false): void {
  const lip = Math.max(2, Math.round(a * 0.14));
  b.cast(x, y, a, h, 0.7);
  b.foot = y + lip;
  b.oval(outline, x, y, a + 2, lip + 2);
  b.oval(garden ? '#27615b' : '#103856', x, y, a, lip);
  for (let v = 0; v <= h; v++) {
    const w = Math.round(a * Math.sqrt(1 - (v / (h + 0.05)) ** 2));
    b.rect(outline, x - w - 1, y - v, 2 * w + 3);
    const shade = blend(garden ? '#194247' : '#143255', garden ? '#58af8a' : '#328da2', v / h);
    b.rect(shade, x - w, y - v, 2 * w + 1);
    const bright = blend(garden ? '#517f54' : '#135273', garden ? '#b0e7a7' : '#87dfe4', v / h);
    b.side = 0.8;
    b.rect(bright, x + w * 0.21, y - v, w * 0.72);
    b.rect(chalk, x + w, y - v);
    if (v > h * 0.7 && v < h * 0.91) b.rect('#d4f8e6', x + w * 0.73, y - v, Math.round(a * 0.09));
    b.side = -0.8;
    if (v > h * 0.57 && v < h * 0.78) b.rect('#89f6eb', x - w * 0.83, y - v, Math.round(a * 0.06));
    b.side = 0;
  }
  // The lights and leaves are inside the glass.
  for (let i = -a + 2; i < a - 1; i++) {
    const dy = Math.round(lip * Math.sqrt(1 - (i / a) ** 2));
    const room = h * Math.sqrt(1 - (i / a) ** 2);
    const stat = Math.min(room - 1, Math.round((0.2 + noise(i * 0.31, x)) * h * (garden ? 0.54 : 0.32)));
    b.rect(garden ? '#2c6b5e' : '#143558', x + i, y + dy - stat, 1, stat);
    if (garden) b.rect(b.pick(['#488258', '#9eb956', '#417b58', '#ffd272']), x + i, y + dy - stat, 1, b.int(1, 3));
    if (b.rand() < 0.61) b.glowing('#4a8a96', b.pick([gold, '#f87a55', '#65c1c9']), x + i, y + dy - b.int(1, Math.max(1, stat)), 1, 2);
  }
  for (let i = -3; i <= 3; i++) {
    const u = Math.sin((i * Math.PI) / 7);
    let px = x,
      py = y - h;
    for (let j = 1; j <= h * 2; j++) {
      const t = ((j / (h * 2)) * Math.PI) / 2;
      const cx = Math.round(x + u * a * Math.sin(t)),
        cy = Math.round(y - h * Math.cos(t) + lip * Math.sqrt(1 - u * u) * Math.sin(t));
      b.line('#112546', px - 1, py, cx - 1, cy);
      b.line(i >= 0 ? '#8cd8d4' : '#53949e', px, py, cx, cy);
      px = cx;
      py = cy;
    }
  }
  b.rect(steel, x - 3, y - h - 1, 7, 2);
  b.rect('#fff4ca', x - 2, y - h - 1, 5);
  b.glow(garden ? '#7bc462' : '#29c9de', x + 1, y - h * 0.5, a * 1.28, 0.15);
  b.foot = 0;
}

/** A round-topped hut that runs back from us, with its door in the near end. */
export function vault(b: Surface, x: number, y: number, r: number, h: number, deep: number, hue: string, on = true): void {
  b.cast(x, y - 1, r + 1, h, 0.2);
  b.oval('#0b1433aa', x, y, r + 3, 2);
  b.foot = y;
  const arc = (i: number): number => Math.round(h * Math.sqrt(Math.max(0, 1 - (i / (r + 0.6)) ** 2)));
  const dark = blend(hue, '#241d45', 0.52),
    pale = blend(hue, '#fff0d0', 0.42);
  for (let i = -r - 1; i <= r + 1; i++) {
    const p = i / r;
    b.side = clamp(p, -1, 1);
    const top = y - arc(i) - deep;
    b.rect(outline, x + i, top - 1, 1, y - top + 1);
    if (Math.abs(i) > r) continue;
    b.rect(p < -0.62 ? dark : p < -0.1 ? blend(hue, dark, 0.45) : p > 0.5 ? pale : hue, x + i, top, 1, deep);
    // Hoops, and the sun along the ridge.
    for (let d = 2; d < deep; d += 3) b.rect(p < 0 ? dark : blend(hue, dark, 0.4), x + i, top + d);
    if (Math.abs(p - 0.24) < 0.13) b.rect('#fff0cd', x + i, top, 1, 1);
    // The near end, set back a little under the hoop.
    b.side = 0;
    b.rect(pale, x + i, top + deep, 1, 1);
    b.rect('#8c6f86', x + i, top + deep + 1, 1, arc(i) - 1);
    b.rect('#b98d90', x + i, top + deep + 2, 1, Math.max(0, arc(i) - 5));
  }
  b.side = 0;
  const door = Math.min(5, r - 2);
  b.rect(outline, x - 2, y - door - 1, 5, door + 1);
  if (on) {
    b.glowing('#6a4f62', '#ffe8a3', x - 1, y - door, 3, door);
    b.glow('#ff7a22', x, y, 11, 0.5, 0.6);
  } else b.rect('#4a3c5c', x - 1, y - door, 3, door);
  if (h > 8) {
    if (on) b.glowing('#4b6a86', '#ffd885', x - 1, y - h + 2, 3, 2);
    else b.rect('#3a5676', x - 1, y - h + 2, 3, 2);
  }
  b.foot = 0;
}

/** Crew houses that share their walls, each to its own taste. */
export function terrace(b: Surface, x: number, y: number, fronts: readonly { w: number; h: number; hue: string; trim: string; on: boolean }[]): void {
  const whole = fronts.reduce((sum, { w }) => sum + w, 0);
  b.cast(x + whole / 2, y - 2, whole / 2, 18);
  b.rect('#0b1433aa', x - 2, y, whole + 4, 2);
  b.foot = y;
  for (const [n, { w, h, hue, trim, on }] of fronts.entries()) {
    const top = y - h,
      dark = blend(hue, '#241d45', 0.42);
    b.rect(outline, x - 1, top - 6, w + 2, h + 6);
    // The flat roof, with whatever has ended up on it.
    b.rect('#8f7690', x, top - 5, w, 4);
    b.rect('#b592a0', x, top - 5, w, 1);
    b.rect('#5c4b72', x + 1, top - 3, w - 2, 1);
    if (n % 3 === 0) {
      b.rect('#124058', x + 2, top - 6, w - 5, 3);
      for (let i = 0; i < w - 5; i++) b.rect(b.pick(['#32817c', '#83b889', '#bc475d', '#ffc37d']), x + 2 + i, top - 7 + (i % 2), 1, 1);
    } else if (n % 3 === 1) {
      b.rect(outline, x + w - 5, top - 10, 3, 7);
      b.rect(paint, x + w - 4, top - 10, 1, 6);
      b.rect(chalk, x + w - 5, top - 11, 3);
    } else b.poly('#476282', [x + 2, top - 2], [x + 5, top - 6], [x + w - 2, top - 6], [x + w - 4, top - 2]);
    b.rect(hue, x, top, w, h);
    b.rect(dark, x, top, 2, h);
    b.rect(blend(hue, '#fff0d0', 0.45), x, top - 1, w, 1);
    b.rect(dark, x, top + 1, w, 1);
    b.rect(dark, x, y - 2, w, 2);
    // The door goes left or right by turns, under an awning.
    const door = n % 2 ? x + w - 5 : x + 2;
    b.rect(outline, door - 1, y - 7, 5, 7);
    if (on) b.glowing('#6a4f62', '#ffe8a3', door, y - 6, 3, 6);
    else b.rect('#3f3355', door, y - 6, 3, 6);
    b.rect(trim, door - 2, y - 9, 7, 2);
    b.rect(blend(trim, '#ffffff', 0.4), door - 2, y - 9, 7, 1);
    const beside = n % 2 ? x + 2 : x + 7;
    pane(b, beside, y - 6, Math.max(2, w - 10), 3, on);
    for (let v = top + 4; v < y - 11; v += 6) {
      pane(b, x + 2, v, 2, 3, on && b.rand() < 0.7);
      if (w > 10) pane(b, x + w - 5, v, 2, 3, on && b.rand() < 0.6);
    }
    if (on) b.glow('#ff7a22', door + 1, y + 1, 12, 0.42, 0.42);
    x += w;
  }
  b.foot = 0;
}

/** A round tank on legs. */
export function tank(b: Surface, x: number, y: number, r: number, band: string): void {
  const cy = y - r - 4;
  b.cast(x, y, r, r * 2 + 4, 0.2);
  b.oval('#0b1433aa', x, y, r + 1, 2);
  b.foot = y;
  for (const dx of [-r + 1, 0, r - 1]) {
    b.rect(outline, x + dx - 1, cy, 3, y - cy);
    b.rect(alloy, x + dx, cy, 1, y - cy);
  }
  b.line(steel, x - r + 1, y - 1, x, y - 5);
  b.line(steel, x + r - 1, y - 1, x, y - 5);
  b.oval(outline, x, cy, r + 1, r + 1);
  for (let v = -r; v <= r; v++) {
    const w = Math.round(r * Math.sqrt(1 - (v / (r + 0.3)) ** 2));
    for (let i = -w; i <= w; i++) {
      const lit = (i * 0.55 - v * 0.75) / r + (lattice(i, v) - 0.5) * 0.12;
      b.side = i / r;
      const c = lit > 0.62 ? '#fff0cd' : lit > 0.2 ? '#e2b39a' : lit > -0.25 ? '#ab8291' : '#6a5a80';
      b.rect(v > -1 && v < 3 ? blend(band, '#241d45', lit > 0 ? 0 : 0.45) : c, x + i, cy + v);
    }
  }
  b.side = 0;
  // The ladder to the hatch, and a walkway round it.
  b.rect(outline, x - r - 1, cy + 3, 2 * r + 3, 1);
  b.rect(paint, x - r - 1, cy + 2, 2 * r + 3, 1);
  b.rect(steel, x - 1, cy - r - 2, 3, 2);
  b.rect(chalk, x - 1, cy - r - 2, 3);
  b.lamp(x, cy - r - 3, 6);
  b.foot = 0;
}

/** A long glasshouse, seen from the side. */
export function glasshouse(b: Surface, x: number, y: number, w: number, on = true): void {
  b.cast(x + w / 2, y - 1, w / 2, 11);
  b.rect('#0b1433aa', x - 1, y, w + 3, 2);
  b.foot = y;
  b.rect(outline, x - 1, y - 9, w + 2, 9);
  b.poly(outline, [x - 2, y - 8], [x + 4, y - 16], [x + w - 3, y - 16], [x + w + 3, y - 8]);
  b.rect(b.grad(y - 8, 7, '#2a7076', '#173f52'), x, y - 8, w, 7);
  for (let i = 0; i < w; i++) {
    const tall = 2 + Math.round(noise(i / 2.4, x) * 5);
    b.rect(b.pick(['#1c5a58', '#2c7a66', '#4b9a62']), x + i, y - 1 - tall, 1, tall);
    if (b.rand() < 0.34) b.rect(b.pick(['#ffd272', '#fb805e', '#b0e7a7']), x + i, y - 1 - tall);
  }
  b.rect(on ? '#5b4a6a' : steel, x, y - 1, w, 1);
  for (let j = 0; j < 7; j++) {
    const [l, r] = [x + j * 0.72, x + w - j * 0.72];
    b.rect(b.grad(y - 15, 7, '#9be4dc', '#3f8f9a'), l, y - 9 - j, r - l);
  }
  for (let i = 0; i <= w; i += 5) {
    b.rect('#d5efe0', x + i, y - 8, 1, 7);
    b.line('#c4f3e6', x + i, y - 9, x + 4.5 + (i / w) * (w - 9), y - 15);
  }
  b.rect('#fff4ca', x + 4, y - 16, w - 7, 1);
  if (on) {
    for (let i = 3; i < w - 2; i += 6) b.glowing('#7fc0b0', '#e6ffd0', x + i, y - 7, 2, 1);
    b.glow('#7fe0a0', x + w / 2, y - 5, w * 0.7, 0.3, 0.6);
  }
  b.foot = 0;
}

/** Where the ships are talked down from. */
export function tower(b: Surface, x: number, y: number, h: number): void {
  b.cast(x, y, 3, h + 8);
  b.oval('#0b1433aa', x, y, 8, 2);
  b.foot = y;
  for (let v = 0; v < h; v++) {
    const w = v < 5 ? 5 - Math.floor(v / 2) : v > h - 7 ? 2 + Math.floor((v - h + 7) * 0.7) : 2;
    b.rect(outline, x - w - 1, y - v, 2 * w + 3);
    b.rect('#8a7590', x - w, y - v, 2 * w + 1);
    b.side = 0.9;
    b.rect(paint, x + 1, y - v, w);
    b.side = 0;
    if (v % 9 === 4) b.rect('#58435a', x - w, y - v, 2 * w + 1);
  }
  // Lights up the stair inside.
  for (let v = 9; v < h - 9; v += 9) b.glowing('#4b6a86', '#ffd885', x, y - v, 1, 2);
  const cab = y - h;
  b.poly(outline, [x - 7, cab], [x - 11, cab - 9], [x + 12, cab - 9], [x + 8, cab]);
  b.poly('#2c6a86', [x - 7, cab - 1], [x - 10, cab - 8], [x + 11, cab - 8], [x + 8, cab - 1]);
  for (let j = 0; j < 7; j++) {
    const w = 7 + Math.round(j * 0.45);
    b.glowing(j > 3 ? '#4aa0b4' : '#2c6a86', j > 3 ? '#ffe28c' : '#f0894e', x - w + 1, cab - 1 - j, 2 * w);
  }
  for (const [u, t] of [[-6, -9], [-2, -3], [3, 4], [7, 10]] as const) b.line(outline, x + u, cab, x + t, cab - 8);
  b.rect(outline, x - 12, cab - 11, 25, 3);
  b.rect('#b98d90', x - 11, cab - 11, 23, 1);
  b.rect(chalk, x - 1, cab - 11, 13, 1);
  b.rect(ochre, x - 8, cab, 16, 1);
  b.rect(steel, x - 5, cab - 13, 10, 2);
  b.rect(alloy, x - 5, cab - 13, 10, 1);
  b.rect(outline, x + 3, cab - 21, 1, 8);
  b.lamp(x + 3, cab - 22, 9);
  b.glow('#ff8a3a', x, cab - 4, 17, 0.42);
  b.foot = 0;
}

/** Crates and drums, waiting to go somewhere. */
export function cargo(b: Surface, x: number, y: number, n: number): void {
  b.foot = y;
  b.rect('#0b1433aa', x - 1, y, n * 6 + 2, 1);
  for (let i = 0; i < n; i++) {
    const hue = b.pick(['#c4603f', '#3a8a92', '#d39a5c', '#8d5a86']),
      u = x + i * 6,
      high = b.rand() < 0.35;
    for (let k = 0; k <= Number(high); k++) {
      const v = y - 5 - k * 5;
      b.rect(outline, u - 1, v - 1, 7, 6);
      b.rect(hue, u, v, 5, 4);
      b.rect(blend(hue, '#fff0d0', 0.5), u, v, 5, 1);
      b.rect(blend(hue, '#241d45', 0.45), u, v + 2, 5, 1);
      b.rect(chalk, u + 3, v + 3, 1, 1);
    }
  }
  b.foot = 0;
}

/** Laid stone over the bare ground, in courses that narrow with distance. */
export function pave(b: Surface, hue: string, ...points: Point[]): void {
  b.level = FRESH;
  b.poly(hue, ...points);
  const pale = blend(hue, '#ffd9b0', 0.3) + '88',
    dark = blend(hue, '#241d45', 0.34);
  const top = Math.floor(Math.min(...points.map(([, y]) => y))),
    bottom = Math.max(...points.map(([, y]) => y));
  for (let y = top, row = 0; y < bottom; row++) {
    const tall = row > 4 ? 3 : 2;
    for (let v = y; v < Math.min(b.height, y + tall); v++)
      for (let x = 0; x < b.width; x++) {
        const i = v * b.width + x;
        if (b.floor[i] !== FRESH) continue;
        const along = x + row * 5,
          n = lattice(Math.floor(along / 9), row + y);
        const c = v === y + tall - 1 || along % 9 === 0 ? dark + '99' : n > 0.72 ? pale : n < 0.2 ? dark + '55' : null;
        if (c) b.rect(c, x, v);
        b.floor[i] = 1;
      }
    y += tall;
  }
  b.level = 0;
}
