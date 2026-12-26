import { type JSX, useEffect, useRef } from 'react';
import { usePixels } from '../../utils/pixels';
import { useActivity } from '../Home/useActivity';
import { prepare } from './painter';
import { useHomeScene } from './home-scene';
import { useRestingSky } from './sky';

/** Lets the page someone opened load first, then lets a burst of changes finish. */
const FIRST_MS = 1_500;
const SETTLED_MS = 400;

/**
 * Keeps the views that no page is showing ready to open. Each is drawn once
 * ahead of its first visit, and once more when the light or the totals change;
 * nothing in them moves until they are on a page again.
 */
export const LandscapeKeeper = (): JSX.Element | null => (usePixels() ? <Keeping /> : null);

function Keeping(): null {
  const { totals, lost, ready } = useActivity();
  const light = useRestingSky();
  const home = useHomeScene();
  const begun = useRef(false);
  const known = ready && (lost.length > 0 || Object.values(totals).every((total) => total !== null));
  useEffect(() => {
    if (!known) return;
    const timer = setTimeout(() => {
      begun.current = true;
      prepare([home, 'village', 'camp'], light, totals);
    }, begun.current ? SETTLED_MS : FIRST_MS);
    return () => clearTimeout(timer);
  }, [home, known, light, totals]);
  return null;
}
