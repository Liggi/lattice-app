/**
 * The shuttle's door. It is a piece of the ship in two halves: the big side
 * window swings up on its roof line, and the hull below it folds out and down
 * to be the steps. Shut, they are the ship's own pixels and a seam.
 *
 * All of this is in the ship's own pixels from its middle, at the size it is
 * drawn at.
 */
import { type Pen, light } from '../Quayside/paint'
import { bone, cream, dark, glaze, sun, tide } from './quarry'

/** How far each part has gone, from 0 for shut to 1 for open. `steps` slide out of the lower half once it is down. `lit` is the light in the seam and in the cabin. */
export interface Door { lit: number; top: number; bottom: number; steps: number }

interface Size {
  /** The sides of the doorway, its lintel and sill, and where its two halves meet. */
  left: number; right: number; lintel: number; sill: number; split: number
  /** How far down the picture the foot of the steps is from the sill. */
  reach: number
}
const DESKTOP: Size = { left: -30, right: -10, lintel: -20, sill: 16, split: 2, reach: 31 }
const PHONE: Size = { left: -23, right: -6, lintel: -15, sill: 12, split: 1, reach: 24 }
export const doorway = (phone: boolean): Size => (phone ? PHONE : DESKTOP)

const seam = '#5b2138'
/** What shows of the door when it is shut. */
export function paintSeam(p: Pen, phone: boolean): void {
  const { left, right, split, sill } = doorway(phone), { line, r, px } = p
  line(left + 1, split, left + 2, sill - 1, seam)
  line(right, split - (phone ? 6 : 9), right - 1, split + 2, seam)
  line(left + 2, split, right - 1, split, seam)
  // A handle, and the hinge of the lower half.
  r(right - 5, split + 2, 3, 1, bone); px(right - 5, split + 3, dark)
  r(left + 5, sill - 1, 2, 1, glaze); r(right - 5, sill - 1, 2, 1, glaze)
}

function cabin(p: Pen, { left, right, lintel, sill }: Size, lit: number): void {
  const { r, poly, px } = p, w = right - left, cut = w > 18 ? 3 : 2
  // The hull is thick here, so its cut edge shows all round, rounded at the top like the window was.
  poly(dark, left + cut - 1, lintel - 1, right - cut + 1, lintel - 1, right + 1, lintel + cut, right + 1, sill + 1, left - 1, sill + 1, left - 1, lintel + cut)
  poly('#b9482f', left + cut, lintel, right - cut, lintel, right, lintel + cut, right, sill, left, sill, left, lintel + cut)
  poly('#111a38', left + cut + 1, lintel + 1, right - cut - 1, lintel + 1, right - 1, lintel + cut + 1, right - 1, sill, left + 1, sill, left + 1, lintel + cut + 1)
  // The far wall, with its light along the top, and the floor coming forward from it.
  r(left + 4, lintel + 4, w - 7, sill - lintel - 9, '#1a3153')
  r(left + 5, lintel + 5, w - 9, 1, lit > 0.4 ? tide : '#2d6b86')
  for (const x of [left + 6, right - 6]) r(x, lintel + 8, 1, sill - lintel - 14, '#13223f')
  poly('#27506e', left + 4, sill - 5, right - 4, sill - 5, right - 1, sill, left + 1, sill)
  r(left + 3, sill - 3, w - 5, 1, '#3b7893')
  if (lit > 0) {
    light(p, (left + right) / 2, lintel + 7, w * 0.7, (sill - lintel) * 0.4, '#35dfe8', 0.5 * lit)
    light(p, (left + right) / 2, sill - 2, w * 0.7, 7, '#35dfe8', 0.5 * lit)
    // The near edge of the hull catches it.
    for (let y = lintel + cut + 2; y < sill - 2; y += 1) if (y % 5 < 3) px(left, y, '#ffb873')
  }
}

const ease = (u: number): number => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v) }

/** Part of the ship, squeezed as it turns away from us. */
function turned(p: Pen, ship: Pen, from: { x: number; y: number }, x: number, y: number, w: number, h: number, toY: number, toH: number): void {
  if (toH < 1) return
  p.g.drawImage(ship.canvas, x + from.x, y + from.y, w, h, x, toY, w, toH)
}

/** `ship` is the picture of it at this size and `from` its middle in that. `within` draws whoever is in the cabin, whom the frame and the panels hide part of. */
export function paintDoor(p: Pen, phone: boolean, door: Door, ship: Pen, from: { x: number; y: number }, within?: () => void): void {
  const size = doorway(phone), { left, right, lintel, sill, split, reach } = size, { r, line, poly } = p
  const w = right - left
  if (door.top === 0 && door.bottom === 0) {
    if (door.lit > 0) {
      // It lets go: light runs round the seam before anything moves.
      p.g.globalAlpha = door.lit
      line(left + 1, split, left + 2, sill - 1, tide); line(left + 2, split, right - 1, split, tide); line(right, split - (phone ? 6 : 9), right - 1, sill - 2, tide)
      p.g.globalAlpha = 1
      light(p, (left + right) / 2, split + 4, w, 14, tide, 0.4 * door.lit)
    }
    return
  }
  cabin(p, size, door.lit)
  if (within) {
    p.g.save()
    p.g.beginPath()
    p.g.rect(left + 1, lintel + 1, w - 1, sill - lintel)
    p.g.clip()
    within()
    p.g.restore()
  }
  // The lower half. Its top edge comes out towards us and goes down past the hinge.
  const deep = sill - split, turn = ease(door.bottom) * 2.1, edge = deep * (Math.cos(turn) - 0.56 * Math.sin(turn))
  if (edge > 1) {
    turned(p, ship, from, left + 1, split, w, deep, Math.round(sill - edge), Math.round(edge))
    r(left + 1, Math.round(sill - edge), w, 1, cream)
    line(left + 1, sill - edge, left + 1, sill, dark); line(right, sill - edge, right, sill, dark)
  } else stairs(p, size, Math.max(1, -edge), ease(door.steps) * (reach - deep), door.lit)
  // The upper half, on its hinge along the roof.
  const tall = split - lintel, up = ease(door.top) * 2.4, drop = tall * (Math.cos(up) + 0.4 * Math.sin(up)), out = Math.round(2 * Math.sin(up))
  if (drop > 7) {
    turned(p, ship, from, left, lintel, w + 1, tall, lintel, Math.round(drop))
    r(left - out, Math.round(lintel + drop) - 1, w + 1 + 2 * out, 2, dark); r(left - out + 1, Math.round(lintel + drop) - 1, w - 1 + 2 * out, 1, bone)
  } else {
    // Past level we see the underside of the glass, with a light along its lip.
    const y = Math.round(lintel + drop)
    poly(dark, left - 1, lintel + 1, right + 1, lintel + 1, right + 1 + out, y - 1, left - 1 - out, y - 1)
    poly('#2f7f9c', left + 1, lintel, right - 1, lintel, right - 1 + out, y + (drop > 0 ? -1 : 1), left + 1 - out, y + (drop > 0 ? -1 : 1))
    if (drop < -4) line(left + 4, lintel - 2, left + 9 - out, y + 2, '#8fe3dc', 2)
    r(left - out, y - 1, w + 1 + 2 * out, 1, drop < 0 ? cream : bone)
    r(left + 2 - out, y, w - 3 + 2 * out, 1, tide)
    // The struts that hold it up.
    if (drop < -2) for (const x of [left + 1, right - 1]) line(x, lintel + 5, x + (x < (left + right) / 2 ? -1 : 1), y + 2, glaze)
  }
}

function stairs(p: Pen, { left, right, sill }: Size, first: number, more: number, lit: number): void {
  const { r } = p, length = Math.round(first + more)
  for (let i = 0; i < length; i++) {
    // It widens as it comes nearer. What slid out is a little narrower than what it slid out of.
    const wide = Math.round(i / 7) - (i >= first ? 1 : 0), x = left + 1 - wide, w = right - left + 2 * wide, y = sill + i
    r(x - 1, y, w + 2, 1, dark)
    r(x, y, w, 1, ['#8fa4bd', '#5d7093', '#465577', '#34405f'][i % 4])
    if (lit > 0.4 && i % 4 < 2) { r(x, y, 2, 1, tide); r(x + w - 2, y, 2, 1, tide) }
  }
  const wide = Math.round(length / 7)
  r(left - wide, sill + length, right - left + 2 * wide + 2, 1, dark)
  r(left + 1 - wide, sill + length - 1, right - left + 2 * wide, 1, sun)
  r(left + 1, sill, right - left, 1, cream)
  if (lit > 0) light(p, (left + right) / 2, sill + length * 0.6, 20, length * 0.8, '#37d6e4', 0.28 * lit)
}
