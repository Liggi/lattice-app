import type { Pen } from '../Quayside/surface'
import type { Kind } from './index'
import type { Form, Look, Ramp } from './sculpt'
import { chain, eye } from './shapes'

const back: Ramp = ['#0b1c44', '#12305f', '#1b4a80', '#286a9c', '#3f8fb4', '#62b4c4', '#96d8d2', '#d0f6e6']
const belly: Ramp = ['#5a7f98', '#84a8b0', '#aaccc6', '#c8e2d4', '#e0f2de', '#f2fbe8', '#fffef0', '#ffffff']
const groove: Ramp = ['#24466a', '#335d7e', '#467790', '#5e90a2', '#7aa9b2', '#98c0c2', '#b8d6d0', '#d8ece0']
const whaleLook: Look = { ramps: [back, belly, groove], outline: '#081430', sky: [-.25, -.8, .55], low: .16, high: .74, rim: '#a9f0e4', glow: '#ffbf80' }
export { whaleLook }

/** Swimming through the air from right to left. `beat` lifts its tail. */
export function whale(b: number, beat = 0): Form[] {
  const lift = (b - .5) * 5 + beat * 4, coat = 'hide' as const
  // Where its pale underside begins, and the long folds in it.
  const skin = (x: number, y: number): number => { const line = 62 + Math.max(0, (x - 40) * .09) - Math.max(0, x - 118) * .34 + Math.max(0, x - 132) ** 2 * .0125 + Math.sin(x * .3) * .8; return y < line || x > 178 ? 0 : (y - line) % 5.4 < 1.7 && x < 150 ? 2 : 1 }
  return [
    ...chain([[30, 52, 20, 0], [62, 50, 32, 0], [100, 50, 35, 0], [138, 50, 28, 0], [170, 46, 18, 0], [198, 37 - lift * .3, 10, 0], [220, 26 - lift * .7, 6, 0], [232, 18 - lift, 4.5, 0]], { c: skin, group: 1, coat }, .3),
    // The long lower jaw.
    ...chain([[14, 60, 9, 6], [36, 65, 15, 7], [70, 70, 18, 8], [104, 72, 15, 4]], { c: skin, group: 1, coat, lie: .1 }, .3),
    { points: [228, 22 - lift, 226, 12 - lift, 236, -4 - lift * 1.2, 254, -13 - lift * 1.5, 262, -10 - lift * 1.5, 252, 6 - lift, 243, 14 - lift, 256, 15 - lift, 272, 24 - lift * .8, 274, 30 - lift * .8, 256, 30 - lift, 238, 26 - lift], z: 6, rise: 5, soft: 6, c: 0, group: 3, coat },
    { points: [150, 27, 158, 13, 169, 9, 167, 16, 172, 31], z: 8, rise: 4, soft: 5, c: 0, group: 1, coat },
    // The near fin, trailing.
    { points: [84, 74, 100, 71, 116, 84 + lift * .6, 128, 101 + lift, 130, 110 + lift, 122, 108 + lift, 104, 97 + lift * .6, 88, 86], z: 42, rise: 7, soft: 8, c: (x, y) => (y - x * .8 > 9 + lift * .3 ? 1 : 0), group: 2, coat, lie: .9 },
  ]
}
export function whaleFace(p: Pen, ox: number, oy: number, k: number): void {
  const at = (x: number, y: number): [number, number] => [Math.round(ox + x * k), Math.round(oy + y * k)]
  // The mouth runs back from the nose and dips under the eye.
  let was: [number, number] | null = null
  for (let i = 0; i <= 22; i++) { const u = i / 22, to = at(9 + u * 58, 54 + Math.sin(u * 2.6) * -3.5 + u * u * 15); if (was) p.line(...was, ...to, '#081430', Math.max(1, Math.round(k))); was = to }
  const [ex, ey] = at(73, 60); eye(p, ex, ey, 5 * k, 3 * k, k, '#06102a', '#7cd0cc', '#bff')
  for (const [x, y, r] of [[20, 43, 1.6], [27, 39, 1.3], [35, 37, 1.5], [44, 36, 1.2], [16, 48, 1.2], [90, 24, 1.8], [96, 22, 1.2], [118, 26, 1.6], [180, 39, 1.3]]) { const [a, c] = at(x, y); p.oval(a, c, Math.max(1, r * k), Math.max(1, r * k * .8), '#8fd8d0'); p.px(a, c + 1, '#1f5e8e') }
}
export const WHALE: Kind = {
  look: whaleLook, box: [-26, -34, 298, 122], slow: 7.4, stirs: 4, drift: 2, swims: 73,
  forms: (b, s) => whale(b, Math.sin(s * Math.PI * .5)), face: (p, x, y, k) => whaleFace(p, x, y, k),
  parts: [[66, 56, 0.95], [142, 44, 0.52], [92, 50, 0.75]],
  seats: { harbour: { phone: { x: 6, y: -13, k: 0.76 }, desktop: { x: 18, y: -74, k: 1.34 } }, moon: { phone: { x: 6, y: -6, k: 0.76 }, desktop: { x: 18, y: -78, k: 1.34 } } },
  lamps: { colour: '#ffae66', at: [[70, 88, 50], [130, 80, 40]] },
}
