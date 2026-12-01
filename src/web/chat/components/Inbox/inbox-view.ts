/**
 * What the Inbox page shows, kept pure so the filtering and the tone of each
 * row can be tested without a browser: which rows a tab lists, the glyph each
 * row carries, and how titles step down in contrast as rows get older.
 */

import type { InboxGlyphKind, InboxItem, InboxRequestKind } from '@/types/inbox-feed';
import type { StateGlyphKind } from '../shared/StateGlyph';

export type InboxTab = 'priority' | 'all';

/** The rows a tab lists, oldest-asked last, as the feed orders them. */
export function inboxRows(items: InboxItem[], tab: InboxTab): InboxItem[] {
  return tab === 'priority' ? items.filter((item) => item.priority) : items;
}

/**
 * The shared state marks: a decision is the half-filled ring of a step in
 * hand, a stall and an outside wait both the pause ring, a failure the cross.
 */
export function inboxGlyph(kind: InboxGlyphKind): StateGlyphKind {
  switch (kind) {
    case 'decision': return 'progress';
    case 'failed': return 'failed';
    case 'stalled':
    case 'waiting': return 'waiting';
  }
}

/** Title and reason classes for an active row: every unanswered row stays legible; selection lifts the active row. */
export function rowTone(rank: number, selected = false): { title: string; reason: string } {
  if (selected || rank === 0) {
    return { title: 'text-fg font-medium', reason: 'text-fg-2' };
  }
  return { title: 'text-fg/90', reason: 'text-fg-3' };
}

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
export function requestKindOf(item: InboxItem): InboxRequestKind | null {
  if (item.requestKind) return item.requestKind;
  return item.kind === 'decision' ? 'decision' : null;
}

/** Human-readable label for a request kind. */
export function requestKindLabel(kind: InboxRequestKind): string {
  switch (kind) {
    case 'go-ahead': return 'Go-ahead';
    case 'decision': return 'Decision';
    case 'review': return 'Review';
    case 'access': return 'Access';
    case 'info': return 'Info';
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
    case 'stalled-job': return 'Stalled job';
  }
}

/** The ask an item puts to the user, when it has one. */
export function itemQuestion(item: InboxItem): string | null {
  return item.action?.kind === 'decision' ? item.action.question : null;
}

/** The item's real subject: the card's question, else the PR, session or job it is about. */
export function itemSubject(item: InboxItem): string {
  return item.action?.kind === 'decision' ? item.action.question : item.title;
}

/** The line under a row's subject: the recommendation, failing checks, or fallback consequence. */
export function rowWhy(item: InboxItem): string {
  switch (item.kind) {
    case 'failing-pr': {
      const checks = prRef(item)?.failedChecks ?? [];
      return checks.length ? `${item.reason}: ${checks.join(', ')}` : item.reason;
    }
    case 'decision': {
      const options = item.action?.kind === 'decision' ? item.action.options : [];
      const recommended = options.find((option) => option.recommended);
      if (recommended) return `Recommended: ${recommended.label}`;
      if (item.ifUnanswered) return `If unanswered: ${item.ifUnanswered}`;
      if (options.length) return `${options.length} options`;
      // An open-ended card (`info`, `access`) is answered in the user's own words.
      return item.context?.[0] ?? item.reason;
    }
    case 'stalled-job': {
      const count = jobCount(item);
      return count ? `${item.reason} at ${count.done.toLocaleString()} of ${count.total.toLocaleString()}` : item.reason;
    }
    default:
      return item.reason;
  }
}

/** The colour of an item's status line: rose for a failure, amber for a stall, else none. */
export function statusTone(item: InboxItem): 'failed' | 'stalled' | null {
  if (item.glyph === 'failed') return 'failed';
  if (item.glyph === 'stalled') return 'stalled';
  return null;
}

/** A stalled job's "done of total", when its detail is a count rather than a read error. */
export function jobCount(item: InboxItem): { done: number; total: number } | null {
  const match = item.kind === 'stalled-job' && item.detail ? /^([\d,]+) of ([\d,]+)$/.exec(item.detail) : null;
  if (!match) return null;
  const total = Number(match[2].replace(/,/g, ''));
  return total > 0 ? { done: Number(match[1].replace(/,/g, '')), total } : null;
}
