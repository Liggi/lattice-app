/**
 * Where a new session came from, when the user started it from something in
 * the app (a feed story, a reminder, a wiki page) rather than a blank New
 * screen. Plugins hand one to `web.startSession` (plugin-kit's
 * `LatticeSessionOrigin`); the New screen shows it above the composer and
 * sends it with `POST /api/conv/create`, and the server puts its `context` in
 * the session preamble, apart from the user's own words.
 *
 * The rule it carries: say what the user clicked and how to read the item,
 * never what they want done with it. They may want to ask a question, change
 * the item or act on it; the session finds out from their message.
 */

import { PREAMBLE_END } from './worker-events.js';

export interface SessionOrigin {
  /** Where it started, as the user knows it: 'Feed', 'Reminders', 'Wiki'. */
  source: string;
  /** The item's short title, e.g. the story's headline. */
  label: string;
  /** What the user clicked and the exact command or path that reads the item and its evidence. */
  context: string;
  /** App path back to the item, e.g. '/p/feed'. */
  href?: string;
  /** Suggested sidebar title for the conversation. */
  title?: string;
}

const LIMITS = { source: 40, label: 300, context: 4000, href: 500, title: 200 } as const;

/** The opening of the origin block in a preamble; `originFromPreamble` finds it by this. */
export const ORIGIN_OPENING = 'How this session started: ';

export type ParsedOrigin = { ok: true; origin: SessionOrigin | null } | { ok: false; error: string };

/**
 * Checks a request's `origin`. Absent is fine (null); anything present has to
 * be whole, because a half origin would put a pointer in the preamble that
 * leads nowhere. `context` may not contain a lone `---` line: the preamble
 * ends at the first one, so the rest would show in the user's message bubble.
 */
export function parseSessionOrigin(raw: unknown): ParsedOrigin {
  if (raw === undefined || raw === null) return { ok: true, origin: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'origin must be an object' };
  const input = raw as Record<string, unknown>;
  const origin: Partial<SessionOrigin> = {};
  for (const key of ['source', 'label', 'context'] as const) {
    const value = input[key];
    if (typeof value !== 'string' || !value.trim()) return { ok: false, error: `origin.${key} must be a non-empty string` };
    if (value.length > LIMITS[key]) return { ok: false, error: `origin.${key} is longer than ${LIMITS[key]} characters` };
    origin[key] = key === 'context' ? value.trim() : value.trim().replace(/\s+/g, ' ');
  }
  for (const key of ['href', 'title'] as const) {
    const value = input[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string') return { ok: false, error: `origin.${key} must be a string` };
    if (value.length > LIMITS[key]) return { ok: false, error: `origin.${key} is longer than ${LIMITS[key]} characters` };
    origin[key] = value.trim();
  }
  if (origin.href !== undefined && !origin.href.startsWith('/')) {
    return { ok: false, error: 'origin.href must be an app path starting with /' };
  }
  if (`\n${origin.context}\n`.includes(PREAMBLE_END)) {
    return { ok: false, error: 'origin.context may not contain a line that is only ---' };
  }
  return { ok: true, origin: origin as SessionOrigin };
}

/** The origin as the session reads it, a few plain lines. */
export function sessionOriginBlock(origin: SessionOrigin): string {
  return [
    `${ORIGIN_OPENING}the user opened it from ${origin.source}, on "${origin.label}"${origin.href ? ` (in the app at ${origin.href})` : ''}.`,
    origin.context,
    'This says where the session came from, not what the user wants; their message says that.',
  ].join('\n');
}

/**
 * The preamble with the origin block as its last section, just before the
 * `---` line that ends it, so `stripPreamble` still leaves only the user's text.
 */
export function withSessionOrigin(preamble: string, origin: SessionOrigin | null): string {
  return withLastSection(preamble, origin && sessionOriginBlock(origin));
}

/** The preamble with one more section just before the line that ends it. */
export function withLastSection(preamble: string, section: string | null | undefined): string {
  const end = preamble.lastIndexOf(PREAMBLE_END);
  if (!section || end < 0) return preamble;
  return `${preamble.slice(0, end).trimEnd()}\n\n${section}\n${preamble.slice(end)}`;
}

/**
 * The origin block a first input's preamble carried, for the restore block
 * after a compaction; null when it carried none.
 */
export function originFromPreamble(text: string): string | null {
  const end = text.indexOf(PREAMBLE_END);
  if (end < 0) return null;
  const start = text.lastIndexOf(`\n${ORIGIN_OPENING}`, end);
  if (start < 0) return null;
  return text.slice(start + 1, end).trimEnd();
}

/**
 * The first message when the user sends an origin with nothing typed: what
 * they opened, so the bubble, the sidebar and the session all show it.
 */
export function originOnlyMessage(origin: SessionOrigin): string {
  return `Opened from ${origin.source}: ${origin.label}`;
}
