import type { Ctx, Light, RGB, Sheet } from './types';
import { EMIT, NAMES, PAINT, canvasOf, clamp, lerp, mix, rgb } from './engine';

interface Pen {
  /** While set, what D and fire draw can be pointed at as that place. */
  owner: number;
  /** A paint in this light: `l` is how lit it is, 0 to 7, and `far` how much haze lies over it. */
  hue: (name: string, l?: number, far?: number) => RGB;
  tone: (name: string, l?: number, far?: number) => string;
  /** A plain block, and one that stays behind whatever stands nearer than `z`. */
  B: (x: number, y: number, w: number, h: number, c: string) => void;
  D: (x: number, y: number, w: number, h: number, c: string, z: number) => void;
  shine: (x: number, y: number, r: number, k: number, own?: boolean) => void;
  smoke: (x: number, y: number, s: number, o: number, k: number, z: number) => void;
  fire: (x: number, y: number, flare?: number) => void;
  sitter: (x: number, y: number, coat: string, hat: string, face: number, z: number) => void;
}

/* ---- the brushes for whatever moves ----
   They draw straight onto the picture, in Home's coordinates, and only where nothing nearer stands in front. */
export function brushes(g: Ctx, F: number, lit: Light, map: Sheet, hits: Uint8Array | null = null): Pen {
  const { w: W, h: H, left, top, M, Z } = map;
  const memo: Record<string, RGB> = {},
    hue = (name: string, l = 3, far = 0) => {
      const k = name + l + far;
      if (memo[k]) return memo[k];
      const p = PAINT[name],
        v = l / 7,
        o = p.map((c, i) => {
          const a = lerp(lit.side[i], lit.amb[i], clamp(v * 1.3)) * (0.72 + v * 0.5) + lit.dir[i] * v * 0.8 * lit.valley;
          return lerp(Math.min(235, c * a), lit.haze[i], far);
        });
      return (memo[k] = o);
    },
    tone = (name: string, l = 3, far = 0) => rgb(hue(name, l, far));
  const B = (x: number, y: number, w: number, h: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(Math.floor(x), Math.floor(y), w, h);
  };
  const mark = (x: number, y: number) => {
    if (hits && pen.owner) hits[(y - top) * W + x - left] = pen.owner;
  };
  const D = (x: number, y: number, w: number, h: number, c: string, z: number) => {
    x = Math.floor(x);
    y = Math.floor(y);
    g.fillStyle = c;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const X = x + i - left,
          Y = y + j - top;
        if (X >= 0 && X < W && Y >= 0 && Y < H && Z[Y * W + X] <= z) {
          g.fillRect(x + i, y + j, 1, 1);
          mark(x + i, y + j);
        }
      }
  };
  /* light thrown on whatever is there. `own` keeps its strength by day */
  const shine = (x: number, y: number, r: number, k: number, own = false) => {
    x = Math.round(x);
    y = Math.round(y);
    const n = r * 2 + 1,
      im = new ImageData(n, n);
    if (!own) k *= lit.lamps;
    if (k < 0.02) return;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const X = x - r + i - left,
          Y = y - r + j - top;
        if (X < 0 || X >= W || Y < 0 || Y >= H) continue;
        const q = 1 - Math.hypot(i - r, (j - r) * 1.25) / r;
        if (q <= 0) continue;
        const m = M[Y * W + X],
          v = Math.round(q * q * k * 12) / 12,
          p = (j * n + i) * 4,
          c = m > 1 && !EMIT.has(m) ? PAINT[NAMES[m]] : null,
          w = c ? [(c[0] * 0.75 + 24) * 1.3, (c[1] * 0.75 + 24) * 0.72, (c[2] * 0.75 + 18) * 0.3] : [110, 58, 20];
        im.data[p] = w[0] * v;
        im.data[p + 1] = w[1] * v;
        im.data[p + 2] = w[2] * v;
        im.data[p + 3] = 255;
      }
    const tile = canvasOf(n, n);
    tile.getContext('2d')!.putImageData(im, 0, 0);
    g.globalCompositeOperation = 'lighter';
    g.drawImage(tile, x - r, y - r);
    g.globalCompositeOperation = 'source-over';
  };
  const puff = rgb(mix(lit.cloud[1], lit.haze, 0.25)),
    puffLit = rgb(mix(lit.cloud[0], lit.haze, 0.15));
  /* smoke: one soft column in three steps, swelling and leaning as it goes */
  const smoke = (x: number, y: number, s: number, o: number, k: number, z: number) => {
    const n = 40,
      life = 26 + s * 30,
      den = new Map<number, [number, boolean]>();
    for (let j = 0; j < n; j++) {
      const a = (F * 0.13 + (j * life) / n + o * 5) % life,
        f = a / life,
        r = 0.9 + f * 4.2 * s,
        cx = x + Math.sin(a * 0.13 + o) * 1.2 * s * f * 2 + f * f * 24 * s,
        cy = y - a * s * 0.8,
        v = k * (1 - f) ** 0.9;
      for (let q = -Math.ceil(r); q <= r; q++)
        for (let p = -Math.ceil(r); p <= r; p++) {
          const d = (p * p + q * q) / (r * r);
          if (d > 1) continue;
          const X = Math.floor(cx + p) - left,
            Y = Math.floor(cy + q) - top;
          if (X < 0 || Y < 0 || X >= W || Z[Y * W + X] > z) continue;
          const i = Y * W + X,
            w = v * (1 - d * 0.55),
            e = den.get(i);
          if (!e || e[0] < w) den.set(i, [w, p * lit.dx > r * 0.12]);
        }
    }
    for (const [i, [w, bright]] of den) {
      const a = w > 0.55 ? 0.72 : w > 0.3 ? 0.46 : w > 0.13 ? 0.24 : 0;
      if (!a) continue;
      g.globalAlpha = a;
      g.fillStyle = bright ? puffLit : puff;
      g.fillRect((i % W) + left, ((i / W) | 0) + top, 1, 1);
    }
    g.globalAlpha = 1;
  };
  const fire = (x: number, y: number, flare = 0) => {
    shine(x, y - 1, 34, 0.62 + 0.07 * Math.sin(F * 0.42) + 0.04 * Math.sin(F * 0.95) + flare * 0.5);
    for (let i = -2; i <= 2; i++) {
      const h = 1 + (3.3 - Math.abs(i)) * (1.05 + 0.4 * Math.sin(F * 0.5 + i * 0.9) + flare) + (i === -1 ? 1.5 : 0);
      B(x + i, y - h, 1, Math.ceil(h), '#f8702c');
      for (let j = 1; j <= h; j++) mark(x + i, y - j);
      if (Math.abs(i) < 2) B(x + i, y - h * 0.6, 1, Math.ceil(h * 0.6), '#ffb347');
      if (!i) B(x + i, y - h * 0.4, 1, Math.ceil(h * 0.4), '#fff0a8');
    }
    if (lit.lamps > 0.4)
      for (let j = 0; j < 5; j++) {
        const a = (F * 0.35 + j * 5.3) % 26;
        B(x - 1 + Math.sin(a * 0.4 + j) * 2 + a * 0.12, y - 6 - a, 1, 1, a > 16 ? '#e2713e' : '#ffbd66');
      }
  };
  /* someone sitting on a log. z is how near they are */
  const sitter = (x: number, y: number, coat: string, hat: string, face: number, z: number) => {
    const f = face > 0;
    D(x - 2, y - 1, 5, 1, tone('oldwood', 2), z);
    D(x - 2, y - 5, 4, 4, tone(coat, 4), z);
    D(f ? x + 1 : x - 2, y - 5, 1, 4, tone(coat, 7), z);
    D(f ? x + 2 : x - 4, y - 2, 2, 2, tone('ink', 3), z);
    D(x - 1, y - 7, 3, 2, '#eba56f', z);
    D(f ? x - 1 : x + 1, y - 7, 1, 2, tone('ink', 2), z);
    D(x - 1, y - 8, 3, 1, tone(hat, 7), z);
    D(x, y - 9, 1, 1, tone(hat, 6), z);
  };
  const pen: Pen = { owner: 0, hue, tone, B, D, shine, smoke, fire, sitter };
  return pen;
}
