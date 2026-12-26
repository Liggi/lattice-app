import type { Ctx, Light } from './types';
import { ABOVE, BAYER, TALL, W, canvasOf, clamp, mix, noise } from './engine';

/* ---- cloud among the peaks, mist in the trees ---- */
export function lowCloud(g: Ctx, lit: Light, F: number, which: number): OffscreenCanvas {
  // which: 0 over the peaks, 1 along the forest
  const k =
      lit.weather === 'rain'
        ? 1
        : lit.weather === 'snow'
          ? 0.9
          : lit.weather === 'cloud'
            ? 0.5
            : 0.85 * clamp(1 - Math.abs(lit.e - 0.45) / 1.2),
    [a, b] = lit.cloud,
    im = new ImageData(W, TALL),
    d = im.data,
    drift = Math.floor(F * (which ? 0.05 : 0.035) * 4) / 4;
  const y0 = which ? 150 : -ABOVE,
    y1 = which ? 216 : 150;
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < W; x++) {
      let v;
      if (!which) {
        const roof =
          (lit.weather === 'cloud' ? 70 : 84) +
          30 * (noise((x + drift) / 64, 2) - 0.5) * 2 +
          15 * (noise((x + drift * 1.4) / 21, y / 10) - 0.5) * 2;
        v =
          clamp((roof - y) / 24 + 0.12) +
          clamp(0.9 - Math.abs(y - 128 - 16 * (noise((x - drift) / 90, 7) - 0.5) * 2) / 12) *
            clamp((noise((x - drift * 1.6) / 48, y / 8 + 3) - 0.4) * 5) *
            k;
      } else {
        const band = 176 + 13 * Math.sin(x * 0.012 + 1) + 10 * (noise((x + drift) / 40, 4) - 0.5) * 2;
        v =
          clamp(1 - Math.abs(y - band) / (8 + 6 * noise(x / 50, 9))) * clamp((noise((x + drift * 1.5) / 34, y / 6) - 0.4) * 4.2) * k * 0.85;
      }
      const q = Math.floor(clamp(v) * 5 + BAYER[(y & 3) * 4 + (x & 3)] * 0.55) / 5;
      if (q <= 0) continue;
      const c = mix(b, a, which ? 0.8 : clamp(0.3 + (Math.round(noise((x + drift) / 34, (y + 5) / 9) * 5) / 5) * 0.75)),
        p = ((y + ABOVE) * W + x) * 4;
      d[p] = c[0];
      d[p + 1] = c[1];
      d[p + 2] = c[2];
      d[p + 3] = q * (which ? 170 : 228);
    }
  }
  const el = canvasOf(W, TALL);
  el.getContext('2d')!.putImageData(im, 0, 0);
  return el;
}
