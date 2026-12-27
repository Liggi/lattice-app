/**
 * What the notifications tray lists, in one order, from the Inbox feed and the
 * plugins that keep a badge. Only what waits on the user is counted.
 */

import type { InboxFeedResponse, InboxItem } from '@/types/inbox-feed';
import type { DecisionRecord } from '@/types/decision-collection';

export type TrayEntry =
  | { kind: 'question'; id: string; at: number; counts: boolean; record: DecisionRecord }
  | { kind: 'item'; id: string; at: number; counts: boolean; item: InboxItem }
  /** A plugin that says only how many of something it has, as its sidebar badge does. */
  | { kind: 'badge'; id: string; at: null; counts: boolean; pluginId: string; label: string; text: string; to: string };

export interface PluginBadge { pluginId: string; label: string; to: string; text: string }

/** Plugins whose badge is people waiting for a reply. Any other badge is news: listed, never counted. */
const PEOPLE_WAITING = new Set(['agent-messages']);

const recordsOf = (feed: InboxFeedResponse | undefined): DecisionRecord[] =>
  // A page that loads while the app is updating can still get the old server's feed, which has no list.
  ((feed as Partial<InboxFeedResponse> | undefined)?.decisions ?? []).filter((record) => record.group === 'waiting' || record.group === 'ideas');

/** Newest first. Badges carry no time, so they follow. */
export function trayEntries(feed: InboxFeedResponse | undefined, badges: readonly PluginBadge[]): TrayEntry[] {
  const questions: TrayEntry[] = recordsOf(feed).map((record) => ({
    kind: 'question', id: `question:${record.topic}`, at: record.since, record,
    counts: record.group === 'waiting' && !record.held,
  }));
  const items: TrayEntry[] = (feed?.items ?? [])
    .filter((item) => item.kind !== 'decision' && !item.working)
    .map((item) => ({ kind: 'item', id: item.id, at: item.since, item, counts: item.priority }));
  const timed = [...questions, ...items].sort((a, b) => b.at! - a.at!);
  return [...timed, ...badges.map((badge): TrayEntry => ({
    ...badge, kind: 'badge', id: `badge:${badge.pluginId}`, at: null, counts: PEOPLE_WAITING.has(badge.pluginId),
  }))];
}

export const waitingCount = (entries: readonly TrayEntry[]): number => entries.filter((entry) => entry.counts).length;

/** The conversations whose rows have a question waiting on the user: the one that asked, and its project's. */
export function askingConversations(entries: readonly TrayEntry[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== 'question' || !entry.counts) continue;
    const { project, conversationId } = entry.record;
    out.add(conversationId);
    if (project) out.add(project.id);
  }
  return out;
}

/**
 * How a question can be dealt with in the tray.
 *   buttons  everything about it is already on the card, so its answers are too
 *   unfold   there is more to read first, which opens in place
 *   review   there is something to look at, which needs the full card
 */
export function answering({ asked }: DecisionRecord): 'buttons' | 'unfold' | 'review' {
  if (asked.artifact || asked.metrics?.length || asked.view || asked.action) return 'review';
  const more = asked.detail || asked.recommendation || asked.evidence?.length || asked.ifUnanswered || (asked.context?.length ?? 0) > 1
    || asked.options.some((option) => option.consequence);
  const short = asked.options.length > 0 && asked.options.length <= 3 && asked.options.every((option) => option.label.length <= 28);
  return !more && short ? 'buttons' : 'unfold';
}
