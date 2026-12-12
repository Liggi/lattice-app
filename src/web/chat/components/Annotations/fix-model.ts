/**
 * The model a fix session starts on. It starts as Settings' default for new
 * sessions; a pick in the note card or in Inbox → Annotations holds for both
 * until the page reloads.
 */

import { useCallback, useSyncExternalStore } from 'react';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import { useInklingStatus } from '../../hooks/useInklingStatus';
import { defaultLaunchChoice, type LaunchChoice } from '../Composer/launch-choice';
import { useLaunchModelOptions, type LaunchModelOptions } from '../Composer/launch-models';

let picked: LaunchChoice | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setPicked(next: LaunchChoice): void {
  picked = next;
  listeners.forEach((listener) => listener());
}

/** For tests: back to Settings' default. */
export function resetFixModel(): void {
  picked = null;
  listeners.forEach((listener) => listener());
}

export function useFixModel(): { choice: LaunchChoice; options: LaunchModelOptions; setChoice: (next: LaunchChoice) => void } {
  const { serverConfig, claudeEndpoints } = usePreferencesContext();
  const { data: inkling } = useInklingStatus();
  const options = useLaunchModelOptions();
  const current = useSyncExternalStore(subscribe, () => picked);
  const choice = current ?? defaultLaunchChoice(serverConfig, inkling?.installed === true, claudeEndpoints);
  const setChoice = useCallback((next: LaunchChoice) => setPicked(next), []);
  return { choice, options, setChoice };
}
