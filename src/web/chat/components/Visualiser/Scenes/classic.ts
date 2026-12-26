import { useSyncExternalStore } from 'react';
import { storage } from '../../../utils/storage';

const KEY = 'lattice.classicConversation';
const watchers = new Set<() => void>();
const read = (): boolean => storage.get<unknown>(KEY, false) === true;

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  window.addEventListener('storage', watcher);
  return () => { watchers.delete(watcher); window.removeEventListener('storage', watcher); };
}

/**
 * Whether Harbour and Moon leave the conversation to Chat, as they did before
 * it could be had in the scene. One choice for this device, for every
 * conversation. Chat is the same either way.
 */
export const useClassic = (): boolean => useSyncExternalStore(watch, read);

export function setClassic(classic: boolean): void {
  if (classic) storage.set(KEY, true);
  else storage.remove(KEY);
  watchers.forEach((watcher) => { watcher(); });
}
