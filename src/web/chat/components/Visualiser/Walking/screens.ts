/** The shape of everything someone can walk behind, taken from the way it is drawn. */
import type { Screen } from '../Crew/cast';
import { studio, surface } from '../Quayside/paint';
import type { Ground } from './ground';

/** Shadows and lamplight are fainter than this, and hide nobody. */
const SOLID = 200;
const made = new Map<Ground, Screen[]>();

export function screensOf(ground: Ground): readonly Screen[] {
  const known = made.get(ground);
  if (known) return known;
  const out: Screen[] = [];
  for (const { draw, y1 } of ground.things) {
    if (!draw) continue;
    const { p, padX, padY } = studio(ground.phone);
    draw(p);
    const { data } = p.g.getImageData(0, 0, p.w, p.h);
    let [left, top, right, bottom] = [p.w, p.h, -1, -1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (data[(y * p.w + x) * 4 + 3] >= SOLID) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    if (right < 0) continue;
    const [w, h] = [right - left + 1, bottom - top + 1], shape = surface(w, h), image = new ImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[((y + top) * p.w + x + left) * 4 + 3] >= SOLID) image.data.set([255, 255, 255, 255], (y * w + x) * 4);
    shape.g.putImageData(image, 0, 0);
    out.push({ y: y1, x0: left - padX, y0: top - padY, shape });
  }
  made.set(ground, out);
  return out;
}
