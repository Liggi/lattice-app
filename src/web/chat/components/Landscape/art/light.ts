import type { Light, LightKey, RGB, Sky } from './types';
import { clamp, lerp, mix, ramp } from './engine';

/* ---- the light through a day ----
   e is hours of sun left (or since sunrise); below zero it is hours into the dark. Morning and evening differ. */
const KEYS: LightKey[] = [
  {
    e: -2.2,
    sky: [
      [9, 12, 34], [17, 22, 56], [31, 37, 82], [52, 56, 106], [74, 74, 124],
    ],
    dir: [0.4, 0.48, 0.74],
    amb: [0.18, 0.22, 0.44],
    side: [0.14, 0.17, 0.35],
    haze: [52, 58, 108],
    deep: [13, 20, 48],
    shoal: [34, 54, 92],
    cloud: [
      [62, 66, 112], [34, 38, 78],
    ],
    lamps: 1,
  },
  {
    e: -1.1,
    sky: [
      [17, 18, 52], [35, 33, 82], [68, 54, 112], [118, 80, 128], [166, 112, 134],
    ],
    dir: [0.34, 0.36, 0.58],
    amb: [0.22, 0.24, 0.47],
    side: [0.19, 0.18, 0.37],
    haze: [92, 76, 128],
    deep: [22, 26, 62],
    shoal: [56, 60, 106],
    cloud: [
      [124, 92, 140], [54, 48, 96],
    ],
    lamps: 1,
  },
  {
    e: -0.4,
    sky: [
      [28, 24, 68], [70, 44, 98], [138, 66, 110], [214, 102, 104], [250, 160, 108],
    ],
    dir: [0.52, 0.32, 0.38],
    amb: [0.39, 0.36, 0.57],
    side: [0.33, 0.27, 0.46],
    haze: [172, 100, 122],
    deep: [42, 32, 78],
    shoal: [104, 72, 112],
    cloud: [
      [240, 128, 112], [92, 58, 106],
    ],
    lamps: 1,
  },
  {
    e: 0.1,
    sky: [
      [38, 30, 76], [90, 50, 104], [172, 72, 106], [240, 122, 94], [255, 190, 112],
    ],
    dir: [1.3, 0.74, 0.38],
    amb: [0.5, 0.46, 0.7],
    side: [0.42, 0.35, 0.57],
    haze: [206, 112, 112],
    deep: [56, 40, 88],
    shoal: [134, 84, 112],
    cloud: [
      [255, 166, 112], [136, 70, 108],
    ],
    lamps: 1,
  },
  {
    e: 0.9,
    sky: [
      [62, 74, 132], [110, 108, 152], [182, 140, 150], [242, 184, 136], [255, 222, 158],
    ],
    dir: [1.14, 0.82, 0.54],
    amb: [0.43, 0.46, 0.61],
    side: [0.38, 0.38, 0.48],
    haze: [214, 164, 146],
    deep: [42, 70, 106],
    shoal: [116, 134, 136],
    cloud: [
      [255, 218, 172], [176, 130, 146],
    ],
    lamps: 0.55,
  },
  {
    e: 2.4,
    sky: [
      [44, 104, 168], [84, 146, 196], [134, 184, 212], [186, 212, 216], [232, 228, 204],
    ],
    dir: [1.0, 0.9, 0.7],
    amb: [0.37, 0.47, 0.6],
    side: [0.33, 0.4, 0.48],
    haze: [158, 190, 206],
    deep: [24, 86, 114],
    shoal: [92, 170, 166],
    cloud: [
      [255, 247, 230], [162, 184, 206],
    ],
    lamps: 0.12,
  },
  {
    e: 5,
    sky: [
      [36, 100, 176], [70, 142, 204], [118, 182, 220], [170, 210, 226], [214, 228, 224],
    ],
    dir: [0.98, 0.93, 0.8],
    amb: [0.38, 0.49, 0.62],
    side: [0.34, 0.42, 0.5],
    haze: [150, 190, 212],
    deep: [20, 88, 120],
    shoal: [88, 176, 174],
    cloud: [
      [255, 252, 242], [166, 192, 214],
    ],
    lamps: 0.05,
  },
];
/* dawn is the same length of light but cooler and pinker, with less fire in it */
const DAWN: LightKey[] = [
  {
    e: -0.4,
    sky: [
      [30, 34, 78], [62, 62, 112], [120, 92, 134], [192, 130, 142], [240, 180, 150],
    ],
    dir: [0.46, 0.36, 0.44],
    amb: [0.32, 0.33, 0.52],
    side: [0.26, 0.26, 0.42],
    haze: [140, 116, 146],
    deep: [34, 42, 82],
    shoal: [88, 92, 126],
    cloud: [
      [232, 152, 146], [94, 78, 124],
    ],
    lamps: 1,
  },
  {
    e: 0.1,
    sky: [
      [48, 60, 112], [92, 96, 144], [158, 130, 156], [228, 166, 150], [255, 212, 160],
    ],
    dir: [1.02, 0.7, 0.56],
    amb: [0.42, 0.45, 0.62],
    side: [0.35, 0.36, 0.51],
    haze: [190, 146, 156],
    deep: [44, 58, 98],
    shoal: [118, 122, 142],
    cloud: [
      [255, 196, 164], [142, 112, 148],
    ],
    lamps: 0.8,
  },
  {
    e: 0.9,
    sky: [
      [60, 100, 158], [104, 142, 184], [162, 176, 196], [222, 204, 186], [250, 228, 190],
    ],
    dir: [1.02, 0.82, 0.64],
    amb: [0.38, 0.44, 0.6],
    side: [0.33, 0.37, 0.48],
    haze: [186, 182, 190],
    deep: [36, 78, 110],
    shoal: [112, 154, 154],
    cloud: [
      [255, 228, 202], [168, 158, 180],
    ],
    lamps: 0.3,
  },
];
/* what each kind of weather does to all of that */
const WET = {
  clear: { grey: [0, 0, 0], pull: 0, dim: 1, direct: 1, fog: 0 },
  cloud: { grey: [150, 160, 172], pull: 0.55, dim: 0.86, direct: 0.22, fog: 0.35 },
  rain: { grey: [112, 126, 142], pull: 0.72, dim: 0.7, direct: 0.08, fog: 0.75 },
  snow: { grey: [178, 186, 202], pull: 0.7, dim: 0.84, direct: 0.12, fog: 0.8 },
};
const blendKey = (a: LightKey, b: LightKey, t: number): LightKey => ({
  e: 0,
  sky: a.sky.map((c, i) => mix(c, b.sky[i], t)),
  dir: mix(a.dir, b.dir, t),
  amb: mix(a.amb, b.amb, t),
  side: mix(a.side, b.side, t),
  haze: mix(a.haze, b.haze, t),
  deep: mix(a.deep, b.deep, t),
  shoal: mix(a.shoal, b.shoal, t),
  cloud: a.cloud.map((c, i) => mix(c, b.cloud[i], t)),
  lamps: lerp(a.lamps, b.lamps, t),
});
function pick(keys: LightKey[], e: number) {
  if (e <= keys[0].e) return keys[0];
  for (let i = 1; i < keys.length; i++)
    if (e <= keys[i].e) return blendKey(keys[i - 1], keys[i], (e - keys[i - 1].e) / (keys[i].e - keys[i - 1].e));
  return keys[keys.length - 1];
}
export function light(env: Sky): Light {
  const { time, rise, set, weather } = env,
    len = set - rise,
    noon = (rise + set) / 2,
    morning = time < noon,
    isDay = time >= rise && time <= set;
  const e = isDay ? Math.min(time - rise, set - time) : -Math.min((rise - time + 24) % 24, (time - set + 24) % 24);
  const keys =
    morning || (!isDay && (rise - time + 24) % 24 < (time - set + 24) % 24) ? [KEYS[0], KEYS[1], ...DAWN, KEYS[5], KEYS[6]] : KEYS;
  let k = { ...pick(keys, Math.min(e, len / 2 > 5 ? e : (e * 5) / (len / 2))) };
  const f = clamp((time - rise) / len),
    wet = weather !== 'clear',
    w = WET[weather],
    night = clamp(-e / 1.2);
  if (wet) {
    // cloud takes the colour out of the light, then the hour tints what is left
    const lum = (c: RGB) => c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2,
      bright = clamp(lum(k.sky[3]) / 200, 0.14, 1),
      dusky = clamp(1 - bright * 1.6),
      grey = w.grey.map((v, i) => v * bright * w.dim * lerp(1, [0.92, 1.02, 1.5][i], dusky));
    const pull = (c: RGB, p = w.pull) =>
      mix(
        c.map((v) => v * w.dim),
        grey,
        p,
      );
    k.sky = k.sky.map((c, i) => pull(c, w.pull + 0.12 - i * 0.05));
    k.haze = pull(k.haze);
    k.deep = pull(k.deep, 0.35).map((v) => v * 0.92);
    k.shoal = pull(k.shoal, 0.5);
    k.cloud = [pull(k.cloud[0], 0.8).map((v) => v * 1.12), pull(k.cloud[1], 0.8).map((v) => v * 0.82)];
    const flat = (k.dir[0] + k.dir[1] + k.dir[2]) / 3;
    k.dir = k.dir.map((v) => lerp(v, flat, 0.6) * w.direct);
    const add = flat * (weather === 'rain' ? 0.2 : weather === 'snow' ? 0.36 : 0.32);
    const cool = [0.94, 1, 1.08];
    k.amb = k.amb.map((v, i) => lerp(v, ((k.amb[0] + k.amb[1] + k.amb[2]) / 3) * cool[i], 0.45) + add * cool[i]);
    k.side = k.side.map((v, i) => lerp(v, ((k.side[0] + k.side[1] + k.side[2]) / 3) * cool[i], 0.45) + add * 0.62 * cool[i]);
    k.lamps = Math.max(k.lamps, weather === 'rain' ? 0.75 : 0.5);
  }
  /* the sun crosses from the wall on the left to the gap over the lake */
  const swing = ramp(0.34, 0.56, f) * 2 - 1,
    moon = night > 0.5,
    mf = ((time - set + 24) % 24) / (24 - len);
  const sunX = lerp(92, 476, f),
    sunY = 141 - Math.sin(Math.PI * f) * 180,
    drop = isDay ? 0 : -e * 60;
  const L = moon ? [lerp(-0.75, 0.8, ramp(0.25, 0.6, mf)), 0.5] : [swing * 0.9, lerp(0.22, 0.9, Math.sin(Math.PI * f) ** 0.8)];
  const len2 = Math.hypot(L[0], L[1], 0.5);
  return {
    ...k,
    e,
    f,
    night,
    moon,
    wet,
    weather,
    snow: weather === 'snow',
    fog: wet ? w.fog : 0,
    isDay,
    morning,
    dx: L[0] / len2,
    dy: L[1] / len2,
    dz: 0.5 / len2,
    sunX,
    sunY: sunY + drop,
    moonX: lerp(120, 500, mf),
    moonY: 108 - Math.sin(Math.PI * mf) * 74,
    /* near sunrise and sunset the valley floor loses the sun before the peaks do */
    line: isDay ? lerp(96, -60, ramp(-0.25, 1.7, e)) : lerp(96, 140, clamp(-e / 0.5)),
    day: clamp(e / 2.6),
    valley: isDay ? lerp(0.06, 1, ramp(0.35, 1.9, e)) : moon ? 0.8 : 0.25,
  };
}
