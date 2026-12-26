/** The three keys that work on every page, and the page parts they and Search can open. */
import { type MouseEvent, useEffect, useSyncExternalStore } from 'react';
import { OVERLAY_ATTR } from '../components/Annotations/page-context';
import { isApplePlatform } from '../components/shared/StateGlyph';

export const KEYS = { search: 'K', back: 'J', panel: 'I' } as const;
export const modifier = (): string => (isApplePlatform() ? '⌘' : 'Ctrl');
/** For a tooltip: "⌘J" or "Ctrl J". */
export const spelled = (key: string): string => (isApplePlatform() ? `⌘${key}` : `Ctrl ${key}`);

/** Whether this is the platform's own command key with `letter`, and nothing else held. */
export function isCommand(event: KeyboardEvent, letter: string): boolean {
  if (event.altKey || event.shiftKey || event.isComposing) return false;
  if (isApplePlatform() ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return false;
  // The letter as printed; on a keyboard with no Latin letters, the key in its place.
  const typed = /^[a-z]$/i.test(event.key) ? event.key : event.code.replace(/^Key/, '');
  return typed.toUpperCase() === letter;
}

/** A window that has to be dealt with first: leaving the page would lose what is in it. */
export function somethingIsOver(): boolean {
  return [...document.querySelectorAll(`[aria-modal="true"], [data-side-chat], [${OVERLAY_ATTR}]`)]
    .some((window) => (window as HTMLElement).dataset.testid !== 'command-palette');
}

/**
 * An Enter that opened a page must not also act on it: the Inbox answers a
 * decision on Enter and a conversation sends its draft. Ignores that press while
 * it is held, and a second one inside a double-tap (500 ms, as macOS counts a
 * double-click).
 */
const DOUBLE_TAP_MS = 500;
export function spendEnter(): void {
  const from = performance.now();
  const down = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter') return;
    if (!event.repeat && performance.now() - from > DOUBLE_TAP_MS) { window.removeEventListener('keydown', down, true); return; }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener('keydown', down, true);
}

/** For a button that goes somewhere: a press from the keyboard is spent on it. */
export const spent = (go: () => void) => (event: MouseEvent): void => {
  if (event.detail === 0) spendEnter();
  go();
};

export interface PagePart { open: boolean; toggle: () => void }
type Part = 'sidebar' | 'panel';
let parts: Partial<Record<Part, PagePart>> = {};
const listeners = new Set<() => void>();
function setPart(name: Part, part: PagePart | undefined): void {
  parts = { ...parts, [name]: part };
  for (const listener of listeners) listener();
}

/** Tells the shortcuts about a sidebar or panel this page has. Null while it has none. */
export function usePagePart(name: Part, open: boolean, toggle: (() => void) | null): void {
  useEffect(() => {
    if (!toggle) return;
    setPart(name, { open, toggle });
    return () => setPart(name, undefined);
  }, [name, open, toggle]);
}
export function usePageParts(): Partial<Record<Part, PagePart>> {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => parts);
}
