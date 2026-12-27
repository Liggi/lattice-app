/**
 * The Decisions list: every choice agents have put to the user, across their
 * open sessions or in one project. Built by the server from each session's own
 * log (`services/sessions/decision-collection.ts`), so an answer given in the
 * chat, the panel or the list is the same answer.
 */

import type { DecisionAskedData, DecisionState } from './decisions.js';
import type { ProjectRef } from './project-context.js';

/**
 *   waiting   work is held up until the user answers: what the badge counts
 *   ideas     for the user's consideration; nothing waits on it
 *   later     set aside
 *   review    with the agent: changes asked for, or being checked again
 *   history   answered, dismissed or taken down
 */
export type DecisionGroup = 'waiting' | 'ideas' | 'later' | 'review' | 'history';

export interface DecisionRecord {
  /** The current version. */
  asked: DecisionAskedData;
  /** The same across versions. */
  topic: string;
  conversationId: string;
  project: ProjectRef;
  group: DecisionGroup;
  title: string;
  /** What the agent wrote before asking, when the card itself gives no context. */
  background: string | null;
  /** What waits on it, in one line; null when the agent did not say and no worker is held up. */
  holding: string | null;
  /** When this version showed, epoch ms; in History, when it was closed. */
  since: number;
  /** Under Later, In review and History: what happened to it. */
  note: string | null;
  /** The user can bring it back. */
  restorable: boolean;
  /** A reply that has not gone yet, with Undo. */
  held: DecisionState['held'];
  /** Why the last one did not go. */
  failed: string | null;
  /** What the user answered. */
  answer: string | null;
}
