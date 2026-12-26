/** Finds the ways between the places of a drawing, and where each foot falls along them. No drawing and no clock. */
import type { Ground, Point, Poly } from './ground';

/** Two people closer than this, foot to foot, would be drawn through one another. Shoulders are wide and the view is from above, so it is less from back to front. */
export const APART = { x: 20, y: 9 };
export const near = (ax: number, ay: number, bx: number, by: number, scale = 1): boolean => ((ax - bx) / (APART.x * scale)) ** 2 + ((ay - by) / (APART.y * scale)) ** 2 < 0.98;

/** Feet are kept this far from anything that stands on the ground. */
const FROM_THING = { x: 7, back: 2, front: 4 };
const CELL = 2;

function inside(poly: Poly, x: number, y: number): boolean {
  let is = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j];
    // The edge itself counts, so that shapes that only touch still join.
    if (Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) < 0.01 && x >= Math.min(ax, bx) && x <= Math.max(ax, bx) && y >= Math.min(ay, by) && y <= Math.max(ay, by)) return true;
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) is = !is;
  }
  return is;
}

export interface Chart {
  ground: Ground;
  /** Whether feet can be here, for every pixel. */
  open: Uint8Array;
  /** Which narrow stretch this is on, counting from 1, or 0. */
  narrow: Uint8Array;
  canStand: (x: number, y: number) => boolean;
  narrowAt: (x: number, y: number) => number;
}

export function chartOf(ground: Ground): Chart {
  const { width: w, height: h, floor, things, narrows } = ground;
  const open = new Uint8Array(w * h), narrow = new Uint8Array(w * h);
  for (const poly of floor) {
    const xs = poly.map(([x]) => x), ys = poly.map(([, y]) => y);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(h - 1, Math.max(...ys)); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(w - 1, Math.max(...xs)); x++) if (inside(poly, x, y)) open[y * w + x] = 1;
  }
  for (const { x0, x1, y0, y1 } of things) {
    if (x1 < x0) continue;
    for (let y = Math.max(0, Math.floor(y0 - FROM_THING.back)); y < Math.min(h, y1 + FROM_THING.front); y++) for (let x = Math.max(0, Math.floor(x0 - FROM_THING.x)); x < Math.min(w, x1 + FROM_THING.x); x++) open[y * w + x] = 0;
  }
  narrows.forEach(({ area }, i) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(area, x, y)) narrow[y * w + x] = i + 1; });
  const at = (x: number, y: number): number => { const a = Math.round(x), b = Math.round(y); return a < 0 || b < 0 || a >= w || b >= h ? -1 : b * w + a; };
  return { ground, open, narrow, canStand: (x, y) => { const i = at(x, y); return i >= 0 && open[i] === 1; }, narrowAt: (x, y) => { const i = at(x, y); return i < 0 ? 0 : narrow[i]; } };
}

/** What each part of the grid costs to cross with nobody about: more by an edge, and 0 where feet can't go. The same for every way looked for. */
const grids = new WeakMap<Chart, Float64Array>();
function gridOf(chart: Chart, cols: number, rows: number): Float64Array {
  let grid = grids.get(chart);
  if (grid) return grid;
  grids.set(chart, grid = new Float64Array(cols * rows));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = c * CELL, y = r * CELL;
    if (!chart.canStand(x, y)) continue;
    let edges = 0;
    for (const [dx, dy] of [[8, 0], [-8, 0], [0, 5], [0, -5]]) if (!chart.canStand(x + dx, y + dy)) edges++;
    grid[r * cols + c] = 1 + edges * 0.35;
  }
  return grid;
}

/** The least costly way on a coarse grid. It keeps off the edges where there is room to, and out of everyone's way. */
export function findWay(chart: Chart, from: Point, to: Point, others: readonly Point[]): Point[] | null {
  const { width, height } = chart.ground, cols = Math.ceil(width / CELL), rows = Math.ceil(height / CELL);
  const grid = gridOf(chart, cols, rows), free = new Float32Array(grid), crowd = new Map<number, number>();
  for (const [a, b] of others) {
    const [wide, deep] = [APART.x * 1.35, APART.y * 1.35];
    for (let r = Math.max(0, Math.floor((b - deep) / CELL)); r <= Math.min(rows - 1, Math.ceil((b + deep) / CELL)); r++) for (let c = Math.max(0, Math.floor((a - wide) / CELL)); c <= Math.min(cols - 1, Math.ceil((a + wide) / CELL)); c++) {
      const i = r * cols + c, x = c * CELL, y = r * CELL;
      if (!grid[i] || !near(x, y, a, b, 1.35)) continue;
      crowd.set(i, near(x, y, a, b) ? Infinity : (crowd.get(i) ?? 0) + 1);
    }
  }
  for (const [i, n] of crowd) free[i] = n === Infinity ? 0 : grid[i] + n * 0.8;
  // The last of the way to a place that has something round it, such as a seat, goes straight.
  const nearest = ([x, y]: Point): number => {
    let best = -1, least = 30;
    for (let r = Math.max(0, Math.floor((y - 30) / CELL)); r <= Math.min(rows - 1, Math.ceil((y + 30) / CELL)); r++) for (let c = Math.max(0, Math.floor((x - 30) / CELL)); c <= Math.min(cols - 1, Math.ceil((x + 30) / CELL)); c++) if (free[r * cols + c] > 0) {
      const d = Math.hypot(c * CELL - x, (r * CELL - y) * 1.3) + (r * CELL < y - 2 ? 6 : 0);
      if (d < least) { least = d; best = r * cols + c; }
    }
    return best;
  };
  const start = nearest(from), goal = nearest(to);
  if (start < 0 || goal < 0) return null;
  const cost = new Float64Array(cols * rows).fill(Infinity), came = new Int32Array(cols * rows).fill(-1);
  const gx = goal % cols, gy = Math.floor(goal / cols);
  const heap: [number, number][] = [];
  const push = (f: number, i: number): void => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const up = (k - 1) >> 1; if (heap[up][0] <= heap[k][0]) break; [heap[up], heap[k]] = [heap[k], heap[up]]; k = up; } };
  const pop = (): number => { const top = heap[0][1], last = heap.pop()!; if (heap.length) { heap[0] = last; let k = 0; for (;;) { let m = k; for (const c of [2 * k + 1, 2 * k + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  cost[start] = 0;
  push(0, start);
  while (heap.length) {
    const i = pop();
    if (i === goal) break;
    const c = i % cols, r = Math.floor(i / cols);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = c + dx, y = r + dy, j = y * cols + x;
      if ((!dx && !dy) || x < 0 || y < 0 || x >= cols || y >= rows || !free[j]) continue;
      if (dx && dy && (!free[r * cols + x] || !free[y * cols + c])) continue;
      const next = cost[i] + Math.hypot(dx, dy) * free[j];
      if (next < cost[j] - 1e-9) { cost[j] = next; came[j] = i; push(next + Math.hypot(x - gx, y - gy), j); }
    }
  }
  if (came[goal] < 0 && goal !== start) return null;
  const cells: Point[] = [];
  for (let i = goal; i >= 0; i = came[i]) cells.unshift([(i % cols) * CELL, Math.floor(i / cols) * CELL]);
  return [from, ...cells, to];
}
