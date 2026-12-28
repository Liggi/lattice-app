/** Where a project's jobs run, in picture pixels at the foot of the machine. The page, the painter and the ways round it all read this. */
import type { PackMap } from '../Packs/pack';
import type { Point } from '../Walking/ground';

export const machineAt = (moon: boolean, phone: boolean, map?: PackMap): Point => map?.machine ?? (moon ? phone ? [198, 185] : [403, 156] : phone ? [155, 117] : [354, 130]);
/** Where somebody stands to pull its lever. */
export const leverAt = (moon: boolean, phone: boolean, map?: PackMap): Point => { if (map) return map.lever; const [x, y] = machineAt(moon, phone); return [x - 27, y + 1]; };
/** On a wider page the wheel is out over the stream, so there are planks out to the mill. */
export const PLANKS = { x0: 294, x1: 372, y0: 123, y1: 134 };
