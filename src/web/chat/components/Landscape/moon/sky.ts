import { W, clamp, lattice, mix, noise, ramp, random } from '../art/engine';
import type { RGB } from '../art/types';
import { Dice, blend, falloff, type Brush } from './brush';
import { DUSK, GIANT, POLE, orbits, three, type Light } from './day';
import { giant, sphere } from './giant';
import { SHORE } from './surface';

/** The sky runs one row past the shore, behind everything that stands on it. */
const ROWS = SHORE + 1;

/* ---- the stars, on a dome that turns round the pole ----
   They are kept where they stood at dusk, measured from the pole. */
const REACH = 410;
const placed = orbits({ time: DUSK, rise: 7, set: 19 }).turn;

interface Star {
  x: number;
  y: number;
  c: RGB;
  a: number;
  big: boolean;
}

function starfield(): Star[] {
  const stars: Star[] = [];
  const rand = random(91);
  const colours: [RGB, number][] = [
    [[133, 163, 239], 0.33], [[228, 206, 255], 0.44], [[120, 189, 239], 0.43], [[255, 227, 184], 0.35], [[255, 245, 218], 0.9], [[255, 206, 203], 0.63],
  ];
  for (let i = 0; i < 4700; i++) {
    const r = Math.sqrt(rand()) * REACH,
      turn = rand() * 2 * Math.PI;
    const x = Math.cos(turn) * r,
      y = Math.sin(turn) * r;
    if (Math.abs((x + POLE.x) * 0.3 + y + POLE.y - 165) > 34 && rand() > 0.41) continue;
    const [c, a] = colours[Math.floor(rand() * colours.length)];
    stars.push({ x, y, c, a, big: false });
  }
  const named = [
    [80, 39], [28, 81], [120, 115], [400, 36], [509, 58], [571, 101], [347, 63], [167, 60], [461, 87], [50, 129],
  ];
  for (let i = 0; i < 24; i++) named.push([POLE.x + (rand() - 0.5) * 660, POLE.y + 40 + rand() * 320]);
  for (const [x, y] of named) stars.push({ x: x - POLE.x, y: y - POLE.y, c: [255, 249, 219], a: 1, big: true });
  return stars;
}

/** Sixteen steps of dust in each of two bands: the violet one over the dusk, and a fainter one that rises towards dawn. */
function dustlanes(): Uint8Array {
  const map = new Uint8Array(4 * REACH * REACH);
  for (let j = 0; j < 2 * REACH; j++)
    for (let i = 0; i < 2 * REACH; i++) {
      const x = i - REACH + POLE.x,
        y = j - REACH + POLE.y;
      const v = y + x * 0.3;
      const wave = 18 * noise(x / 75, 18);
      const near = 1 - ramp(0, 64, Math.abs(v - 166 + wave)),
        other = 1 - ramp(0, 58, Math.abs(y - x * 0.24 - 292 + wave));
      if (!near && !other) continue;
      const dust = noise(x / 31, v / 18) * 0.53 + noise(x / 14, v / 8) * 0.28 + 0.19 * noise(x / 3, y / 3);
      const thick = clamp((dust - 0.31) * 1.6);
      map[j * 2 * REACH + i] = Math.floor(thick * near * 15) + 16 * Math.floor(thick * other * 15);
    }
  return map;
}

/* ---- clouds ----
   0 is clear. The rest are the shaded body, the lit side, the bright edge, and thinner streaks of each. */
const ALPHA = [0, 0.71, 1, 1, 0.67, 0.67];
const TONE = [0, 0, 1, 2, 2, 0];
interface Cloud {
  x: number;
  y: number;
  left: number;
  top: number;
  w: number;
  h: number;
  pixels: Uint8Array;
  /** Low cloud catches more colour than high. */
  low: boolean;
  /** Only there when the weather is. */
  deck: boolean;
}

function cloud(b: Dice, x: number, y: number, w: number, h: number, low: boolean, deck = false): Cloud {
  const left = 18,
    top = 2 * h + 12;
  const it: Cloud = { x, y, left, top, w: left + w + Math.ceil(w / 3) + 4, h: top + 10, pixels: new Uint8Array(0), low, deck };
  it.pixels = new Uint8Array(it.w * it.h);
  const put = (kind: number, u: number, v: number, wide: number, tall: number): void => {
    for (let j = Math.max(0, Math.round(v) + top); j < Math.min(it.h, Math.round(v) + top + Math.round(tall)); j++)
      for (let i = Math.max(0, Math.round(u) + left); i < Math.min(it.w, Math.round(u) + left + Math.round(wide)); i++) it.pixels[j * it.w + i] = kind;
  };
  for (let i = 0; i < w; i++) {
    const dx = i / w;
    const body = Math.sin(Math.PI * dx) ** 0.74;
    const n = noise(i / 30, x) + 0.66 * noise(i / 12, x) + 0.35 * noise(i / 4, x);
    const roof = Math.round(-body * n * h - dx * 5);
    const base = Math.round(body * noise(i / 18, y) * 4 - dx * 4);
    const band = Math.max(1, Math.round((base - roof) * 0.19));
    put(1, i, roof, 1, base - roof);
    put(2, i, roof + 1, 1, band);
    put(3, i, roof, 1, Math.max(1, Math.round(band * n * 0.62)));
  }
  for (let i = 0; i < 11; i++) put([2, 4, 5][b.int(0, 2)], b.int(-16, w - 7), b.int(-6, 5), b.int(5, w / 3), 1);
  return it;
}

function cloudbank(): Cloud[] {
  const b = new Dice();
  // The shapes they were given at dusk.
  b.rand = random(3806611076);
  const high = [
    [-44, 109, 118, 7], [496, 109, 130, 11], [360, 142, 86, 4], [106, 156, 92, 5], [38, 134, 83, 3], [279, 158, 60, 2],
  ].map(([x, y, w, h]) => cloud(b, x, y, w, h, false));
  const low = [
    [-18, 169, 178, 18], [459, 166, 159, 21], [143, 181, 141, 7], [319, 179, 101, 5], [375, 189, 97, 2],
  ].map(([x, y, w, h]) => cloud(b, x, y, w, h, true));
  const deck = [
    [-60, 34, 320, 21], [210, 22, 300, 18], [430, 44, 290, 24], [60, 66, 230, 16], [330, 78, 250, 15], [-90, 92, 210, 17], [560, 96, 220, 16], [190, 118, 170, 9],
  ].map(([x, y, w, h]) => cloud(b, x, y, w, h, false, true));
  return [...deck, ...high, ...low];
}

/** Everything above the horizon at one moment, before the land is put in front of it. */
export class Heavens {
  readonly pixels = new Uint8ClampedArray(W * ROWS * 4);
  /** Where a world or a cloud hides the stars. */
  readonly covered = new Uint8Array(W * ROWS);
  /** Stars bright enough to be seen to twinkle. */
  twinkling: [number, number][] = [];
  private readonly stars = starfield();
  private readonly dust = dustlanes();
  private readonly clouds = cloudbank();
  private readonly shine = Float32Array.from({ length: W * ROWS }, (_, i) => falloff(Math.hypot((i % W) - GIANT.x - 14, Math.floor(i / W) - GIANT.y) / 107));

  paint(l: Light): void {
    this.covered.fill(0);
    this.backdrop(l);
    this.starlight(l);
    this.sunshine(l);
    const { wanderer, shepherd, pebble } = l.moons;
    const veil = l.amount[1];
    const grey: [RGB, RGB, RGB] = [mix(three(l.giant, 2), [73, 53, 113], 0.5), mix(three(l.giant, 0), [214, 150, 136], 0.4), three(l.giant, 1)];
    const { pixels, covered } = this;
    const world = (): void =>
      giant(pixels, W, ROWS, GIANT.x, GIANT.y, GIANT.r, { light: l.light, spin: l.spin, eclipse: l.eclipse, giant: l.giant, mist: l.mist, veil, cover: l.cover, shepherd }, covered);
    // A small bright moon shows through more air than the giant does.
    const thin = Math.max(l.cover, veil * 0.4);
    if (!shepherd.near) sphere(pixels, W, ROWS, shepherd, grey, thin, covered);
    if (!pebble.near) sphere(pixels, W, ROWS, pebble, grey, thin, covered);
    world();
    if (pebble.near) sphere(pixels, W, ROWS, pebble, grey, thin, covered);
    if (shepherd.near) sphere(pixels, W, ROWS, shepherd, grey, thin, covered);
    sphere(pixels, W, ROWS, wanderer, grey, thin, covered);
    for (const it of this.clouds) if (!it.deck || l.weather !== 'clear') this.drift(it, l);
  }

  private backdrop({ sky }: Light): void {
    const d = this.pixels;
    for (let y = 0; y < ROWS; y++) {
      const t = clamp((y + 0.5) / 208) * 6,
        i = Math.min(5, Math.floor(t));
      const c = mix(three(sky, i), three(sky, i + 1), t - i);
      for (let p = y * W * 4; p < (y + 1) * W * 4; p += 4) {
        d[p] = c[0];
        d[p + 1] = c[1];
        d[p + 2] = c[2];
        d[p + 3] = 255;
      }
    }
  }

  private starlight(l: Light): void {
    this.twinkling = [];
    const shown = l.amount[0];
    if (shown < 0.02) return;
    const d = this.pixels;
    const cos = Math.cos(l.turn - placed),
      sin = Math.sin(l.turn - placed);
    for (let y = 0; y < 184; y++) {
      const level = shown * ramp(184, 158, y) * 1.07;
      for (let x = 0; x < W; x++) {
        const dx = x - POLE.x,
          dy = y - POLE.y;
        const u = Math.round(dx * cos + dy * sin) + REACH,
          v = Math.round(dy * cos - dx * sin) + REACH;
        if (u < 0 || v < 0 || u >= 2 * REACH || v >= 2 * REACH) continue;
        const both = this.dust[v * 2 * REACH + u];
        if (!both) continue;
        const near = ((both & 15) / 16) * level,
          other = ((both >> 4) / 16) * level;
        const p = 4 * (y * W + x);
        d[p] += 44 * near + 12 * other;
        d[p + 1] += 50 * near + 58 * other;
        d[p + 2] += 98 * near + 84 * other;
      }
    }
    const light = (x: number, y: number, c: RGB, a: number, add = false): void => {
      if (x < 0 || y < 0 || x >= W || y >= ROWS) return;
      const p = 4 * (y * W + x);
      for (let k = 0; k < 3; k++) d[p + k] = add ? d[p + k] + c[k] * a : d[p + k] + (c[k] - d[p + k]) * a;
    };
    const moons = Object.values(l.moons);
    this.stars.forEach(({ x: dx, y: dy, c, a, big }, n) => {
      const x = Math.round(POLE.x + dx * cos - dy * sin),
        y = Math.round(POLE.y + dx * sin + dy * cos);
      // The dark side of a moon still hides what is behind it.
      if (moons.some((m) => Math.hypot(x - m.x, y - m.y) < m.r + 1)) return;
      const k = shown * ramp(188, 130, y);
      if (k < 0.02 || y < -8 || x < -8 || x > W + 8) return;
      if (big) {
        for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) light(x + i, y + j, [111, 156, 255], falloff(Math.hypot(i, j) / 8) * 0.55 * k, true);
        for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) light(x + i, y + j, [179, 230, 255], 0.68 * k);
      } else if (n % 8 === 0 && k > 0.4 && x >= 0 && x < W && y >= 0) this.twinkling.push([x, y]);
      light(x, y, c, a * k);
    });
  }

  /** The glow the sun spreads through the air, its disc, and the ring of light it leaves round the giant. */
  private sunshine({ sun: { x: sx, y: sy, r }, amount: [stars, , reach, power], glare, eclipse, hidden, weather }: Light): void {
    const d = this.pixels;
    const add = (p: number, [red, green, blue]: RGB, k: number): void => {
      d[p] += red * k;
      d[p + 1] += green * k;
      d[p + 2] += blue * k;
    };
    const towards = (p: number, [red, green, blue]: RGB, k: number): void => {
      d[p] += (red - d[p]) * k;
      d[p + 1] += (green - d[p + 1]) * k;
      d[p + 2] += (blue - d[p + 2]) * k;
    };
    const disc = three(glare, 0),
      warm = three(glare, 1);
    // The giant shines on the air round it at night.
    const moonlight = 0.44 * stars * (1 - eclipse);
    if (moonlight > 0.01) for (let i = 0; i < this.shine.length; i++) if (this.shine[i]) add(4 * i, [114, 152, 255], this.shine[i] * moonlight);
    // No glow has an edge, however strong it is. Right beside the disc the air is nearly as bright as it.
    const strong = power * (1 - 0.35 * hidden) * 1.12,
      close = power * (1 - hidden) * 0.42;
    for (let y = Math.max(0, Math.floor(sy - reach * 0.77)); y < Math.min(ROWS, sy + reach * 0.77); y++)
      for (let x = Math.max(0, Math.floor(sx - reach)); x < Math.min(W, sx + reach); x++) {
        const dy = (y - sy) / 0.77;
        const far = Math.sqrt((x - sx) * (x - sx) + dy * dy) / reach;
        if (far >= 1) continue;
        const p = 4 * (y * W + x);
        const k = falloff(far) * ramp(1, 0.45, far) * strong;
        d[p] += warm[0] * k * (1 - d[p] / 640);
        d[p + 1] += warm[1] * k * (1 - d[p + 1] / 640);
        d[p + 2] += warm[2] * k * (1 - d[p + 2] / 640);
        const beside = (far * reach) / (r * 3.6);
        if (beside < 1) towards(p, disc, falloff(beside) * close);
      }
    // It gathers the sun into a ring when it is in the way.
    if (eclipse)
      for (let y = 0; y < ROWS; y++)
        for (let x = GIANT.x - GIANT.r - 60; x < GIANT.x + GIANT.r + 60; x++) {
          const u = x - GIANT.x,
            v = y - GIANT.y;
          const g = Math.sqrt(u * u + v * v),
            past = g - GIANT.r;
          if (past < -2 || past > 60) continue;
          const side = 0.45 + 0.55 * clamp((u * (sx - GIANT.x) + v * (sy - GIANT.y)) / (g * 50));
          add(4 * (y * W + x), [255, 186, 116], eclipse * side * (0.85 * Math.exp(-past / 5) + 0.32 * Math.exp(-past / 24)));
        }
    if (weather !== 'clear' && weather !== 'cloud') return;
    const cx = Math.round(sx),
      cy = Math.round(sy),
      wide = Math.ceil(r);
    for (let y = Math.max(0, cy - wide); y <= Math.min(ROWS - 1, cy + wide); y++)
      for (let x = cx - wide; x <= cx + wide; x++) {
        const near = Math.hypot(x - cx, y - cy);
        if (near <= r + 0.4) towards(4 * (y * W + x), disc, (weather === 'cloud' ? 0.55 : 1) * (near > r - 0.8 ? 0.72 : 1));
      }
  }

  private drift(it: Cloud, l: Light): void {
    const d = this.pixels;
    // Once round for the low cloud each day and twice for the high, so that every midnight meets the next.
    const span = it.low ? 1000 : it.deck ? 1080 : 800;
    const gone = ((l.hour - DUSK) / 24) * span * (it.low ? 1 : 2);
    const x = ((((it.x - gone + 200) % span) + span) % span) - 200;
    // High cloud is further into the evening than low.
    const deeper = it.low || it.deck ? 0 : 0.42 * clamp(1 - Math.abs(l.height) * 2.2);
    const tones = [0, 1, 2].map((i) => mix(three(l.cloud, i), [90, 46, 134], deeper));
    // Lit only by the giant, a cloud is a soft shape with hardly an edge.
    const night = ramp(-0.05, -0.4, l.height);
    const thin = it.deck ? [0.94, 0.8, 0.42] : [1 - 0.3 * night, 1 - 0.45 * night, 1 - 0.68 * night];
    for (let j = 0; j < it.h; j++) {
      const v = it.y - it.top + j;
      if (v < 0 || v >= ROWS) continue;
      for (let i = 0; i < it.w; i++) {
        const kind = it.pixels[j * it.w + i];
        const u = Math.round(x) - it.left + i;
        if (!kind || u < 0 || u >= W) continue;
        const p = 4 * (v * W + u);
        // Nor does it blot out a bright face behind it.
        const a = ALPHA[kind] * thin[TONE[kind]] * (this.covered[v * W + u] && TONE[kind] < 2 ? 1 - 0.7 * night : 1);
        const c = tones[TONE[kind]];
        d[p] += (c[0] - d[p]) * a;
        d[p + 1] += (c[1] - d[p + 1]) * a;
        d[p + 2] += (c[2] - d[p + 2]) * a;
        this.covered[v * W + u] = 1;
      }
    }
  }
}

export function twinkle(b: Brush, sky: Heavens, frame: number, shown: (x: number, y: number) => boolean): void {
  sky.twinkling.forEach(([x, y], i) => {
    if (sky.covered[y * W + x] || !shown(x, y)) return;
    const a = (Math.sin(frame / 13 + i * 73) + 1) * 0.5;
    if (lattice(i, 4) < 0.5) b.rect(blend('#8576bc', '#ffedd5', a), x, y);
  });
}
