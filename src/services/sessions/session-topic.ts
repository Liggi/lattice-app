/**
 * The local topic a session is titled by until something better names it
 * (a name the user gave, the project's name, a generated mission). Read from
 * the user's own requests in order: the first that says what the work is
 * about gives the topic, and keeps giving it, so a title never drifts. While
 * every request so far is only a link, the session is called by the kind of
 * page it points at and whatever the link says in words, or when the session
 * started ("Slack thread, 12 Dec 14:33"); a later request that explains it
 * gives the topic. No model call, nothing leaves the machine.
 */

import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { linkLabel, requestTopic } from '../../types/session-title.js';
import { isWorkerInput, stripContextRestore, stripPreamble } from '../../types/worker-events.js';
import { parseJson } from '../../utils/json.js';

/** How many of the user's first requests are read for a topic; past that it stays untitled rather than reading a long history on every list. */
const REQUESTS_READ = 6;

/** Topics found; a topic never changes once found, so it is read once per server. */
const found = new Map<string, string>();

function userRequests(conversationId: string): { texts: string[]; startedAt: number | null } {
  const rows = DatabaseProvider.getInstance().getDb().prepare(
    `SELECT data, timestamp FROM harness_events WHERE session_id = ? AND type = 'input:sent' ORDER BY seq LIMIT ?`,
  ).all(conversationId, REQUESTS_READ * 2) as Array<{ data: string; timestamp: number }>;
  const texts: string[] = [];
  for (const row of rows) {
    const data = parseJson(row.data) as { text?: unknown; source?: unknown } | null;
    if (!data || data.source === 'command' || typeof data.text !== 'string') continue;
    const text = stripPreamble(stripContextRestore(data.text)).trim();
    if (text && !isWorkerInput(text)) texts.push(text);
    if (texts.length >= REQUESTS_READ) break;
  }
  return { texts, startedAt: rows[0]?.timestamp ?? null };
}

/** The session's local topic, a neutral link label while it has only links, or null. */
export function sessionTopic(conversationId: string, initialPrompt?: string | null): string | null {
  const known = found.get(conversationId);
  if (known) return known;
  const fromFirst = requestTopic(initialPrompt);
  if (fromFirst) {
    found.set(conversationId, fromFirst);
    return fromFirst;
  }
  let requests: string[] = [];
  let startedAt: number | null = null;
  try {
    ({ texts: requests, startedAt } = userRequests(conversationId));
  } catch {
    // No event table yet (a pristine database): the first request is all there is.
  }
  for (const text of requests) {
    const topic = requestTopic(text);
    if (topic) {
      found.set(conversationId, topic);
      return topic;
    }
  }
  // Not cached: a later request that says what the link is about replaces it.
  return linkLabel(initialPrompt, startedAt) ?? requests.map((text) => linkLabel(text, startedAt)).find(Boolean) ?? null;
}
