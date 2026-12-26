import { paperLantern } from '../Elsewhere/lands'
import type { Pen } from '../Quayside/surface'
import type { Kind } from './index'
import type { Form, Look, Ramp } from './sculpt'
import { chain, eye } from './shapes'

const coral: Ramp = ['#3a1050', '#6a1c62', '#9c2c6c', '#cc4470', '#ee6876', '#ff9484', '#ffbf9c', '#ffe6c4']
const under: Ramp = ['#5a2464', '#8c3c78', '#bc6488', '#e08e9c', '#f6b6b0', '#ffd6c8', '#ffeee0', '#ffffff']
const spot: Ramp = ['#4a1258', '#8a2470', '#c04078', '#ee6c7c', '#ff9a86', '#ffc49c', '#ffe4bc', '#fff8dc']
const octopusLook: Look = { ramps: [coral, under, spot], outline: '#1f0a3a', sky: [-.35, -.75, .6], low: .16, high: .74, rim: '#ffe0c8', glow: '#ff9ad8' }
export { octopusLook }

type Arm = readonly (readonly [number, number, number, number])[]
/** Its arms, from the ones behind to the ones in front. The last few points of each curl. */
const arms = (b: number, curl: number): Arm[] => { const c = curl * 4, s = b * 1.5; return [
  [[52, 84, 13, 10], [22, 78, 11, 12], [-4, 58 - s, 9, 14], [-14, 32 - s - c, 7, 16], [-2, 16 - c, 5.5, 18], [11, 22 - c, 4.4, 20], [9, 34 - c, 3.2, 22]],
  [[112, 84, 13, 10], [144, 80, 11.5, 12], [170, 62 + s, 9.5, 14], [182, 36 + s + c, 7, 16], [172, 18 + c, 5.5, 18], [159, 24 + c, 4.4, 20], [161, 36 + c, 3.2, 22]],
  [[60, 92, 14, 30], [34, 100, 12.5, 34], [6, 104, 10.5, 38], [-18, 98 + s, 8, 40], [-28, 84 + s, 6, 42], [-18, 76 + s, 4.6, 44], [-10, 84 + s, 3.4, 46]],
  [[104, 92, 14, 30], [130, 101, 12.5, 34], [158, 105, 10.5, 38], [182, 97 - s, 8, 40], [190, 82 - s, 6, 42], [180, 75 - s, 4.6, 44], [172, 83 - s, 3.4, 46]],
  [[72, 94, 13, 46], [58, 108, 12, 50], [38, 117, 10, 54], [20, 113, 7.5, 56], [18, 102, 5.4, 58], [28, 99, 4, 60]],
  [[94, 94, 13, 46], [108, 109, 12, 50], [130, 117, 10, 54], [148, 112, 7.5, 56], [149, 101, 5.4, 58], [139, 99, 4, 60]],
] }
/** Which side of each arm its suckers are on. */
const SIDE = [1, -1, 1, -1, 1, -1]
export function octopus(b: number, curl = 0): Form[] {
  const up = b * 2.6, coat = 'hide' as const, speckled = (x: number, y: number): number => (Math.sin(x * .41 + 2) * Math.sin(y * .47 + x * .13) > .72 ? 2 : 0)
  return [
    ...arms(b, curl).flatMap((arm, i) => chain(arm, { c: (_x, _y, _u, v) => (v * SIDE[i] > .42 ? 1 : 0), group: 10 + i, coat, lie: 0 }, .28).map((form, n, all) => {
      // Each piece is turned the way its arm runs there, so that the pale side stays underneath.
      if ('points' in form) return form
      const next = all[Math.min(all.length - 1, n + 1)], last = all[Math.max(0, n - 1)]
      return 'points' in next || 'points' in last ? form : { ...form, turn: Math.atan2(next.y - last.y, next.x - last.x) }
    })),
    { x: 86, y: 18 - up, z: 40, rx: 50 + b, ry: 43 + b, rz: 42, turn: .18, c: speckled, group: 1, coat, lie: .3 },
    { x: 82, y: 58 - up * .5, z: 46, rx: 38, ry: 30, rz: 34, c: speckled, group: 1, coat },
    { x: 82, y: 82, z: 40, rx: 40, ry: 22, rz: 30, c: 0, group: 1, coat },
    { x: 57, y: 60 - up * .4, z: 66, rx: 15, ry: 13, rz: 16, c: 0, group: 2, coat }, { x: 107, y: 60 - up * .4, z: 66, rx: 15, ry: 13, rz: 16, c: 0, group: 3, coat },
  ]
}
export function octopusFace(p: Pen, ox: number, oy: number, k: number, b = 0, curl = 0, awake = 0): void {
  const at = (x: number, y: number): [number, number] => [Math.round(ox + x * k), Math.round(oy + y * k)]
  arms(b, curl).forEach((arm, i) => {
    for (const form of chain(arm, { c: 0 }, .95).slice(i > 3 ? 1 : 2)) {
      if ('points' in form || form.rx < 3.6) continue
      const lie = form.lie ?? 0, [x, y] = at(form.x - Math.sin(lie) * form.rx * .62 * SIDE[i], form.y + Math.cos(lie) * form.rx * .62 * SIDE[i]), r = Math.max(1, form.rx * .24 * k)
      p.oval(x, y, r, r * .85, '#a8487c'); if (r > 1.4) p.oval(x, y, r - 1, Math.max(1, r * .85 - 1), '#fff0e4')
    }
  })
  for (const side of [-1, 1]) { const [x, y] = at(82 + side * 25, 59 - b); eye(p, x, y, 8.5 * k, 4.6 * k, 0, '#260a3c', '#ffc0a0', '#ffe08a', awake) }
  for (const side of [-1, 1]) { const [x, y] = at(82 + side * 15, 73 - b); p.oval(x, y, 5 * k, 2.6 * k, '#ff5a8a70') }
  // Four of its arms hold up lights for the people working.
  const reds = ['#ff4a8a', '#ff9cba', '#fff0e8'] as const, golds = ['#ffa83c', '#ffdc88', '#fffbe0'] as const, violets = ['#b058ff', '#dcaaff', '#fff0ff'] as const
  for (const [n, set, size] of [[0, golds, 13], [1, reds, 13], [2, violets, 11], [3, golds, 11]] as const) { const arm = arms(b, curl)[n], [ax, ay] = arm[arm.length - 1], [x, y] = at(ax, ay); paperLantern(p, x, y + Math.round((size + 3) * k), Math.max(5, Math.round(size * k)), set, .3) }
}
export const OCTOPUS: Kind = {
  look: octopusLook, box: [-42, -34, 206, 134], slow: 6, stirs: 2,
  forms: (b, s) => octopus(b, Math.sin(s * Math.PI * .5)), face: (p, x, y, k, b, s) => octopusFace(p, x, y, k, b, Math.sin(s * Math.PI * .5)),
  parts: [[82, 62, 0.9], [82, 31, 0.62], [42, 52, 0.78]],
  seats: { harbour: { phone: { x: 16, y: 4, k: 0.76 }, desktop: { x: 66, y: -44, k: 1.22 } }, moon: { phone: { x: 16, y: 19, k: 0.76 }, desktop: { x: 66, y: -38, k: 1.22 } } },
}
