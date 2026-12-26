/** Where the camp is, in picture pixels at the foot of each thing. The page, the painter and the ways round it all read this. */
import type { Station } from '../Crew/actors';
import type { Point } from '../Walking/ground';

/** The tent in a project that began as one person's camp. It stays where the coordinator set out from. */
export const tentAt = (moon: boolean, phone: boolean): Point => (moon ? (phone ? [62, 139] : [141, 141]) : phone ? [70, 114] : [150, 127]);
/** Where they come out of it, and set off from. */
export const doorAt = (moon: boolean, phone: boolean): Point => { const [x, y] = tentAt(moon, phone); return [x + 13, y + 8]; };

/** In somebody's own camp: the tent, the fire, and the stump that what they keep stands on. */
export const CAMP = {
  phone: { tent: [84, 172], fire: [66, 212], stump: [163, 196], lamp: [178, 170] },
  desktop: { tent: [212, 168], fire: [186, 214], stump: [344, 192], lamp: [372, 164] },
} as const;

/** Where what they keep stands: on the stump at a camp, and at the coordinator's end of a project's table. `y` is under it, and `foot` where that meets the ground. */
export function keepAt(phone: boolean, stations: readonly Station[], alone: boolean): { x: number; y: number; foot: number } {
  if (alone) { const [x, y] = CAMP[phone ? 'phone' : 'desktop'].stump; return { x, y: y - 10, foot: y + 0.1 }; }
  const [x, y] = stations[0];
  return { x: x + (phone ? -17 : 17), y: y - 10, foot: y - 0.35 };
}
