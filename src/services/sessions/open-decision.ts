/**
 * The questions a thread's cards are still waiting on the user to answer, read
 * from the thread's log. Kept apart from `decisions.ts` so the status poll and
 * Needs you can read it without importing the harness wiring.
 */

import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { getEvents } from '../../session-history/repository.js';
import { cachedFold } from './fold-cache.js';
import { INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT } from '../../types/inbox.js';
import { REPLY_HELD_EVENT, REPLY_SENT_EVENT, REPLY_UNDONE_EVENT } from '../../types/held-replies.js';
import {
  DECISION_ASKED_EVENT,
  DECISION_LOG_EVENTS,
  endsAskingTurn,
  foldDecisions,
  isUnresolvedDecision,
  needsAnswer,
  topicOf,
  type DecisionAskedData,
  type DecisionListing,
  type DecisionState,
} from '../../types/decisions.js';

export interface OpenDecision {
  asked: DecisionAskedData;
  /** The `decision:asked` event's seq. */
  seq: number;
  /** When the card showed to the user, epoch ms: the end of the turn that asked it (`placeDecisionsAtTurnEnd`). */
  shownAt: number;
}

const DECISION_FOLD_TYPES = [...DECISION_LOG_EVENTS, INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT, REPLY_HELD_EVENT, REPLY_UNDONE_EVENT, REPLY_SENT_EVENT];

/** Kept until a decision or inbox event lands: every status poll reads it for each project. */
export function decisionsIn(threadId: string): Map<string, DecisionState> {
  return cachedFold('decisions', threadId, DECISION_FOLD_TYPES, foldDecisions);
}

/** Each question with the end of the turn that asked it, null while that turn still runs. */
function askedWithEnd(threadId: string, decisions: readonly DecisionState[]) {
  if (decisions.length === 0) return [];
  const ids = new Set(decisions.map((decision) => decision.asked.id));
  return getEvents(threadId, { types: [DECISION_ASKED_EVENT] })
    .filter((event) => ids.has((event.data as DecisionAskedData | undefined)?.id ?? ''))
    .map((event) => ({
      event,
      asked: event.data as DecisionAskedData,
      end: getEvents(threadId, { fromSeq: event.seq + 1, types: ['turn:end', 'run:end', 'run:error'] }).find(endsAskingTurn) ?? null,
    }));
}

/**
 * These questions once their cards show, oldest first. While the turn that
 * asked one is still running the user cannot see it, so it is not waiting on
 * them yet.
 */
export function shownDecisions(threadId: string, decisions: readonly DecisionState[]): OpenDecision[] {
  return askedWithEnd(threadId, decisions).flatMap(({ event, asked, end }) => {
    if (asked.holdsTurn || asked.shownAtOnce) return [{ asked, seq: event.seq, shownAt: event.timestamp }];
    return end ? [{ asked, seq: event.seq, shownAt: end.timestamp }] : [];
  });
}

/** Every question the thread waits on the user to answer, oldest first. Ones only for consideration are not among them. */
export function openDecisions(threadId: string): OpenDecision[] {
  return shownDecisions(threadId, [...decisionsIn(threadId).values()].filter(needsAnswer));
}

/**
 * What the page needs to show the thread's unresolved questions when they
 * were asked before the newest events it loads: everything recorded about
 * each and its earlier versions, and the end of the turn that asked it once
 * there is one. Empty when nothing is unresolved.
 */
export function openDecisionEvents(threadId: string): SessionEvent[] {
  const decisions = [...decisionsIn(threadId).values()];
  const unresolved = decisions.filter(isUnresolvedDecision);
  if (unresolved.length === 0) return [];
  const topics = new Set(unresolved.map((decision) => topicOf(decision.asked)));
  const ids = new Set(decisions.filter((decision) => topics.has(topicOf(decision.asked))).map((decision) => decision.asked.id));
  const events = new Map([
    ...getEvents(threadId, { types: [...DECISION_LOG_EVENTS] }).filter((event) => ids.has((event.data as { id?: string } | undefined)?.id ?? '')),
    ...askedWithEnd(threadId, unresolved).flatMap(({ end }) => (end ? [end] : [])),
  ].map((event) => [event.seq, event]));
  return [...events.values()].sort((a, b) => a.seq - b.seq)
    .map(({ seq, runId, timestamp, type, data }) => ({ sessionId: threadId, seq, runId, timestamp, type: type as SessionEvent['type'], data }));
}

/** What `lattice ask --list` shows the agent: every question of its still unresolved, and where the user has put it. */
export function listDecisions(threadId: string): DecisionListing[] {
  return [...decisionsIn(threadId).values()].filter(isUnresolvedDecision).map((decision) => {
    const { asked, withheld, changes, held } = decision;
    const state = decision.dismissed ? 'dismissed by the user' : changes ? 'waiting for your changes' : withheld ? 'held back until you check it'
      : held ? 'the user\'s reply is on its way' : decision.later ? (decision.later.byAgent ? 'set aside with its thread' : 'set aside by the user for later')
        : asked.optional ? 'for the user\'s consideration' : 'waiting on the user';
    const note = changes?.text ?? withheld?.reason;
    return {
      id: asked.id, question: asked.question, revision: asked.revision ?? 1, state,
      ...(asked.title ? { title: asked.title } : {}), ...(asked.thread !== undefined ? { thread: asked.thread } : {}), ...(note ? { note } : {}),
    };
  });
}
