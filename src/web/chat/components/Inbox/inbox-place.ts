/**
 * Where the user is in the Inbox's Work section: Priority or All, and the
 * item selected (on a phone, the item open full width). It lives in the
 * address, replaced in place (`/inbox?view=all&item=<id>`), so Back to the
 * Inbox and a link to an item land on it, as Jobs does with `?job=`. The last
 * place is also kept for the tab's session, so coming back from the sidebar
 * finds it. The list's scroll is kept per history entry. Only ids go in the
 * address; drafts stay in `inbox-drafts.ts`.
 */

import type { InboxItem } from '@/types/inbox-feed';
import { inboxSections, type InboxTab } from './inbox-view';
import { parseJson } from '@/utils/json';

export interface InboxPlace {
  tab: InboxTab;
  item: string | null;
  scroll?: number;
}

const SAVED = 'lattice:place:inbox';
const SCROLL = 'lattice:place:inbox-scroll:';

/** The place the address names, or null when it names none (a bare `/inbox`). */
export function placeFromParams(params: URLSearchParams): InboxPlace | null {
  const view = params.get('view');
  const item = params.get('item');
  if (!view && !item) return null;
  return { tab: view === 'all' ? 'all' : 'priority', item: item || null };
}

/** The address's parameters with the place written in; other parameters (the section `tab`) are kept. */
export function placeParams(prev: URLSearchParams, place: InboxPlace): URLSearchParams {
  const next = new URLSearchParams(prev);
  if (place.tab === 'all') next.set('view', 'all');
  else next.delete('view');
  if (place.item) next.set('item', place.item);
  else next.delete('item');
  return next;
}

/** The tab that lists the item: the one asked for when it does, else All. */
export function tabShowing(items: InboxItem[], id: string, tab: InboxTab): InboxTab {
  // An item the feed no longer has keeps the tab asked for; the Inbox says it has gone.
  if (tab === 'all' || !items.some((item) => item.id === id)) return tab;
  return inboxSections(items, tab).some((section) => section.items.some((item) => item.id === id)) ? tab : 'all';
}

function session(): Storage | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
}

export function readSavedPlace(): InboxPlace {
  try {
    const raw = session()?.getItem(SAVED);
    const saved = raw ? parseJson(raw) as Partial<InboxPlace> | null : null;
    if (saved) return { tab: saved.tab === 'all' ? 'all' : 'priority', item: typeof saved.item === 'string' ? saved.item : null, ...(typeof saved.scroll === 'number' ? { scroll: saved.scroll } : {}) };
  } catch { /* unreadable: start fresh */ }
  return { tab: 'priority', item: null };
}

export function savePlace(place: Omit<InboxPlace, 'scroll'>): void {
  try { session()?.setItem(SAVED, JSON.stringify({ ...readSavedPlace(), ...place })); } catch { /* storage unavailable */ }
}

/** The router keeps an entry's index in `history.state`, the same across a replace. */
function entryIndex(): number | null {
  const idx = (typeof window !== 'undefined' ? (window.history.state as { idx?: unknown } | null)?.idx : undefined);
  return typeof idx === 'number' ? idx : null;
}

export function entryScroll(): number | undefined {
  const idx = entryIndex();
  if (idx === null) return undefined;
  const raw = session()?.getItem(`${SCROLL}${idx}`);
  return raw ? Number(raw) : undefined;
}

export function saveEntryScroll(top: number): void {
  try {
    const idx = entryIndex();
    if (idx !== null) session()?.setItem(`${SCROLL}${idx}`, String(Math.round(top)));
    session()?.setItem(SAVED, JSON.stringify({ ...readSavedPlace(), scroll: Math.round(top) }));
  } catch { /* storage unavailable */ }
}
