/** Apart from the wardrobes, so that the painter's worker has no React in it. */
import { createContext, useContext } from 'react';
import type { Dress } from '../Elsewhere/dress';
import type { PackWorld } from './pack';
import { dressIn } from './wardrobes';

/** The world of its own that is up, for whatever shows somebody from it. */
export const PackContext = createContext<PackWorld | null>(null);
export const useDress = (): Dress | null => { const pack = useContext(PackContext); return pack && dressIn(pack); };
