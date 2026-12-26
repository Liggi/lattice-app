import type { Light, Survey } from './types';
import { EMIT, H, W, clamp, lattice, lerp, mix, noise, smooth } from './engine';
import { skyColour } from './sky';
import { PIERS } from './land';

/* ---- the lake ----
   Still water first: it shows what stands behind it, darker and a little blue. Then the shallows, then a few
   ripples in groups, with calm left between them. */
export function drawWater(d: Uint8ClampedArray, src: Uint8ClampedArray, lit: Light, map: Survey, F: number): void {
  const { M, SRC, RD, near, G } = map,
    wet = lit.weather === 'rain',
    calm = lit.weather === 'clear' ? 1 : lit.weather === 'cloud' ? 0.75 : lit.weather === 'snow' ? 0.8 : 0.45;
  const glint = lit.moon ? [214, 214, 236] : lit.dir.map((v) => clamp(v * 225, 0, 255)),
    sx = lit.moon ? lit.moonX : lit.sunX,
    low = lit.moon ? 0.7 : clamp(1.15 - Math.abs(lit.e) / 2.6),
    sky = skyColour(lit, 120);
  for (let y = 186; y < H; y++) {
    const depth = (y - 186) / 180,
      amp = 0.6 + depth * 3.2,
      slide = Math.round(
        Math.sin(y * 0.62 + F * 0.04) * amp * 0.42 +
          Math.sin(y * 0.23 - F * 0.022) * amp * 0.35 +
          (lattice(y, 3) - 0.5) * amp * (wet ? 1.8 : 0.45),
      ),
      veil = lerp(0.86, 0.4, clamp(depth * 1.45)) * calm;
    for (let x = 286; x < W; x++) {
      const i = y * W + x;
      if (M[i] !== 1) continue;
      const p = i * 4,
        n = near[i];
      let c = mix(lit.shoal, lit.deep, smooth((n + 1) / 15) * 0.75 + clamp(depth) * 0.35);
      const s = SRC[i],
        sx2 = clamp((s % W) + slide, 0, W - 1),
        bright = (o: number) => !lit.wet && lit.isDay && low > 0.2 && !M[o >> 2] && src[o] > 236 && src[o + 1] > 196;
      let q = (s - (s % W) + sx2) * 4;
      const disc = s >= 0 && bright(q);
      if (disc) {
        let a = q,
          b = q;
        for (let k = 0; k < 40 && bright(a); k++) a -= 4;
        for (let k = 0; k < 40 && bright(b); k++) b += 4;
        a -= 8;
        b += 8;
        q = src[a] + src[a + 1] > src[b] + src[b + 1] ? a : b;
      }
      c = mix(
        c,
        [src[q] * 0.9, src[q + 1] * 0.91, src[q + 2] * 0.96],
        veil * (1 - clamp(RD[i] / 220) * 0.35) * (y > PIERS - 24 ? 1 - clamp((RD[i] - 14) / 60) * 0.45 : 1),
      );
      /* a lamp keeps its colour in the water, drawn down into a broken thread */
      if (lit.lamps > 0.4 && s >= 0) {
        const m = q >> 2,
          here = EMIT.has(M[m]),
          trail = !here && (EMIT.has(M[m - W * 4] || 0) || EMIT.has(M[m + W * 4] || 0) || EMIT.has(M[m - W * 8] || 0));
        if ((here || trail) && lattice(((x + slide) / 4) | 0, y * 3 + (F >> 4)) > (here ? 0.3 : 0.62))
          c = mix(c, [255, 176, 92], (here ? 0.6 : 0.36) * lit.lamps * calm);
      }
      /* wind lanes: bands where the mirror breaks */
      const lane = noise(x / 70 + F * 0.004, y / 6.5);
      if (lane > 0.63) {
        c = mix(c, mix(lit.deep, sky, 0.55), 0.34 * (1 - calm * 0.3));
      }
      const run = Math.floor(x / (3 + depth * 9) + lattice(y, 9) * 50),
        r = lattice(run, y);
      if (r > 0.955 - (lane > 0.63 ? 0.09 : 0) && y % 2 === 0) c = mix(c, sky, 0.42);
      else if (r < 0.02) c = mix(c, lit.deep, 0.4);
      /* the sun's own image breaks into strokes with evening sky between them, so it is never mistaken for something moored */
      if (disc) {
        const out = Math.abs(x - sx) / 15,
          cell = lattice(((x + slide + Math.floor(lattice(y, 8) * 7)) / 6) | 0, y * 5 + (F >> 4) * 3);
        if (cell > (y % 2 ? 0.84 : 0.42) + out * 0.34) c = mix(c, [255, 184, 104], 0.8);
      }
      /* the sun's road: a bright thread broken by ripples, wider and thinner as it comes toward us */
      if (!lit.wet && (lit.isDay || lit.moon) && low > 0.05 && y < PIERS) {
        const w = 3 + (y - 188) * 0.1,
          off = Math.abs(x - sx + slide * 0.6) / w;
        if (off < 2.2) {
          const cell = lattice(((x + Math.floor(lattice(y, 5) * 9)) / (2 + depth * 7)) | 0, y + Math.floor(F / 14 + lattice(y, 4) * 3) * 7);
          if (cell > 0.38 + off * 0.34 + depth * 0.5 + (y % 2) * 0.18) c = mix(c, glint, (0.85 - off * 0.22) * low);
        }
      }
      if (n === 0) c = mix(c, lit.deep, 0.35);
      else if (n === 1 && noise(x / 7, y / 3 + F * 0.015) > 0.46) c = mix(c, sky, 0.42);
      const g = Math.min(1, G[i]) * lit.lamps * (r > 0.35 ? 1 : 0.35);
      d[p] = c[0] + 120 * g;
      d[p + 1] = c[1] + 66 * g;
      d[p + 2] = c[2] + 20 * g;
      d[p + 3] = 255;
    }
  }
}
