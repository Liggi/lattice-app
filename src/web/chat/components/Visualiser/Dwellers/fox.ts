import type { Pen } from '../Quayside/surface'
import type { Kind } from './index'
import type { Form, Look, Ramp } from './sculpt'

const orange: Ramp = ['#2b1230', '#5a1d38', '#8c2f35', '#bf4a2f', '#e2682c', '#f58a3a', '#ffae59', '#ffd28a']
const cream: Ramp = ['#6a4450', '#a0705c', '#c8986e', '#e6bc8c', '#f1cfa6', '#ffe8c4', '#fff6e0', '#fffdf2']
const dark: Ramp = ['#170e22', '#24142c', '#331b33', '#482438', '#5f2f3b', '#7a4040', '#95534a', '#b06a55']
const inner: Ramp = ['#3a1a34', '#5e2a40', '#85404b', '#a95a56', '#c67a69', '#dc9a84', '#ecb8a0', '#f6d1bd']

export const foxLook: Look = { ramps: [orange, cream, dark, inner], outline: '#1d1029', sky: [-.35, -.75, .62], low: .17, high: .74, rim: '#ffd59a', glow: '#ff9a4c' }
const wander = (x: number, y: number): number => Math.sin(y * 1.9) * 1.6 + Math.sin(y * .7 + x * .4) * 2.4

/** Curled up on a hillside with its nose in its tail. `b` is how full of breath it is, and `ear` how far one of them has turned. */
export function fox(b: number, ear = 0): Form[] {
  const up = b * 2.2, coat = 'fur' as const
  const tail: [x: number, y: number, r: number][] = [[198, 62, 14], [190, 76, 17], [171, 86, 18.5], [150, 91, 19], [128, 92, 18.5], [107, 91, 17], [88, 90, 15], [71, 88, 12], [57, 85, 8]]
  return [
    { x: 126, y: 50 - up * .6, z: 0, rx: 80, ry: 44 + up, rz: 44, c: 0, group: 1, lie: .25, coat, rough: .1 },
    { x: 166, y: 55 - up * .3, z: 16, rx: 40, ry: 33 + up * .5, rz: 36, turn: .25, c: 0, group: 1, lie: .7, coat, rough: .1 },
    { x: 94, y: 60, z: 18, rx: 34, ry: 28, rz: 30, c: 0, group: 1, lie: -.5, coat, rough: .1 },
    // The far ear, the near one, and what is inside them.
    { points: [36, 42, 25, 6, 28, 1, 33, 3, 60, 27, 58, 40], z: 62, rise: 5, soft: 7, c: (x, y) => (y < 13 + wander(x, y) * .5 ? 2 : 0), lie: 1.3, coat, rough: .1 },
    { points: [38, 38, 31, 12, 35, 11, 53, 29, 50, 38], z: 68, rise: 2, soft: 5, c: 3, lie: 1.2, coat },
    { points: [70 + ear, 28, 91 + ear * 3, -2, 97 + ear * 3, -4, 99 + ear * 3, 2, 96 + ear, 42, 82, 44], z: 62, rise: 5, soft: 7, c: (x, y) => (y < 9 + wander(x, y) * .5 ? 2 : 0), lie: 1.8, coat, rough: .1 },
    { points: [77 + ear, 31, 91 + ear * 3, 7, 94 + ear * 3, 8, 91 + ear, 40], z: 68, rise: 2, soft: 5, c: 3, lie: 1.8, coat },
    // A broad brow, ruffs at the cheeks, and the muzzle down on the tail.
    { x: 66, y: 45, z: 58, rx: 31, ry: 20, rz: 24, c: (_x, _y, u, v) => (v > .3 && Math.abs(u) > .3 ? 1 : 0), group: 3, lie: -.05, coat, rough: .16 },
    { x: 43, y: 54, z: 54, rx: 15, ry: 11, rz: 14, turn: .5, c: 1, group: 3, lie: 2.6, coat, rough: .5 },
    { x: 89, y: 55, z: 54, rx: 16, ry: 11, rz: 14, turn: -.5, c: 1, group: 3, lie: .5, coat, rough: .5 },
    { x: 65, y: 59, z: 70, rx: 15, ry: 14, rz: 18, c: (x, y) => (y > 56 + Math.abs(x - 65) * -.55 + wander(x, y) * .4 + 5 ? 1 : 0), group: 3, lie: 1.45, coat: 'down' },
    ...tail.map(([x, y, r], i): Form => ({ x, y, z: 66 + i * 1.5, rx: r * 1.12, ry: r, rz: r, c: (px, py) => (px < 94 + wander(px, py) * 1.3 ? 1 : 0), group: 2, lie: i < 2 ? .9 : i < 6 ? .1 : -.2, coat, rough: .22 })),
  ]
}

/** Asleep, unless `awake` says how far its eyes are open. */
export function foxFace(p: Pen, ox: number, oy: number, k: number, _b = 0, _ear = 0, awake = 0): void {
  const at = (x: number, y: number): [number, number] => [Math.round(ox + x * k), Math.round(oy + y * k)], w = Math.max(1, Math.round(k * 1.4))
  const ink = '#26112c', shine = '#fff1d2'
  for (const side of [-1, 1]) {
    // Each eye slopes down to the nose, shut in a long curve.
    const [cx, cy] = at(65 + side * 14.5, 46), half = 7 * k
    for (let i = -half; i <= half; i++) {
      const u = i / half, y = cy + side * -u * 2 * k + (1 - u * u) * 3.4 * k
      if (awake > 0) {
        const top = cy + side * -u * 2 * k - (1 - u * u) * 4 * k * awake
        p.r(cx + i, top, 1, y - top + 1, ink)
        if (Math.abs(u) < .62) p.r(cx + i, top + 1, 1, Math.max(1, y - top - 1), '#ffc84a')
        if (Math.abs(u) < .2) p.r(cx + i, top + 1, 1, Math.max(1, y - top - 1), '#1a0f25')
      }
      p.r(cx + i, y, 1, w, ink)
      if (awake === 0 && Math.abs(u) < .8) p.r(cx + i, y + w, 1, 1, '#ffbe7488')
    }
    const [tx, ty] = at(65 + side * 21.5, 45); p.r(tx - (side < 0 ? w : 0), ty, w + 1, w, ink)
  }
  const [nx, ny] = at(65, 63), r = 4.2 * k
  p.oval(nx, ny, r, r * .74, ink); p.oval(nx - r * .25, ny - r * .3, r * .4, Math.max(1, r * .2), '#8b5a72'); p.px(nx - Math.round(r * .3), ny - Math.round(r * .4), shine)
}

export const FOX: Kind = {
  look: foxLook, box: [14, -10, 226, 122], slow: 5.4, stirs: 3,
  forms: (b, s) => fox(b, Math.sin(s * Math.PI * .5) * 3),
  face: (p, x, y, k, b) => foxFace(p, x, y, k, b),
  parts: [[78, 50, 1.15], [120, 31, 0.7], [92, 58, 1]],
  seats: { harbour: { phone: { x: -17, y: 2, k: 0.86 }, desktop: { x: -6, y: -58, k: 1.5 } }, moon: { phone: { x: -17, y: 17, k: 0.86 }, desktop: { x: -6, y: -52, k: 1.5 } } },
  lamps: { colour: '#ff8a3a', at: [[110, 106, 60], [40, 96, 40], [180, 100, 50]] },
}
