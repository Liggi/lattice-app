/**
 * A wait declared inside a turn that is still open. See `openTurnWait` for
 * what counts as one. Read from the session's own log each time and never
 * written to its coordinator's: the coordinator hears from the worker when the
 * turn ends, once.
 */

import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { getEventStorage } from '../../harness/event-message-reader.js';
import { iterateEventsNewestFirst } from '../../session-history/repository.js';
import { TURN_WAIT_EVENT_TYPES, declaredWaitIn, openTurnWait } from '../../types/worker-events.js';
import { noteStatusChanged } from './session-status-changes.js';
import { noteWorkerRuntimeChange } from './worker-activity.js';

/** What the session's open turn is waiting on, or null. `recent` is its newest events, for a caller that has read them. */
export function readTurnWait(
  sessionId: string,
  recent: readonly SessionEvent[] = getEventStorage().readStatusWindow(sessionId, 1),
): string | null {
  // Nearly every session's newest event settles it. The walk back for the
  // unfinished command reads the type index, 58ms on the largest log here
  // (258K events), so it is kept for a session that says it is waiting.
  const newest = recent.at(-1);
  if (newest?.type !== 'content' || !declaredWaitIn((newest.data as { blocks?: [] }).blocks ?? [])) return null;
  return openTurnWait(iterateEventsNewestFirst(sessionId, TURN_WAIT_EVENT_TYPES));
}

/** Whether each session's latest output declared a wait. Absent until its first event since the server started. */
const declared = new Map<string, boolean>();

/**
 * Pushes a wait starting, or the work resuming, to the open panels and the
 * sidebar. No turn starts or ends at either, so nothing else would. Called for
 * every event; pushes only when the answer may have changed.
 */
export function noteTurnWait(event: SessionEvent): void {
  if (!(TURN_WAIT_EVENT_TYPES as readonly string[]).includes(event.type)) return;
  const data = event.data as { parentToolUseId?: string | null; blocks?: [] } | null | undefined;
  if (data?.parentToolUseId != null) return;
  const now = event.type === 'content' && declaredWaitIn(data?.blocks ?? []) !== null;
  if (declared.get(event.sessionId) === now) return;
  declared.set(event.sessionId, now);
  noteWorkerRuntimeChange(event.sessionId);
  noteStatusChanged(event.sessionId);
}
