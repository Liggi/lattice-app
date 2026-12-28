/**
 * Where people go in the course of their work, besides their own place, in
 * picture pixels at the feet. A place away from theirs has to suit what they
 * are at, so that somebody watching can tell what they went for.
 */
import type { Activity, Face } from '../Crew/actors';
import type { PackMap } from '../Packs/pack';
import type { Ground } from '../Walking/ground';
import type { Errand, Thing } from './deeds';

export interface Haunt { name: string; at: readonly [x: number, y: number]; deed: Errand; /** Which way they turn to it. */ face: Face; /** With their back to us. */ away?: boolean; /** Only with the big building at the back, or only with something large there instead. */ only?: 'empty' | 'lived' }

const HARBOUR: { desktop: readonly Haunt[]; phone: readonly Haunt[] } = {
  desktop: [
    { name: 'shelves', at: [22, 155], deed: 'shelve', face: 'left', away: true },
    { name: 'archive door', at: [146, 118], deed: 'shelve', face: 'right', away: true, only: 'empty' },
    { name: 'sheet rack', at: [98, 227], deed: 'hang', face: 'right', away: true },
    { name: 'quay stores', at: [233, 211], deed: 'rummage', face: 'right' },
    { name: 'mill stores', at: [501, 174], deed: 'rummage', face: 'right' },
    { name: 'bridge foot', at: [290, 166], deed: 'dip', face: 'right' },
    { name: 'court edge', at: [270, 239], deed: 'dip', face: 'right' },
    { name: 'pier head', at: [366, 252], deed: 'dip', face: 'left' },
    { name: 'pier end', at: [440, 264], deed: 'spy', face: 'right' },
    { name: 'pier side', at: [362, 268], deed: 'spy', face: 'left' },
    { name: 'quay wall', at: [172, 265], deed: 'spy', face: 'right' },
  ],
  phone: [
    { name: 'shelves', at: [15, 130], deed: 'shelve', face: 'left', away: true },
    { name: 'archive door', at: [62, 106], deed: 'shelve', face: 'right', away: true, only: 'empty' },
    { name: 'sheet rack', at: [62, 215], deed: 'hang', face: 'left', away: true },
    { name: 'pier stores', at: [170, 334], deed: 'rummage', face: 'right' },
    { name: 'mill side', at: [212, 178], deed: 'rummage', face: 'right' },
    { name: 'pier foot', at: [88, 300], deed: 'dip', face: 'left' },
    { name: 'pier end', at: [202, 324], deed: 'spy', face: 'right' },
    { name: 'pier rail', at: [202, 250], deed: 'spy', face: 'right' },
  ],
};
const MOON: { desktop: readonly Haunt[]; phone: readonly Haunt[] } = {
  desktop: [
    { name: 'archive', at: [29, 163], deed: 'shelve', face: 'left', away: true },
    { name: 'airlock', at: [242, 132], deed: 'shelve', face: 'right', away: true, only: 'empty' },
    { name: 'survey wall', at: [94, 234], deed: 'hang', face: 'right', away: true },
    { name: 'power cells', at: [229, 239], deed: 'rummage', face: 'right' },
    { name: 'pad stores', at: [490, 230], deed: 'rummage', face: 'right' },
    { name: 'rover', at: [488, 287], deed: 'mend', face: 'right', away: true },
    { name: 'dome beds', at: [196, 131], deed: 'tend', face: 'right', away: true },
    { name: 'water beds', at: [104, 131], deed: 'tend', face: 'right', away: true },
    { name: 'receiver', at: [432, 158], deed: 'tend', face: 'left', away: true },
    { name: 'channel', at: [362, 262], deed: 'spy', face: 'left' },
    { name: 'channel head', at: [372, 222], deed: 'spy', face: 'left' },
    { name: 'lower rail', at: [214, 284], deed: 'spy', face: 'right' },
  ],
  phone: [
    { name: 'archive', at: [15, 162], deed: 'shelve', face: 'left', away: true },
    { name: 'airlock', at: [48, 129], deed: 'shelve', face: 'right', away: true, only: 'empty' },
    { name: 'survey wall', at: [58, 216], deed: 'hang', face: 'left', away: true },
    { name: 'cells', at: [170, 338], deed: 'rummage', face: 'right' },
    { name: 'pad stores', at: [203, 282], deed: 'rummage', face: 'right' },
    { name: 'dome beds', at: [96, 129], deed: 'tend', face: 'right', away: true },
    { name: 'pad edge', at: [208, 146], deed: 'spy', face: 'right' },
    { name: 'lower rail', at: [136, 288], deed: 'spy', face: 'right' },
    { name: 'channel', at: [174, 290], deed: 'spy', face: 'left' },
  ],
};
export const hauntsOf = ({ moon, phone, lived, map }: Pick<Ground, 'moon' | 'phone' | 'lived' | 'map'>): readonly Haunt[] => map?.haunts ?? (moon ? MOON : HARBOUR)[phone ? 'phone' : 'desktop'].filter(({ only }) => only === undefined || only === (lived ? 'lived' : 'empty'));

/** What each kind of work sends people off for, what they take and what they come back with. Directing and comparing send nobody anywhere. */
export const ERRANDS: Partial<Record<Activity, readonly { deed: Errand; out?: Thing; back?: Thing }[]>> = {
  read: [{ deed: 'shelve', out: 'books', back: 'books' }],
  make: [{ deed: 'hang', out: 'sheet', back: 'blank' }, { deed: 'mend', out: 'kit', back: 'kit' }, { deed: 'rummage', back: 'crate' }],
  check: [{ deed: 'dip', out: 'jar', back: 'filled' }, { deed: 'tend', out: 'jar', back: 'filled' }, { deed: 'hang' }],
  look: [{ deed: 'spy', out: 'spyglass', back: 'spyglass' }, { deed: 'tend', out: 'kit', back: 'kit' }],
};

/** Where whoever has something for the coordinator stands to give it, first free first. */
const COUNTER: Record<'harbour' | 'moon', Record<'desktop' | 'phone', readonly (readonly [number, number])[]>> = {
  harbour: { desktop: [[199, 152], [204, 140]], phone: [[142, 205], [109, 224]] },
  moon: { desktop: [[202, 180], [208, 168]], phone: [[139, 246], [100, 261]] },
};
export const counterOf = (moon: boolean, phone: boolean, map?: PackMap): readonly (readonly [number, number])[] => map?.counter ?? COUNTER[moon ? 'moon' : 'harbour'][phone ? 'phone' : 'desktop'];

/** Behind the table, where something can be put down on it with nobody there to take it. */
const DROP: Record<'harbour' | 'moon', Record<'desktop' | 'phone', readonly [number, number]>> = {
  harbour: { desktop: [262, 136], phone: [90, 190] },
  moon: { desktop: [258, 162], phone: [86, 228] },
};
export const dropOf = (moon: boolean, phone: boolean, map?: PackMap): readonly [number, number] => map?.drop ?? DROP[moon ? 'moon' : 'harbour'][phone ? 'phone' : 'desktop'];
