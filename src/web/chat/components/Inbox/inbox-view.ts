/**
 * What the Inbox page shows, kept pure so it can be tested without a browser:
 * which rows each tab's panels list, what each item is called, and when it
 * was sent.
 */

import type { InboxItem, InboxItemRequestKind } from '@/types/inbox-feed';
import type { ProjectRef } from '@/types/project-context';

export type InboxTab = 'priority' | 'all';

/** The empty line a tab shows when it lists nothing. */
export function emptyText(tab: InboxTab): string {
  return tab === 'priority' ? 'Nothing waiting in Priority' : 'All clear';
}

/** A failing pull request's repo and number, from the feed or else its GitHub link. */
export function prRef(item: InboxItem): { repo: string; number: number; failedChecks: string[] } | null {
  if (item.pr) return item.pr;
  const match = item.href ? /github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(item.href) : null;
  return match ? { repo: match[1], number: Number(match[2]), failedChecks: [] } : null;
}

/** The request kind of a card, defaulting cleanly for older payloads. */
export function requestKindOf(item: InboxItem): InboxItemRequestKind | null {
  if (item.requestKind) return item.requestKind;
  return item.kind === 'decision' ? 'decision' : null;
}

/** Human-readable label for a request kind. */
export function requestKindLabel(kind: InboxItemRequestKind): string {
  switch (kind) {
    case 'go-ahead': return 'Go-ahead';
    case 'decision': return 'Decision';
    case 'review': return 'Review';
    case 'access': return 'Access';
    case 'info': return 'Info';
    case 'reply': return 'Reply';
  }
}

/** What kind of thing the item is, in a word or a reference: "Go-ahead", "Decision", "web-app #3575". */
export function kindLabel(item: InboxItem): string {
  switch (item.kind) {
    case 'failing-pr': {
      const ref = prRef(item);
      return ref ? `${ref.repo} #${ref.number}` : 'Pull request';
    }
    case 'decision': return requestKindLabel(item.requestKind ?? 'decision');
    case 'failed-run': return 'Failed run';
    // The plugin's own word wins; its request kind picks only the tile.
    case 'plugin': return item.kindLabel?.trim() || (item.requestKind ? requestKindLabel(item.requestKind) : 'Check-in');
  }
}

/** The ask an item puts to the user, when it has one. */
export function itemQuestion(item: InboxItem): string | null {
  return item.action?.kind === 'decision' ? item.action.question : null;
}

/** The item's real subject: the card's question, else the pull request, session or check-in it is about. */
export function itemSubject(item: InboxItem): string {
  return item.action?.kind === 'decision' ? item.action.question : item.title;
}

/** A row's title: a plugin item's short title when it gives one, else the item's subject. */
export function rowTitle(item: InboxItem): string {
  return item.shortTitle ?? itemSubject(item);
}

/** Joins a closed-up em dash to the word before it (“mid-PR 2A—how”), and a number range's en dash to both numbers (“4–5 Dec”), so a wrap never splits them. */
export function keepDashAttached(text: string): string {
  return text.replace(/(\S)—/g, '$1\u2060—').replace(/(\d)–(?=\d)/g, '$1\u2060–\u2060');
}

/**
 * One panel of rows. `heading` is null where the tab's own name says it
 * (Priority); `mark` names the heading's mark: Lattice's for the user's own
 * projects, or an outside source's.
 */
export interface InboxSection {
  key: string;
  heading: string | null;
  mark?: 'lattice' | 'fleet' | null;
  /** The outside source's own logo, when it serves one. */
  markSrc?: string;
  /** When Lattice last read an outside source. */
  syncedAt?: number;
  items: InboxItem[];
}

/** The project or session an item belongs to; an older payload without `project` counts its conversation as the project. */
export function itemOwner(item: InboxItem): ProjectRef | null {
  if (item.project) return item.project;
  if (!item.conversationId) return null;
  return { id: item.conversationId, name: item.projectTitle, kind: 'project' };
}

/**
 * A tab's rows as panels, in the feed's own order (newest first). A project
 * holds at most one open question, so rows are not grouped by project; each
 * names its project instead. Priority is one panel; All splits Priority from
 * Earlier. Items from an outside source (a plugin item with a `section`)
 * follow in a panel per source, under its name; when there are any, the
 * unnamed Priority panel is called Your projects. An outside item its
 * source is working on stays in Priority, after the ones waiting on the user,
 * so a reply never vanishes from where it was sent.
 */
export function inboxSections(items: InboxItem[], tab: InboxTab): InboxSection[] {
  const shown = tab === 'priority' ? items.filter((item) => item.priority || (item.section && item.working)) : items;
  const own = shown.filter((item) => !item.section);
  const outside = new Map<string, InboxSection>();
  for (const item of shown) {
    if (!item.section) continue;
    const key = `section:${item.section.id}`;
    const section = outside.get(key) ?? { key, heading: item.section.label, mark: item.section.icon ?? null, ...(item.section.iconUrl ? { markSrc: item.section.iconUrl } : {}), items: [] };
    if (item.section.syncedAt !== undefined) section.syncedAt = Math.max(section.syncedAt ?? 0, item.section.syncedAt);
    section.items.push(item);
    outside.set(key, section);
  }
  for (const section of outside.values()) section.items.sort((a, b) => Number(Boolean(a.working)) - Number(Boolean(b.working)));
  const priority = own.filter((item) => item.priority);
  const earlier = own.filter((item) => !item.priority);
  const mine: InboxSection[] = tab === 'priority'
    ? (priority.length ? [{ key: 'priority', heading: null, items: priority }] : [])
    : [
      ...(priority.length ? [{ key: 'priority', heading: 'Priority', items: priority }] : []),
      ...(earlier.length ? [{ key: 'earlier', heading: 'Earlier', items: earlier }] : []),
    ];
  if (!outside.size) return mine;
  const named = mine.map((section) => (section.heading ? section : { ...section, heading: 'Your projects', mark: 'lattice' as const }));
  return [...named, ...outside.values()];
}

/** A fixed moment in the fewest characters, as Jobs shows it: `09:52` today, else `4 Dec`. */
export function shortClock(at: number, now: number): string {
  const d = new Date(at);
  if (d.toDateString() === new Date(now).toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** When the item arrived, for the card's corner: `Sent 09:53` today, else `Sent 5 Dec 13:08`. */
export function sentText(item: InboxItem, now: number): string {
  const d = new Date(item.since);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const when = d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
  switch (item.kind) {
    case 'decision': return `Sent ${when}`;
    case 'failing-pr': return `Checks failed ${when}`;
    case 'failed-run': return `Failed ${when}`;
    case 'plugin': return when;
  }
}

/** Where a box sits on its image, in words: "top left", "centre", or "the whole image". */
export function boxRegion(box: { x: number; y: number; w: number; h: number }): string {
  if (box.w >= 0.8 && box.h >= 0.8) return 'the whole image';
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const col = cx < 1 / 3 ? 'left' : cx > 2 / 3 ? 'right' : '';
  const row = cy < 1 / 3 ? 'top' : cy > 2 / 3 ? 'bottom' : '';
  if (!row && !col) return 'centre';
  return [row, col].filter(Boolean).join(' ');
}

/**
 * A reply to an outside source with the user's notes on the card's
 * screenshots, as plain text the source can read: each note names its
 * screenshot by number and caption and where on it the box is, never a
 * Lattice address. What the user typed follows. Notes on an image the card
 * no longer shows are named by caption alone.
 */
export function pluginNotesMessage(
  notes: ReadonlyArray<{ note: string; image?: { src: string; box: { x: number; y: number; w: number; h: number } } }>,
  images: ReadonlyArray<{ src: string; caption?: string }>,
  typed: string,
): string {
  const body = typed.trim();
  if (!notes.length) return body;
  const lines = [notes.length === 1 ? 'Note on a screenshot:' : 'Notes on the screenshots:'];
  notes.forEach((n, i) => {
    const at = n.image ? images.findIndex((img) => img.src === n.image?.src) : -1;
    const caption = at >= 0 ? images[at].caption : undefined;
    const which = at >= 0
      ? `Screenshot ${at + 1}${images.length > 1 ? ` of ${images.length}` : ''}${caption ? ` ("${caption}")` : ''}`
      : 'A screenshot';
    const where = n.image ? `, ${boxRegion(n.image.box) === 'the whole image' ? 'the whole image' : `${boxRegion(n.image.box)} area`}` : '';
    lines.push(`${i + 1}. ${which}${where}: ${n.note.trim()}`);
  });
  return body ? `${lines.join('\n')}\n\n${body}` : lines.join('\n');
}

/** A context line's pieces: plain text, or a web link with its label. */
export type ContextSegment = { text: string } | { text: string; href: string };

/**
 * A context line split at its markdown links (`[label](https://…)`). Only
 * http and https links become links; any other scheme keeps just its label as
 * text, so a `javascript:` or `file:` link never reaches an `href`.
 */
export function contextSegments(line: string): ContextSegment[] {
  const segments: ContextSegment[] = [];
  const link = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (let m = link.exec(line); m; m = link.exec(line)) {
    if (m.index > at) segments.push({ text: line.slice(at, m.index) });
    segments.push(webUrl(m[2]) ? { text: m[1], href: m[2] } : { text: m[1] });
    at = m.index + m[0].length;
  }
  if (at < line.length) segments.push({ text: line.slice(at) });
  return segments;
}

function webUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}
