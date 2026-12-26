import { useSyncExternalStore } from 'react';
import { storage } from '../../utils/storage';
import type { HomeScene } from './scene';

/** The landscape Home shows on this device. No other page follows it, and a conversation's own look is kept apart from it. */
const KEY = 'lattice:home-landscape';

let chosen: HomeScene = storage.get<unknown>(KEY, null) === 'moon' ? 'moon' : 'home';
const watchers = new Set<() => void>();

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

export function chooseHomeScene(scene: HomeScene): void {
  chosen = scene;
  storage.set(KEY, scene);
  for (const watcher of watchers) watcher();
}

export const useHomeScene = (): HomeScene => useSyncExternalStore(watch, () => chosen);
