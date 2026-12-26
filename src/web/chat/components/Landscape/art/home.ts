import { RIDE, sharedNow, type HomeState, type Scene, type SceneEnv } from '../scene';
import { compose } from './compose';
import { ABOVE, H, N, TALL, W, canvasOf, clamp } from './engine';
import { FAR, HOUSES, TENTS } from './land';
import { hit, life, spot } from './life';
import { light } from './light';
import { drawClouds, drawSky } from './sky';
import { survey } from './survey';
import type { Counts, Ctx, Light, Place, Survey, Warmth } from './types';
import { drawWater } from './water';
import { lowCloud } from './weather';

/* Layers, back to front: sky, drifting cloud, mountains, cloud among them, the land, mist, the lake, then what lives there.
   The still layers are made once for each minute of the day; only the last few are drawn again as time passes. */
interface Picture {
  key: string;
  /** Which of the counts change the land itself. */
  shape: string;
  lit: Light;
  sky: OffscreenCanvas;
  clouds: OffscreenCanvas;
  far: OffscreenCanvas;
  near: OffscreenCanvas;
  high: OffscreenCanvas | null;
  low: OffscreenCanvas | null;
  mistAt: number;
  water: OffscreenCanvas;
  wetAt: number;
  mirrored: Uint8ClampedArray | null;
  mirroredAt: number;
  /** This picture without its life, kept to fade from when the counts change. */
  shown: OffscreenCanvas | null;
  before: OffscreenCanvas | null;
  since: number;
}

/** A town and a camp each take a moment to lay out, so the last few are kept. */
const KEPT = 5;
const FADE_MS = 900;
const WARM_MS = 420;
const COOL_MS = 300;

const pen = (canvas: OffscreenCanvas): Ctx => canvas.getContext('2d')!;

function paint(env: SceneEnv, map: Survey, key: string, shape: string): Picture {
  const lit = light(env);
  const im = new ImageData(W, TALL);
  drawSky(im, lit);
  const sky = canvasOf(W, TALL);
  const clouds = canvasOf(W, TALL);
  const far = canvasOf(W, H);
  const near = canvasOf(W, H);
  pen(sky).putImageData(im, 0, 0);
  drawClouds(pen(clouds), lit);
  /* mountains and land are lit together, then parted so that cloud can pass between them */
  const land = compose(lit, map, new ImageData(W, H));
  const peaks = new ImageData(new Uint8ClampedArray(land.data), W, H);
  for (let i = 0; i < N; i++) (map.Z[i] === 1 ? land : peaks).data[i * 4 + 3] = 0;
  pen(far).putImageData(peaks, 0, 0);
  pen(near).putImageData(land, 0, 0);
  return {
    key, shape, lit, sky, clouds, far, near,
    high: null, low: null, mistAt: -1,
    water: canvasOf(W, H), wetAt: -1, mirrored: null, mirroredAt: 0,
    shown: null, before: null, since: performance.now(),
  };
}

function stack(g: Ctx, s: Picture, F: number, still: boolean): void {
  const { lit } = s,
    tick = Math.floor(F);
  const drift = still || lit.wet ? 0 : Math.floor(F * 0.012) % W;
  const early = lit.morning && !lit.wet && lit.e > -0.7 && lit.e < 1.7;
  g.drawImage(s.sky, 0, -ABOVE);
  g.drawImage(s.clouds, drift, -ABOVE);
  if (drift) g.drawImage(s.clouds, drift - W, -ABOVE);
  g.drawImage(s.far, 0, 0);
  /* mist creeps on once a second */
  if ((lit.wet || early) && (s.mistAt < 0 || tick - s.mistAt > 9 || tick < s.mistAt)) {
    s.mistAt = tick;
    s.high = lit.wet ? lowCloud(g, lit, tick, 0) : null;
    s.low = lowCloud(g, lit, tick, 1);
  }
  if (s.high) g.drawImage(s.high, 0, -ABOVE);
  g.drawImage(s.near, 0, 0);
  if (s.low) g.drawImage(s.low, 0, -ABOVE);
}

function countsOf({ totals }: HomeState): Counts {
  return { projects: totals.projects ?? 0, sessions: totals.sessions ?? 0, jobs: totals.jobs ?? 0, inbox: totals.inbox ?? 0 };
}

/** The whole landscape: 600 by 450 with 56 rows of sky above it, where totals set how much of each place there is. */
function landscape(): Scene {
  const maps = new Map<string, Survey>();
  const stage = canvasOf(W, TALL);
  const g = stage.getContext('2d', { willReadFrequently: true })!;
  const warmth: Warmth = { projects: 0, sessions: 0, jobs: 0, inbox: 0, today: 0 };
  let warmedAt = 0;
  let picture: Picture | null = null;

  function mapFor(shape: string, counts: Counts): Survey {
    const known = maps.get(shape);
    if (known) return known;
    if (maps.size >= KEPT) maps.delete(maps.keys().next().value!);
    const map = survey(counts);
    maps.set(shape, map);
    return map;
  }

  /** Pointing at a place warms it over a moment, and it cools a little faster. */
  function warm(lit: Place[], still: boolean): boolean {
    const now = performance.now();
    const passed = Math.min(120, now - warmedAt);
    warmedAt = now;
    let moving = false;
    for (const place of Object.keys(warmth) as Place[]) {
      const want = lit.includes(place) ? 1 : 0;
      warmth[place] = still ? want : clamp(warmth[place] + (want ? passed / WARM_MS : -passed / COOL_MS));
      if (warmth[place] !== want) moving = true;
    }
    return moving;
  }

  /* A page is seldom a whole number of pixels wide, and stretching pixel art to fit makes some columns fatter than others.
     So it is enlarged by whole pixels to just past the size of the screen, and the browser eases it down to the exact size,
     which costs nothing here. Doing both here took four times as long as everything else together. */
  function show(canvas: OffscreenCanvas, { width, dpr }: SceneEnv): void {
    const k = Math.max(1, Math.ceil(Math.round(width * dpr) / W));
    const out = canvas.getContext('2d', { alpha: false })!;
    if (canvas.width !== W * k) {
      canvas.width = W * k;
      canvas.height = TALL * k;
    }
    out.imageSmoothingEnabled = false;
    out.drawImage(stage, 0, 0, W * k, TALL * k);
  }

  return {
    draw(canvas, F, env) {
      if (!env.home) return false;
      const { totals, departed, lit: pointed } = env.home;
      const counts = countsOf(env.home);
      const shape = [
        Math.min(counts.projects, HOUSES.length + FAR.houses.length),
        Math.min(counts.sessions, TENTS.length + FAR.tents.length),
        Math.min(counts.jobs, 7),
      ].join();
      const map = mapFor(shape, counts);
      const key = [shape, Math.floor(env.time * 60), env.weather, env.rise, env.set].join();
      if (picture?.key !== key) {
        const before = picture && picture.shape !== shape && !env.still ? picture.shown : null;
        picture = paint(env, map, key, shape);
        picture.before = before;
      }
      const s = picture;
      const { lit } = s,
        tick = Math.floor(F);
      g.setTransform(1, 0, 0, 1, 0, ABOVE);
      hit.set(map.O);
      stack(g, s, F, env.still);
      /* the lake moves a few times a second, no more */
      if (s.wetAt < 0 || tick - s.wetAt >= 4 || tick < s.wetAt) {
        if (!s.mirrored || (lit.wet && tick - s.mirroredAt > 40)) {
          s.mirrored = g.getImageData(0, ABOVE, W, H).data;
          s.mirroredAt = tick;
        }
        const im = new ImageData(W, H);
        drawWater(im.data, s.mirrored, lit, map, env.still ? 40 : tick);
        pen(s.water).putImageData(im, 0, 0);
        s.wetAt = tick;
      }
      g.drawImage(s.water, 0, 0);
      if (s.before) {
        const faded = (performance.now() - s.since) / FADE_MS;
        if (faded >= 1) s.before = null;
        else {
          g.globalAlpha = 1 - faded;
          g.drawImage(s.before, 0, -ABOVE);
          g.globalAlpha = 1;
        }
      }
      if (!s.before && !s.shown) {
        s.shown = canvasOf(W, TALL);
        pen(s.shown).drawImage(stage, 0, 0);
      }
      const ride = departed === null ? -1 : Math.max(0, (sharedNow() - departed) / 1000);
      const warming = warm(pointed, env.still);
      life(g, F, lit, map, counts, (kind) => totals[kind] !== null, ride, warmth);
      show(canvas, env);
      return warming || s.before !== null || (ride >= 0 && ride < RIDE);
    },
    at: (x, y, { width }, held) => spot((x / width) * W, (y / width) * W - ABOVE, held),
  };
}

export const home = landscape();
