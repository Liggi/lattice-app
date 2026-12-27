import { blooms, tree, tuft } from '../Quayside/garden'
import { type Pen } from '../Quayside/surface'
import type { Kind } from './index'
import type { Form, Look, Ramp } from './sculpt'
import { chain, eye } from './shapes'

const shell: Ramp = ['#2c2a3a', '#4a3c40', '#6f5444', '#96724a', '#bd9456', '#dcb768', '#f2d888', '#fff2ba']
const seam: Ramp = ['#1f2a34', '#2c4438', '#3d5f3e', '#557d46', '#72994e', '#94b65a', '#b8d270', '#dcec98']
const moss: Ramp = ['#1c3a3c', '#27543f', '#377344', '#4f944a', '#6fb350', '#94cd5c', '#bde47a', '#e4f8a8']
const skin: Ramp = ['#2c3a4c', '#3f5f5c', '#578064', '#76a06a', '#9cc078', '#c4dc90', '#e6f0b4', '#fbfcdc']
const dim: Ramp = ['#1c2036', '#232a3e', '#2c3646', '#35434e', '#3f5054', '#4a5d5a', '#586c60', '#687c66']
const tortoiseLook: Look = { ramps: [shell, seam, moss, skin, dim], outline: '#24283a', sky: [-.4, -.75, .55], low: .2, high: .72, rim: '#fff6c0' }
export { tortoiseLook }

const X = 108, Y = 88, RX = 88, RY = 80
/** Which part of a plate is here: the plates are six-sided and shrink towards the edges of the dome. */
function plate(x: number, y: number): number {
  const u = (x - X) / RX, v = (y - Y) / RY, q = Math.min(.98, Math.hypot(u, v)), a = Math.asin(q) / (q || 1), s = u * a * 2.1, t = v * a * 2.1 + .32
  // The two nearest centres of a six-sided grid say how close this is to a seam.
  let first = 9, second = 9
  for (let row = -4; row <= 1; row++) for (let col = -4; col <= 4; col++) { const d = Math.hypot(s - (col + (row & 1) / 2) * .82, t - row * .7); if (d < first) { second = first; first = d } else if (d < second) second = d }
  const gap = second - first
  if (y > Y + 16) return 4
  return y < 34 + Math.sin(x * .23) * 5 + Math.sin(x * .61) * 2.5 ? 2 : gap < .09 ? 1 : gap > .24 && gap < .3 ? 1 : 0
}
/** Settled down for a sleep so long that a tree has grown on it. */
export function tortoise(b: number, out = 0): Form[] {
  const up = b * 1.8, coat = 'hide' as const, reach = out * 3
  return [
    { x: X, y: Y - up, z: 10, rx: RX, ry: RY, rz: 60, c: plate, group: 1, coat: 'plain' },
    // The turned-up edge of the shell.
    ...Array.from({ length: 41 }, (_, i): Form => { const a = (i / 40 - .5) * 2.7, x = X + Math.sin(a) * 95, y = Y + 9 + Math.cos(a) * 13 - up * .6; return { x, y, z: 74 + Math.cos(a) * 26, rx: 7.5, ry: 6.6, rz: 7, c: i % 4 === 0 ? 1 : 0, group: 20, coat: 'plain' } }),
    // Its feet, and the head on its long neck.
    { x: 60, y: 114, z: 62, rx: 24, ry: 17, rz: 24, c: 3, group: 3, coat }, { x: 160, y: 114, z: 62, rx: 24, ry: 16, rz: 24, c: 3, group: 4, coat },
    ...chain([[46, 90, 19, 84], [26 - reach * .5, 87, 18, 90], [8 - reach, 82 + b, 17, 94]], { c: 3, group: 5, coat }, .3),
    { x: -6 - reach, y: 76 + b, z: 98, rx: 28, ry: 24, rz: 24, c: 3, group: 5, coat, lie: .2 }, { x: -22 - reach, y: 84 + b, z: 100, rx: 18, ry: 15, rz: 18, c: 3, group: 5, coat, lie: .2 },
  ]
}
export function tortoiseFace(p: Pen, ox: number, oy: number, k: number, b = 0, out = 0): void {
  const at = (x: number, y: number): [number, number] => [Math.round(ox + (x - out * 3) * k), Math.round(oy + (y + b) * k)], ink = '#24283a', w = Math.max(1, Math.round(k))
  const [ex, ey] = at(-10, 71); eye(p, ex, ey, 8.5 * k, 5 * k, -k, ink, '#eef0c4', '#ffd24a')
  let was: [number, number] | null = null
  for (let i = 0; i <= 14; i++) { const u = i / 14, to = at(-39 + u * 37, 87 + Math.sin(u * 3) * 3 - u * u * 4); if (was) p.line(...was, ...to, ink, w); was = to }
  const [nx, ny] = at(-35, 79); p.r(nx, ny, Math.max(1, 1.6 * k), w, ink); const [cx, cy] = at(6, 82); p.oval(cx, cy, 4 * k, 2.4 * k, '#f09a8a88')
  // The garden on its back, which goes up and down with its breath.
  const top = (x: number): number => Y - b * 1.8 - RY * Math.sqrt(Math.max(0, 1 - ((x - X) / RX) ** 2)), on = (x: number, dy = 0): [number, number] => [Math.round(ox + x * k), Math.round(oy + (top(x) + dy) * k)]
  tree(p, ...on(122, 5), 25 * k, 4); tree(p, ...on(84, 5), 15 * k, 0)
  for (const [x, dy, size, tone] of [[58, 6, 6, 0], [68, 9, 7, 1], [100, 8, 6, 0], [142, 8, 8, 0], [152, 10, 6, 1], [160, 8, 5, 0]] as const) tuft(p, ...on(x, dy), size * k, tone)
  blooms(p, ...on(104, 14), 15 * k, true); blooms(p, ...on(62, 19), 12 * k, false); blooms(p, ...on(136, 21), 13 * k, true)
}
export const TORTOISE: Kind = {
  look: tortoiseLook, box: [-46, -58, 212, 134], slow: 8, stirs: 3,
  forms: (b, s) => tortoise(b, Math.sin(s * Math.PI * .5)), face: (p, x, y, k, b, s) => tortoiseFace(p, x, y, k, b, Math.sin(s * Math.PI * .5)),
  parts: [[36, 33, 0.75], [83, 24, 0.58], [60, 38, 0.66]],
  seats: { harbour: { phone: { x: 30, y: 22, k: 0.64 }, desktop: { x: 72, y: -34, k: 1.14 } }, moon: { phone: { x: 30, y: 37, k: 0.64 }, desktop: { x: 72, y: -28, k: 1.14 } } },
}
