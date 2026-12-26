import { Factory, House, Inbox, Sunrise, Tent, type LucideIcon } from 'lucide-react';
import type { Place } from '../Landscape/art/types';
import type { HomeScene } from '../Landscape/scene';

interface PlaceOnMap {
  place: Place;
  name: string;
  Icon: LucideIcon;
  /** Where its label points, on the 600 by 394 picture. */
  x: number;
  y: number;
  /** The label hangs below its point. */
  below?: boolean;
  /** The row its name waits at while the place is out of view, where that is not the label's own. */
  waits?: number;
}

/** The names over the first landscape, from the summit down to the works. */
const EARTH: PlaceOnMap[] = [
  { place: 'today', name: 'Today', Icon: Sunrise, x: 276, y: 45 },
  { place: 'projects', name: 'Projects', Icon: House, x: 121, y: 183 },
  { place: 'sessions', name: 'Sessions', Icon: Tent, x: 331, y: 210 },
  { place: 'inbox', name: 'Priority inbox', Icon: Inbox, x: 541, y: 153 },
  { place: 'jobs', name: 'Jobs', Icon: Factory, x: 514, y: 309, below: true },
];

/** The same names on the Moon: the observatory, the spaceport, the garden domes, the receiver and the power station. */
const ON_THE_MOON: Record<Place, [x: number, y: number]> = {
  today: [361, 60], projects: [120, 153], sessions: [291, 222], inbox: [531, 134], jobs: [501, 332],
};

export const PLACES: Record<HomeScene, PlaceOnMap[]> = {
  home: EARTH,
  // On a phone the observatory stands at the edge where Priority inbox would wait, so it waits over the lake, below Sessions.
  moon: EARTH.map((it) => ({ ...it, x: ON_THE_MOON[it.place][0], y: ON_THE_MOON[it.place][1], waits: it.place === 'inbox' ? 232 : undefined })),
};

export const nameOf = (place: Place): string => EARTH.find((it) => it.place === place)!.name;
