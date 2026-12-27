/**
 * What lives at the back of a project's place. Each is drawn at a few points
 * of a breath, and of whatever small thing it does now and then, before it is
 * first seen moving. A frame then only has to put one of those pictures down.
 */
import { CLOSE } from '../Elsewhere/nook';
import type { Dweller, Near, Place } from '@/utils/project-places';
import { wear, wearing } from '../Elsewhere/dress';
import { surface, type Pen } from '../Quayside/surface';
import { light } from '../Quayside/paint';
import { CRANE } from './crane';
import { FOX } from './fox';
import { OCTOPUS } from './octopus';
import { OWL } from './owl';
import { TORTOISE } from './tortoise';
import { WHALE } from './whale';
import { sculpt, type Form, type Look } from './sculpt';
import { bottomOf, shade, spanAt, wake } from './contact';

export interface Seat { x: number; y: number; k: number }
type Part = readonly [x: number, y: number, k: number];
export interface Kind {
  look: Look;
  /** What its colours turn into under the Moon's sky. */
  moon?: Partial<Look>;
  /** The room it takes round its own zero, in its own units. */
  box: readonly [left: number, top: number, right: number, bottom: number];
  /** `breath` and `stir` each run from 0 to 1. */
  forms: (breath: number, stir: number) => Form[];
  /** Eyes, noses and marks, over the forms. */
  face?: (p: Pen, x: number, y: number, k: number, breath: number, stir: number, moon: boolean) => void;
  seats: Record<'harbour' | 'moon', { phone: Seat; desktop: Seat }>;
  /** How it is seen from near: its face, the whole of it, and half way between. Each is the point of it at the middle of the view, and how large it is drawn on a phone. */
  parts: readonly [Part, Part, Part];
  /** Seconds in a breath, and one in how many of them it stirs in. */
  slow: number;
  stirs: number;
  /** How far it drifts up and down, for one that floats. */
  drift?: number;
  /** For one that swims behind somebody's camp, how far down it the water comes. Over a project it flies. */
  swims?: number;
  /** Light from the ground on its underside. */
  lamps?: { colour: string; at: readonly (readonly [x: number, y: number, size: number])[] };
}
export const KINDS: Record<Dweller, Kind> = { fox: FOX, owl: OWL, whale: WHALE, tortoise: TORTOISE, octopus: OCTOPUS, crane: CRANE };

/** Where the surface of the water behind a camp is, clear of the paving and of what grows along it. */
const SURFACE = 102;
/** Room beside a tail, in picture pixels. */
const CLEAR = 10;

/** The part at the middle of the view, and the rest wherever that puts it. */
function closer(kind: Kind, phone: boolean, { view, alone }: Near): Seat & { turned?: boolean } {
  const { left, width } = CLOSE[phone ? 'phone' : 'desktop'], middle = left + width / 2;
  if (alone && kind.swims !== undefined) { const k = phone ? .42 : .5, [bx, , ex] = kind.box; return { x: Math.min(middle + (phone ? 26 : 52) - (bx + ex) / 2 * k, left + width - CLEAR - ex * k), y: SURFACE - kind.swims * k, k }; }
  if (alone) { const k = phone ? .42 : .5, [bx, , ex, ey] = kind.box; return { x: middle + (phone ? 26 : 52) - (bx + ex) / 2 * k, y: 126 - ey * k, k }; }
  const turned = view % 2 === 1, [px, py, size] = kind.parts[[0, 2, 1][view % 3]], k = size * (phone ? 1 : 1.2);
  return { x: middle - (turned ? -px : px) * k, y: (phone ? 62 : 48) - py * k, k, turned };
}

/** The highest a low view shows of a phone's picture with everyone there, and how far down one that flies may come. */
const SKY = 24, OVERHEAD = 92;
/** As it sits, but whole under that much sky: its feet stay where they are, and it stays over the same spot. */
function lower(kind: Kind, { x, y, k }: Seat): Seat {
  const [bx, by, ex, ey] = kind.box, end = kind.drift ? OVERHEAD : y + ey * k, small = Math.min(k, (end - SKY) / (ey - by));
  return { x: x + (bx + ex) / 2 * (k - small), y: end - ey * small, k: small };
}

const BREATHS = 6, STIRS = 5;
export interface Sitting {
  /** Draws another of the pictures that moving needs, or says there are none left. Until it has them all it stays still. */
  another: () => boolean;
  rested: () => boolean;
  /** Every picture there is so far. */
  made: Map<number, Pen>;
  draw: (p: Pen, sec: number | null) => void;
}
/** One of them at its place. `over` is everything that stands in front of it, and `finish` what the sky does to it there. `made` are its pictures, where something else has stood in front of it before. */
export function sit(place: Place, moon: boolean, phone: boolean, over: { p: Pen; padX: number; padY: number }, finish?: (p: Pen, left: number, top: number) => void, made = new Map<number, Pen>()): Sitting {
  const { near } = place, kind = KINDS[place.dweller], seat = kind.seats[moon ? 'moon' : 'harbour'][phone ? 'phone' : 'desktop'], [bx, by, ex, ey] = kind.box;
  const { x, y, k, turned }: Seat & { turned?: boolean } = near ? closer(kind, phone, near) : place.low ? lower(kind, seat) : seat;
  const w = Math.ceil((ex - bx) * k), h = Math.ceil((ey - by) * k), ox = Math.round(-bx * k), oy = Math.round(-by * k), left = Math.round(x) - (turned ? w - ox : ox), top = Math.round(y) - oy;
  const swims = near?.alone === true && kind.swims !== undefined, drift = Math.ceil(kind.drift ?? 0);
  // The glow is off the ground it lies on, and there is none under one that swims.
  const look: Look = { ...kind.look, ...(moon ? kind.moon : null), ...(swims ? { glow: undefined } : null) };
  // Nobody has to see how one of them sits: below here the plants in front take over.
  const foot = near ? 126 : drift ? 0 : moon ? (phone ? 117 : 121) : phone ? 101 : 115;
  const dress = wearing();
  const picture = (n: number): Pen => made.get(n) ?? wear(dress, () => paint(n));
  const paint = (n: number): Pen => {
    const breath = n < BREATHS ? n / (BREATHS - 1) : 0, stir = n < BREATHS ? 0 : (n - BREATHS + 1) / STIRS;
    const it = sculpt(w, h, ox, oy, k, kind.forms(breath, stir), look);
    kind.face?.(it, ox, oy, k, breath, stir, moon);
    if (kind.lamps && !swims) {
      it.g.save(); it.g.globalCompositeOperation = 'source-atop';
      for (const [lx, ly, size] of kind.lamps.at) light(it, ox + lx * k, oy + ly * k, size * k, size * k * .8, kind.lamps.colour, .34);
      it.g.restore();
    }
    if (turned) {
      const other = surface(w, h).g;
      other.scale(-1, 1); other.drawImage(it.canvas, -w, 0);
      it.g.save(); it.g.resetTransform(); it.g.clearRect(0, 0, w, h); it.g.drawImage(other.canvas, 0, 0); it.g.restore();
    }
    finish?.(it, left, top);
    made.set(n, it);
    return it;
  };
  // One that drifts is cut by what is in front of it as it is drawn. The rest never move from their place.
  const cut = surface(w, h);
  const put = (p: Pen, n: number, dy: number, sec: number | null): void => {
    const { g } = cut;
    const it = picture(n);
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, h);
    if (grounded) shade(cut, grounded);
    g.drawImage(it.canvas, 0, dy);
    if (swims) wake(cut, it, SURFACE - top, dy, sec, moon);
    g.globalCompositeOperation = 'destination-out'; g.drawImage(solid, 0, 0);
    p.g.drawImage(cut.canvas, left, top);
  };
  const solid = ((): OffscreenCanvas => {
    const it = surface(w, h), data = over.p.g.getImageData(left + over.padX, top + over.padY, w, h);
    // Lamplight in front of it lies on it. Only what is solid hides it.
    for (let i = 3; i < data.data.length; i += 4) data.data[i] = data.data[i] > 200 || foot && (i >> 2) / w + top >= foot ? 255 : 0;
    it.g.putImageData(data, 0, 0);
    return it.canvas;
  })();
  const first = picture(0), base = near && !drift ? Math.min(bottomOf(first), foot - top) : 0, grounded = base ? { ...spanAt(first, base - Math.ceil(h * .07), base), base } : null;
  return {
    made,
    another: () => { for (let n = 0; n < BREATHS + STIRS; n++) if (!made.has(n)) { picture(n); return true; } return false; },
    rested: () => made.size >= BREATHS + STIRS,
    draw: (p, sec) => {
      if (sec === null || made.size < BREATHS + STIRS) { put(p, 0, 0, null); return; }
      const cycle = Math.floor(sec / kind.slow), u = sec / kind.slow - cycle, dy = drift ? Math.round(Math.sin(sec * .55) * drift) : 0;
      // In for two fifths of it, out for the next two, and still for the last.
      const full = u < .4 ? .5 - .5 * Math.cos(u / .4 * Math.PI) : u < .8 ? .5 + .5 * Math.cos((u - .4) / .4 * Math.PI) : 0;
      const t = (u - .8) / .2;
      if (t > 0 && cycle % kind.stirs === 1 % kind.stirs) { const s = Math.round(Math.sin(t * Math.PI) * STIRS); put(p, s ? BREATHS + s - 1 : 0, dy, sec); return; }
      put(p, Math.round(full * (BREATHS - 1)), dy, sec);
    },
  };
}
