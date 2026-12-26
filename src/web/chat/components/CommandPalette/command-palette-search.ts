/**
 * What the command palette lists and in what order. Pure, so the ranking can
 * be tested without a browser: the component turns live app state into
 * `PaletteItem`s and draws whatever `searchPalette` returns.
 */

import type { UnifiedConversationSummary } from '../../types';
import { formatAgo } from '@/types/project-state';
import { messageHref } from '../ConversationView/message-jump';

export type PaletteGroup = 'Back to' | 'Recent' | 'Workers here' | 'This page' | 'New' | 'Search everything' | 'Projects' | 'Sessions' | 'Inbox' | 'Pull requests' | 'Jobs' | 'Go to' | 'Past work' | 'Archived';

/** A search kept to one kind of thing: the lists behind Projects and Sessions on Home. */
export type PaletteScope = 'project' | 'session';

export type PaletteKind = 'project' | 'worker' | 'session' | 'archived' | 'pr' | 'page' | 'action' | 'job' | 'inbox' | 'hit';

/** What a past-work hit is, as the search index names it. */
export type PastWorkKind = 'message' | 'reply' | 'report' | 'decision' | 'finding';

export type PaletteTarget =
  | { type: 'navigate'; to: string }
  | { type: 'external'; href: string }
  /** A project decision or finding, shown whole inside the palette. */
  | { type: 'note'; conversationId: string; seq: number }
  | { type: 'settings' }
  | { type: 'run'; run: () => void }
  | { type: 'scope'; scope: PaletteScope | null };

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  kind: PaletteKind;
  title: string;
  /** Shown under the title only on the highlighted row. */
  subtitle?: string;
  /** Beside a conversation's title: its folder, or the project a worker is in. What tells similar names apart. */
  where?: string;
  /** When a conversation was last used, as the sidebar says it. */
  ago?: string;
  /** For a conversation you left: the sentence you were reading, unless that was the latest, and whether a reply is half-written. */
  passage?: string;
  draft?: boolean;
  /** Matched like the subtitle but never shown. */
  keywords?: string;
  /** Epoch ms of last use, for ordering ties and the Recent group. */
  lastUsed?: number;
  /** Shown on a row whose shortcut really works. */
  keys?: string[];
  target: PaletteTarget;
  /** A past-work hit: the text around the match, matched words between \u0001 and \u0002, and where it is from (always shown). */
  hit?: { excerpt: string; where: string; when: string; archived: boolean; kind: PastWorkKind; caption: boolean };
}

/** One hit from GET /api/search. */
export interface PastWorkHit {
  conversationId: string;
  messageId: string | null;
  seq: number;
  kind: PastWorkKind;
  at: number;
  excerpt: string;
  caption: string | null;
  archived: boolean;
  title: string | null;
  target: { messageId: string; seq: number } | null;
}

/** "3 Dec" this year, "3 Dec 2025" before it, "today" and "yesterday" near now. */
export function whenLabel(at: number, now = Date.now()): string {
  const day = (ms: number) => new Date(ms).toDateString();
  if (day(at) === day(now)) return 'today';
  if (day(at) === day(now - 86_400_000)) return 'yesterday';
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/**
 * A past-work hit as a palette row: the matching text first, then the
 * conversation it is in and when (what it is shows as the row's icon), so it
 * can be recognised; it opens the conversation at that message.
 */
export function pastWorkItem(hit: PastWorkHit, conversationName: string | undefined, now = Date.now()): PaletteItem {
  const where = conversationName ?? hit.title ?? 'Untitled session';
  const excerpt = hit.caption ?? hit.excerpt;
  const plain = excerpt.replace(/[\u0001\u0002]/g, '');
  const target: PaletteTarget = hit.target
    ? { type: 'navigate', to: messageHref(hit.conversationId, hit.target) }
    : hit.kind === 'decision' || hit.kind === 'finding'
      ? { type: 'note', conversationId: hit.conversationId, seq: hit.seq }
      : { type: 'navigate', to: `/c/${encodeURIComponent(hit.conversationId)}` };
  return {
    id: `hit:${hit.conversationId}:${hit.messageId ?? hit.seq}`,
    group: 'Past work',
    kind: 'hit',
    title: plain,
    lastUsed: hit.at,
    target,
    hit: { excerpt, where, when: whenLabel(hit.at, now), archived: hit.archived, kind: hit.kind, caption: hit.caption !== null },
  };
}

/** Groups in the order they are drawn once the reader has typed something. */
const SEARCH_GROUP_ORDER: PaletteGroup[] = ['Projects', 'Sessions', 'Workers here', 'Inbox', 'Pull requests', 'Jobs', 'Go to', 'This page', 'New', 'Past work', 'Archived'];
const SEARCH_GROUP_LIMIT: Partial<Record<PaletteGroup, number>> = { Archived: 20 };
const DEFAULT_GROUP_LIMIT = 8;
const RECENT_LIMIT = 5;

/** The last folder of a working directory: `~/src/payments-service` → `payments-service`. */
export function folderName(path: string | undefined | null): string | undefined {
  if (!path) return undefined;
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean);
  return parts.at(-1);
}

/**
 * The title a conversation's sidebar row would show, without the ambient read.
 * Until a name is set or generated it is "New session", never the first
 * message, which is often a pasted link.
 */
export function conversationTitle(conversation: UnifiedConversationSummary): string {
  return conversation.customName?.trim()
    || conversation.projectName?.trim()
    || conversation.insights?.context?.mission?.trim()
    || conversation.insights?.purpose?.trim()
    || conversation.topic?.trim()
    || 'New session';
}

function lastUsed(conversation: UnifiedConversationSummary): number {
  const value = new Date(conversation.lastActivityAt ?? conversation.updatedAt).getTime();
  return Number.isFinite(value) ? value : 0;
}

export function conversationItem(conversation: UnifiedConversationSummary, archived = false, project?: UnifiedConversationSummary): PaletteItem {
  const kind: PaletteKind = archived ? 'archived' : conversation.coordinator ? 'project' : project ? 'worker' : 'session';
  return {
    id: `conv:${conversation.conversationId}`,
    group: archived ? 'Archived' : conversation.coordinator ? 'Projects' : project ? 'Workers here' : 'Sessions',
    kind,
    title: conversationTitle(conversation),
    where: archived ? undefined : kind === 'worker' ? `Worker in ${conversationTitle(project!)}` : folderName(conversation.workingDirectory),
    ago: formatAgo(Date.now() - lastUsed(conversation)),
    subtitle: archived ? 'Archived' : undefined,
    keywords: [conversation.workingDirectory, conversation.conversationId, conversation.initialPromptPreview].filter(Boolean).join(' '),
    lastUsed: lastUsed(conversation),
    target: { type: 'navigate', to: `/c/${conversation.conversationId}` },
  };
}

/**
 * How well `query` matches an item; 0 means it does not. Every word of the
 * query has to be found. A title that starts with the query beats a word in
 * the title that does, which beats the query inside a word, which beats a
 * match in the folder or id, which beats the letters in order with gaps.
 */
export function scoreItem(item: PaletteItem, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const title = item.title.toLowerCase();
  const extra = `${item.subtitle ?? ''} ${item.keywords ?? ''}`.toLowerCase();
  if (title === q) return 1000;
  if (title.startsWith(q)) return 900;

  let total = 0;
  for (const word of q.split(/\s+/).filter(Boolean)) {
    const at = title.indexOf(word);
    if (at === 0) total += 120;
    else if (at > 0 && /[^a-z0-9]/.test(title[at - 1] ?? '')) total += 100;
    else if (at > 0) total += 60;
    else if (extra.includes(word)) total += 30;
    else if (isSubsequence(word, title)) total += 10;
    else return 0;
  }
  return total;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const char of haystack) {
    if (char === needle[i]) i += 1;
    if (i === needle.length) return true;
  }
  return needle.length === 0;
}

/**
 * The rows to draw, already grouped and in order. With nothing typed: the
 * conversation you came from, the ones you opened before it (then the most
 * recently active, while there are fewer than five), and everywhere else you
 * can go. Jobs and archived work only appear once the reader searches, and past
 * work (from the search index) after every instant match. With a scope, only
 * that kind of thing, all of it.
 */
export function searchPalette(
  items: PaletteItem[], query: string, pastWork: PaletteItem[] = [],
  { visited = [], here = null, scope = null }: { visited?: PaletteItem[]; here?: string | null; scope?: PaletteScope | null } = {},
): PaletteItem[] {
  const q = query.trim();
  const newestFirst = (a: PaletteItem, b: PaletteItem): number => (b.lastUsed ?? 0) - (a.lastUsed ?? 0);
  const matching = (from: PaletteItem[]): PaletteItem[] => from
    .map((item) => ({ item, score: scoreItem(item, q) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || newestFirst(a.item, b.item))
    .map((entry) => entry.item);

  if (scope) {
    const listed = items.filter((item) => item.kind === scope);
    if (!q) return [...listed].sort(newestFirst);
    return [...matching(listed), { id: 'action:everything', group: 'Search everything', kind: 'action', title: `Search everything for “${q}”`, target: { type: 'scope', scope: null } }];
  }
  if (!q) {
    const [back, ...before] = visited;
    const seen = new Set([here, ...visited.map((item) => item.id)]);
    const active = items.filter((item) => (item.kind === 'project' || item.kind === 'session') && !seen.has(item.id)).sort(newestFirst);
    return [
      ...(back ? [{ ...back, group: 'Back to' as const }] : []),
      ...[...before, ...active].slice(0, RECENT_LIMIT).map((item) => ({ ...item, group: 'Recent' as const, keys: undefined })),
      ...(['Go to', 'This page', 'New', 'Pull requests'] as const).flatMap((group) => items.filter((item) => item.group === group)),
    ];
  }

  // Typing a page's whole name means the page, whatever projects are called.
  const named = items.filter((item) => item.group === 'Go to' && item.title.toLowerCase() === q.toLowerCase());
  const rest = matching(items.filter((item) => !named.includes(item)));
  // Past work is ranked by the index and arrives after the instant rows; it is placed, not re-scored.
  return [...named, ...SEARCH_GROUP_ORDER.flatMap((group) => group === 'Past work' ? pastWork : rest
    .filter((item) => item.group === group)
    .slice(0, SEARCH_GROUP_LIMIT[group] ?? DEFAULT_GROUP_LIMIT))];
}
