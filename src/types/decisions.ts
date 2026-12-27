/**
 * A decision an agent puts to the user (`lattice ask`), shown as a card in the
 * agent's own thread and answered with a tap.
 *
 * Three events in that thread's log:
 *
 *   `decision:asked    { id, question, options }`   the card
 *   `decision:answered { id, answer, inboxId }`      the user's answer, shown
 *                                                    as the user's message and
 *                                                    delivered to the agent as
 *                                                    one attributed line
 *   `decision:settled  { id }`                       the user wrote to the
 *                                                    thread instead of tapping;
 *                                                    their message is the answer
 *   `decision:dismissed { id }`                      the user dismissed the
 *                                                    question without answering
 *                                                    it, or the project thread
 *                                                    it was about
 *   `decision:withdrawn { id, reason? }`          the agent took its own
 *                                                    question down: it was
 *                                                    settled some other way
 *   `decision:action-ran { id }`                     a plugin's card: the action
 *                                                    its chosen option runs has
 *                                                    run, and cannot run again
 *
 *   `decision:later { id }`                          the user set it aside: still
 *                                                    answerable, but not waiting
 *   `decision:changes-requested { id, text }`        the user wants the options
 *                                                    changed before choosing
 *   `decision:withheld { id, reason }`               what it rests on changed: not
 *                                                    offered until it is revised
 *   `decision:restored { id }`                       the user brought it back from
 *                                                    dismissed, Later or changes
 *
 * A coordinator's card may name the project thread it is about
 * (`lattice ask --thread`), which is what lets that dismissal close it.
 *
 * A thread can have several questions open at once, each its own `topic`.
 * Revising one is a new `decision:asked` with a new id and the same topic, so
 * anything done to the version before it is refused as out of date. A card
 * with no topic was asked before topics existed, when asking again replaced
 * whatever was unanswered, and is still read that way.
 *
 * An answer the agent has not read yet can be taken back and replaced; one
 * it has read is corrected with a second answer, which says so.
 *
 * Also here: the id prefix of a Claude AskUserQuestion held as a pending
 * question, which the client uses to answer it on its own tool card.
 */

import { INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT } from './inbox.js';
import { EXPLAIN_ASKED_EVENT } from './explain.js';
import { REPLY_HELD_EVENT, REPLY_SENT_EVENT, REPLY_UNDONE_EVENT, type ReplyHeldData } from './held-replies.js';
import type { InboxArtifact, InboxMetric, InboxRequestKind } from './inbox-feed.js';

export const DECISION_ASKED_EVENT = 'decision:asked';
export const DECISION_ANSWERED_EVENT = 'decision:answered';
export const DECISION_SETTLED_EVENT = 'decision:settled';
export const DECISION_DISMISSED_EVENT = 'decision:dismissed';
/** The agent that asked took its question down (`lattice ask --withdraw`); nothing goes back to it. */
export const DECISION_WITHDRAWN_EVENT = 'decision:withdrawn';
/** A plugin's confirm action ran after its option was chosen; it does not run again. */
export const DECISION_ACTION_RAN_EVENT = 'decision:action-ran';
/** The cold-read judge read an agent's ask: what it said, what it cost, and whether the ask went up. */
export const DECISION_JUDGED_EVENT = 'decision:judged';

/** The user set a question aside; it can still be answered. */
export const DECISION_LATER_EVENT = 'decision:later';
/** The user asked for the options to be changed before they choose. */
export const DECISION_CHANGES_EVENT = 'decision:changes-requested';
/** Something the question rests on changed, so it is not offered until it is revised. */
export const DECISION_WITHHELD_EVENT = 'decision:withheld';
/** The user brought a question back. */
export const DECISION_RESTORED_EVENT = 'decision:restored';

/** Every event about a question itself, for reading a log's questions. */
export const DECISION_LOG_EVENTS = [
  DECISION_ASKED_EVENT, DECISION_ANSWERED_EVENT, DECISION_SETTLED_EVENT, DECISION_DISMISSED_EVENT, DECISION_WITHDRAWN_EVENT,
  DECISION_ACTION_RAN_EVENT, DECISION_LATER_EVENT, DECISION_CHANGES_EVENT, DECISION_WITHHELD_EVENT, DECISION_RESTORED_EVENT,
] as const;

export interface DecisionJudgedData {
  question: string;
  /** passed; bounced back to the agent; let through as the retry after a bounce; or let through because the judge failed. */
  outcome: 'passed' | 'bounced' | 'let-through' | 'judge-error';
  /** This ask came within the retry window after a bounce. */
  secondTry: boolean;
  pass?: boolean;
  knowledgeLevel?: string;
  /** Items the judge answered "no". */
  failed?: string[];
  model?: string;
  effort?: string;
  costUsd?: number;
  ms?: number;
  imagesSent?: number;
  error?: string;
}

export const DECISION_MIN_OPTIONS = 2;
export const DECISION_MAX_OPTIONS = 4;
export const ASK_IN_CHAT = 'Ask open-ended questions directly in your chat reply. Do not create a card, invent options or hand the thread to the user.';

/** Pending questions from Claude's AskUserQuestion, answered through the SDK permission bridge. */
export const CLAUDE_QUESTION_ID_PREFIX = 'claude-question-';

export interface DecisionOptionData {
  label: string;
  /** What choosing it sets in motion. */
  consequence: string;
  recommended?: boolean;
}

export interface DecisionAskedData {
  id: string;
  question: string;
  options: DecisionOptionData[];
  /** The coordinator's project thread this question is about, when it named one. */
  thread?: number;
  /**
   * The asking turn stays open until the user answers (Codex's
   * request_user_input_async), so the card shows at once rather than at the
   * turn's end.
   */
  holdsTurn?: boolean;
  /** A plugin's card asked while no turn ran: there is no turn end to wait for, so it shows at once. */
  shownAtOnce?: boolean;
  /** Shown in full and exactly as written, under the question: a plugin's draft to confirm. */
  detail?: string;
  /** A plugin's server action, run when the user chooses `runs` (`services/plugins/plugin-confirm.ts`). */
  action?: DecisionActionData;
  /** A card view the action's plugin draws in place of `detail` (`web.cardView`). */
  view?: string;
  /** What the human has to supply (`go-ahead`, `decision`, `review`, `access`, `info`). */
  requestKind?: InboxRequestKind;
  /** Short cost-of-waiting line shown beside the kind (e.g. "Holding up release notes"). */
  priorityReason?: string;
  /** Self-contained cold-read context bullets so the question makes sense in the Inbox without chat history. */
  context?: string[];
  /** Compact aligned metric deltas so numbers do not live in prose. */
  metrics?: InboxMetric[];
  /** Inline draft message, snippet, table, or image previews to judge in place. */
  artifact?: InboxArtifact;
  /** What happens and when if left unanswered. */
  ifUnanswered?: string;
  /** What stays the same across revisions: the first version's id. Absent on cards asked before topics. */
  topic?: string;
  /** Counts versions of the topic from 1. */
  revision?: number;
  /** What this version changed, for the user. */
  change?: string;
  /** A short name for the choice, where a list has no room for the question. */
  title?: string;
  /** For the user's consideration: work carries on without an answer, so it never counts as waiting on them. */
  optional?: boolean;
  /** Who recommends what and why, in the agent's words. */
  recommendation?: string;
  /** What the options were checked against. */
  evidence?: string[];
  /** Project decisions (their note seqs) the options rest on: one replaced or retired withholds this card. */
  reliesOn?: number[];
}

export interface DecisionActionData {
  plugin: string;
  name: string;
  payload: unknown;
  /** The option label that runs it. */
  runs: string;
}

export interface DecisionAnsweredData {
  id: string;
  /** An option's label, or the user's own words. */
  answer: string;
  /** The inbox row that carries it to the agent. */
  inboxId: string;
}

export interface DecisionWithdrawnData {
  id: string;
  /** How the question was settled, in the agent's words. */
  reason?: string;
}

export interface DecisionAsideData {
  id: string;
  /**
   * Its project thread was put away with it, so bringing it back brings both.
   * Every dismissal says whether it was; one that does not is from before a
   * dismissed question could be brought back.
   */
  withThread?: boolean;
  /** Not set aside by the user: the coordinator parked its thread, or it went unanswered for days (`ask-decay-watch.ts`). */
  byAgent?: boolean;
}

export interface DecisionChangesData {
  id: string;
  text: string;
  /** The inbox row that carries it to the agent. */
  inboxId: string;
}

export interface DecisionWithheldData {
  id: string;
  reason: string;
}

export interface DecisionState {
  asked: DecisionAskedData;
  /** The latest answer, if any. */
  answer: string | null;
  /** Whether the agent has read the latest answer. */
  read: boolean;
  /** A later question replaced this one before it was answered. */
  replaced: boolean;
  /** The user wrote to the thread while it was open: their message answers it, not a tap. */
  settled: boolean;
  /** The current version of its topic while unanswered; once answered, whether the answer can still change (nothing has been asked since). */
  latest: boolean;
  /** The user dismissed it, or the project thread it was about, so it is no longer asked. */
  dismissed: boolean;
  /** The agent took it down, with how it was settled when it said: no longer asked, and not the user's doing. */
  withdrawn: { reason: string | null } | null;
  /** A plugin's card whose action has run: its answer can no longer change. */
  actionRan: boolean;
  /** Set aside by the user, or with its thread by the coordinator or the server: answerable, not waiting. */
  later: { byAgent: boolean } | null;
  /** The user asked for changes: closed until the agent revises it. */
  changes: { text: string; inboxId: string } | null;
  /** Out of date until the agent revises it. */
  withheld: { reason: string } | null;
  /** Putting it away parked its project thread too. */
  withThread: boolean;
  /**
   * An answer or dismissal from the panel that has not gone yet
   * (`held-replies.ts`): the card shows it with Undo, and is not waiting on
   * the user meanwhile. `answer` is null for a dismissal or a request for changes.
   */
  held: { id: string; answer: string | null; kind: 'answer' | 'dismiss' | 'changes' } | null;
  /** Why the last such reply did not go, until the next one. */
  failed: string | null;
  /** Dismissed before 25 Dec 2026, when that closed a question and moving its thread to the backlog wrote the same event: nothing brings it back. */
  dismissedForGood: boolean;
}

/** A log event as both the server's store and the page's stream give it. */
export interface DecisionEventLike {
  type: string;
  data: unknown;
}

/** What a thread's page needs to show its questions and the answers to them. */
export interface ThreadDecisions {
  byId: ReadonlyMap<string, DecisionState>;
  /** Inbox ids of answers taken back unread, whose messages are not shown. */
  withdrawnAnswers: ReadonlySet<string>;
}

/** One of an agent's unresolved questions, as `lattice ask --list` and the project's state give it. */
export interface DecisionListing {
  id: string;
  question: string;
  revision: number;
  /** Where the user or the agent has put it, in words. */
  state: string;
  title?: string;
  thread?: number;
  /** The changes asked for, or what has to be checked again. */
  note?: string;
}

/** The listing as text for the agent. */
export function renderDecisionListing(listing: readonly DecisionListing[]): string {
  return listing.map((entry) => `- ${entry.question}\n  ${[entry.id, entry.state, ...(entry.thread !== undefined ? [`thread [${entry.thread}]`] : []), `version ${entry.revision}`].join(', ')}`
    + `${entry.note ? `: ${entry.note}` : ''}\n`).join('');
}

/** The question a card belongs to, whichever version it is. */
export function topicOf(asked: DecisionAskedData): string {
  return asked.topic ?? asked.id;
}

/**
 * The current version of a question nobody has answered or closed for good,
 * wherever the user has put it.
 */
export function isUnresolvedDecision(decision: DecisionState): boolean {
  return decision.latest && decision.answer === null && !decision.replaced && !decision.settled && !decision.withdrawn
    && !decision.dismissedForGood;
}

/** Can be answered now: unresolved, and neither dismissed nor out of date. Includes one set aside for later. */
export function isAwaitingDecision(decision: DecisionState): boolean {
  return isUnresolvedDecision(decision) && !decision.dismissed && !decision.changes && !decision.withheld;
}

/** Why something the user did to a card came too late, in words the page shows them; null when it can still be answered. */
export function whyClosed(decision: DecisionState): string | null {
  if (decision.replaced) return 'This question changed. Review the latest version.';
  if (decision.settled) return 'This question was answered in the chat.';
  if (decision.withdrawn) return `This question was taken down${decision.withdrawn.reason ? `: ${decision.withdrawn.reason}` : '.'}`;
  if (decision.answer !== null) return 'This question has already been answered.';
  if (decision.dismissed) return decision.dismissedForGood ? 'You dismissed this question.' : 'You dismissed this question. Restore it to answer it.';
  if (decision.changes) return 'You asked for changes to this question, and they have not been made yet.';
  if (decision.withheld) return `This question is being checked again: ${decision.withheld.reason}`;
  return null;
}

/** Shown as open: can be answered, not set aside, and no answer on its way from the panel. */
export function isOpenDecision(decision: DecisionState): boolean {
  return isAwaitingDecision(decision) && !decision.held && !decision.later;
}

/** Waiting on the user: open, and something is held up until they answer. */
export function needsAnswer(decision: DecisionState): boolean {
  return isOpenDecision(decision) && !decision.asked.optional;
}

/** Every question in a thread's log with its current answer, by decision id. */
export function foldDecisions(events: readonly DecisionEventLike[]): Map<string, DecisionState> {
  const decisions = new Map<string, DecisionState>();
  const answerInbox = new Map<string, string>();
  const readInbox = new Set<string>();
  const withdrawn = new Set<string>();
  const current = new Map<string, DecisionState>();
  let last: DecisionState | null = null;
  const stateOf = (data: unknown) => decisions.get((data as { id?: string } | undefined)?.id ?? '');

  for (const event of events) {
    switch (event.type as string) {
      case DECISION_ASKED_EVENT: {
        const data = event.data as DecisionAskedData;
        if (!data?.id) break;
        const topic = topicOf(data);
        const before: DecisionState | null | undefined = data.topic === undefined ? last : current.get(topic);
        if (before && isUnresolvedDecision(before)) before.replaced = true;
        // A dismissal and a Later are about the question, so a revision of it (which says its change) keeps them. One the server set aside comes back.
        const revises: DecisionState | null = data.change !== undefined && before?.replaced ? before : null;
        const later: DecisionState['later'] = revises?.later && !revises.later.byAgent ? revises.later : null;
        for (const decision of decisions.values()) if (decision.answer !== null || decision === before) decision.latest = false;
        last = {
          asked: data, answer: null, read: false, replaced: false, settled: false, latest: true, dismissed: revises?.dismissed ?? false, dismissedForGood: false,
          withdrawn: null, actionRan: false, later, changes: null, withheld: null,
          withThread: Boolean(revises?.withThread && (revises.dismissed || later)), held: null, failed: null,
        };
        decisions.set(data.id, last);
        current.set(topic, last);
        break;
      }
      case DECISION_ANSWERED_EVENT: {
        const data = event.data as DecisionAnsweredData;
        const decision = data?.id ? decisions.get(data.id) : undefined;
        if (!decision) break;
        decision.answer = data.answer;
        decision.read = false;
        decision.held = null;
        decision.later = null;
        answerInbox.set(data.inboxId, data.id);
        break;
      }
      case DECISION_SETTLED_EVENT: {
        const decision = stateOf(event.data);
        if (decision && isAwaitingDecision(decision)) decision.settled = true;
        break;
      }
      case DECISION_DISMISSED_EVENT: {
        const decision = stateOf(event.data);
        if (!decision || !isUnresolvedDecision(decision)) break;
        decision.dismissed = true;
        decision.dismissedForGood = (event.data as DecisionAsideData).withThread === undefined;
        decision.later = null;
        decision.withThread = Boolean((event.data as DecisionAsideData).withThread);
        break;
      }
      case DECISION_LATER_EVENT: {
        const decision = stateOf(event.data);
        if (!decision || !isAwaitingDecision(decision)) break;
        const data = event.data as DecisionAsideData;
        decision.later = { byAgent: Boolean(data.byAgent) };
        decision.withThread = Boolean(data.withThread);
        break;
      }
      case DECISION_CHANGES_EVENT: {
        const decision = stateOf(event.data);
        const data = event.data as DecisionChangesData;
        if (decision && isAwaitingDecision(decision)) decision.changes = { text: data.text, inboxId: data.inboxId };
        break;
      }
      case DECISION_WITHHELD_EVENT: {
        const decision = stateOf(event.data);
        if (decision && isUnresolvedDecision(decision)) decision.withheld = { reason: (event.data as DecisionWithheldData).reason };
        break;
      }
      case DECISION_RESTORED_EVENT: {
        const decision = stateOf(event.data);
        if (!decision || !isUnresolvedDecision(decision)) break;
        // Undoes the last thing the user did with it; only a revision clears what made it out of date.
        if (!decision.dismissed) decision.changes = null;
        decision.dismissed = false;
        decision.later = null;
        decision.withThread = false;
        break;
      }
      case DECISION_WITHDRAWN_EVENT: {
        const decision = stateOf(event.data);
        if (decision && isUnresolvedDecision(decision)) decision.withdrawn = { reason: (event.data as DecisionWithdrawnData).reason ?? null };
        break;
      }
      case DECISION_ACTION_RAN_EVENT: {
        const decision = stateOf(event.data);
        if (decision) decision.actionRan = true;
        break;
      }
      case REPLY_HELD_EVENT: {
        const data = event.data as ReplyHeldData | undefined;
        if (!data?.id || !data.target || data.target.kind === 'thread') break;
        const decision = decisions.get(data.target.decision);
        if (decision) decision.failed = null;
        if (decision) decision.held = { id: data.id, answer: data.target.kind === 'answer' ? data.text : null, kind: data.target.kind };
        break;
      }
      case REPLY_UNDONE_EVENT:
      case REPLY_SENT_EVENT: {
        const { id, error } = (event.data ?? {}) as { id?: string; error?: string };
        for (const decision of decisions.values()) {
          if (!decision.held || decision.held.id !== id) continue;
          decision.held = null;
          decision.failed = error ?? null;
        }
        break;
      }
      case INBOX_READ_EVENT: {
        for (const id of (event.data as { ids?: string[] }).ids ?? []) readInbox.add(id);
        break;
      }
      case INBOX_WITHDRAWN_EVENT: {
        for (const id of (event.data as { ids?: string[] }).ids ?? []) withdrawn.add(id);
        break;
      }
      default:
        break;
    }
  }

  // Read state belongs to the latest answer only: an earlier one was withdrawn or superseded.
  const latestInbox = new Map<string, string>();
  for (const [inboxId, decisionId] of answerInbox) if (!withdrawn.has(inboxId)) latestInbox.set(decisionId, inboxId);
  for (const [decisionId, inboxId] of latestInbox) {
    const decision = decisions.get(decisionId);
    if (decision) decision.read = readInbox.has(inboxId);
  }
  return decisions;
}

/** Answers that were taken back before the agent read them: not shown as the user's messages. */
export function withdrawnDecisionAnswers(events: readonly DecisionEventLike[]): Set<string> {
  const withdrawn = new Set<string>();
  for (const event of events) {
    if ((event.type as string) === INBOX_WITHDRAWN_EVENT) for (const id of (event.data as { ids?: string[] }).ids ?? []) withdrawn.add(id);
  }
  return withdrawn;
}

/**
 * Whether an event ends the turn a question was asked in, which is when its
 * card shows. A compaction's own `turn:end` falls mid-turn, so it does not.
 */
export function endsAskingTurn(event: { type: string; data?: unknown }): boolean {
  if (event.type === 'run:end' || event.type === 'run:error') return true;
  return event.type === 'turn:end' && !(event.data as { compact?: boolean } | undefined)?.compact;
}

/**
 * The thread's events with each question moved to the end of the turn that
 * asked it. An agent asks from a tool call and writes its message after, so
 * the card goes after the turn's end (`turn:end`, `run:end` or `run:error`),
 * below that message. While the turn is still running the card is not shown
 * at all: shown last, it would appear before the message that explains it
 * has been written (2026-09-29: the user was answering cards without their
 * context). A question that holds its turn open (`holdsTurn`) shows at once,
 * as nothing more comes until it is answered. An answer, or a message that
 * settles a question, also places that turn's cards, just above itself. An
 * explain-back card (`lattice explain`) is placed the same way.
 */
export function placeDecisionsAtTurnEnd<E extends { type: string; data?: unknown }>(events: readonly E[]): readonly E[] {
  const heldUntilTurnEnd = (event: E) => event.type === EXPLAIN_ASKED_EVENT
    || (event.type === DECISION_ASKED_EVENT && !(event.data as DecisionAskedData | undefined)?.holdsTurn
      && !(event.data as DecisionAskedData | undefined)?.shownAtOnce);
  if (!events.some((event) => event.type === DECISION_ASKED_EVENT || event.type === EXPLAIN_ASKED_EVENT)) return events;
  const placed: E[] = [];
  let held: E[] = [];
  for (const event of events) {
    if (heldUntilTurnEnd(event)) {
      held.push(event);
      continue;
    }
    // One about a card from an earlier turn says nothing about the ones still held.
    if (held.length > 0 && (event.type === DECISION_ANSWERED_EVENT || event.type === DECISION_SETTLED_EVENT)
      && held.some((card) => (card.data as { id?: string } | undefined)?.id === (event.data as { id?: string } | undefined)?.id)) {
      placed.push(...held);
      held = [];
    }
    placed.push(event);
    if (held.length > 0 && endsAskingTurn(event)) {
      placed.push(...held);
      held = [];
    }
  }
  return placed;
}

/** A question the thread shows and still waits on, with the id of its message in the thread. */
export interface ShownOpenDecision {
  asked: DecisionAskedData;
  messageId: string;
  /** Its event's seq, to load the conversation back to it. */
  seq: number;
}

/**
 * The open questions whose cards the thread is showing, oldest first: in the
 * placed events (`placeDecisionsAtTurnEnd`), so not while their turn is still
 * running. One only for consideration is left to the card itself.
 */
export function shownOpenDecisions(
  placed: readonly { type: string; data?: unknown; seq: number }[],
  byId: ReadonlyMap<string, DecisionState>,
): ShownOpenDecision[] {
  return placed.flatMap((event) => {
    if (event.type !== DECISION_ASKED_EVENT) return [];
    const decision = byId.get((event.data as DecisionAskedData | undefined)?.id ?? '');
    return decision && needsAnswer(decision) ? [{ asked: decision.asked, messageId: `h-${event.seq}`, seq: event.seq }] : [];
  });
}

/** A current question once its card shows, whatever state it is in now. */
export interface ShownDecision {
  state: DecisionState;
  messageId: string;
  /** When it was asked, epoch ms, when the event carries it. */
  askedAt: number | null;
}

/**
 * The current questions whose cards the thread shows, oldest first: open,
 * held, answered or closed, as the panel's row for one stays through an
 * answer and its Undo.
 */
export function shownCurrentDecisions(
  placed: readonly { type: string; data?: unknown; seq: number; timestamp?: number }[],
  byId: ReadonlyMap<string, DecisionState>,
): ShownDecision[] {
  return placed.flatMap((event) => {
    if (event.type !== DECISION_ASKED_EVENT) return [];
    const decision = byId.get((event.data as DecisionAskedData | undefined)?.id ?? '');
    return decision?.latest ? [{ state: decision, messageId: `h-${event.seq}`, askedAt: event.timestamp ?? null }] : [];
  });
}
