/**
 * A plugin's Inbox item (`LatticeInboxItem`) as the feed's `InboxItem`. Kept
 * apart from the feed's sources so it can be tested without the server's
 * state. Links a plugin supplies are kept only when they are http or https;
 * images only when they are Lattice paths the browser loads behind sign-in.
 */

import type { LatticeInboxItem } from '@liggi/lattice-plugin-kit';
import { INBOX_PLUGIN_REQUEST_KINDS, type InboxArtifact, type InboxItem, type InboxItemRequestKind } from '../../types/inbox-feed.js';

/** The URL when it is http or https, else undefined. Exported for tests. */
export function httpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function text(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

function requestKind(raw: unknown): InboxItemRequestKind | undefined {
  return (INBOX_PLUGIN_REQUEST_KINDS as readonly unknown[]).includes(raw) ? raw as InboxItemRequestKind : undefined;
}

const IMAGE_PATHS = [/^\/api\/plugins\/[^/]+\/./, /^\/api\/images(?:[/?]|$)/];
/** Bounds how many images one outside item makes the card load at once; a Fleet review carries a few (a review can carry several). */
const MAX_IMAGES = 8;

/**
 * The image path when it is a same-origin Lattice path under `/api/plugins/`
 * or `/api/images`, normalised; else undefined. Exported for tests.
 */
export function imagePath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return undefined;
  try {
    const base = 'http://lattice.invalid';
    const url = new URL(value, base);
    if (url.origin !== base) return undefined;
    const path = `${url.pathname}${url.search}`;
    return IMAGE_PATHS.some((re) => re.test(path)) ? path : undefined;
  } catch {
    return undefined;
  }
}

/** A plugin's screenshots as the image artifact a decision card shows, so both open the same viewer. */
function imagesArtifact(raw: unknown): InboxArtifact | undefined {
  if (!Array.isArray(raw)) return undefined;
  const images = raw.flatMap((entry: unknown) => {
    const src = imagePath((entry as { url?: unknown } | null)?.url);
    if (!src) return [];
    const caption = text((entry as { caption?: unknown }).caption);
    return [{ src, ...(caption ? { caption } : {}) }];
  }).slice(0, MAX_IMAGES);
  if (!images.length) return undefined;
  return { kind: 'image', label: images.length === 1 ? 'Screenshot' : 'Screenshots', images };
}

/** At most this many latest turns ride on one item, bounding the feed's size; the card shows the last two and folds the rest. */
const MAX_TURNS = 12;

function turns(raw: unknown): InboxItem['thread'] {
  if (!Array.isArray(raw)) return undefined;
  const kept = raw.flatMap((entry: unknown) => {
    const turn = entry as { from?: unknown; at?: unknown; text?: unknown; via?: unknown } | null;
    const body = text(turn?.text);
    if (!turn || (turn.from !== 'you' && turn.from !== 'source') || typeof turn.at !== 'number' || !Number.isFinite(turn.at) || !body) return [];
    const via = text(turn.via);
    return [{ from: turn.from as 'you' | 'source', at: turn.at, text: body, ...(via ? { via } : {}) }];
  }).sort((a, b) => a.at - b.at).slice(-MAX_TURNS);
  return kept.length ? kept : undefined;
}

function working(raw: LatticeInboxItem['working']): InboxItem['working'] {
  if (!raw || typeof raw !== 'object' || typeof raw.since !== 'number' || !Number.isFinite(raw.since)) return undefined;
  const url = httpUrl(raw.url);
  const label = text(raw.label);
  return { since: raw.since, ...(url ? { url } : {}), ...(label ? { label } : {}) };
}

export function pluginInboxItem(pluginId: string, item: LatticeInboxItem): InboxItem {
  const kind = requestKind(item.requestKind);
  const externalUrl = httpUrl(item.externalUrl);
  const prUrl = httpUrl(item.pr?.url);
  const prLabel = text(item.pr?.label);
  const sectionId = text(item.section?.id);
  const sectionLabel = text(item.section?.label);
  const artifact = imagesArtifact(item.images);
  const thread = turns(item.thread);
  const busy = working(item.working);
  return {
    id: `plugin:${pluginId}:${item.id}`,
    kind: 'plugin',
    kindLabel: item.kindLabel,
    ...(kind ? { requestKind: kind } : {}),
    glyph: item.severity === 'urgent' ? 'failed' : item.severity === 'warning' ? 'waiting' : item.priority ? 'waiting' : 'decision',
    // A working item waits on the source, not the user: it never counts toward the waiting badge.
    priority: busy ? false : item.priority,
    ...(item.priorityReason && !busy ? { priorityReason: item.priorityReason } : {}),
    conversationId: '',
    projectTitle: item.source,
    title: item.title,
    reason: item.reason,
    ...(item.context?.length ? { context: item.context } : {}),
    ...(artifact ? { artifact } : {}),
    ...(text(item.ifUnanswered) ? { ifUnanswered: text(item.ifUnanswered) } : {}),
    since: item.since,
    href: item.href ?? `/p/${pluginId}`,
    ...(sectionId && sectionLabel ? { section: {
      id: sectionId,
      label: sectionLabel,
      ...(item.section?.icon === 'fleet' ? { icon: 'fleet' as const } : {}),
      // Only the plugin's own routes: a logo from anywhere else would load a third party's image into the Inbox.
      ...(typeof item.section?.iconUrl === 'string' && item.section.iconUrl.startsWith(`/api/plugins/${pluginId}/`) ? { iconUrl: item.section.iconUrl } : {}),
      ...(typeof item.section?.syncedAt === 'number' && Number.isFinite(item.section.syncedAt) ? { syncedAt: item.section.syncedAt } : {}),
    } } : {}),
    ...(thread ? { thread } : {}),
    ...(busy ? { working: busy } : {}),
    ...(text(item.shortTitle) ? { shortTitle: text(item.shortTitle) } : {}),
    ...(text(item.subtitle) ? { subtitle: text(item.subtitle) } : {}),
    ...(externalUrl ? { external: { url: externalUrl, label: text(item.externalLabel) ?? 'Open' } } : {}),
    ...(prUrl && prLabel ? { prLink: { label: prLabel, url: prUrl } } : {}),
    action: {
      kind: 'plugin',
      pluginId,
      itemId: item.id,
      options: item.options,
      ...(item.allowReply ? { allowReply: true, ...(text(item.replyPlaceholder) ? { replyPlaceholder: text(item.replyPlaceholder) } : {}) } : {}),
      ...(item.dismissible === false ? { dismissible: false } : {}),
    },
  };
}
