/**
 * A project's history from one of the user's messages up to the next, for the
 * view that says what has happened since they last wrote (`Visualiser/Since`).
 * Shared by the server, which reads it, and the page, which joins it to what
 * arrives afterwards.
 */
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';

export interface MessageStretch {
  /** What was said and decided, oldest first: no tool calls, their results or reasoning. */
  events: SessionEvent[];
  /** The newest event the server had when it read this, shown here or not. */
  upTo: number;
  /** What to ask for the history before this with (`?before=`), or null when this starts at the beginning. */
  before: number | null;
}
