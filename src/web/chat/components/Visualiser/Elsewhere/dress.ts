/**
 * What a project's own country changes about the drawing of either world. The
 * painters ask for it by part and draw as they always have where it says
 * nothing. Painting is never interrupted, so what is worn is simply set
 * around it.
 */
import type { RGB } from '../../Landscape/art/types';
import type { Pen } from '../Quayside/surface';
import type { Country } from '@/utils/project-places';
import type { Figure } from '@/utils/cast';
import type { Frame } from '../Crew/acting';
import type { Ramp } from '../Crew/palette';
import type { Look } from '../Crew/portrait';

/** What people wear in a world of its own. Their faces, hair and build are theirs wherever they are. */
export interface Wardrobe {
  clothing: (p: Pen, who: Figure, f: Frame) => void;
  /** From the shoulder and from the elbow. */
  sleeves: (who: Figure) => readonly [Ramp, Ramp];
  legs?: (who: Figure) => Ramp | null;
  /** What goes on the head of whoever has no hat, or had one of `without`, if anything does. */
  headwear?: (p: Pen, who: Figure, look: Look) => void;
  without?: ReadonlySet<NonNullable<Figure['hat']>>;
}

export interface Dress {
  wardrobe?: Wardrobe;
  /** Different for every place, for what is kept between frames. */
  key?: string;
  /** Its land. With one, something large lies where the clock house or the terminal would be. */
  country?: Country;
  /** It is drawn from nearer. */
  near?: boolean;
  /** Who each of the thirteen looks like. */
  looks?: (id: number) => number;
  /** Six ramps for leaves, as `Quayside/garden.ts` has them. */
  tones?: readonly (readonly string[])[];
  blooms?: readonly [pink: string, pinkLit: string, gold: string, goldLit: string];
  water?: { stream: readonly string[]; bay: readonly [deep: RGB, bright: RGB, gleam: RGB]; sparks: readonly string[] };
  falls?: { falling: readonly string[]; lit: readonly string[]; still?: boolean };
  floor?: (p: Pen, x: number, y: number, w: number, h: number, warm: boolean) => void;
  wall?: { stones: readonly string[]; edge: string; coping: readonly [top: string, under: string, shine: string, back: string] };
  planks?: readonly string[];
  roofs?: readonly (readonly string[])[];
  /** What dusk does after its own colours: three rows of red, green, blue and what is added. */
  grade?: readonly number[];
  /** How deep the shadows on the ground are, against dusk's. */
  shade?: number;
  /** How much the corners darken, and the colour lamps pool in. */
  corners?: number;
  pool?: string;
  /** The shade over everything and the lamps that reach through it: how strong each is against dusk's, and the shade's colour. */
  veil?: number;
  veilOf?: string;
  lamps?: number;
  /** What drifts in the air besides the country's own weather. */
  petals?: readonly [string, string] | null;
  /** The Moon's own. */
  moon?: {
    leaves?: readonly (readonly string[])[];
    tiles?: readonly [cool: readonly string[], warm: readonly string[], joint: string];
    /** What has grown or fallen over the tiles, and how much of them it covers. */
    turf?: readonly [floor: NonNullable<Dress['floor']>, much: number];
    channel?: readonly [deep: RGB, bright: RGB, far: RGB];
    grade?: readonly number[];
    pool?: string;
  };
}

let worn: Dress | null = null;
let cast: ReadonlyMap<number, number> = new Map();
export const wearing = (): Dress | null => worn;
/** Who the place itself says somebody looks like. What is painted once and kept goes by this. */
export const looksHere = (id: number): number => worn?.looks?.(id) ?? id;
/** Who they look like: themselves, wherever they are, or whoever the place says. */
export const lookOf = (id: number): number => cast.get(id) ?? looksHere(id);
/** Says who is themselves here, until it is said again. */
export const setCast = (looks: ReadonlyMap<number, number>): void => { cast = looks; };
export function wear<T>(dress: Dress | null, paint: () => T): T {
  const before = worn;
  worn = dress;
  try { return paint(); } finally { worn = before; }
}
