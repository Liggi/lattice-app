/**
 * Where you have been: the conversations you opened, most recent first, and the
 * place you left each one. Kept for the browser tab, so two tabs do not pull each
 * other about; a new tab starts from the order of the last one used.
 */
import { useSyncExternalStore } from 'react';
import { parseJson } from '@/utils/json';

/** The words at the reading line when you left, and how far down the view they were. */
export interface LeftAt {
  messageId: string;
  /** Seq of the oldest event that was loaded, so that far back is loaded again. */
  loadedFrom: number | null;
  words: string | null;
  /** The sentence those words are in, to recognise the place by. */
  passage?: string;
  top: number;
  /** The time of the newest thing there, in a conversation that opens at its end once there is anything newer. */
  newest?: number;
}

/** Where the words over a scene were left: the line at the top of them, and how far down it that was. */
export interface LeftTalk { line: string; y: number; newest: number; /** They had made more room for the words. */ expanded?: true }

interface Left { reading?: LeftAt; caret?: number; talk?: LeftTalk }

/** The whole sentence of `text` that `offset` falls in. */
export function sentenceAt(text: string, offset: number): string {
  const start = Math.max(...['. ', '? ', '! '].map((end) => { const at = text.lastIndexOf(end, offset - 1); return at < 0 ? 0 : at + 2; }));
  const length = text.slice(Math.max(start, offset)).search(/[.?!](\s|$)/);
  return text.slice(start, length < 0 ? undefined : Math.max(start, offset) + length + 1).trim();
}

/** Whether a reply is half-written there, as the composer keeps it. */
export function hasDraft(id: string): boolean {
  return Boolean(read<string>('localStorage', `composer-draft-${id}`)?.trim());
}

const VISITS = 'lattice:navigation:visits';
const LEFT = 'lattice:navigation:left';

function read<T>(storage: 'sessionStorage' | 'localStorage', key: string): T | null {
  try { return parseJson(window[storage].getItem(key) ?? 'null') as T | null; } catch { return null; }
}
function write(storage: 'sessionStorage' | 'localStorage', key: string, value: unknown): void {
  try { window[storage].setItem(key, JSON.stringify(value)); } catch { /* storage unavailable: kept for this page only */ }
}

let visits: string[] = read<string[]>('sessionStorage', VISITS) ?? read<string[]>('localStorage', VISITS) ?? [];
const left: Record<string, Left | undefined> = read<Record<string, Left>>('sessionStorage', LEFT) ?? {};
const listeners = new Set<() => void>();

export function visit(id: string): void {
  if (visits[0] === id) return;
  visits = [id, ...visits.filter((other) => other !== id)];
  write('sessionStorage', VISITS, visits);
  write('localStorage', VISITS, visits);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export function useVisits(): string[] {
  return useSyncExternalStore(subscribe, () => visits);
}

export function leaveReading(id: string, reading: LeftAt | undefined): void {
  left[id] = { ...left[id], reading };
  write('sessionStorage', LEFT, left);
}
export function leaveTalk(id: string, talk: LeftTalk | undefined): void {
  left[id] = { ...left[id], talk };
  write('sessionStorage', LEFT, left);
}
export function leaveCaret(id: string, caret: number): void {
  left[id] = { ...left[id], caret };
  write('sessionStorage', LEFT, left);
}
export function leftAt(id: string): Left {
  return left[id] ?? {};
}
