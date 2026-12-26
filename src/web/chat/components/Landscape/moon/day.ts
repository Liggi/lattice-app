import { clamp, lerp, ramp } from '../art/engine';
import type { RGB, Sky } from '../art/types';

/* A day on the moon.
   The moon keeps one face towards the giant, as ours does towards us, so the giant never rises or sets here. The sun
   and the stars wheel round a point low behind it once a day. From that alone the giant waxes and wanes: a crescent
   when the sun is near it, full at midnight when the sun is behind us. Around noon the sun passes behind it. */

/** The giant, and the point behind the lake that the sky turns round. */
export const GIANT = { x: 258, y: 107, r: 69 };
export const POLE = { x: 268.5, y: 202 };
/** The hour the scene was first painted for. Clouds, stars and moons are placed as they stood then. */
export const DUSK = 18.8;

const TURN = 2 * Math.PI;
const cycle = (time: number, n: number): number => ((time - DUSK) / 24) * n * TURN;

export interface Moon {
  x: number;
  y: number;
  r: number;
  /** Nearer to us than the giant, or behind it. */
  near: boolean;
  /** Where its sunlight comes from. */
  sun: Vector;
}
/** To the right, down, and away from us past the giant. */
export type Vector = [x: number, y: number, z: number];

interface Orbits {
  /** Half a turn from sunrise to sunset, and half from sunset to sunrise. */
  turn: number;
  /** The sine of the sun's height: 1 at noon, 0 at sunrise and sunset, -1 at midnight. */
  height: number;
  /** -1 with the sun in the east, on the left, and 1 with it in the west. */
  west: number;
  sun: { x: number; y: number; r: number };
  /** The direction the giant's sunlight comes from. */
  light: Vector;
  /** How much of the sun the giant hides. */
  hidden: number;
  /** How dark that leaves the day. */
  eclipse: number;
  /** The giant's own turns, once every twelve hours. */
  spin: number;
  moons: { wanderer: Moon; shepherd: Moon; pebble: Moon };
}

const unit = (x: number, y: number, z: number): Vector => {
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
};
/** Sunlight as it falls on something this far round the sky from the middle of the giant. */
const sunlight = (turn: number, aside = 0): Vector => {
  const a = turn - Math.PI / 2;
  const round = a - 0.21 * Math.sin(a) - aside;
  return unit(Math.sin(round), 0.1 - 0.2 * Math.cos(a) + 0.18 * Math.sin(a) ** 2, Math.cos(round));
};

/** A moon in the plane of the rings, which tilt down to the left. */
function ringed(at: number, distance: number, r: number, turn: number): Moon {
  const a = Math.cos(at) * distance * GIANT.r,
    h = Math.sin(at) * distance * GIANT.r * 0.137;
  return { x: GIANT.x + a * 0.946 + h * 0.324, y: GIANT.y - a * 0.324 + h * 0.946, r, near: h > 0, sun: sunlight(turn, (a / 170) * 0.4) };
}

export function orbits({ time, rise, set }: Pick<Sky, 'time' | 'rise' | 'set'>): Orbits {
  // Places near the poles can report a day with no length, and the sun still has to go round.
  const long = clamp(set - rise, 3, 21);
  const since = (time - rise + 48) % 24;
  const turn = Math.PI * (since < long ? since / long : 1 + (since - long) / (24 - long));
  const height = Math.sin(turn),
    west = -Math.cos(turn);
  const sun = { x: POLE.x + 164.5 * west, y: POLE.y - 150 * height, r: 10 + 5 * ramp(0.6, 0.06, height) };
  const apart = Math.hypot(sun.x - GIANT.x, sun.y - GIANT.y);
  const up = height > 0;
  const across = 0.782 * Math.PI + cycle(time, -1);
  const x = POLE.x - 267 * Math.cos(across);
  return {
    turn,
    height,
    west,
    sun,
    light: sunlight(turn),
    hidden: up ? clamp((GIANT.r + sun.r - apart) / (2 * sun.r)) : 0,
    eclipse: up ? ramp(GIANT.r + sun.r * 1.5, GIANT.r - sun.r * 1.2, apart) : 0,
    spin: cycle(time, 2),
    moons: {
      wanderer: { x, y: POLE.y - 172 * Math.sin(across), r: 11, near: true, sun: sunlight(turn, ((x - GIANT.x) / 170) * 1.36) },
      shepherd: ringed(cycle(time, 2) + 0.3, 2.36, 5, turn),
      pebble: ringed(cycle(time, 5) + 2.4, 1.55, 1, turn),
    },
  };
}

/* ---- the light ---- */
const hex = (list: string): number[] =>
  list.split(' ').flatMap((c) => [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)));

/** Everything the hour decides, as plain lists so that two hours can be mixed. */
interface Key {
  /** Seven steps down the sky, five down the water. */
  sky: number[];
  water: number[];
  /** Five steps of light for each of the five ranges. */
  rock: number[];
  /** What the hour does to paint chosen at dusk: first in shade, then in sun. */
  gain: number[];
  /** Dark, side and lit edge. */
  cloud: number[];
  /** The air over the lake, and in front of the giant. */
  mist: number[];
  /** On the giant: its sunlight on dark and on pale cloud, its night side, and its thin edge. */
  giant: number[];
  /** The sun's disc, and the light around it. */
  glare: number[];
  /** Stars; air in front of the giant; the reach and strength of the sun's glow; the lamps. */
  amount: number[];
}

/** The five ranges in the colours they were first painted. */
const ROCK = hex(
  'a25589 bf6491 df808e fa9c88 ffcf99 433776 61447f 854a86 be668d f69283 262657 363165 503875 874973 eb7c79 ' +
    '151c42 22264d 32305a 564065 ae5c70 080f27 111836 1b2046 30294e 563654',
);
/** Pale basalt under other light: what the sky gives every face, what the sun adds to some, and the air in between. */
function basalt(sky: string, sun: string, air: string, depth = 1, dark = false): number[] {
  const [amb, dir, haze] = [hex(sky), hex(sun), hex(air)];
  // With no sun to fill the gorge, what is near is only a shape in front of what is far.
  const body = dark ? [1, 0.8, 0.6, 0.41, 0.31] : [1, 0.86, 0.74, 0.58, 0.45],
    far = [0.52, 0.36, 0.2, 0.08, 0.02];
  return body.flatMap((mass, layer) =>
    [0, 0.14, 0.36, 0.72, 1].flatMap((lit, tone) =>
      [1.02, 0.79, 0.8].map((stone, c) => {
        const seen = mass * stone * (amb[c] * (0.5 + 0.1 * tone) + dir[c] * lit);
        return lerp(seen, haze[c], far[layer] * depth);
      }),
    ),
  );
}

const NIGHT: Key = {
  sky: hex('040820 081031 0d1a45 13265a 1a366f 24497f 335f8c'),
  water: hex('2a5580 1b4470 123158 0b1d3f 060d24'),
  rock: basalt('27418c', '4a72bc', '1f437c', 1, true),
  gain: [0.52, 0.62, 0.88, 0.42, 0.53, 0.78],
  cloud: hex('122050 29457c 86afd6'),
  mist: hex('4f86ad 1d3a68'),
  giant: hex('a8c4ea f3eee2 101a48 b9dcff'),
  glare: hex('ffd9a0 3a5c9c'),
  amount: [1, 0, 60, 0, 1.12],
};
const BLUE: Key = {
  sky: hex('060b28 0d1843 1b2462 372f7a 6a4390 a5588f d6807f'),
  water: hex('80588f 41588c 1b3f72 102450 070d2a'),
  rock: basalt('5a5396', 'a86e94', '6a4a88', 1, true),
  gain: [0.78, 0.8, 0.98, 0.7, 0.66, 0.84],
  cloud: hex('3b2c6e 7a4888 d97f91'),
  mist: hex('d67f90 7a4a8c'),
  giant: hex('e79aa8 ffe6cf 141c4e a9bdff'),
  glare: hex('ffd08a e0603c'),
  amount: [1, 0.05, 170, 0.34, 1.06],
};
const EVENING: Key = {
  sky: hex('080f30 162354 302f72 684089 b85c97 f38684 ffbd82'),
  water: hex('b1689b 477ba4 205280 152958 070e2b'),
  rock: ROCK,
  gain: [1, 1, 1, 1, 1, 1],
  cloud: hex('ae5682 e87d88 ffb78c'),
  mist: hex('f98796 ea78a9'),
  giant: hex('ff977f ffebc2 1b2258 84daf1'),
  glare: hex('ffe9a4 ff7b1c'),
  amount: [1, 0, 168, 1, 1],
};
const GOLD: Key = {
  sky: hex('17407c 2e5e9c 5f7fb4 9c98b8 d8aeac f6c698 ffe0a4'),
  water: hex('d3a798 7ba6ae 3d8199 1f5679 11304f'),
  rock: basalt('7f6cae', 'ffae70', 'e8a698'),
  gain: [1.46, 1.26, 1.14, 1.05, 1.1, 1.06],
  cloud: hex('b98a9c ecb098 fff0c8'),
  mist: hex('ffd9a4 d9b0ae'),
  giant: hex('ffc79a fff4d8 4a5f94 d5f0f4'),
  glare: hex('fffbe0 ffb45c'),
  amount: [0.12, 0.3, 150, 0.6, 0.55],
};
const DAY: Key = {
  sky: hex('125a9c 2079b4 3d9ac6 6cbad2 a0d6d8 d4e6d2 fbe9c6'),
  water: hex('a9d3d3 58b3bf 2590ab 17698f 0e4367'),
  rock: basalt('7f8fd0', 'ffd2a0', 'b9d2e6', 1.3),
  gain: [2.05, 1.86, 1.42, 1.05, 1.16, 1.24],
  cloud: hex('9dbdd2 d6e2e2 fffdf2'),
  mist: hex('e9f2e6 a8d2de'),
  giant: hex('fff0d2 ffffff 5f93bd e8fbff'),
  glare: hex('fffdf0 fff1c4'),
  amount: [0, 0.5, 120, 0.5, 0],
};
const MORNING: Key = {
  sky: hex('1a5a9a 3479b2 6295c4 98afca cdc3c8 f2d3bd fff0c8'),
  water: hex('c7bcc0 7fb3c2 3c8da8 1f6085 11385c'),
  rock: basalt('8488c8', 'ffc49a', 'dcbccb', 1.15),
  gain: [1.6, 1.42, 1.3, 1.02, 1.1, 1.18],
  cloud: hex('a99cbc e2bfc2 fff4dc'),
  mist: hex('ffe6c8 cfbccb'),
  giant: hex('ffd9b8 fffaea 5478ae e0f4fb'),
  glare: hex('fff8d8 ffc888'),
  amount: [0.05, 0.36, 140, 0.55, 0.3],
};
/** The same low sun as dusk, but cooler and pinker, with less fire in it. */
const DAWN: Key = {
  sky: hex('0b1c46 1d3a72 48579a 8872b0 c98dbb f5b0b0 ffdcae'),
  water: hex('b68fb2 6d8fb8 336b98 1a3f6c 0a1c3e'),
  rock: basalt('7068a4', 'ffa89c', 'c088ac', 1.05),
  gain: [1.04, 1.06, 1.12, 0.88, 0.94, 1.06],
  cloud: hex('9a6c9f dd93ae ffd2b8'),
  mist: hex('ffb9b4 d99abb'),
  giant: hex('ffab9f fff0dc 22306c 9fdcf5'),
  glare: hex('fff0c0 ff8f5a'),
  amount: [0.7, 0.06, 150, 0.6, 0.85],
};
/** Noon behind the giant. There is a sunset on every side, because the light still falls beyond the shadow. */
const SHADOW: Key = {
  sky: hex('060d2c 0b1840 122656 20396c 4a5580 b07f7c f4b67c'),
  water: hex('8f7888 3b6488 1b4570 10294f 070f2a'),
  rock: basalt('3d4796', 'd08a72', '6d5688', 1, true),
  gain: [0.66, 0.74, 0.96, 0.58, 0.62, 0.78],
  cloud: hex('1c2b58 4b4c7a e8a47c'),
  mist: hex('f0b07c 5a5a86'),
  giant: hex('ffb070 ffe2ac 0b1136 ffc98a'),
  glare: hex('fff4d0 ffb268'),
  amount: [0.95, 0, 130, 0.42, 1.08],
};

const names = Object.keys(DAY) as (keyof Key)[];
const mixed = (a: Key, b: Key, t: number): Key =>
  t <= 0 ? a : t >= 1 ? b : (Object.fromEntries(names.map((k) => [k, a[k].map((v, i) => lerp(v, b[k][i], t))])) as unknown as Key);

/** The sun's height at which each light is at its fullest. */
const LATE: [number, Key][] = [[-0.52, NIGHT], [-0.2, BLUE], [0.052, EVENING], [0.34, GOLD], [0.72, DAY]];
const EARLY: [number, Key][] = [[-0.5, NIGHT], [-0.22, BLUE], [0.052, DAWN], [0.34, MORNING], [0.72, DAY]];
function at(keys: [number, Key][], height: number): Key {
  const next = keys.findIndex(([h]) => h >= height);
  if (next < 0) return keys[keys.length - 1][1];
  if (!next) return keys[0][1];
  const [a, from] = keys[next - 1],
    [b, to] = keys[next];
  return mixed(from, to, (height - a) / (b - a));
}

/** What weather does: how grey the light goes, how dim, how much of the sun gets through, how close the air, how much cloud is in front of the giant. */
const WEATHER = {
  clear: { grey: 0, dim: 1, direct: 1, fog: 0, cover: 0 },
  cloud: { grey: 0.5, dim: 0.88, direct: 0.3, fog: 0.16, cover: 0.32 },
  rain: { grey: 0.66, dim: 0.72, direct: 0, fog: 0.34, cover: 0.74 },
  snow: { grey: 0.6, dim: 0.9, direct: 0, fog: 0.36, cover: 0.68 },
};

export interface Light extends Key, Orbits {
  weather: Sky['weather'];
  /** The hour itself, for whatever keeps to the clock rather than the sun. */
  hour: number;
  /** The share of the sun that reaches the ground, and the air's share of what is far off. */
  direct: number;
  fog: number;
  cover: number;
  /** How thick the mist lies along the foot of the cliffs. It rises off the lake at first light and burns off by day. */
  vapour: number;
  /** How bright each of the three rounds of lamps is. */
  rounds: number[];
  lamps: number;
}

export function light(sky: Sky): Light {
  const o = orbits(sky);
  const { height, west, eclipse } = o;
  let key = mixed(at(EARLY, height), at(LATE, height), ramp(-0.3, 0.3, west));
  key = mixed(key, SHADOW, eclipse);
  const w = WEATHER[sky.weather];
  if (w.grey) {
    const dulled = (list: number[], pull = w.grey): number[] => {
      const out: number[] = [];
      for (let i = 0; i < list.length; i += 3) {
        const grey = list[i] * 0.3 + list[i + 1] * 0.5 + list[i + 2] * 0.2;
        [0.94, 1, 1.09].forEach((tint, c) => out.push(lerp(list[i + c], grey * tint, pull) * w.dim));
      }
      return out;
    };
    const [stars, air, reach, glow, lamps] = key.amount;
    // Cloud evens the sky out: the top borrows light from the horizon.
    const band = key.sky.slice(9, 12);
    key = {
      ...key,
      sky: dulled(key.sky.map((v, i) => lerp(v, band[i % 3], 0.42))),
      water: dulled(key.water, w.grey * 0.8),
      rock: dulled(key.rock, w.grey * 0.7),
      gain: dulled(key.gain.map((v) => v * 100), w.grey * 0.4).map((v) => v / 100),
      cloud: dulled(key.cloud),
      mist: dulled(key.mist),
      giant: dulled(key.giant, w.grey * 0.6),
      glare: dulled(key.glare, w.grey * 0.6),
      amount: [stars * (sky.weather === 'cloud' ? 0.25 : 0), 1 - (1 - air) * (1 - w.cover), reach, glow * w.direct, Math.max(lamps, sky.weather === 'cloud' ? 0.3 : 0.72)],
    };
  }
  const lamps = key.amount[4];
  // The town comes on in three rounds as the light goes, and one of them goes to bed after midnight.
  const asleep = ramp(0.4, 1.4, sky.time) * ramp(5.6, 4.6, sky.time);
  return {
    ...key,
    ...o,
    weather: sky.weather,
    hour: sky.time,
    direct: w.direct * (1 - o.hidden) * ramp(-0.12, 0.05, height),
    fog: w.fog,
    cover: w.cover,
    vapour: clamp(lerp(0.4, lerp(0.62, 1, ramp(0.2, -0.6, west)), ramp(0.62, 0.02, Math.abs(height))) + (height < 0 ? 0.12 : 0) + eclipse * 0.15 + w.fog * 0.8),
    lamps,
    rounds: [ramp(0.05, 0.4, lamps), ramp(0.3, 0.7, lamps), ramp(0.6, 0.98, lamps) * (1 - 0.72 * asleep)],
  };
}

export const three = (list: number[], i: number): RGB => [list[3 * i], list[3 * i + 1], list[3 * i + 2]];
