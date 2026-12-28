/**
 * A world of its own: a map to walk about in, what is painted on it, what
 * people come in, and how they are drawn. The company in it, its work and
 * everything it does are the harbour's. Nothing here draws or loads a picture,
 * so the page and the painter can both read it.
 */
import type { Station } from '../Crew/actors';
import type { Haunt } from '../Together/haunts';
import type { Narrow, Point, Poly } from '../Walking/ground';
import type { World } from '../Scenes/scene';
import { ROME } from './haunts';
import romeDesktop from './rome/desktop/map.json';
import romePhone from './rome/phone/map.json';

/** Something people can go behind: where its picture goes, where it meets the ground, and what it stands on. */
export interface Prop { name: string; x: number; y: number; base: number; foot?: readonly [x0: number, y0: number, x1: number, y1: number] }
/** What people come and go in. It stops at `moored`, and `from` and `to` are how far off it is when it is first and last seen. */
export interface Arrive {
  off: readonly Point[]; inside: number; shore: Point; welcome: Point; met: Point; desk: Point;
  moored: Point; seats: readonly [number, number, number]; from: Point; to: Point;
}
export interface PackMap {
  spots: readonly Station[];
  floor: readonly Poly[];
  narrows: readonly Narrow[];
  props: readonly Prop[];
  blocks: readonly (readonly [x0: number, y0: number, x1: number, y1: number])[];
  machine: Point;
  /** Where somebody stands to start it. */
  lever: Point;
  arrive: Arrive;
  haunts: readonly Haunt[];
  /** Where whoever has something for the coordinator stands to give it, and where it goes with nobody there. */
  counter: readonly Point[];
  drop: Point;
  lights: readonly (readonly [x: number, y: number, radius: number, strength: number, colour?: string])[];
  /** The highest row to open on, as long as everybody is still clear of the reply box. */
  open?: number;
  /** How far whoever has the telescope steps from it for anything else, where the harbour's way would put them over somebody. */
  aside?: Point;
}
export type PackWorld = Exclude<World, 'harbour' | 'moon'>;
export interface Pack {
  id: PackWorld;
  /** What it is called to somebody who can't see it. */
  label: string;
  desktop: PackMap;
  phone: PackMap;
}

/** As a map is written down. What it leaves out follows from the rest, as it does in the harbour. */
interface Written extends Partial<Pick<PackMap, 'narrows' | 'blocks' | 'haunts' | 'counter' | 'drop' | 'lever' | 'lights' | 'open' | 'aside'>>, Pick<PackMap, 'spots' | 'floor' | 'machine'> {
  props?: readonly { file: string; x: number; y: number; base: number; foot?: Prop['foot'] }[];
  arrive: { seat: Point; land: Point; meet: Point; host: Point };
  /** The way it comes, from out of sight to where it stops. */
  course: readonly Point[];
}
/** A step along the way off it. */
const PACE = 10;
function read(written: unknown, phone: boolean, haunts: readonly Haunt[] = []): PackMap {
  const map = written as Written, [hx, hy] = map.spots[0], side = phone ? -1 : 1, { seat, land, meet, host } = map.arrive;
  const steps = Math.max(1, Math.round(Math.hypot(land[0] - seat[0], land[1] - seat[1]) / PACE)), far: Point = [map.course[0][0] - seat[0], map.course[0][1] - seat[1]];
  return {
    narrows: map.narrows ?? [], blocks: map.blocks ?? [], haunts: map.haunts ?? haunts, lights: map.lights ?? [], open: map.open ?? (phone ? -30 : undefined),
    spots: map.spots, aside: map.aside, floor: map.floor, machine: map.machine,
    props: (map.props ?? []).map(({ file, ...prop }) => ({ name: file.replace(/^props\/|\.png$/g, ''), ...prop })),
    lever: map.lever ?? [map.machine[0] - 27, map.machine[1] + 1],
    counter: map.counter ?? (phone ? [[hx + 16, hy - 6], [hx - 17, hy + 13]] : [[hx - 27, hy - 5], [hx - 22, hy - 17]]),
    drop: map.drop ?? [hx + 36 * side, hy - 21],
    arrive: {
      moored: seat, shore: land, met: meet, welcome: host, inside: 1, seats: [12, -10, -32], desk: [hx - (phone ? 33 : 40), hy + (phone ? 19 : 34)], from: far, to: far,
      off: Array.from({ length: steps }, (_, i): Point => [Math.round(seat[0] + (land[0] - seat[0]) * i / steps), Math.round(seat[1] + (land[1] - seat[1]) * i / steps)]),
    },
  };
}

const PACKS: Record<PackWorld, Pack> = {
  rome: { id: 'rome', label: 'Roman courtyard', desktop: read(romeDesktop, false, ROME.desktop), phone: read(romePhone, true, ROME.phone) },
};
export const isPack = (world: World): world is PackWorld => world in PACKS;
export const packOf = (world: World): Pack | undefined => (isPack(world) ? PACKS[world] : undefined);
export const mapOf = (world: World, phone: boolean): PackMap | undefined => packOf(world)?.[phone ? 'phone' : 'desktop'];
