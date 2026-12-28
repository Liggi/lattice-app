/** What people wear in each world of its own, for the painter and for their faces and pictures on the page. */
import type { Hat } from '@/utils/cast';
import type { Dress } from '../Elsewhere/dress';
import type { World } from '../Scenes/scene';
import * as rome from './rome/looks';

/** Hats nobody had. The rest are cloths, scarves and flowers, which people keep. */
const MODERN: ReadonlySet<Hat> = new Set<Hat>(['straw', 'sunhat', 'cowboy', 'topper', 'fez', 'beanie', 'cap', 'backcap', 'souwester', 'muffs', 'phones', 'aviator', 'pointed', 'captain', 'toque', 'ushanka', 'boater', 'bowler', 'visor', 'tam', 'tricorn', 'bucket', 'bonnet', 'feathered', 'mortarboard', 'ears', 'sleepcap', 'horned', 'propeller', 'garrison', 'mask']);
const DRESSES: Partial<Record<World, Dress>> = {
  rome: { key: 'rome', wardrobe: { clothing: rome.clothing, sleeves: rome.sleeves, legs: rome.legs, headwear: rome.headwear, without: MODERN } },
};
/** What a world changes about how its people are drawn, or null where it changes nothing. */
export const dressIn = (world: World): Dress | null => DRESSES[world] ?? null;
