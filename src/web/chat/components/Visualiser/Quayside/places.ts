/** Where everything is in the harbour, in picture pixels. The page and the painter both read this. */

import type { Station } from '../Crew/actors';

/** The walking area, and the landscape beyond each side of it. The spaceport is drawn to the same size. */
export const plan = (phone: boolean): { width: number; height: number; padX: number; padY: number; phone: boolean } => phone
  ? { width: 228, height: 392, padX: 52, padY: 66, phone }
  : { width: 552, height: 336, padX: 196, padY: 126, phone };

/** Water behind the composer. It isn't part of the walkable or pannable area. */
export const foregroundDepth = (phone: boolean): number => phone ? 128 : 64;

const DESKTOP: readonly Station[] = [
  [226, 157, 'right'],
  [81, 149, 'right'], [51, 144, 'left'], [137, 164, 'left'], [181, 136, 'left'],
  [59, 255, 'right'], [124, 224, 'right'], [152, 255, 'right'], [212, 239, 'left'],
  [438, 229, 'left'], [385, 272, 'left'], [464, 165, 'right'], [409, 189, 'right'],
  // Nearer you, where the coordinator comes to talk.
  [214, 226, 'right'],
];
const PHONE: readonly Station[] = [
  [126, 211, 'left'],
  [58, 141, 'right'], [29, 122, 'left'], [94, 121, 'left'], [133, 137, 'left'],
  [30, 249, 'right'], [48, 199, 'right'], [78, 260, 'right'], [146, 345, 'left'],
  [181, 302, 'left'], [116, 344, 'left'], [190, 152, 'right'], [172, 228, 'right'],
  [120, 320, 'right'],
];
export const stations = (phone: boolean): readonly Station[] => phone ? PHONE : DESKTOP;

/** Where the stream ends and the mill's side of the quay begins. */
export const millBank = (phone: boolean): number => phone ? 184 : 383;
/** The mill wheel's hub is over the edge of the quay, so that it dips into the stream and is clear of the chart beside it. */
export const millWheel = (phone: boolean): { x: number; y: number; size: number } => ({ x: millBank(phone) + 1, ...(phone ? { y: 100, size: 19 } : { y: 104, size: 23 }) });
