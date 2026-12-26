import type { Pen } from '../Quayside/surface'
import type { Form, Lump } from './sculpt'

/** A smooth run through points of x, y, radius and height, as rounded forms close enough to join: a neck, an arm, a tail. */
export function chain(points: readonly (readonly [x: number, y: number, r: number, z: number])[], of: Omit<Lump, 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz'>, tight = .34): Form[] {
  const out: Form[] = [], last = points.length - 1
  const bend = (a: number, b: number, c: number, d: number, t: number): number => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
  for (let i = 0; i < last; i++) {
    const [a, b, c, d] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(last, i + 2)]]
    const n = Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / (Math.min(b[2], c[2]) * tight)))
    for (let j = 0; j < n + (i === last - 1 ? 1 : 0); j++) {
      const t = j / n, [x, y, r, z] = [0, 1, 2, 3].map((e) => bend(a[e], b[e], c[e], d[e], t)), u = Math.min(1, t + .02), v = Math.max(0, t - .02)
      const lie = Math.atan2(bend(a[1], b[1], c[1], d[1], u) - bend(a[1], b[1], c[1], d[1], v), bend(a[0], b[0], c[0], d[0], u) - bend(a[0], b[0], c[0], d[0], v))
      out.push({ lie, ...of, x, y, z, rx: Math.max(.6, r), ry: Math.max(.6, r), rz: Math.max(.6, r) })
    }
  }
  return out
}
/** An eye shut in a curve, or as far open as `awake` says. `slope` lifts its outer end. */
export function eye(p: Pen, cx: number, cy: number, half: number, deep: number, slope: number, ink: string, under: string, iris: string, awake = 0): void {
  const w = Math.max(1, Math.round(half / 5))
  for (let i = -Math.round(half); i <= half; i++) {
    const u = i / half, base = cy + slope * u, y = base + (1 - u * u) * deep
    if (awake > 0) {
      const top = base - (1 - u * u) * deep * 1.5 * awake, h = Math.round(y - top)
      p.r(cx + i, top, 1, h + 1, ink)
      if (h > 2 && Math.abs(u) < .72) p.r(cx + i, top + w, 1, h - w, iris)
      if (h > 2 && Math.abs(u) < .24) p.r(cx + i, top + w, 1, h - w, ink)
    }
    p.r(cx + i, y, 1, w, ink)
    if (!awake && Math.abs(u) < .8) p.r(cx + i, y + w, 1, 1, under)
  }
}
