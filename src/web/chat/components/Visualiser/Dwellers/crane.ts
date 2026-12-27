import type { Pen } from '../Quayside/surface'
import type { Kind } from './index'
import type { Form, Look, Ramp } from './sculpt'
import { chain, eye } from './shapes'

const white: Ramp = ['#6a5078', '#94748c', '#bc9aa0', '#dcc0b4', '#f2ddc8', '#fff2de', '#fffbf0', '#ffffff']
const black: Ramp = ['#150f26', '#1c142e', '#261a38', '#322342', '#43304e', '#5a425c', '#785a6a', '#a07c80']
const red: Ramp = ['#6a1c34', '#90263a', '#b83240', '#dc4644', '#f46850', '#ff8f68', '#ffb88c', '#ffe0b8']
const leg: Ramp = ['#2a2038', '#3c2e46', '#524052', '#6c5660', '#887070', '#a48c80', '#c4ac94', '#e4ccac']
const craneLook: Look = { ramps: [white, black, red, leg], outline: '#3a2848', sky: [-.35, -.7, .62], low: .24, high: .7, rim: '#fffbe4' }
export { craneLook }

/** Asleep on one leg, taller than the houses. `sway` moves its long neck. */
export function crane(b: number, sway = 0): Form[] {
  const up = b * 1.6, s = sway * 3 + b * .8, coat = 'down' as const
  return [
    // The leg it stands on, and the one drawn up.
    ...chain([[104, 62, 5, 4], [103, 84, 3.4, 4], [102, 98, 4.6, 5], [102, 104, 3.2, 4], [101, 146, 3, 4]], { c: 3, group: 1, coat: 'plain' }, .8),
    ...chain([[84, 60, 5, 10], [70, 74, 3.4, 12], [64, 80, 4.4, 13], [74, 84, 2.8, 12], [92, 88, 2.6, 11]], { c: 3, group: 2, coat: 'plain' }, .8),
    { x: 96, y: 40 - up * .3, z: 10, rx: 48, ry: 27 + up * .5, rz: 26, turn: .16, c: 0, group: 3, coat, lie: .2, rough: .06 },
    { x: 66, y: 34 - up * .3, z: 14, rx: 24, ry: 19 + up * .4, rz: 22, turn: -.4, c: 0, group: 3, coat, lie: -.6 },
    // Long black feathers falling over its tail.
    ...[[150, 78, 0], [160, 70, 1], [164, 58, 2], [157, 46, 3]].map(([x, y, i]): Form => ({ points: [112 + i * 4, 30 + i * 2, 136 + i * 3, 34 + i * 2, x, y, x - 5, y + 2, 128 + i * 2, 56 - i * 3, 108 + i * 4, 48 - i * 3], z: 34 - i * 2, rise: 5, soft: 5, c: 1, group: 5 + i, lie: .8 - i * .15, coat: 'fur', rough: .12 })),
    { points: [68, 28, 96, 20, 126, 32, 140, 46, 116, 55, 90, 52, 72, 42], z: 36, rise: 7, soft: 9, c: (x, y) => ((x * .5 + y) % 9 < 1.4 && x > 82 ? 3 : 0) && 0, group: 9, lie: .3, coat: 'fur', rough: .12 },
    ...chain([[62, 30, 14, 20], [44, 14, 10, 22], [36 + s * .3, -8, 7.4, 24], [44 + s * .8, -28, 6.6, 26], [40 + s, -44, 6.8, 28]], { c: (_x, y) => (y < 4 ? 1 : 0), group: 10, coat }, .3),
    { x: 34 + s, y: -47, z: 30, rx: 12, ry: 9.4, rz: 11, turn: .3, c: (_x, _y, u, v) => (v < .05 && u < .7 ? 2 : u > .1 ? 0 : 1), group: 11, coat },
    { points: [26 + s, -48, 27 + s, -40, 12 + s, -28, 1 + s, -20, 0 + s, -21, 8 + s, -32], z: 34, rise: 5, soft: 4, c: 3, group: 12 },
  ]
}
export function craneFace(p: Pen, ox: number, oy: number, k: number, b = 0, sway = 0, awake = 0): void {
  const s = sway * 3 + b * .8; eye(p, Math.round(ox + (32 + s) * k), Math.round(oy - 46 * k), 3.6 * k, 2.2 * k, -k * .6, '#1a1028', '#e8c8c0', '#ffd050', awake)
}
export const CRANE: Kind = {
  look: craneLook, box: [-6, -64, 172, 152], slow: 6.6, stirs: 2,
  forms: (b, s) => crane(b, Math.sin(s * Math.PI * .5)), face: (p, x, y, k, b, s) => craneFace(p, x, y, k, b, Math.sin(s * Math.PI * .5)),
  parts: [[52, 18, 0.82], [83, 52, 0.64], [62, 28, 0.72]],
  seats: { harbour: { phone: { x: 9, y: 17, k: 0.63 }, desktop: { x: 70, y: -25, k: 1.06 } }, moon: { phone: { x: 9, y: 32, k: 0.63 }, desktop: { x: 70, y: -19, k: 1.06 } } },
}
