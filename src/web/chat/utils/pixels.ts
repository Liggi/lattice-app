import { useSyncExternalStore } from 'react';

/**
 * Whether this browser shows Lattice's pixel art: Home's landscape, the views
 * on New, and conversations as the Harbour or the Moon. On unless it has been
 * turned off. Plugin pages can follow it: `'off'` here means off, and
 * a window event of the same name says it has changed in this tab.
 */
export const PIXELS_KEY = 'lattice:pixels';

export function pixelsOn(): boolean {
  try { return localStorage.getItem(PIXELS_KEY) !== 'off'; } catch { return true; }
}

/** What was picked for Home and for each conversation is left as it is, for when it is turned on again. */
export function setPixels(on: boolean): void {
  if (on) localStorage.removeItem(PIXELS_KEY); else localStorage.setItem(PIXELS_KEY, 'off');
  window.dispatchEvent(new Event(PIXELS_KEY));
}

export function watchPixels(tell: () => void): () => void {
  window.addEventListener(PIXELS_KEY, tell);
  window.addEventListener('storage', tell);
  return () => { window.removeEventListener(PIXELS_KEY, tell); window.removeEventListener('storage', tell); };
}

export const usePixels = (): boolean => useSyncExternalStore(watchPixels, pixelsOn, () => true);
