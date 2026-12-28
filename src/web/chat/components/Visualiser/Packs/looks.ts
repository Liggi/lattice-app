/** How each world of its own draws what the engine moves: clothes, what stands at the table and the rest, and the life in it. */
import type { Fitting } from '../Crew/cast';
import type { Dress } from '../Elsewhere/dress';
import type { Press } from '../Jobs/station';
import type { Pen } from '../Quayside/paint';
import type { Point } from '../Walking/ground';
import type { PackMap, PackWorld } from './pack';
import * as rome from './rome/looks';
import { dressIn } from './wardrobes';

export interface Looks {
  dress: Dress | null;
  fittings?: Partial<Record<number, Fitting>>;
  machine?: (p: Pen, machine: Press, t: number) => void;
  ride: (p: Pen, at: Point, now: { sec: number; /** How fast it is going, from 0 to 1. */ speed: number; /** How far its plank or step is out. */ plank: number; riders: () => void }) => void;
  /** What moves on the ground behind everybody, and over them. */
  under?: (p: Pen, map: PackMap, t: number) => void;
  above?: (p: Pen, map: PackMap, t: number) => void;
}
const LOOKS: Record<PackWorld, Looks> = {
  rome: { dress: dressIn('rome'), fittings: rome.fittings, machine: rome.machine, ride: rome.ride, under: rome.under, above: rome.above },
};
export const looksOf = (world: PackWorld): Looks => LOOKS[world];
