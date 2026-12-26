import type { Random, Sheet } from './types';
import { ID, LEFT, RIGHT, clamp, lattice } from './engine';

interface Flora {
  sprig: (x: number, y: number, h: number, m?: number, lift?: number) => void;
  spruce: (x: number, y: number, h: number, o?: { m?: number; lift?: number; wide?: number }) => void;
  round: (x: number, y: number, r: number, m?: number, lift?: number) => void;
  bush: (x: number, y: number, r: number, m?: number, lift?: number) => void;
}

/* ---- trees ----
   A spruce is boughs, each lit along its top and dark beneath, hung from the bottom up so the higher ones overlap. */
export function flora(s: Sheet, R: Random): Flora {
  const { put } = s;
  function sprig(x: number, y: number, h: number, m = ID.spruce, lift = 0) {
    // a far tree: a few pixels, but still a shape with a sunny side
    x = Math.round(x);
    y = Math.round(y);
    h = Math.round(h);
    const wide = h * 0.2 + 0.3,
      tier = h > 10 ? 4 : 3;
    for (let j = 0; j < h; j++) {
      const f = j / h,
        w = Math.floor(wide * f + (j % tier === tier - 1 ? 0.75 : 0.2)),
        deep = f > 0.72 ? -0.8 : f > 0.5 ? -0.4 : 0;
      for (let q = -w; q <= w; q++)
        put(x + q, y - h + j, m, q === w && f < 0.72 ? [0.62, 0.5] : q < 0 ? [-0.3, 0.35] : [0.05, 0.4], lift + deep);
    }
  }
  /* skirts of bough: tips catch the light, the inside stays dark, each skirt overlaps the one below */
  function spruce(x: number, y: number, h: number, o: { m?: number; lift?: number; wide?: number } = {}) {
    const m = o.m ?? ID.spruce,
      lift = o.lift ?? 0,
      wide = o.wide ?? 1;
    x = Math.round(x);
    y = Math.round(y);
    h = Math.round(h);
    if (h < 13) return sprig(x, y, h, m, lift);
    const skirts = [];
    let t = h * 0.03 + 1;
    while (t < h * 0.9) {
      const f = t / h,
        gap = Math.max(2.4, h * 0.05 + f * h * 0.045);
      skirts.push([t, f, gap]);
      t += gap * (0.8 + R() * 0.35);
    }
    const trunk = Math.max(1, Math.round(h / 36)),
      lean = (R() - 0.5) * h * 0.035,
      cx = (j: number) => x + Math.round(lean * (1 - j / h));
    for (let j = Math.floor(h * 0.84); j <= h; j++)
      for (let i = 0; i < trunk; i++) put(cx(j) + i - (trunk >> 1), y - h + j, ID.trunk, i >= trunk / 2 ? RIGHT : LEFT, -0.8);
    for (let k = skirts.length - 1; k >= 0; k--) {
      const [t, f, gap] = skirts[k],
        H = gap * 2.05,
        c = cx(t),
        mood = (R() - 0.5) * 0.55;
      for (const side of [-1, 1]) {
        const w = Math.max(1, Math.round(h * wide * (0.028 + 0.178 * (f + gap / h) ** 0.82) * (0.8 + R() * 0.38)));
        let jag = 0;
        for (let i = side < 0 ? 1 : 0; i <= w; i++) {
          const e = i / w;
          if (i % 2 === 0) jag = Math.round((R() - 0.55) * Math.min(3, 1 + h * 0.018));
          const top = t + H * e * 0.82,
            low = Math.min(h, t + H * (0.6 + 0.4 * e) + (e < 1 ? jag : 0));
          for (let j = Math.floor(top); j <= low; j++) {
            const v = Math.floor(low) - j,
              out = 0.35 + 0.65 * e;
            const tone = v === 0 ? 0.55 * out + (side > 0 ? 0.25 : 0) : v === 1 ? 0.05 : -0.55 - 0.35 * (1 - e);
            put(
              c + side * i,
              y - h + j,
              m,
              v === 0 ? [side * (0.25 + 0.5 * e), 0.62] : [side * (0.12 + 0.62 * e), 0.2],
              lift + mood * 0.6 + tone,
            );
          }
        }
      }
    }
    for (let j = 0; j < 3 + h * 0.02; j++) put(cx(0), y - h + j, m, [0.4, 0.7], lift + 0.5);
  }
  /* a round tree is a few puffs of leaf */
  function round(x: number, y: number, r: number, m = ID.leaf, lift = 0) {
    x = Math.round(x);
    y = Math.round(y);
    const tall = Math.round(r * 0.8);
    for (let j = 0; j <= tall; j++) put(x, y - j, ID.trunk, j % 2 ? RIGHT : LEFT, -0.5);
    const puffs = [
      [0, -r * 1.55, r * 0.8],
      [-r * 0.55, -r * 1.05, r * 0.68],
      [r * 0.6, -r * 1.0, r * 0.66],
      [r * 0.1, -r * 0.8, r * 0.7],
    ].map((p) => p.map((v) => v * (0.9 + R() * 0.2)));
    for (let j = -Math.ceil(r * 2.6); j <= 0; j++)
      for (let i = -Math.ceil(r * 1.4); i <= r * 1.4; i++) {
        let v = 9,
          c = puffs[0];
        for (const p of puffs) {
          const d = Math.hypot(i - p[0], j - p[1]) / p[2];
          if (d < v) {
            v = d;
            c = p;
          }
        }
        if (v > 1 - (lattice(x + i, y + j) > 0.75 ? 0.16 : 0)) continue;
        const a = (i - c[0]) / c[2],
          b = (j - c[1]) / c[2];
        put(
          x + i,
          y + j,
          m,
          [a * 0.85, clamp(0.35 - b * 0.6, -0.4, 0.9)],
          lift - (b > 0.45 ? 0.9 : 0) + (lattice((x + i) >> 1, y + j) > 0.8 ? 0.5 : 0),
        );
      }
  }
  const bush = (x: number, y: number, r: number, m = ID.leaf, lift = 0) => {
    for (let j = 0; j <= r; j++)
      for (let i = -Math.round(r * 1.5); i <= r * 1.5; i++)
        if (Math.hypot(i / 1.5, j) < r + 0.2 - R() * 0.5)
          put(x + i, y - j, m, [clamp(i / r / 1.5, -0.8, 0.8), 0.2 + (0.6 * j) / r], lift - (j === 0 ? 1 : 0) + (j >= r - 1 ? 0.4 : 0));
  };
  return { sprig, spruce, round, bush };
}
