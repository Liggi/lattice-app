import type { Ctx, Ground, Light, Point, RGB } from '../art/types';
import type { Scene, SceneEnv } from '../scene';
import { BAYER, canvasOf, clamp, lattice, lerp, mix, noise, rgb } from '../art/engine';
import { compose } from '../art/compose';
import { light } from '../art/light';
import { bar, cloud, moonlit, skyColour } from '../art/sky';

/* The two small pictures on New Project and New Session.
   They share Home's surfaces, light and weather, on a much smaller sheet with a nearer horizon,
   and nothing in them can be pointed at. */
export const WIDE = 320,
  TALL = 78;

/** What one strip says about itself. Rows are counted from the top of the strip. */
export interface View<Land extends Ground = Ground> {
  /** Home's row for the strip's first one, so that trees and houses come out at Home's sizes. */
  top: number;
  horizon: number;
  /** Where the sun goes down, and the column a narrow screen keeps in the middle. */
  gap: number;
  focus: number;
  mist: number;
  /** Evening streaks: across, row, length, seed, strands. Fair-weather clouds: across, foot, width, height, seed. */
  bars: Point[];
  heaps: Point[];
  build: () => Land;
  /** Water, for the strip that has some. It is given the picture so far, to mirror. */
  water?: (g: Ctx, F: number, still: Still, map: Land) => void;
  life: (g: Ctx, F: number, lit: Light, map: Land) => void;
}
interface Orb {
  x: number;
  y: number;
  r: number;
}
/** The layers that only change with the minute or the weather. */
export interface Still {
  key: string;
  lit: Light;
  orb: Orb;
  sky: OffscreenCanvas;
  clouds: OffscreenCanvas;
  far: OffscreenCanvas;
  near: OffscreenCanvas;
  mirror: Uint8ClampedArray | null;
  mirroredAt: number;
}

const layer = () => canvasOf(WIDE, TALL);
export const brushOf = (canvas: OffscreenCanvas, read = false): Ctx => canvas.getContext('2d', { willReadFrequently: read })!;

/* the strip's few rows of sky run through as many of the hour's colours as Home's whole sky does */
const skyRow = (row: number, horizon: number) => 182 - (horizon - row) * 3.1;

/* the sun crosses the same way as on Home, and goes down into the gap each picture leaves for it */
function heavens(lit: Light, { horizon, gap }: Pick<View, 'horizon' | 'gap'>): Orb {
  if (lit.moon) return { x: Math.round(lerp(70, gap, (lit.moonX - 120) / 380)), y: Math.round(horizon - 16 - (108 - lit.moonY) * 0.2), r: 6 };
  const below = lit.isDay ? 0 : -lit.e * 24;
  return { x: Math.round(lerp(56, gap, lit.f)), y: Math.round(horizon - 5 - Math.sin(Math.PI * lit.f) * 74 + below), r: 7 };
}

function drawSky(lit: Light, orb: Orb, horizon: number) {
  const im = new ImageData(WIDE, TALL),
    d = im.data,
    low = lit.moon ? 0 : clamp(1 - Math.abs(lit.e) / 1.7),
    halo = lit.moon ? [126, 136, 196] : low > 0.3 ? mix([255, 226, 190], [255, 190, 104], low) : [250, 250, 236];
  const set = (x: number, y: number, c: RGB) => {
      const p = (y * WIDE + x) * 4;
      d[p] = c[0];
      d[p + 1] = c[1];
      d[p + 2] = c[2];
      d[p + 3] = 255;
    },
    seen = (x: number, y: number) => {
      const p = (y * WIDE + x) * 4;
      return [d[p], d[p + 1], d[p + 2]];
    };
  for (let y = 0; y < TALL; y++) {
    const base = skyColour(lit, skyRow(Math.min((y >> 1) << 1, horizon), horizon));
    for (let x = 0; x < WIDE; x++) {
      const r = Math.hypot((x - orb.x) / (1.7 + low * 0.7), y - orb.y),
        step = lit.wet ? 0 : Math.floor(clamp(1 - r / (lit.moon ? 34 : 44 + low * 22)) * 14) / 14;
      set(x, y, step > 0 ? mix(base, halo, step ** 1.7 * (lit.moon ? 0.42 : 0.35 + 0.5 * low)) : base);
    }
  }
  if (lit.wet) return im;
  if (lit.night > 0.05)
    for (let i = 0; i < 110; i++) {
      const x = Math.floor(lattice(i, 21) * WIDE),
        y = Math.floor(lattice(i, 22) ** 1.3 * horizon),
        b = lattice(i, 23);
      if (b > lit.night * 1.3 * (1 - y / 60)) continue;
      set(x, y, mix(seen(x, y), [255, 240, 214], b > 0.35 ? 0.45 : 0.9));
    }
  const { r } = orb,
    { age, waxing } = moonlit();
  for (let j = -r - 1; j <= r + 1; j++)
    for (let i = -r - 1; i <= r + 1; i++) {
      const x = orb.x + i,
        y = orb.y + j;
      if (Math.hypot(i, j) > r + 0.3 || x < 0 || x >= WIDE || y < 0 || y >= TALL) continue;
      if (!lit.moon) {
        set(x, y, mix([255, 250, 226], [255, 226, 150], low));
        continue;
      }
      const lim = Math.sqrt(Math.max(0, r * r - j * j)) * Math.cos(age * Math.PI * 2),
        dark = waxing ? i < lim : i > -lim;
      set(x, y, dark ? mix(seen(x, y), [96, 100, 150], 0.35) : noise(i / 2.6 + 9, j / 2.6 + 4) > 0.62 ? [214, 206, 214] : [250, 240, 222]);
    }
  return im;
}

/* evening streaks, fair-weather heaps, or a lid of cloud hanging in folds */
function drawClouds(g: Ctx, lit: Light, { horizon, bars, heaps }: Pick<View, 'horizon' | 'bars' | 'heaps'>) {
  const [hi, lo] = lit.cloud;
  if (lit.wet) {
    const tone = [0, 0.26, 0.5, 0.7, 0.92].map((t) => mix(lo, hi, t)),
      px = (x: number, y: number, k: number, far: number) => {
        if (x < 0 || x >= WIDE || y < 0 || y > horizon + 6) return;
        g.fillStyle = rgb(mix(tone[k], skyColour(lit, skyRow(y, horizon)), far));
        g.fillRect(x, y, 1, 1);
      };
    [
      [horizon - 2, 16, 2.6, 0.66], [horizon - 10, 26, 3.6, 0.46], [horizon - 20, 38, 5, 0.26], [horizon - 32, 54, 6.4, 0.1],
    ].forEach(([foot, rx, ry, far], n) => {
      /* the sag matches at both edges, so the lid can drift round without a seam */
      const round = (x: number, k: number) => noise(Math.abs((((x + WIDE) % WIDE) / WIDE) * 2 - 1) * k + n * 9, n + 3),
        sag = (x: number) => foot + (round(x, 2.6) - 0.5) * ry * 3.4 + (round(x, 8) - 0.5) * ry * 1.4;
      for (let x = 0; x < WIDE; x++)
        for (let y = Math.max(0, Math.floor(sag(x) - ry * 5)); y < sag(x); y++) {
          const f = (sag(x) - y) / ry + (noise(x / rx / 1.1 + n * 5, y / ry / 1.5) - 0.5) * 2.2;
          px(x, y, f < 1 ? 1 : f < 2.1 ? 2 : f < 3.6 ? 3 : 2, far);
        }
      for (let x = -rx, i = 0; x < WIDE + rx; i++) {
        const w = rx * (0.45 + 0.9 * lattice(i, n + 31)),
          h = ry * (0.5 + 0.8 * lattice(i, n + 41)),
          cx = x + w * 0.6,
          cy = sag(cx) - h * 0.35;
        x += w * (1.05 + 0.5 * lattice(i, n + 51));
        for (let y = Math.floor(cy - h * 0.7); y <= cy + h; y++)
          for (let q = Math.floor(cx - w); q <= cx + w; q++) {
            const a = (q - cx) / w,
              b = (y - cy) / h,
              r = Math.hypot(a, b) + (noise(q / 5, y / 2.4) - 0.5) * 0.16,
              k = b + a * (lit.morning ? 0.22 : -0.22);
            if (r > 1 || (k < -0.35 && r > 0.72)) continue;
            px(q, y, k > 0.5 ? 0 : k > 0.02 ? 1 : 2, far);
          }
      }
    });
    return;
  }
  const tones = [lo, mix(lo, hi, 0.5), hi],
    put = (x: number, y: number, k: number) => {
      if (y < 0 || y > horizon + 4) return;
      g.fillStyle = rgb(mix(tones[k], skyColour(lit, skyRow(y, horizon)), 0.12 + 0.3 * clamp(y / horizon)));
      g.fillRect((x + WIDE) % WIDE, y, 1, 1);
    },
    evening = clamp(1 - Math.abs(lit.e) / 2) > 0.12;
  for (const [x, y, w, seed, strands] of bars)
    if (evening || lattice(seed, 4) > 0.6) bar(put, x, y, w * (evening ? 1 : 0.6), seed, strands * (evening ? 1 : 0.5));
  if (lit.isDay && lit.e > 0.66) for (const [x, y, w, h, seed] of heaps) cloud(put, x, y, w, h, seed, lit);
}

/* mist along the foot of the woods, early in the day or in the wet */
function drawMist(g: Ctx, lit: Light, F: number, band: number) {
  const dawn = lit.morning && lit.e > -0.7 && lit.e < 1.7 ? 0.8 * clamp(1 - Math.abs(lit.e - 0.45) / 1.2) : 0,
    k = { clear: dawn, cloud: 0.45, rain: 0.95, snow: 0.8 }[lit.weather];
  if (!k) return;
  const im = new ImageData(WIDE, TALL),
    drift = Math.floor(F * 0.2) / 4,
    c = mix(lit.cloud[1], lit.cloud[0], 0.8);
  for (let y = Math.max(0, band - 11); y < band + 9; y++)
    for (let x = 0; x < WIDE; x++) {
      const mid = band + 8 * (noise((x + drift) / 34, 4) - 0.5),
        v = clamp(1 - Math.abs(y - mid) / (4.5 + 4 * noise(x / 40, 9))) * clamp((noise((x + drift * 1.5) / 27, y / 4.4) - 0.36) * 4) * k,
        q = Math.floor(clamp(v) * 5 + BAYER[(y & 3) * 4 + (x & 3)] * 0.55) / 5;
      if (q > 0) im.data.set([c[0], c[1], c[2], q * 165], (y * WIDE + x) * 4);
    }
  const el = layer();
  brushOf(el).putImageData(im, 0, 0);
  g.drawImage(el, 0, 0);
}

function drawWeather(g: Ctx, F: number, lit: Light, afloat: (x: number, y: number) => boolean) {
  const fall = (x: number, y: number, w: number, h: number) => g.fillRect(Math.round((x + WIDE) % WIDE), Math.round(y), w, h);
  if (lit.weather === 'rain') {
    g.fillStyle = rgb(lit.cloud[0]);
    for (let i = 0; i < 92; i++) {
      const near = i % 3 === 0;
      g.globalAlpha = near ? 0.4 : 0.24;
      fall((lattice(i, 51) * WIDE * 4 + F * (near ? -1.4 : -0.9)) % WIDE, ((lattice(i, 52) * 96 + F * (near ? 9 : 6.4)) % 96) - 10, 1, near ? 5 : 3);
    }
    /* rings where drops land on the water */
    g.globalAlpha = 0.4;
    for (let i = 0; i < 14; i++) {
      const t = F * 0.25 + lattice(i, 61) * 9,
        k = t % 9,
        n = i + Math.floor(t / 9) * 7,
        x = Math.round(lattice(n, 62) * (WIDE - 4)),
        y = Math.round(42 + lattice(n, 63) * 34);
      if (k > 2 || !afloat(x, y) || !afloat(x + 3, y)) continue;
      if (k < 1) fall(x + 1, y, 1, 1);
      else fall(x, y, 3, 1);
    }
  }
  if (lit.snow) {
    g.fillStyle = rgb(mix(lit.cloud[0], [255, 255, 255], 0.55));
    for (let i = 0; i < 96; i++) {
      const near = i % 5 === 0,
        size = near ? 2 : 1;
      g.globalAlpha = near ? 0.9 : 0.6;
      fall(
        (lattice(i, 51) * WIDE + Math.sin(i + F * 0.04) * 4 - F * 0.1) % WIDE,
        ((lattice(i, 52) * 92 + F * (near ? 0.7 : 0.4 + (i % 4) * 0.06)) % 92) - 6,
        size,
        size,
      );
    }
  }
  g.globalAlpha = 1;
}

/* the layers that keep for a minute. Mountains are split off so that mist can lie between them and the wood */
function compile<Land extends Ground>(view: View<Land>, map: Land, env: SceneEnv, key: string): Still {
  const lit = light(env),
    orb = heavens(lit, view),
    [sky, clouds, far, near] = [layer(), layer(), layer(), layer()],
    land = compose(lit, map, new ImageData(WIDE, TALL)),
    back = new ImageData(new Uint8ClampedArray(land.data), WIDE, TALL);
  for (let i = 0; i < map.Z.length; i++) (map.Z[i] === 1 ? land : back).data[i * 4 + 3] = 0;
  brushOf(sky).putImageData(drawSky(lit, orb, view.horizon), 0, 0);
  drawClouds(brushOf(clouds), lit, view);
  brushOf(far).putImageData(back, 0, 0);
  brushOf(near).putImageData(land, 0, 0);
  return { key, lit, orb, sky, clouds, far, near, mirror: null, mirroredAt: 0 };
}

/* Two CSS pixels to one of ours. When the screen can't do that evenly, the picture is enlarged by whole pixels
   and then eased to fit, so that no column comes out fatter than its neighbours. */
function show(canvas: OffscreenCanvas, stage: OffscreenCanvas, big: OffscreenCanvas, focus: number, env: SceneEnv) {
  const w = Math.round(env.width * env.dpr),
    h = Math.round(env.height * env.dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  if (!w || !h) return;
  const z = Math.max(h / TALL, w / WIDE),
    cols = w / z,
    from = Math.round(clamp(focus - cols / 2, 0, WIDE - cols)),
    g = brushOf(canvas);
  g.imageSmoothingEnabled = false;
  if (Number.isInteger(z)) {
    g.drawImage(stage, -from * z, 0, WIDE * z, TALL * z);
    return;
  }
  const k = Math.ceil(z);
  if (big.width !== WIDE * k) {
    big.width = WIDE * k;
    big.height = TALL * k;
  }
  const enlarged = brushOf(big);
  enlarged.imageSmoothingEnabled = false;
  enlarged.drawImage(stage, 0, 0, WIDE * k, TALL * k);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(big, -from * z, 0, WIDE * z, TALL * z);
}

/** A strip as something that can be drawn: the land is laid out once, on the first picture. */
export function strip<Land extends Ground>(view: View<Land>): Scene {
  let map: Land | null = null,
    still: Still | null = null,
    stage: OffscreenCanvas | null = null,
    big: OffscreenCanvas | null = null;
  return {
    draw(canvas, F, env) {
      const land = (map ??= view.build()),
        key = [Math.floor(env.time * 60), env.weather, env.rise, env.set].join();
      if (still?.key !== key) still = compile(view, land, env, key);
      stage ??= layer();
      // Enlarged on the graphics card, where it is shown.
      big ??= new OffscreenCanvas(WIDE, TALL);
      const g = brushOf(stage, true),
        { lit } = still,
        drift = env.still ? 0 : Math.floor(F * (lit.wet ? 0.03 : 0.02)) % WIDE;
      g.drawImage(still.sky, 0, 0);
      g.drawImage(still.clouds, drift, 0);
      g.drawImage(still.clouds, drift - WIDE, 0);
      g.drawImage(still.far, 0, 0);
      drawMist(g, lit, F, view.mist);
      g.drawImage(still.near, 0, 0);
      if (view.water) {
        if (!still.mirror || Math.abs(F - still.mirroredAt) > 40) {
          still.mirror = g.getImageData(0, 0, WIDE, TALL).data;
          still.mirroredAt = F;
        }
        view.water(g, F, still, land);
      }
      /* the brushes speak Home's rows */
      g.setTransform(1, 0, 0, 1, 0, -view.top);
      view.life(g, F, lit, land);
      g.setTransform(1, 0, 0, 1, 0, 0);
      drawWeather(g, F, lit, (x, y) => land.M[y * WIDE + x] === 1);
      show(canvas, stage, big, view.focus, env);
      return false;
    },
  };
}
