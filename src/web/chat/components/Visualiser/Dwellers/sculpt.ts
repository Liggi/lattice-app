/**
 * Models something large out of a few rounded forms and lights it, then draws
 * it in whole pixels from a short ramp of colours. The forms are measured in
 * the phone's picture pixels and can be drawn at any size, so the same
 * creature can fill a hillside or look in at a window. The strokes of its coat
 * stay a pixel wide at every size.
 */

import { surface, type Pen } from '../Quayside/surface'

type RGB = readonly [number, number, number]
export type Ramp = readonly string[]
/** What the strokes over a surface look like: fur and feathers are streaks, hide is speckled and shell is plain. */
export type Coat = 'fur' | 'down' | 'hide' | 'plain'

interface Common {
  z: number
  /** Which of the ramps it is drawn from, or a choice by place: `u` and `v` run from -1 to 1 over the form. */
  c: number | ((x: number, y: number, u: number, v: number) => number)
  /** Forms in one group flow into each other. Between groups there is an edge. */
  group?: number
  /** Which way the coat lies, in radians. */
  lie?: number
  coat?: Coat
  /** How ragged its edge is. */
  rough?: number
}
/** A rounded form. */
export interface Lump extends Common { x: number; y: number; rx: number; ry: number; rz: number; turn?: number }
/** A flat form with softened edges, such as an ear or a fin. */
export interface Slab extends Common { points: readonly number[]; rise: number; soft: number }
export type Form = Lump | Slab

export interface Look {
  ramps: readonly Ramp[]
  outline: string
  /** Where the sky's light comes from: right, down and out of the picture. */
  sky: readonly [number, number, number]
  /** How much light there is without any, and how much the sky adds. */
  low: number
  high: number
  /** A line of light along the edge that faces the sky, and along the one below that faces lamps. */
  rim?: string
  glow?: string
}

const cache = new Map<string, RGB>()
function rgbOf(hex: string): RGB {
  let it = cache.get(hex)
  if (!it) cache.set(hex, it = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as RGB)
  return it
}
const hash = (x: number, y: number): number => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296 }
function smooth(x: number, y: number): number {
  const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v)
  const top = hash(a, b) + (hash(a + 1, b) - hash(a, b)) * s, low = hash(a, b + 1) + (hash(a + 1, b + 1) - hash(a, b + 1)) * s
  return top + (low - top) * t
}
const isSlab = (form: Form): form is Slab => 'points' in form

/** How far inside an outline a point is, or how far outside it as a negative. */
function inside(points: readonly number[], x: number, y: number): number {
  let near = Infinity, within = false
  for (let i = 0, n = points.length; i < n; i += 2) {
    const ax = points[i], ay = points[i + 1], bx = points[(i + 2) % n], by = points[(i + 3) % n]
    const dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    near = Math.min(near, Math.hypot(x - ax - dx * t, y - ay - dy * t))
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * dx / dy) within = !within
  }
  return within ? near : -near
}

/** Paints `forms` with their own zero at (`ox`, `oy`) of a new canvas. `k` is how many pixels one of their units is. */
export function sculpt(w: number, h: number, ox: number, oy: number, k: number, forms: readonly Form[], look: Look): Pen {
  const size = w * h, tall = new Float32Array(size).fill(-1), which = new Int16Array(size).fill(-1), group = new Int16Array(size).fill(-1)
  forms.forEach((form, n) => {
    const own = form.group ?? n, lie = form.lie ?? 0, cl = Math.cos(lie), sl = Math.sin(lie), rough = form.rough ?? (form.coat === 'fur' ? .16 : 0)
    let x0: number, x1: number, y0: number, y1: number
    if (isSlab(form)) {
      const xs = form.points.filter((_, i) => i % 2 === 0), ys = form.points.filter((_, i) => i % 2 === 1)
      ;[x0, x1, y0, y1] = [Math.min(...xs) - 1, Math.max(...xs) + 1, Math.min(...ys) - 1, Math.max(...ys) + 1]
    } else {
      const reach = form.turn ? Math.max(form.rx, form.ry) : 0, m = 1 + rough
      ;[x0, x1, y0, y1] = [form.x - (reach || form.rx) * m, form.x + (reach || form.rx) * m, form.y - (reach || form.ry) * m, form.y + (reach || form.ry) * m]
    }
    const c = isSlab(form) ? 1 : Math.cos(form.turn ?? 0), s = isSlab(form) ? 0 : Math.sin(form.turn ?? 0)
    for (let j = Math.max(0, Math.floor(y0 * k + oy)); j <= Math.min(h - 1, Math.ceil(y1 * k + oy)); j++) for (let i = Math.max(0, Math.floor(x0 * k + ox)); i <= Math.min(w - 1, Math.ceil(x1 * k + ox)); i++) {
      const x = (i + .5 - ox) / k, y = (j + .5 - oy) / k, at = j * w + i
      const ragged = rough ? (smooth((i * cl + j * sl) / 7 + n * 9, (j * cl - i * sl) / 1.7) - .5) * rough : 0
      let height: number
      if (isSlab(form)) {
        const d = inside(form.points, x, y) + ragged * 6
        if (d < 0) continue
        height = form.z + form.rise * Math.min(1, d / form.soft) ** .6
      } else {
        const dx = x - form.x, dy = y - form.y, u = (dx * c + dy * s) / form.rx, v = (dy * c - dx * s) / form.ry, q = 1 - u * u - v * v + ragged
        if (q <= 0) continue
        height = form.z + form.rz * Math.sqrt(Math.min(1, q))
      }
      const was = tall[at]
      if (which[at] < 0) { tall[at] = height; which[at] = n; group[at] = own; continue }
      if (group[at] === own) {
        // One form flows into the next.
        const soft = 7, near = Math.max(0, soft - Math.abs(was - height)) / soft
        if (height > was) which[at] = n
        tall[at] = Math.max(was, height) + near * near * soft * .25
      } else if (height > was) { tall[at] = height; which[at] = n; group[at] = own }
    }
  })
  const pen = surface(w, h), image = new ImageData(w, h), out = image.data
  const [lx, ly, lz] = look.sky, length = Math.hypot(lx, ly, lz), L = [lx / length, ly / length, lz / length]
  const steps = [2, 4, 7, 11, 16].map((d) => ({ d, i: Math.round(L[0] * d * 1.3), j: Math.round(L[1] * d * 1.3) }))
  const edge = rgbOf(look.outline), rim = look.rim ? rgbOf(look.rim) : null, glow = look.glow ? rgbOf(look.glow) : null
  const at = (i: number, j: number): number => (i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const m = j * w + i, n = which[m]
    if (n < 0) continue
    const form = forms[n], here = tall[m]
    const side = (a: number): number => (a < 0 || which[a] < 0 ? here - 2 : group[a] !== group[m] && Math.abs(tall[a] - here) > 5 ? here : tall[a])
    const nx = (side(at(i - 1, j)) - side(at(i + 1, j))) * k / 2, ny = (side(at(i, j - 1)) - side(at(i, j + 1))) * k / 2, nl = Math.hypot(nx, ny, 1)
    let lit = Math.max(0, (nx * L[0] + ny * L[1] + L[2]) / nl)
    // Something higher between here and the sky takes its light.
    let hidden = 0
    for (const { d, i: di, j: dj } of steps) { const a = at(i + di, j + dj); if (a >= 0 && which[a] >= 0 && tall[a] - here > d * .8 / k * L[2] + 1.2) hidden = Math.max(hidden, 1 - d / 26) }
    lit *= 1 - hidden * .72
    const lie = form.lie ?? 0, cl = Math.cos(lie), sl = Math.sin(lie), a = i * cl + j * sl, b = j * cl - i * sl
    const coat = form.coat ?? 'plain'
    const stroke = coat === 'fur' ? (smooth(a / 6.5 + n * 5, b / 1.35) - .5) * .34 + (smooth(a / 15, b / 5) - .5) * .16
      : coat === 'down' ? (smooth(a / 3.4 + n * 5, b / 2.1) - .5) * .2 + (smooth(a / 14, b / 9) - .5) * .14
      : coat === 'hide' ? (smooth(a / 9, b / 3.4) - .5) * .13 + (hash(i, j) > .93 ? .09 : 0) : (smooth(a / 9, b / 5) - .5) * .07
    let ramp: Ramp
    if (typeof form.c === 'number') ramp = look.ramps[form.c]
    else {
      const x = (i + .5 - ox) / k, y = (j + .5 - oy) / k
      if (isSlab(form)) ramp = look.ramps[form.c(x, y, 0, 0)]
      else {
        const c = Math.cos(form.turn ?? 0), s = Math.sin(form.turn ?? 0), dx = x - form.x, dy = y - form.y, wander = (smooth(a / 6, b / 1.6) - .5) * .3
        ramp = look.ramps[form.c(x, y, (dx * c + dy * s) / form.rx + wander, (dy * c - dx * s) / form.ry + wander)]
      }
    }
    const value = look.low + look.high * lit + stroke, top = ramp.length - 1
    let colour = rgbOf(ramp[Math.max(0, Math.min(top, Math.round(value * top)))])
    const over = at(i, j - 1), under = at(i, j + 1), left = at(i - 1, j), right = at(i + 1, j)
    const open = (q: number): boolean => q < 0 || which[q] < 0
    if (open(over) || open(under) || open(left) || open(right)) colour = edge
    else {
      // Where one group stands in front of another, the one behind darkens along the join.
      const step = Math.max(...[over, under, left, right].map((q) => (group[q] !== group[m] ? tall[q] - here : 0)))
      if (step > 3) colour = edge
      else if (rim && ny < -.5 && !open(over) && open(over - w) && (hash(i >> 1, n) > .2)) colour = rim
      else if (glow && ny > .9 && !open(under) && open(under + w) && hash(i >> 1, n + 3) > .35) colour = glow
    }
    out[m * 4] = colour[0]; out[m * 4 + 1] = colour[1]; out[m * 4 + 2] = colour[2]; out[m * 4 + 3] = 255
  }
  pen.g.putImageData(image, 0, 0)
  return pen
}
