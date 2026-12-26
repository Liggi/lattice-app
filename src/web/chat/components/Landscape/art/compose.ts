import type { Ground, Light } from './types';
import { EMIT, GROUND, ID, NAMES, PAINT, ROOFS, TREES, clamp, lerp, mix, noise, smooth } from './engine';

/* ---- how the still surfaces take the light ---- */
const STEP = 7,
  DULLICE = [182, 202, 214],
  TWIGS = [150, 142, 158];
/* what stands on the ground throws a shadow away from the sun, longer as it sinks */
function shadows(lit: Light, map: Ground) {
  if (lit.wet || lit.valley < 0.3) return null;
  const { w: W, h: H, left, top } = map,
    out = new Uint8Array(W * H),
    run = clamp(1.1 / Math.max(0.25, lit.dy * 1.6) - 0.25, 0.3, 1.7);
  for (const [x, y, w, h] of map.casts) {
    const len = h * run;
    for (let k = 0; k < len; k++) {
      const f = k / len,
        half = w * (1 - f * 0.72),
        cx = x - lit.dx * k * 1.15,
        cy = y + k * 0.2;
      for (let q = -half; q <= half; q++) {
        const X = Math.round(cx + q * 0.35) - left,
          Y = Math.round(cy + q * 0.32) - top;
        if (X >= 0 && X < W && Y >= 0 && Y < H && map.Z[Y * W + X] >= y - 3) out[Y * W + X] = 1;
      }
    }
  }
  return out;
}
/* how one surface answers the light, before distance and lamps */
export function compose(lit: Light, map: Ground, out: ImageData): ImageData {
  const { w: W, h: H, top: from } = map,
    N = W * H,
    { M, NX, NY, T, A, UP, SN, G, W: HE } = map,
    d = out.data,
    level = new Uint8Array(N),
    mat = new Uint8Array(N);
  const cast = shadows(lit, map);
  for (let i = 0; i < N; i++) {
    let m = M[i];
    if (!m) continue;
    let roofs = 0;
    const nx = NX[i] / 127,
      ny = NY[i] / 127,
      nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)),
      x = i % W;
    if (
      lit.snow &&
      m !== ID.water &&
      !EMIT.has(m) &&
      ((SN[i] && (SN[i] > 58 || m === ID.grass)) ||
        (GROUND.has(m) && !SN[i] && ny > 0.2) ||
        (TREES.has(m) &&
          (m === ID.leaf
            ? ny > 0.62
            : map.Z[i] < (map.snowy ?? 300)
              ? noise(x / 3.6 + (from + ((i / W) | 0)) * 0.21, (from + ((i / W) | 0)) / 1.9) > 0.6 - nx * 0.12
              : ny > 0.49)) ||
        (ROOFS.has(m) && ny > 0.6) ||
        ny > 0.86)
    ) {
      m = ID.snow;
      if (ROOFS.has(M[i])) roofs = 1;
    }
    mat[i] = m;
    let sun = Math.max(0, nx * lit.dx + ny * lit.dy + nz * lit.dz);
    const reach = UP[i] ? clamp((UP[i] - lit.line + (noise(x / 11, 3) - 0.5) * 14) / 9) : (lit.valley ?? 1);
    sun *= reach * (cast && cast[i] && (GROUND.has(M[i]) || M[i] === ID.stone) ? 0.12 : 1);
    const q = sun * STEP * 1.25 + (T[i] / 12) * (0.45 + 0.55 * Math.min(1, sun * 2.2)) + roofs * 0.9;
    level[i] = clamp(Math.round(q), 0, STEP) + (ny > 0.55 ? 16 : ny < -0.3 ? 32 : 0);
  }
  /* tidy: a lone pixel joins its neighbours, so tones gather into shapes */
  const AROUND = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1],
    rows = from ? H : Math.min(H, 201),
    size = W * rows,
    kind = new Uint16Array(size),
    was = new Uint16Array(size);
  for (let i = 0; i < size; i++) kind[i] = (mat[i] << 8) | level[i];
  for (let pass = 0; pass < 3; pass++) {
    was.set(kind);
    for (let y = 1; y < rows - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!UP[i] || TREES.has(M[i]) || (M[i] === ID.ice && T[i] < -29)) continue;
        let same = 0,
          best = 0,
          most = 0;
        for (const o of AROUND) {
          const k = was[i + o];
          if (k === was[i]) same++;
          else if (k >> 8 && UP[i + o] && !TREES.has(k >> 8)) {
            let n = 0;
            for (const q of AROUND) if (was[i + q] === k) n++;
            if (n > most) {
              most = n;
              best = k;
            }
          }
        }
        if (same < 3 && most > same) kind[i] = best;
      }
  }
  for (let i = 0; i < size; i++) {
    mat[i] = kind[i] >> 8;
    level[i] = kind[i] & 255;
  }
  const emberly = lit.lamps * (lit.wet ? 0.75 : 1) * (lit.e > 0 ? clamp(1.15 - (lit.valley ?? 1) * 0.9) : 0.8);
  /* low sun is gold on whatever it still reaches; the faces turned away stay cool */
  const gild = lit.wet || lit.e < -0.3 ? 0 : clamp(1 - Math.abs(lit.e - 0.05) / 1.1) * (lit.morning ? 0.6 : 1),
    GOLD = [1.09, 0.9, 0.6];
  /* while the sky is still burning, roofs and the lane catch it as well as the windows */
  const afterglow = lit.wet ? 0 : clamp(1 - Math.abs(lit.e - 0.05) / 0.9);
  const mist = mix(lit.haze, lit.sky[1], 0.68),
    shade = 1 - (lit.valley ?? 1),
    cool = [1 - 0.16 * shade, 1 - 0.03 * shade, 1 + 0.12 * shade];
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const m = mat[i];
    if (!m) {
      d[p + 3] = 0;
      continue;
    }
    const v = level[i],
      l = (v & 15) / STEP,
      top = v >> 4,
      paint = lit.wet && m === ID.ice ? DULLICE : lit.snow && m === ID.leaf ? TWIGS : PAINT[NAMES[m]],
      amb = top === 1 ? lit.amb : top === 2 ? lit.side.map((c) => c * 0.72) : lit.side;
    const tone = clamp(1 + (T[i] / 12) * 0.09, 0.62, 1.3);
    let far = A[i] / 200;
    const up = UP[i];
    if (up) far = clamp(far + (1 - clamp(up / 46)) * 0.16 + lit.fog * clamp(1 - Math.abs(up - 20) / 60) * 0.5);
    if (!up && lit.fog) far += lit.fog * 0.42 * smooth((238 - from - ((i / W) | 0)) / 52);
    far = (Math.round(clamp(far) * 16) / 16) * 0.94;
    for (let k = 0; k < 3; k++) {
      let c = paint[k] * (amb[k] * tone * (up ? 1 : cool[k]) + lit.dir[k] * l * 0.92);
      c = c > 210 ? 210 + (c - 210) * 0.45 : c;
      if (gild && up) c *= lerp(1, GOLD[k], gild * clamp(l * 1.7 - 0.35));
      d[p + k] = EMIT.has(m)
        ? lerp(paint[k] * lerp(0.62, 1, clamp(lit.lamps + 0.25)), lit.haze[k], far * 0.3)
        : lerp(c, lerp(mist[k], lit.haze[k], clamp(far * 1.6 - 0.3)), far);
    }
    if (G[i] && !EMIT.has(m)) {
      const g = (Math.round(Math.min(1.4, G[i]) * 8) / 8) * lit.lamps;
      d[p] += (paint[0] * 0.72 + 20) * 1.25 * g * 0.7;
      d[p + 1] += (paint[1] * 0.72 + 20) * 0.72 * g * 0.7;
      d[p + 2] += (paint[2] * 0.72 + 16) * 0.3 * g * 0.7;
    }
    /* amber, not a brighter version of the grass: it tints toward the light and fades in as the valley loses the sun */
    if (HE[i] && !EMIT.has(m) && !up) {
      const w = (Math.round((1 - Math.exp(-HE[i] * 1.25)) * 16) / 16) * emberly * (m === ID.snow ? 0.62 : 0.86);
      if (w > 0) {
        const b = paint[0] * 0.5 + paint[1] * 0.25 + paint[2] * 0.25,
          k =
            (0.78 + l * 0.34) *
            (0.55 + 0.55 * w) *
            (ROOFS.has(m) ? 1 + 0.5 * afterglow : m === ID.earth ? 1 + 0.32 * afterglow : GROUND.has(m) ? 1 + 0.22 * afterglow : 1);
        d[p] = lerp(d[p], (paint[0] * 0.6 + b * 0.55 + 26) * 1.02 * k, w);
        d[p + 1] = lerp(d[p + 1], (paint[1] * 0.38 + b * 0.24 + 12) * k, w);
        d[p + 2] = lerp(d[p + 2], (paint[2] * 0.36 + b * 0.14 + 20) * k, w);
      }
    }
    d[p + 3] = 255;
  }
  return out;
}
