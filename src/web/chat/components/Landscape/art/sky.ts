import type { Ctx, Light, RGB } from './types';
import { ABOVE, TALL, W, clamp, lattice, lerp, mix, noise, rgb } from './engine';

/* ---- the sky ---- */
export function skyColour(lit: Light, y: number): RGB {
  if (y < 0)
    return mix(
      lit.sky[0],
      lit.sky[0].map((v) => v * 0.66),
      clamp(-y / 90),
    );
  const t = clamp(y / 182) * 4,
    i = Math.min(3, Math.floor(t));
  return mix(lit.sky[i], lit.sky[i + 1], t - i);
}
/* tone 0 is the darkest of a cloud's three */
type Tone = (x: number, y: number, tone: number) => void;
/* a cloud is a heap of round puffs with a flat foot; three tones, no outline */
export function cloud(put: Tone, cx: number, cy: number, w: number, h: number, seed: number, lit: Light): void {
  const n = Math.max(4, Math.round(w / 6)),
    puffs = [];
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n,
      b = Math.sin(Math.PI * f) ** 0.7;
    puffs.push([
      cx - w / 2 + f * w + (lattice(i, seed) - 0.5) * 5,
      cy - b * h * (0.35 + 0.4 * lattice(i, seed + 1)),
      (0.34 + 0.3 * lattice(i, seed + 2)) * h * b + 2,
    ]);
  }
  for (let y = Math.floor(cy - h * 1.5); y <= cy; y++)
    for (let x = Math.floor(cx - w / 2 - 6); x <= cx + w / 2 + 6; x++) {
      let v = 9,
        tx = 0,
        ty = 0;
      for (const [a, b, r] of puffs) {
        const d = Math.hypot(x - a, (y - b) * 1.15) / r;
        if (d < v) {
          v = d;
          tx = (x - a) / r;
          ty = (y - b) / r;
        }
      }
      if (v > 1 || (y === Math.floor(cy) && lattice(x >> 1, seed) > 0.6)) continue;
      const face = tx * lit.dx * 1.2 - ty * 0.9 - (1 - (cy - y) / h) * 0.7;
      put(x, y, face > 0.55 ? 2 : face > -0.1 ? 1 : 0);
    }
}
/* high streaks: a few strands that taper, drift apart and double up. Lit from below when the sun is low. */
export function bar(put: Tone, cx: number, cy: number, w: number, seed: number, thick = 3): void {
  for (let k = 0; k < thick; k++) {
    const l = w * (0.45 + 0.55 * lattice(k, seed)),
      x0 = cx - w / 2 + (w - l) * lattice(k, seed + 7),
      y0 = cy + (k - (thick - 1) / 2) * 2.6 + lattice(k, seed + 9) * 1.5;
    for (let i = 0; i < l; i++) {
      const f = i / l,
        b = Math.sin(Math.PI * f),
        y = Math.round(y0 + Math.sin(f * 3 + seed) * 1.4 - f * 2),
        t = b * (0.7 + 1.5 * noise(i / 8, seed + k * 5));
      if (t < 0.28 || noise(i / 5, seed * 3 + k) < 0.2 * (1 - b)) continue;
      const up = Math.round(t * 0.8);
      for (let j = -up; j <= 0; j++) put(Math.round(x0 + i), y + j, j === 0 ? 2 : t > 1.3 && j === -up ? 0 : 1);
    }
  }
}
const HEAPS = [
  [52, 86, 58, 15, 3], [96, 92, 34, 9, 8], [448, 104, 52, 12, 5], [494, 98, 40, 14, 9], [560, 58, 74, 17, 12], [344, 74, 30, 7, 15],
  [196, -12, 46, 11, 21], [508, -22, 64, 14, 18],
];
const BARS = [
  [96, 34, 150, 1, 4], [36, 66, 84, 8, 2], [372, 28, 190, 3, 4], [470, 58, 150, 5, 4], [556, 80, 110, 7, 3], [448, 92, 120, 9, 3],
  [528, 108, 90, 10, 2], [196, 60, 60, 12, 2], [214, -14, 150, 14, 3], [60, -34, 120, 11, 2], [430, -30, 190, 16, 4],
  [566, -10, 80, 13, 2],
];
/* foot of each shelf, how wide and how deep its folds are, and how much the air has taken of it */
const SHELVES = [
  [140, 13, 3.4, 0.72], [124, 20, 4.6, 0.58], [104, 30, 6.4, 0.42], [78, 44, 8.6, 0.28], [46, 62, 11, 0.16], [12, 84, 14, 0.08],
  [-20, 96, 15, 0.05], [-46, 104, 16, 0.03],
];
/* the moon shows its true phase for tonight */
export const moonlit = (): { age: number; waxing: boolean } => {
  const age = ((Date.now() / 864e5 - 10962.76) % 29.530588) / 29.530588;
  return { age, waxing: age < 0.5 };
};
export function drawSky(im: ImageData, lit: Light): void {
  const d = im.data,
    spot = (x: number, y: number) => ((y + ABOVE) * W + x) * 4,
    seen = (x: number, y: number) => {
      const p = spot(x, y);
      return [d[p], d[p + 1], d[p + 2]];
    },
    set = (x: number, y: number, c: RGB) => {
      const p = spot(x, y);
      d[p] = c[0];
      d[p + 1] = c[1];
      d[p + 2] = c[2];
      d[p + 3] = 255;
    };
  const low = lit.moon ? 0 : clamp(1 - Math.abs(lit.e) / 1.7),
    sun = !lit.wet && lit.sunY < 190 && !lit.moon,
    [sx, sy] = lit.moon ? [lit.moonX, lit.moonY] : [lit.sunX, lit.sunY];
  for (let y = -ABOVE; y < 210; y++) {
    const band = Math.floor(y / 3) * 3 + 1,
      base = skyColour(lit, band);
    for (let x = 0; x < W; x++) {
      let c = base;
      if (!lit.wet) {
        // light spreads from the sun in rings, wider along the horizon
        const r = Math.hypot((x - sx) / (1.5 + low * 0.5), y - sy),
          step = Math.floor(clamp(1 - r / (lit.moon ? 70 : 96 + low * 54)) * 22) / 22;
        if (step > 0)
          c = mix(
            c,
            lit.moon ? [126, 136, 196] : low > 0.3 ? mix([255, 226, 190], [255, 190, 104], low) : [250, 250, 236],
            step ** 1.7 * (lit.moon ? 0.42 : 0.35 + 0.5 * low),
          );
      }
      set(x, y, c);
    }
  }
  if (lit.night > 0.05 && !lit.wet)
    for (let i = 0; i < 470; i++) {
      const x = Math.floor(lattice(i, 21) * W),
        y = i < 330 ? Math.floor(lattice(i, 22) ** 1.3 * 150) : -1 - Math.floor(lattice(i, 22) * (ABOVE - 1)),
        b = lattice(i, 23);
      if (b > lit.night * 1.3 * (1 - y / 210)) continue;
      const c = [255, 240, 214].map((v, k) => lerp(d[spot(x, y) + k], v, b > 0.35 ? 0.45 : 0.9));
      set(x, y, c);
      if (i % 29 === 0 && lit.night > 0.6) {
        for (const [a, q] of [
          [-1, 0], [1, 0], [0, -1], [0, 1],
        ])
          if (x + a >= 0 && x + a < W && y + q >= -ABOVE) set(x + a, y + q, mix(seen(x + a, y + q), [220, 214, 255], 0.4));
      }
    }
  if (sun || (lit.moon && !lit.wet)) {
    const r = lit.moon ? 10 : 12 + low * 3;
    for (let j = -16; j <= 16; j++)
      for (let i = -16; i <= 16; i++) {
        if (Math.hypot(i, j) > r + 0.3) continue;
        const x = Math.round(sx + i),
          y = Math.round(sy + j);
        if (x < 0 || x >= W || y < -ABOVE || y >= 210) continue;
        if (lit.moon) {
          const full = moonlit(),
            edge = Math.sqrt(Math.max(0, r * r - j * j)),
            wax = full.waxing,
            lim = edge * Math.cos(full.age * Math.PI * 2);
          if (wax ? i < lim : i > -lim) set(x, y, mix(seen(x, y), [96, 100, 150], 0.35));
          else set(x, y, noise(i / 3.4 + 9, j / 3.4 + 4) > 0.6 ? [214, 206, 214] : [250, 240, 222]);
        } else set(x, y, mix([255, 250, 226], [255, 226, 150], low));
      }
  }
}
/* the same colour as `rgb` names, as image data holds it */
const solid = (p: RGB): number => {
  const [r, g, b] = p.map((v) => Math.round(clamp(v, 0, 255)));
  return (255 << 24) | (b << 16) | (g << 8) | r;
};
export function drawClouds(g: Ctx, lit: Light): void {
  const [a, b] = lit.cloud,
    tones = [b, mix(b, a, 0.5), a],
    put = (x: number, y: number, k: number) => {
      if (x < 0 || x >= W || y < -ABOVE) return;
      g.fillStyle = rgb(mix(tones[k], skyColour(lit, y), 0.12 + 0.3 * clamp((y - 40) / 90)));
      g.fillRect(x, y, 1, 1);
    };
  g.clearRect(0, 0, W, TALL);
  g.setTransform(1, 0, 0, 1, 0, ABOVE);
  if (lit.wet) {
    // a lid: shelves of cloud, one behind another, each hanging in heavy folds with a dark belly
    const [hi, lo] = lit.cloud,
      tone = [0, 0.26, 0.5, 0.7, 0.92].map((t) => mix(lo, hi, t)),
      lid = new ImageData(W, TALL),
      out = new Uint32Array(lid.data.buffer);
    SHELVES.forEach(([y0, rx, ry, far], n) => {
      // a shelf has one colour for each tone in a row, mixed when it is first wanted
      const mixed = new Uint32Array(tone.length * TALL),
        px = (x: number, y: number, k: number) => {
          if (x < 0 || x >= W || y < -ABOVE || y > 190) return;
          const row = y + ABOVE;
          out[row * W + x] = mixed[row * tone.length + k] ||= solid(mix(tone[k], skyColour(lit, y), far));
        };
      const sag = (x: number) => y0 + (noise(x / 110 + n * 7, n) - 0.5) * ry * 4.6 + (noise(x / 37, n + 20) - 0.5) * ry * 1.6;
      for (let x = 0; x < W; x++) {
        const foot = sag(x);
        for (let y = Math.max(-ABOVE, Math.floor(foot - ry * 5)); y < foot; y++) {
          const up = (foot - y) / ry,
            f = up + (noise(x / rx / 1.1 + n * 5, y / ry / 1.5) - 0.5) * 2.2;
          px(x, y, f < 1 ? 1 : f < 2.1 ? 2 : f < 3.6 ? 3 : 2);
        }
      }
      const folds = [];
      for (let x = -rx, i = 0; x < W + rx; i++) {
        const w = rx * (0.45 + 0.9 * lattice(i, n + 31));
        folds.push([x + w * 0.6, w, ry * (0.5 + 0.8 * lattice(i, n + 41))]);
        x += w * (1.05 + 0.5 * lattice(i, n + 51));
      }
      for (const [cx, w, h] of folds) {
        const cy = sag(cx) - h * 0.35;
        for (let y = Math.floor(cy - h * 0.7); y <= cy + h; y++)
          for (let x = Math.floor(cx - w); x <= cx + w; x++) {
            const a = (x - cx) / w,
              b = (y - cy) / h,
              r = Math.hypot(a, b) + (noise(x / 5, y / 2.4) - 0.5) * 0.16;
            if (r > 1) continue;
            const k = b + a * (lit.morning ? 0.22 : -0.22);
            if (k < -0.35 && r > 0.72) continue;
            px(x, y, k > 0.5 ? 0 : k > 0.02 ? 1 : 2);
          }
      }
    });
    g.putImageData(lid, 0, 0);
    return;
  }
  const low = clamp(1 - Math.abs(lit.e) / 2),
    day = lit.isDay ? clamp(lit.e / 2.2) : 0;
  g.globalAlpha = 1;
  for (const [x, y, w, s, t] of BARS)
    if (low > 0.12 || lattice(s, 4) > 0.6) bar(put, x, y, w * (low > 0.12 ? 1 : 0.6), s, t * (low > 0.12 ? 1 : 0.5));
  if (day > 0.3) for (const c of HEAPS) cloud(put, c[0], c[1], c[2], c[3], c[4], lit);
}
