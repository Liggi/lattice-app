import { W, TALL, canvasOf, clamp, lattice, random } from '../art/engine';
import type { Place, Totals } from '../art/types';
import { RIDE, sharedNow, type Scene, type SceneEnv } from '../scene';
import { light, type Light } from './day';
import { Daylight } from './relight';
import { Heavens, twinkle } from './sky';
import { Lake } from './lake';
import { Stage } from './stage';
import { SKY, Surface } from './surface';
import { horizon, meet, shelf } from './terrain';
import { spaceport, observatory, receiver, gardenCamp, powerStation } from './town';
import { dock, stairs, viaduct, train } from './crossings';
import { overlook, rabbit, reeds, watchers } from './overlook';
import { distantTraffic, residents } from './residents';

const keys: Place[] = ['today', 'projects', 'sessions', 'inbox', 'jobs'];
const centres: Record<Place, [number, number]> = {
  today: [359, 146],
  projects: [119, 268],
  sessions: [287, 318],
  inbox: [527, 229],
  jobs: [500, 340],
};

/** Draw the town once, in five independent groups. The pixels each group still
 * shows are both its pointer target and its light. */
function landscape(totals: Totals) {
  const b = new Surface(W, TALL);
  const draw = (place: Place, paint: (a: Surface) => void): void => {
    const n = keys.indexOf(place);
    b.as(n + 1, random(513 + n * 90), paint);
  };
  horizon(b);
  draw('today', observatory);
  shelf(b, {
    top: 244,
    outline: [[465, 282], [487, 270], [532, 273], [562, 276], [605, 268]],
    foot: 312,
    side: { at: [491, 244], far: [478, 262], near: [452, 312] },
  });
  draw('inbox', (a) => receiver(a, totals.inbox ?? 0));
  shelf(b, {
    top: 263,
    outline: [[-2, 327], [51, 325], [85, 329], [123, 324], [152, 323], [183, 326], [216, 324], [238, 337], [254, 349]],
    foot: 390,
    side: { at: [236, 263], far: [248, 289], near: [268, 388] },
  });
  dock(b);
  draw('projects', (a) => spaceport(a, totals.projects ?? 0));
  shelf(b, {
    top: 295,
    outline: [[200, 360], [231, 353], [262, 348], [295, 351], [313, 355], [334, 347], [351, 339], [361, 332]],
    foot: 391,
    near: true,
    side: { at: [343, 295], far: [353, 313], near: [377, 388] },
  });
  draw('sessions', (a) => gardenCamp(a, totals.sessions ?? 0));
  shelf(b, {
    top: 309,
    outline: [[432, 361], [449, 371], [485, 373], [534, 363], [567, 366], [608, 356]],
    foot: 392,
    near: true,
    side: { at: [459, 309], far: [448, 324], near: [419, 390] },
  });
  stairs(b);
  draw('jobs', (a) => powerStation(a, totals.jobs ?? 0));
  meet(b);
  viaduct(b);
  overlook(b);
  b.outline();
  /** Every pixel of each place's artwork, for the light that answers the pointer. */
  const warmed = new Map<Place, number[]>(keys.map((place) => [place, []]));
  b.owner.forEach((n, i) => {
    if (n) warmed.get(keys[n - 1])!.push(i);
  });
  return { land: b, mask: b.owner, warmed, lake: new Lake(b) };
}
type Town = ReturnType<typeof landscape>;

function present(c: OffscreenCanvas, sheet: OffscreenCanvas, env: SceneEnv): void {
  const scale = Math.max(1, Math.ceil((env.width * env.dpr) / sheet.width));
  if (c.width !== scale * sheet.width || c.height !== scale * sheet.height) {
    c.width = scale * sheet.width;
    c.height = scale * sheet.height;
  }
  const g = c.getContext('2d', { alpha: false })!;
  g.imageSmoothingEnabled = false;
  g.drawImage(sheet, 0, 0, c.width, c.height);
}

/** Relax the edge of the hit area a little on small screens. Only pixels
 * belonging to the thing under the pointer light up. */
function pick(mask: Uint8Array, x: number, y: number, held: Place | null): Place | null {
  let best: Place | null = null,
    distance = 58;
  for (let j = -7; j <= 7; j++)
    for (let i = -7; i <= 7; i++) {
      if (x + i < 0 || x + i >= W) continue;
      const p = keys[mask[(y + j) * W + x + i] - 1];
      if (!p) continue;
      const d = (i * i + j * j) * (p === held ? 0.85 : 1);
      if (d < distance) {
        best = p;
        distance = d;
      }
    }
  return best;
}

function precipitation(b: Stage, weather: SceneEnv['weather'], f: number): void {
  const { width, height } = b;
  const snow = weather === 'snow';
  if (!snow && weather !== 'rain') return;
  for (let j = 0; j < (width * height) / 395; j++) {
    const x = (lattice(j, 72) * width + f * (snow ? 0.65 : 3)) % width;
    const y = (lattice(j, 32) * height + f * (1 + (j % 3)) * (snow ? 1 : 6)) % height;
    if (snow) b.rect('#effaffbf', x + Math.sin(j + f / 13) * 3, y, 1 + (j % 2), 1 + (j % 2));
    else b.line('#aed5ff5a', x, y, x + 1, y + 4);
  }
}

/** A bank of mist over a place nobody has word from yet. */
function unknown(b: Stage, x: number, y: number, f: number): void {
  for (let i = 0; i < 9; i++) {
    const t = i / 8 - 0.5;
    b.alpha = 0.3;
    const drift = Math.sin(f / 31 + i * 1.9) * 4;
    b.oval('#a58ac1', x + t * 82 + drift, y + 6 - (1 - 4 * t * t) * 18 * lattice(i, 90), 30 - Math.abs(t) * 20, 26 - Math.abs(t) * 22);
  }
  b.alpha = 1;
}

/** Now and then, on a dark clear night. */
function meteor(b: Stage, sky: Heavens, open: (x: number, y: number) => boolean, dark: number, f: number): void {
  const every = 97,
    n = Math.floor(f / every),
    t = f % every;
  if (dark < 0.7 || t > 9 || f < every) return;
  const x = 60 + lattice(n, 5) * 480 + t * 7,
    y = 14 + lattice(n, 6) * 70 + t * 3;
  for (let j = 0; j < 26; j++) {
    const u = Math.round(x - j),
      v = Math.round(y - j * 0.43);
    if (u < 0 || v < 0 || u >= W || !open(u, v) || sky.covered[v * W + u]) continue;
    b.alpha = dark * (1 - j / 26) * Math.min(1, (10 - t) / 5) * 0.9;
    b.rect(j < 3 ? '#fffdf0' : '#a9ccff', u, v);
  }
  b.alpha = 1;
}

/** Hours of sky a second when it has a long way to go, and how closely it keeps up with a hand on the time control. */
const FASTEST = 20,
  CATCH_UP = 0.11;
/** Pointing at a place warms it over a moment. */
const WARM_MS = 175,
  COOL_MS = 210;
/** On show it is drawn many times a second. After this long, nobody was watching and it opens on the hour asked for. */
const AWAY_MS = 1000;
/** The water takes a step this many times a second. Its ripples are a pixel or two high, and any faster they only fizz. */
const RIPPLES = 12;
/** The next hour to show on the way to the one asked for, by the shorter way round midnight. */
function towards(from: number, to: number, seconds: number): number {
  const away = ((((to - from + 12) % 24) + 24) % 24) - 12;
  if (Math.abs(away) < 0.004) return to;
  const step = away * (1 - Math.exp(-seconds / CATCH_UP));
  return (((from + clamp(step, -FASTEST * seconds, FASTEST * seconds)) % 24) + 24) % 24;
}

/** The Moon that Home can show instead. Making one lays out its stars, so nobody does until it is wanted. */
export function settlement(): Scene {
  let key = '',
    painted = '';
  let art: Town | undefined;
  let day: Daylight | undefined;
  let b: Stage | undefined;
  let l: Light;
  let shown: number | null = null,
    drawnAt = 0,
    rippled = NaN,
    /** The lake is still lit for an earlier hour. */
    behind = false;
  const sky = new Heavens();
  const image = new ImageData(W, TALL);
  const sheet = canvasOf(W, TALL);
  const strength = new Map<Place, number>();
  /** Moves the hour towards the one asked for, and lights the land again if anything about the light has changed. */
  const relight = (env: SceneEnv, stage: Stage): boolean => {
    const { time, rise, set, weather, still } = env;
    const now = performance.now();
    shown = shown === null || still || now - drawnAt > AWAY_MS ? time : towards(shown, time, Math.min(0.1, (now - drawnAt) / 1000));
    drawnAt = now;
    const next = [key, shown, rise, set, weather].join();
    if (next !== painted) {
      painted = next;
      l = light({ time: shown, rise, set, weather });
      day!.paint(l);
      stage.relight(day!.wash);
      behind = true;
    }
    return shown !== time;
  };
  return {
    draw(canvas, f, env) {
      if (!env.home) return false;
      const { totals, departed, lit } = env.home;
      const next = JSON.stringify(totals);
      if (next !== key || !art || !b) {
        key = next;
        art = landscape(totals);
        day = new Daylight(art.land, sky);
        b = new Stage(art.land);
        rippled = NaN;
      }
      const { land, warmed, lake } = art;
      const stage = b;
      const passed = Math.min(100, performance.now() - drawnAt);
      let easing = relight(env, stage);
      const ripple = Math.floor((f * RIPPLES) / 10);
      // While a day goes by the light changes with every picture. The lake is the most work of all, and keeps to its own steps.
      if (ripple !== rippled || (behind && !easing)) {
        rippled = ripple;
        if (behind) lake.relight(l);
        behind = false;
        lake.flow(day!, (ripple * 10) / RIPPLES);
      }
      const { data } = image;
      data.set(day!.pixels);
      stage.pixels = data;
      stage.power = l.lamps;
      const open = (x: number, y: number): boolean => land.ground[y * W + x] === SKY && !land.paint[4 * (y * W + x) + 3];
      stage.plainly(() => {
        if (l.amount[0] > 0.3) twinkle(stage, sky, f, open);
        meteor(stage, sky, open, l.amount[0] * (l.eclipse ? 0 : 1), f);
      });
      const t = departed === null ? -1 : (sharedNow() - departed) * 0.001;
      distantTraffic(stage, f);
      residents(stage, f, l, totals);
      train(stage, t);
      reeds(stage, f / 10);
      watchers(stage, f, l, t > 1.5 && t < 7);
      rabbit(stage, f / 10);
      stage.foot = Infinity;
      stage.power = 1;
      stage.plainly(() => precipitation(stage, env.weather, f));
      for (const p of keys) {
        const [x, y] = centres[p];
        if (p !== 'today' && totals[p] === null) unknown(stage, x, y, f);
        const target = lit.includes(p) ? 1 : 0;
        const s = env.still ? target : clamp((strength.get(p) ?? 0) + (target ? passed / WARM_MS : -passed / COOL_MS));
        strength.set(p, s);
        if (s !== target) easing = true;
        if (!s) continue;
        // Lamplight on it: the light parts gain most, so it keeps its shape and its colours.
        const [r, g, b] = [1 + 0.26 * s, 1 + 0.15 * s, 1 + 0.02 * s];
        for (const i of warmed.get(p)!) {
          data[4 * i] = data[4 * i] * r + 22 * s;
          data[4 * i + 1] = data[4 * i + 1] * g + 11 * s;
          data[4 * i + 2] = data[4 * i + 2] * b + 3 * s;
        }
        stage.alpha = s;
        stage.glow('#ff8139', x, y, 46, 0.22);
        stage.alpha = 1;
      }
      sheet.getContext('2d')!.putImageData(image, 0, 0);
      present(canvas, sheet, env);
      return easing || (t >= 0 && t < RIDE);
    },
    at(x, y, env, held) {
      return art ? pick(art.mask, Math.floor((x / env.width) * W), Math.floor((y / env.height) * TALL), held) : null;
    },
  };
}
