/**
 * Unsent work on an Inbox item, kept in this browser as the chat composer
 * keeps its draft (localStorage, never the URL or the server): the typed
 * reply, an edit to the card's draft text, and notes drawn on its
 * screenshots.
 *
 * Each draft records the request it was written against as a short hash
 * (`requestMark`), not a copy of the request. When the item asks something
 * else (a new question, a new turn, a new failure), nothing is applied to the
 * new request: the edit and the notes are dropped, and the typed words are
 * kept aside as `earlier`, which the reply box offers to put back or discard.
 *
 * A draft whose item is missing from the feed is kept for `GONE_GRACE_MS`,
 * so a source that drops an item for a refresh or two does not take the
 * user's words with it; after that the draft is removed.
 */

import type { InboxItem } from '@/types/inbox-feed';
import type { PendingAnnotation } from '../../utils/annotations-format';
import { itemSubject } from './inbox-view';
import { parseJson } from '@/utils/json';

export interface InboxDraft {
  /** The request this was written against (`requestMark`). */
  mark: string;
  text?: string;
  /** The card's editable draft as the user changed it. */
  edit?: string;
  notes?: PendingAnnotation[];
  /** Words typed against an earlier request of this item, kept for the user to put back or discard. */
  earlier?: string;
  /** When the feed was first seen without this item. */
  goneAt?: number;
}

const PREFIX = 'inbox-draft:';

/**
 * How long a draft outlives its item's absence from the feed. A plugin source
 * can miss a sync or a server can restart and briefly list fewer items; a
 * working day covers those, and still clears drafts for items that were
 * answered or withdrawn elsewhere before they pile up.
 */
export const GONE_GRACE_MS = 24 * 60 * 60 * 1000;

/** FNV-1a, 32 bits: a short fingerprint, so the request's text is not stored a second time. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * What the item asks, as far as a reply depends on it. An id can stay the
 * same while the request changes (a project's failed run, a plugin item that
 * asks again or gets a new turn), so the arrival time, the question and the
 * draft to edit count.
 */
export function requestMark(item: InboxItem): string {
  return fingerprint(JSON.stringify([item.since, itemSubject(item), item.artifact?.body ?? null]));
}

function key(itemId: string): string {
  return `${PREFIX}${itemId}`;
}

function remove(itemId: string): void {
  try { localStorage.removeItem(key(itemId)); } catch { /* storage unavailable */ }
}

function readRaw(itemId: string): InboxDraft | null {
  try {
    const raw = localStorage.getItem(key(itemId));
    const draft = raw ? parseJson(raw) as InboxDraft | null : null;
    return draft && typeof draft.mark === 'string' ? draft : null;
  } catch {
    return null;
  }
}

function store(itemId: string, draft: InboxDraft): void {
  const { goneAt: _goneAt, ...kept } = draft;
  const empty = !kept.text?.trim() && kept.edit === undefined && !kept.notes?.length && !kept.earlier?.trim();
  if (empty) { remove(itemId); return; }
  try { localStorage.setItem(key(itemId), JSON.stringify(kept)); } catch { /* quota: keep it in memory only */ }
}

/**
 * The item's draft for its current request, or null. A draft written against
 * an earlier request keeps only its typed words, as `earlier`.
 */
export function readDraft(item: InboxItem): InboxDraft | null {
  const draft = readRaw(item.id);
  if (!draft) return null;
  const mark = requestMark(item);
  if (draft.mark === mark) return draft;
  const earlier = [draft.earlier, draft.text].map((t) => t?.trim()).filter(Boolean).join('\n\n');
  const moved: InboxDraft = { mark, ...(earlier ? { earlier } : {}) };
  store(item.id, moved);
  return earlier ? moved : null;
}

/** Updates part of the item's draft; a draft left with nothing in it is removed. */
export function writeDraft(item: InboxItem, part: Partial<Omit<InboxDraft, 'mark' | 'goneAt'>>): void {
  store(item.id, { ...(readDraft(item) ?? {}), ...part, mark: requestMark(item) });
}

export function clearDraft(itemId: string): void {
  remove(itemId);
}

const restored = new EventTarget();

/**
 * Puts back a draft taken when an answer was sent, after that answer was
 * undone. Only onto the same request: if the item has moved on, nothing is
 * restored. Mounted fields for the item re-read it.
 */
export function restoreDraft(item: InboxItem, draft: InboxDraft): boolean {
  if (draft.mark !== requestMark(item)) return false;
  store(item.id, draft);
  restored.dispatchEvent(new CustomEvent('restored', { detail: item.id }));
  return true;
}

/** Calls `onRestore` when the item's draft is put back after an Undo. */
export function onDraftRestored(itemId: string, onRestore: () => void): () => void {
  const listener = (event: Event) => { if ((event as CustomEvent<string>).detail === itemId) onRestore(); };
  restored.addEventListener('restored', listener);
  return () => restored.removeEventListener('restored', listener);
}

/**
 * Marks drafts whose items the feed no longer lists, and removes those that
 * have been missing longer than `GONE_GRACE_MS`. An item that comes back
 * clears its mark.
 */
export function pruneDrafts(liveIds: ReadonlySet<string>, now: number = Date.now()): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      const id = k.slice(PREFIX.length);
      const draft = readRaw(id);
      if (!draft) { localStorage.removeItem(k); continue; }
      if (liveIds.has(id)) {
        if (draft.goneAt !== undefined) localStorage.setItem(k, JSON.stringify({ ...draft, goneAt: undefined }));
      } else if (draft.goneAt === undefined) {
        localStorage.setItem(k, JSON.stringify({ ...draft, goneAt: now }));
      } else if (now - draft.goneAt > GONE_GRACE_MS) {
        localStorage.removeItem(k);
      }
    }
  } catch { /* storage unavailable */ }
}
