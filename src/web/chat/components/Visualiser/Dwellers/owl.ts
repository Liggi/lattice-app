import type { Pen } from '../Quayside/surface'
import type { Kind } from './index'
import type { Form, Look, Ramp } from './sculpt'
import { eye } from './shapes'

const white: Ramp = ['#2c3572', '#4a5796', '#7384bb', '#9fb0da', '#c6d4ef', '#e3ecfa', '#f6faff', '#ffffff']
const bar: Ramp = ['#1c2350', '#2a3368', '#3d4a84', '#55659f', '#7284b8', '#94a6d0', '#b4c4e4', '#d4e0f4']
const disc: Ramp = ['#4d4f8c', '#7a7fb4', '#a8b0d6', '#ccd6ee', '#e8effb', '#ffffff', '#ffffff', '#ffffff']
const gold: Ramp = ['#5a3040', '#8a4a3c', '#c07038', '#ea9c3c', '#ffc658', '#ffe08a', '#fff2c0', '#ffffff']
const owlLook: Look = { ramps: [white, bar, disc, gold], outline: '#141a44', sky: [-.4, -.7, .6], low: .2, high: .72, rim: '#ffffff', glow: '#ffbf7a' }
export { owlLook }

/** Rows of dark bars, as each row of feathers shows its ends. */
const rows = (deep: number, wide: number, thick: number) => (x: number, y: number): number => {
  const row = Math.floor(y / deep), n = (x + (row & 1) * wide / 2) / wide, col = Math.floor(n), u = n - col - .5, v = y / deep - row
  // Not every feather has one, and they are not all as wide.
  const odd = Math.abs(Math.sin(row * 12.9 + col * 78.2) * 43758.5) % 1
  return odd > .16 && Math.abs(u) < .24 + odd * .16 && Math.abs(v - .36 - u * u * 2.2) < thick ? 1 : 0
}
/** Sitting up asleep in the snow, its head sunk in its shoulders. `lean` tips the head. */
export function owl(b: number, lean = 0): Form[] {
  const up = b * 2.4, t = lean * 3, breast = rows(11, 14, .17), wing = rows(12, 12, .22), coat = 'down' as const, hy = 45 - up
  return [
    { x: 70, y: 112 - up * .3, z: 0, rx: 54 + up * .5, ry: 62 + up * .4, rz: 40, c: (x, y) => (y > 78 && Math.abs(x - 70) < 46 ? breast(x, y) : 0), group: 1, lie: 1.57, coat, rough: .06 },
    { x: 21, y: 118, z: 20, rx: 21, ry: 58, rz: 26, turn: .16, c: wing, group: 4, lie: 1.7, coat, rough: .1 },
    { x: 119, y: 118, z: 20, rx: 21, ry: 58, rz: 26, turn: -.16, c: wing, group: 5, lie: 1.4, coat, rough: .1 },
    { points: [28 + t, hy - 16, 20 + t, hy - 46, 27 + t, hy - 44, 54 + t, hy - 26, 48 + t, hy - 8], z: 34, rise: 5, soft: 7, c: (x, y) => (y < hy - 34 + (x - 24) * .25 ? 1 : 0), group: 2, lie: 1, coat: 'fur', rough: .3 },
    { points: [112 + t, hy - 16, 120 + t, hy - 46, 113 + t, hy - 44, 86 + t, hy - 26, 92 + t, hy - 8], z: 34, rise: 5, soft: 7, c: (x, y) => (y < hy - 34 - (x - 116) * .25 ? 1 : 0), group: 2, lie: 2.1, coat: 'fur', rough: .3 },
    { x: 70 + t, y: hy, z: 26, rx: 55, ry: 38, rz: 40, c: (_x, y, u, v) => (v < -.42 && rows(8, 9, .2)(_x, y) ? 1 : 0), group: 2, lie: 1.57, coat, rough: .07 },
    ...[-1, 1].map((side): Form => ({ x: 70 + t + side * 21, y: hy + 5 + side * lean * 1.4, z: 50, rx: 23.5, ry: 24, rz: 20, c: (_x, _y, u, v) => (Math.hypot(u, v) > .84 ? 1 : 2), group: 3, lie: side > 0 ? .5 : 2.6, coat: 'fur', rough: .05 })),
    { points: [66 + t, hy + 5, 74 + t, hy + 5, 75 + t, hy + 12, 70 + t, hy + 23, 65 + t, hy + 12], z: 80, rise: 9, soft: 5, c: 3 },
  ]
}
export function owlFace(p: Pen, ox: number, oy: number, k: number, b = 0, lean = 0, awake = 0): void {
  for (const side of [-1, 1]) eye(p, Math.round(ox + (70 + lean * 3 + side * 21) * k), Math.round(oy + (47 - b * 2.4 + side * lean * 1.4) * k), 11 * k, 6 * k, side * -2.5 * k, '#1a1c48', '#8f9cd0', '#ffb93c', awake)
}
export const OWL: Kind = {
  look: owlLook, box: [-14, -10, 154, 176], slow: 6.2, stirs: 3,
  forms: (b, s) => owl(b, Math.sin(s * Math.PI * .5)), face: (p, x, y, k, b, s) => owlFace(p, x, y, k, b, Math.sin(s * Math.PI * .5)),
  parts: [[70, 50, 1.15], [88, 87, 0.72], [48, 64, 1]],
  seats: { harbour: { phone: { x: 6, y: -18, k: 0.86 }, desktop: { x: 60, y: -80, k: 1.26 } }, moon: { phone: { x: 6, y: -3, k: 0.86 }, desktop: { x: 60, y: -74, k: 1.26 } } },
}
