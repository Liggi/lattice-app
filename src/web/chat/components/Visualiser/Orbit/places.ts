/** Where everything is at the spaceport, in picture pixels. The page and the painter both read this. */

import type { Station } from '../Crew/actors';

const DESKTOP: readonly Station[] = [
  [230, 185, 'right'],
  [78, 166, 'right'], [46, 151, 'left'], [136, 184, 'left'], [164, 149, 'left'],
  [56, 266, 'right'], [121, 238, 'right'], [169, 278, 'right'], [227, 261, 'left'],
  [409, 247, 'left'], [378, 292, 'left'], [498, 179, 'right'], [455, 205, 'right'],
  // Nearer you, where the coordinator comes to talk.
  [206, 246, 'right'],
];
const PHONE: readonly Station[] = [
  [118, 248, 'left'],
  [55, 175, 'right'], [27, 146, 'left'], [95, 146, 'left'], [133, 171, 'left'],
  [22, 282, 'right'], [36, 221, 'right'], [73, 307, 'right'], [163, 163, 'right'],
  [189, 314, 'left'], [135, 357, 'left'], [181, 219, 'right'], [207, 251, 'right'],
  [128, 311, 'left'],
];
export const stations = (phone: boolean): readonly Station[] => phone ? PHONE : DESKTOP;
