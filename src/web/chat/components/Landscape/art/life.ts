import type { Counts, Ctx, Light, Place, Point, Sheet, Survey, Warmth } from './types';
import { ABOVE, H, ID, N, OF, PLACE, W, clamp, lattice, mix, noise, rgb } from './engine';
import { brushes } from './brushes';
import { BOATS, FAR, FIRE, LAMPS, LANE, PIERS, SIGNAL, TRAIL, along, rail, scale, works } from './land';
import { FALL } from './survey';

/* ---- everything that moves, and the small answers when you point at a place ---- */
export const hit = new Uint8Array(N);
/** How near the pointer has to come to take hold of a place, and how far it can drift before letting go. */
const EDGE = 2,
  GAP = 10;
export function spot(x: number, y: number, held: Place | null): Place | null {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  const own = hit[y * W + x];
  if (own) return PLACE[own] || null;
  const near = PLACE.map(() => 99);
  for (let j = -GAP; j <= GAP; j++)
    for (let i = -GAP; i <= GAP; i++) {
      const X = x + i,
        Y = y + j;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const k = hit[Y * W + X];
      if (k) near[k] = Math.min(near[k], Math.hypot(i, j));
    }
  near[0] = 99;
  const best = near.indexOf(Math.min(...near)),
    h = held ? OF[held] : 0;
  if (h && (near[h] <= EDGE || (near[h] <= GAP && near[best] > EDGE))) return held;
  return near[best] <= EDGE ? PLACE[best] || null : null;
}
function trodden(map: Sheet, path: Point[]) {
  const out = [];
  for (let y = 196; y < 303; y++)
    for (let x = 30; x < 330; x++) {
      if (map.M[y * W + x] !== ID.earth) continue;
      let best = 9,
        where = 0,
        run = 0;
      for (let k = 1; k < path.length; k++) {
        const [ax, ay] = path[k - 1],
          [bx, by] = path[k],
          dx = bx - ax,
          dy = (by - ay) * 2,
          len = Math.hypot(dx, dy),
          t = clamp(((x - ax) * dx + (y - ay) * 2 * dy) / (len * len)),
          d = Math.hypot(x - ax - dx * t, (y - ay) * 2 - dy * t);
        if (d < best) {
          best = d;
          where = run + t * len;
        }
        run += len;
      }
      if (best < 7) out.push([x, y, where / run]);
    }
  return out;
}
export function life(g: Ctx, F: number, lit: Light, map: Survey, counts: Counts, known: (k: keyof Counts) => boolean, ride: number, point: Warmth): void {
  const { M, Z } = map,
    pen = brushes(g, F, lit, map, hit),
    { hue, tone, B, D, shine, smoke, fire, sitter } = pen;
  function pointed(point: Warmth) {
    const soft = 0.42 + 0.5 * (1 - lit.day),
      glows: (() => void)[] = [],
      p = (k: Place) => clamp(point[k] || 0);
    for (const [kind, path] of [
      ['projects', LANE],
      ['sessions', TRAIL],
    ] as const) {
      const v = p(kind);
      if (!v) continue;
      const trail = (map.paths[kind] ??= trodden(map, path));
      glows.push(() => {
        for (const [x, y, t] of trail) {
          const near = Math.min(...LAMPS[kind].map(([a, b]) => Math.hypot(x - a, (y - b) * 1.5))),
            k = clamp(v * 1.5 - t * 0.5) * (0.3 + 0.55 * Math.max(0, 1 - near / 26));
          g.globalAlpha = (Math.round(k * 7) / 7) * (0.62 - 0.12 * lit.day);
          g.fillStyle = '#ffc070';
          g.fillRect(x, y, 1, 1);
        }
        g.globalAlpha = 1;
      });
    }
    for (const kind of ['projects', 'sessions'] as const)
      LAMPS[kind].forEach(([x, y], i, all) => {
        const v = clamp((p(kind) * (all.length + 1.5)) / 2.2 - i / 2.2),
          z = y + 1;
        D(x, y - 7, 1, 8, tone('iron', 3), z);
        D(x - 1, y - 10, 3, 1, tone('iron', 2), z);
        D(x - 1, y - 9, 3, 3, tone('pane', 3), z);
        if (v > 0)
          glows.push(() => {
            if (Z[(y - 8) * W + x] > z) return;
            g.globalAlpha = v;
            D(x - 1, y - 9, 3, 3, '#ffd27e', z);
            D(x, y - 9, 1, 2, '#fff6cf', z);
            g.globalAlpha = 1;
            shine(x, y, 13, 0.95 * v * soft, true);
          });
      });
    {
      const [x, y] = SIGNAL,
        v = p('jobs'),
        z = 310;
      D(x, y - 22, 1, 22, tone('iron', 4), z);
      D(x - 1, y, 3, 1, tone('stone', 4), z);
      for (let k = 1; k < 11; k++) D(x - k, y - 21 + Math.round(k * 0.75 * v), 1, 3, k === 7 ? tone('white', 5) : tone('red', 5), z);
      D(x + 1, y - 21, 3, 4, tone('ink', 2), z);
      if (v > 0)
        glows.push(() => {
          g.globalAlpha = v;
          D(x + 1, y - 21, 3, 4, '#ffdf94', z);
          D(x + 2, y - 20, 1, 2, '#fffbe6', z);
          g.globalAlpha = 1;
          shine(x + 2, y - 18, 12, 0.85 * v * soft, true);
          const run = Math.round(112 * v);
          for (let k = 0; k < run; k++) {
            const q = x + 4 + k;
            g.globalAlpha = v * 0.85;
            if (lattice(q >> 2, 8) > 0.12) {
              D(q, rail(q), 1, 1, '#fff0c0', 304);
              g.globalAlpha *= 0.4;
              D(q, rail(q) + 1, 1, 1, '#ffc97e', 304);
            }
            g.globalAlpha = 1;
          }
        });
    }
    {
      const v = p('inbox');
      if (v > 0)
        glows.push(() => {
          shine(461, 220, 15, 0.8 * v * soft, true);
          g.globalAlpha = v;
          B(460, 218, 3, 3, '#fff6cf');
          for (let k = 0; k < 26; k++) {
            const down = 1 + k * 1.15,
              on = 0.55 + 0.45 * Math.sin(F * 0.18 + k * 2.1),
              w = 2 + Math.floor(lattice(k, 83) * 3 + k * 0.08),
              x = Math.round(460 - w / 2 + Math.sin(k * 1.9) * 1.4),
              y = Math.round(234 + down);
            if (down / 30 > v * 1.2 || M[y * W + x] !== 1) continue;
            g.globalAlpha = v * (0.45 + 0.55 * on) * (1 - down / 40);
            D(x, y, w, 1, '#ffe9b4', y);
          }
          g.globalAlpha = 1;
        });
    }
    {
      const v = p('today');
      if (v > 0) {
        const summit = (map.summit ??= (() => {
          const o: [number, number, boolean][] = [];
          for (let i = 0; i < N; i++) if (map.O[i] === OF.today) o.push([i % W, (i / W) | 0, map.NX[i] > 5]);
          return o;
        })());
        glows.push(() => {
          for (const [x, y, sunny] of summit) {
            const k = clamp(v * 1.45 - (y - 52) / 36 - noise(x / 6, y / 6) * 0.3);
            if (k <= 0) continue;
            g.globalAlpha = (Math.round(k * 6) / 6) * (sunny ? 0.55 : 0.16) * (lit.moon ? 0.8 : 1);
            g.fillStyle = lit.moon ? '#ffe9cf' : sunny ? '#fff0bc' : lit.day > 0.5 ? '#ffdfb4' : '#ff9f86';
            g.fillRect(x, y, 1, 1);
          }
          g.globalAlpha = 1;
        });
      }
    }
    return () => glows.forEach((f) => f());
  }

  /* the lamp in the lighthouse turns slowly; by day you hardly see it */
  {
    const a0 = Math.PI + 0.1 * Math.sin(F * 0.02),
      show = (0.03 + 0.3 * (1 - lit.day)) * (lit.wet ? 1.2 : 1);
    for (let d = 5; d < 128; d++) {
      const k = (1 - d / 128) ** 1.3,
        half = 1 + d * 0.055,
        cx = 541 + Math.cos(a0) * d,
        cy = 171 + Math.sin(a0) * d;
      for (let q = -half; q <= half; q++) {
        const v = Math.round(k * (1 - (q / half) ** 2 * 0.8) * 6) / 6;
        if (!v) continue;
        g.globalAlpha = show * v;
        B(cx, cy + q, 1, 1, '#ffe7b0');
      }
    }
    g.globalAlpha = 1;
  }
  /* boats: a pale line of gunwale, a deep hull, and a sail that takes the light. After sunset a lantern at the mast
    lights the sail from inside, so a boat is the palest thing on the water. The first is nearest and largest. */
  const boat = (x: number, y: number, n: number) => {
    const first = n === 0,
      s = scale(y) * (first ? 1.42 : 1.08),
      len = Math.max(9, Math.round(17 * s)) | 1,
      half = len >> 1,
      bob = Math.round(Math.sin(F * 0.06 + n * 1.9) * 0.6),
      hull = ['red', 'teal', 'ochre', 'red', 'blue'][n % 5],
      h = y < 220 ? 0.1 : 0,
      z = y + 6,
      mast = Math.round((first ? 18 : 17) * s),
      deep = Math.max(2, Math.round(3 * s)),
      furled = n % 4 === 3;
    const cloth = (l: number, warm: number) => rgb(mix(hue('white', l, h), [255, 226, 170], lit.lamps * warm)),
      main = cloth(7, 0.78),
      fold = cloth(4, 0.5),
      jib = n % 3 === 1 ? rgb(mix(hue('rust', 5, h), [246, 150, 84], lit.lamps * 0.6)) : cloth(5, 0.62),
      under = rgb(mix(lit.deep, [16, 14, 30], 0.45));
    y += bob;
    for (let j = 0; j < deep; j++) {
      const w = half - 1 - (j >> 1);
      D(x - w, y + 1 + j, w * 2 + 1, 1, tone(hull, j === deep - 1 ? 2 : j ? 4 : 6, h), z);
      D(x + w - 1, y + 1 + j, 1, 1, tone(hull, 6, h), z);
    }
    D(x - half, y, len, 1, cloth(6, 0.5), z);
    D(x - half - 1, y - 1, 2, 1, cloth(6, 0.5), z);
    D(x + half, y - 1, 2, 1, cloth(6, 0.5), z);
    B(x - half + 1, y + 1 + deep, len - 2, 1, under);
    D(x, y - mast, 1, mast, tone('oldwood', 3, h), z);
    if (!furled) {
      for (let j = 1; j < mast - 1; j++) {
        const f = j / (mast - 2),
          w = Math.max(1, Math.round(f * (half - 0.5)));
        D(x + 1, y - mast + j, w, 1, main, z);
        if (w > 2) D(x + w, y - mast + j, 1, 1, fold, z);
        if (j === mast - 2) D(x + 1, y - mast + j, w, 1, fold, z);
      }
      for (let j = 3; j < mast - 2; j++) {
        const w = Math.max(1, Math.round(((j - 2) / (mast - 4)) * (half - 2) * 0.8));
        D(x - w, y - mast + j, w, 1, jib, z);
      }
    } else {
      D(x - half + 2, y - 3, len - 4, 1, fold, z);
      D(x - half + 3, y - 4, len - 6, 1, main, z);
    }
    if (lit.lamps > 0.3) {
      D(x, y - mast - 1, 1, 2, '#fff6cc', z);
      shine(x, y - mast, first ? 9 : 7, 0.55);
    }
    /* its image: hull, then sail, upside down, pulled apart by the ripples */
    const y0 = y + deep + 2,
      tall = Math.round(mast * (first ? 0.8 : 0.6)),
      wob = (j: number) => Math.round(Math.sin(j * 1.5 + F * 0.07 + n) * (0.4 + j * 0.07));
    for (let j = 0; j < tall; j++) {
      if (j > deep && lattice(j, n * 7 + (F >> 5)) < 0.16 + (j / tall) * 0.3) continue;
      g.globalAlpha = j < deep ? 0.75 : 0.62 * (1 - (j / tall) * 0.75);
      const f = 1 - (j - deep) / (mast - 1);
      if (j < deep) B(x - half + 1 + (j >> 1) + wob(j), y0 + j, len - 2 - (j >> 1) * 2, 1, tone(hull, 3, h));
      else if (furled) {
        if (j % 2) B(x + wob(j), y0 + j, 1, 1, main);
      } else {
        const w = Math.max(1, Math.round(f * (half - 1)));
        B(x + 1 + wob(j), y0 + j, w, 1, main);
        const q = Math.round(f * (half - 2) * 0.7);
        if (q > 0) B(x - q + wob(j), y0 + j, q, 1, jib);
      }
    }
    g.globalAlpha = 1;
  };
  pen.owner = OF.inbox;
  if (known('inbox')) {
    FAR.boats.slice(0, Math.max(0, counts.inbox - BOATS.length)).forEach(([x, y], i) => {
      if (M[y * W + x] !== 1) return;
      const b = Math.round(Math.sin(F * 0.05 + i) * 0.5);
      D(x - 3, y + b, 6, 1, tone('white', 4, 0.25), y);
      D(x - 2, y + 1 + b, 4, 1, tone(i % 2 ? 'red' : 'blue', 3, 0.25), y);
      D(x, y - 6 + b, 1, 6, tone('oldwood', 3, 0.25), y);
      for (let j = 1; j < 5; j++) D(x + 1, y - 6 + j + b, Math.ceil(j * 0.5), 1, tone('white', 5, 0.2), y);
      if (lit.lamps > 0.5) D(x, y - 7 + b, 1, 1, '#fff0ae', y);
    });
    BOATS.slice(0, counts.inbox)
      .map(([x, y], i) => [x, y, i])
      .sort((a, b) => a[1] - b[1])
      .forEach(([x, y, i]) => boat(x, y, i));
  }
  pen.owner = 0;
  for (const [x, y, s, i] of map.smokes) smoke(x, y, s * 0.62, i, 0.9, y + 60);
  /* the works */
  const w = works(counts.jobs);
  pen.owner = OF.jobs;
  {
    const cx = 466,
      cy = 280,
      r = 12,
      a = w.speed * F;
    for (let q = 0; q < 8; q++) {
      const t = a + (q * Math.PI) / 4;
      for (let k = 1; k < r; k++) D(cx + Math.cos(t) * k, cy + Math.sin(t) * k, 1, 1, tone('timber', Math.cos(t) > 0 ? 5 : 3), 293);
      D(cx + Math.cos(t) * r - 1, cy + Math.sin(t) * r - 1, 3, 3, tone('timber', Math.cos(t) > 0 ? 6 : 3), 293);
    }
    for (let q = 0; q < 64; q++) {
      const t = (q / 64) * Math.PI * 2;
      D(cx + Math.cos(t) * r, cy + Math.sin(t) * r, 1, 1, tone('timber', 4 + 2 * Math.cos(t)), 293);
      if (q % 2) D(cx + Math.cos(t) * (r - 2.5), cy + Math.sin(t) * (r - 2.5), 1, 1, tone('oldwood', 4), 293);
    }
    D(cx - 1, cy - 1, 3, 3, tone('iron', 5), 293);
    D(cx + 2, cy, 9, 1, tone('iron', 3), 293);
    pen.owner = 0;
    if (counts.jobs)
      for (let q = 0; q < 6; q++) {
        const t = (F * 0.4 + q * 1.7) % 9;
        g.globalAlpha = 0.7 - t * 0.06;
        D(cx - r + 1 + Math.sin(q * 5) * 2, cy + t, 1, 2, tone('white', 6), 293);
        g.globalAlpha = 1;
      }
  }
  const thick = counts.jobs >= 4 ? 1.25 : 1;
  [
    [489, 227], [516, 217], [543, 231],
  ]
    .slice(0, w.stacks)
    .forEach(([x, y], i) => smoke(x, y, 1.05 * thick, i * 3, 0.95, 999));
  if (w.engine) shine(559, 289, 26, 0.35 + 0.08 * Math.sin(F * 0.4) + 0.05 * Math.sin(F * 1.1));
  pen.owner = OF.jobs;
  if (w.yard)
    for (let k = 0; k < 3; k++) {
      const x = 497 + k * 19,
        y = rail(x);
      D(x, y - 6, 17, 4, tone('oldwood', 3), 304);
      D(x, y - 6, 17, 1, tone('timber', 6), 304);
      for (let q = 1; q < 16; q++)
        D(x + q, y - 7 - Math.round(Math.sin((q / 16) * 3.1) * 2 + lattice(q, k)), 1, 2, tone('ink', 2 + (q > 8 ? 3 : 0)), 304);
      D(x + 3, y - 2, 3, 2, tone('ink', 2), 304);
      D(x + 11, y - 2, 3, 2, tone('ink', 2), 304);
    }
  pen.owner = 0;
  const t = ride,
    wasThere = t >= 0;
  /* the fall */
  for (let k = 0; k < 6; k++) {
    const f = (F * 0.022 + k / 6) % 1,
      y = FALL.top + f * (FALL.foot - FALL.top - 1),
      x = FALL.x + (f > 0.38 ? 1 : 0) + Math.round(Math.sin(k * 2.6));
    g.globalAlpha = 0.75;
    D(x, y, 1, 2, tone('snow', 7, 0.08), 1);
    g.globalAlpha = 1;
  }
  /* the camp */
  const [fx, fy] = FIRE,
    arrived = wasThere && t > 12.2,
    burning = counts.sessions > 0 || arrived;
  if (burning) {
    pen.owner = OF.sessions;
    fire(fx, fy, arrived ? clamp(1.6 - (t - 12.4) * 0.25, 0, 0.7) : 0);
    pen.owner = 0;
  }
  const person = (x: number, y: number, coat: string, hat: string, face: number, step = 0, z = y) => {
    D(x - 2 - step, y - 2, 1, 3, tone('ink', 3), z);
    D(x + 1 + step, y - 2, 1, 3, tone('ink', 3), z);
    D(x - 2, y - 7, 4, 5, tone(coat, 4), z);
    D(face > 0 ? x + 1 : x - 2, y - 7, 1, 5, tone(coat, 7), z);
    D(x - 2, y - 10, 4, 3, '#eba56f', z);
    D(face > 0 ? x - 2 : x + 1, y - 10, 1, 3, tone('ink', 2), z);
    D(x - 2, y - 11, 4, 1, tone(hat, 7), z);
    D(x - 1, y - 12, 2, 1, tone(hat, 6), z);
    D(x - 2, y - 7, 4, 1, tone('cream', 6), z);
  };
  pen.owner = OF.sessions;
  if (burning) {
    const n = Math.min(3, counts.sessions),
      seats: [x: number, y: number, coat: string, hat: string, face: number][] = [
        [fx + 14, fy + 4, 'teal', 'teal', -1],
        [fx - 13, fy + 4, 'violet', 'violet', 1],
        [fx + 6, fy + 9, 'timber', 'cream', -1],
      ];
    seats.slice(0, n).forEach(([x, y, coat, hat, face]) => sitter(x, y, coat, hat, face, fy + 9));
  }
  pen.owner = 0;
  if (wasThere && t >= 5.6) {
    const walk = clamp((t - 5.6) / 6.8),
      [x, y] = along(TRAIL, walk),
      X = Math.round(x),
      Y = Math.round(y) - (walk > 0.03 ? 1 : 3),
      step = walk < 1 ? Math.round(Math.sin(t * 9) * 0.9) : 0;
    if (walk >= 1) {
      const [sx, sy] = counts.sessions > 1 ? [fx - 7, fy + 9] : [fx - 13, fy + 4],
        z = fy + 9; /* beside whoever is already there */
      sitter(sx, sy, 'ochre', 'ochre', 1, z);
      D(sx - 2, sy - 8, 5, 1, '#f27d33', z);
      D(sx - 1, sy - 10, 2, 2, '#ffd27a', z);
      D(sx - 7, sy - 3, 3, 4, tone('ink', 1), z);
      D(sx - 6, sy - 2, 1, 2, '#fff4b8', z);
      shine(sx - 6, sy - 2, 14, 0.8);
    } else {
      shine(X + 5, Y - 4, 22, 0.95);
      person(X, Y, 'ochre', 'ochre', 1, step, Y + 4);
      D(X - 2, Y - 11, 5, 2, '#f27d33', Y + 4);
      D(X - 1, Y - 13, 2, 2, '#ffd27a', Y + 4);
      D(X + 3, Y - 7, 2, 1, tone('ochre', 6), Y + 4);
      D(X + 4, Y - 6, 3, 4, tone('ink', 1), Y + 4);
      D(X + 5, Y - 5, 1, 2, '#fff4b8', Y + 4);
    }
  }
  /* the last train stands between us and the platform, so whoever gets off comes round behind it */
  if (wasThere) {
    const head = t < 5 ? 276 - 336 * (1 - clamp(t / 5)) ** 1.65 : 276 + 470 * clamp((t - 8) / 5) ** 1.6;
    for (let i = 0; i < 119; i++) {
      const x = Math.round(head) - 118 + i;
      if (x < 0 || x >= W || i % 30 === 29) continue;
      const y = rail(x),
        k = i % 30,
        end = k === 0 || k === 28;
      D(x, y - 15, 1, 1, tone('iron', end ? 3 : 6), 304);
      D(x, y - 14, 1, 2, tone('iron', 4), 304);
      D(x, y - 12, 1, 9, tone('red', end ? 3 : 5), 304);
      if (!end) D(x, y - 11, 1, 4, k % 5 === 4 ? tone('red', 2) : '#ffd888', 304);
      D(x, y - 6, 1, 1, tone('cream', 5), 304);
      D(x, y - 3, 1, 2, tone('ink', k % 9 < 4 ? 2 : 4), 304);
      if (!end && k % 6 === 2 && x < 292) shine(x, y + 2, 6, 0.35);
      if (!end && x > 294 && x < 449 && k % 5 !== 4) {
        const ry = PIERS * 2 - y + 9;
        for (let q = 0; q < 3; q++) if (M[(ry + q) * W + x] === 1 && (q + x) % 3) B(x + Math.sin(q + F * 0.2), ry + q, 1, 1, '#ffc06a66');
      }
    }
    const hx = Math.round(head);
    if (hx > 0 && hx < W + 20) {
      D(hx, rail(hx) - 7, 2, 3, '#fff4c4', 304);
      shine(hx + 6, rail(hx) - 5, 20, 0.8);
    }
    if (t >= 5 && t < 8) {
      D(266, rail(266) - 11, 4, 8, '#fff0ae', 304);
      if (t < 6.1) {
        D(267, rail(266) - 9, 2, 6, tone('ink', 2), 304);
        D(267, rail(266) - 10, 2, 1, '#f27d33', 304);
      }
      shine(268, rail(266) - 4, 15, 0.7);
    }
  }
  /* summer dusk: a few fireflies low in the near wood */
  if (lit.lamps > 0.9 && !lit.wet)
    for (let j = 0; j < 12; j++) {
      const x = (lattice(j, 71) * 270 + 6 * Math.sin(F * 0.018 + j)) | 0,
        y = (330 + lattice(j, 72) * 44 + 4 * Math.sin(F * 0.027 + j * 2)) | 0;
      if (Math.sin(F * 0.05 + j * 2.2) > 0.2) B(x, y, 1, 1, '#f4e58ca0');
    }
  const answer = pointed(point);
  /* a total that cannot be read is mist, never an empty place */
  const fogc = mix(mix(lit.haze, lit.cloud[0], 0.5), [214, 206, 214], 0.25);
  for (const [kind, mx, my, rx, ry] of [
    ['projects', 118, 254, 128, 46], ['sessions', 334, 242, 84, 26], ['jobs', 516, 270, 82, 38], ['inbox', 470, 226, 66, 26],
  ] as const)
    if (!known(kind))
      for (let y = my - ry; y < my + ry; y++)
        for (let x = mx - rx; x < mx + rx; x++) {
          if (x < 0 || x >= W) continue;
          const q = 1 - Math.hypot((x - mx) / rx, (y - my) / ry),
            v = Math.floor(clamp(q * 2 + (noise((x + F * 0.18) / 30, y / 6) - 0.5) * 1.2) * 4) / 4;
          if (v > 0) {
            g.globalAlpha = v * 0.84;
            B(x, y, 1, 1, rgb(mix(fogc, lit.cloud[1], noise((x + F * 0.12) / 22, (y + 4) / 5) * 0.45)));
          }
        }
  g.globalAlpha = 1;
  answer();
  if (lit.weather === 'rain') {
    for (let i = 0; i < 295; i++) {
      const near = i % 3 === 0,
        x = (lattice(i, 51) * 640 + F * (near ? -1.6 : -1) * 1.2) % 640,
        y = ((lattice(i, 52) * 512 + F * (near ? 13 : 9)) % 512) - ABOVE - 4;
      g.globalAlpha = near ? 0.42 : 0.24;
      B((x + 640) % 640, y, 1, near ? 6 : 4, rgb(lit.cloud[0]));
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 34; i++) {
      const k = (F * 0.25 + lattice(i, 61) * 9) % 9,
        x = Math.round(300 + lattice(i + Math.floor((F * 0.25 + lattice(i, 61) * 9) / 9) * 7, 62) * 296),
        y = Math.round(200 + lattice(i, 63) * 160);
      if (k > 2 || M[y * W + x] !== 1 || M[y * W + x + 3] !== 1) continue;
      g.globalAlpha = 0.4;
      if (k < 1) B(x + 1, y, 1, 1, rgb(lit.cloud[0]));
      else B(x, y, 3, 1, rgb(lit.cloud[0]));
      g.globalAlpha = 1;
    }
  }
  if (lit.snow)
    for (let i = 0; i < 334; i++) {
      const near = i % 5 === 0,
        x = (lattice(i, 51) * 620 + Math.sin(i + F * 0.04) * 5 - F * 0.12) % 620,
        y = ((lattice(i, 52) * 512 + F * (near ? 0.9 : 0.5 + (i % 4) * 0.08)) % 512) - ABOVE - 2;
      g.globalAlpha = near ? 0.9 : 0.6;
      B((x + 620) % 620, y, near ? 2 : 1, near ? 2 : 1, rgb(mix(lit.cloud[0], [255, 255, 255], 0.55)));
    }
  g.globalAlpha = 1;
}
