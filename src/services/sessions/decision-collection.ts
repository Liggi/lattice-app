/** One session's questions as the Decisions list shows them (`types/decision-collection.ts`). */

import { DECISION_LOG_EVENTS, isUnresolvedDecision, topicOf, type DecisionState } from '../../types/decisions.js';
import type { DecisionGroup, DecisionRecord } from '../../types/decision-collection.js';
import { getEvents } from '../../session-history/repository.js';
import { decisionsIn, shownDecisions } from './open-decision.js';

export type SessionDecision = Pick<DecisionRecord, 'asked' | 'topic' | 'group' | 'since' | 'note' | 'restorable' | 'held' | 'failed' | 'answer'> & {
  /** Where in the log this version was asked; null while its turn is still running. */
  seq: number | null;
};

function placeOf(decision: DecisionState): { group: DecisionGroup; note: string | null } {
  if (decision.answer !== null) return { group: 'history', note: `You chose ${decision.answer}` };
  if (decision.settled) return { group: 'history', note: 'You answered in the chat' };
  if (decision.withdrawn) return { group: 'history', note: decision.withdrawn.reason ?? 'Taken down by the agent' };
  if (decision.replaced) return { group: 'history', note: 'Replaced by a later question' };
  if (decision.dismissed) return { group: 'history', note: 'Dismissed without choosing' };
  if (decision.changes) return { group: 'review', note: `You asked for changes: ${decision.changes.text}` };
  if (decision.withheld) return { group: 'review', note: decision.withheld.reason };
  if (decision.later) return { group: 'later', note: decision.later.byAgent ? 'Set aside with its thread' : null };
  return { group: decision.asked.optional ? 'ideas' : 'waiting', note: null };
}

function wordsOf(decision: DecisionState): { group: DecisionGroup; note: string | null } {
  const place = placeOf(decision);
  const ownWords = decision.answer !== null && !decision.asked.options.some((option) => option.label === decision.answer);
  return ownWords ? { ...place, note: `You answered: ${decision.answer}` } : place;
}

/** The questions still to be dealt with, once their cards show. */
export function currentDecisions(threadId: string): SessionDecision[] {
  const unresolved = [...decisionsIn(threadId).values()].filter((decision) => isUnresolvedDecision(decision) && !decision.dismissed);
  if (unresolved.length === 0) return [];
  const shown = new Map(shownDecisions(threadId, unresolved).map((card) => [card.asked.id, card]));
  return unresolved.flatMap((decision) => {
    const { asked, held, failed } = decision;
    const card = shown.get(asked.id);
    const since = card?.shownAt;
    // A first version shows with its card. A new version of one already listed keeps its place until then.
    if (since === undefined && (asked.revision ?? 1) === 1) return [];
    const place = since === undefined ? { group: 'review' as const, note: 'A new version is being written' } : wordsOf(decision);
    return [{ asked, topic: topicOf(asked), ...place, since: since ?? Date.now(), restorable: place.group === 'later' || Boolean(decision.changes && since !== undefined), held, failed, answer: null, seq: card?.seq ?? null }];
  });
}

/** What became of the questions that are done with, newest first: the last version of each. */
export function pastDecisions(threadId: string): SessionDecision[] {
  const decisions = decisionsIn(threadId);
  if (decisions.size === 0) return [];
  const closedAt = new Map(getEvents(threadId, { types: [...DECISION_LOG_EVENTS] })
    .map((event) => [(event.data as { id?: string } | undefined)?.id, event.timestamp]));
  const last = new Map([...decisions.values()].map((decision) => [topicOf(decision.asked), decision]));
  return [...last.values()].reverse().flatMap((decision) => {
    const place = wordsOf(decision);
    if (place.group !== 'history') return [];
    return [{
      asked: decision.asked, topic: topicOf(decision.asked), ...place, since: closedAt.get(decision.asked.id) ?? 0,
      restorable: decision.dismissed && isUnresolvedDecision(decision), held: null, failed: null, answer: decision.answer, seq: null,
    }];
  });
}
