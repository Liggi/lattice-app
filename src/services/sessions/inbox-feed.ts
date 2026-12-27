/**
 * The cross-project Inbox (`GET /api/inbox`, `types/inbox-feed.ts`): what is
 * waiting on the user across every open session.
 *
 * - each open question card (`lattice ask`), until answered, put away or
 *   settled. The page lists these from `decisions`, with the ones only for
 *   consideration, set aside or being revised; `items` keeps the waiting ones
 *   for its other readers. It is the only way an agent's question reaches the Inbox: a
 *   thread handed to the user without a card is not listed, because only a
 *   card has passed the cold-read checks (2026-11-28: a plain-text thread ask
 *   dropped its mockups and showed as one button labelled "C"). A fresh card
 *   (under a day) or one holding up an active worker is priority;
 * - what plugins hand over.
 *
 * A pull request with failing checks is not listed: its agent fixes it, and
 * the project's panel shows the stage it has reached.
 *
 * A failed or stalled job is not listed, nor a session Lattice has stopped
 * retrying (`retry-circuit-breaker.ts`): recovery is the agents' work, and the
 * session's own row and chat show that it failed. Only an agent that asks, with
 * a card saying what it needs, reaches the user.
 *
 * Everything here reads local state the server already keeps, so the feed
 * answers without network I/O.
 */

import type { InboxFeedResponse, InboxItem } from '../../types/inbox-feed.js';
import type { ProjectOpenThread, ProjectState } from '../../types/project-state.js';
import { withoutThreadRefs } from '../../types/project-state.js';
import { threadOfWorker } from '../../types/state-of-play.js';
import type { WorkerState } from '../../types/worker-events.js';
import type { OpenDecision } from './open-decision.js';
import type { SessionDecision } from './decision-collection.js';
import type { DecisionRecord } from '../../types/decision-collection.js';
import { alertSignature } from './inbox-dismissals.js';
import { projectContextOf } from './job-orientation.js';
import type { ProjectContext, ProjectRef } from '../../types/project-context.js';
import type { DecisionAskedData } from '../../types/decisions.js';
import { createLogger } from '../infrastructure/logger.js';

const logger = createLogger('InboxFeed');

const DAY_MS = 24 * 60 * 60_000;

export interface InboxConversation {
  conversationId: string;
  /** The session's own name. */
  title: string;
  /** The coordinator it was picked up from, when it is a worker. */
  pickedUpFrom: string | null;
  coordinator: boolean;
}

/** Where the feed reads from; `readInboxSources` wires the server's own. */
export interface InboxSources {
  now: number;
  /** The open (non-archived) conversations. */
  conversations: InboxConversation[];
  /** The session's questions waiting on the user. */
  openDecisions(conversationId: string): OpenDecision[];
  /** The session's questions as the Decisions list shows them, without the ones done with. */
  currentDecisions?(conversationId: string): SessionDecision[];
  /** A coordinator's project record. */
  project(conversationId: string): ProjectState | null;
  /** A coordinator's workers. */
  workers(conversationId: string): WorkerState[];
  /** Optional fallback context excerpt from the asking turn when a legacy card carries none. */
  decisionContext?(conversationId: string, decisionSeq: number): string | null;
  /** Optional filter for locally dismissed alert items (`failed-run`). */
  isDismissed?(itemId: string, signature: string): boolean;
  /** Optional Inbox cards contributed by loaded plugins. */
  pluginItems?: InboxItem[];
}

/** A worker is actively held up on a thread unless it already reported and stayed idle. */
function isActiveWorker(worker: Pick<WorkerState, 'phase' | 'workedSinceReport'>): boolean {
  return worker.phase !== 'reported' || Boolean(worker.workedSinceReport);
}

export function buildInboxFeed(sources: InboxSources): InboxFeedResponse {
  const { now, conversations } = sources;
  const byId = new Map(conversations.map((conversation) => [conversation.conversationId, conversation]));
  const projectTitle = (conversation: InboxConversation): string => {
    const coordinator = conversation.pickedUpFrom ? byId.get(conversation.pickedUpFrom) : null;
    return coordinator?.title ?? conversation.title;
  };
  const href = (conversationId: string) => `/c/${conversationId}`;
  const items: InboxItem[] = [];
  const decisions: DecisionRecord[] = [];
  const live = new Set(conversations.map((candidate) => candidate.conversationId));
  const projects = new Map<string, ProjectState | null>();
  const projectOf = (conversationId: string) => {
    if (!projects.has(conversationId)) projects.set(conversationId, safely(() => sources.project(conversationId), null));
    return projects.get(conversationId) ?? null;
  };
  const workersOf = new Map<string, WorkerState[]>();
  const workersFor = (coordinatorId: string) => {
    if (!workersOf.has(coordinatorId)) workersOf.set(coordinatorId, safely(() => sources.workers(coordinatorId), [] as WorkerState[]));
    return workersOf.get(coordinatorId)!;
  };
  // The project a session's items belong to: its coordinator's, or the session on its own.
  const ownerOf = (conversation: InboxConversation): ProjectRef => {
    const coordinatorId = conversation.coordinator
      ? conversation.conversationId
      : conversation.pickedUpFrom && byId.get(conversation.pickedUpFrom)?.coordinator ? conversation.pickedUpFrom : null;
    return coordinatorId
      ? { id: coordinatorId, name: projectTitle(conversation), kind: 'project' }
      : { id: conversation.conversationId, name: conversation.title, kind: 'session' };
  };
  // Where the owner stands, read once per project; `threadSeq` names the open thread the item is about.
  const contextOf = (owner: ProjectRef, threadSeq?: number): ProjectContext | null => {
    if (owner.kind !== 'project') return null;
    const state = projectOf(owner.id);
    if (!state) return null;
    const thread = threadSeq !== undefined ? (state.open ?? []).find((candidate) => candidate.seq === threadSeq) ?? null : null;
    const workers = workersFor(owner.id).map((worker) => ({ ...worker, archived: !live.has(worker.worker) }));
    return safely(() => projectContextOf(owner.id, owner.name, state, workers, thread), null);
  };

  for (const conversation of conversations) {
    const { conversationId } = conversation;
    const owner = ownerOf(conversation);
    const base = { conversationId, projectTitle: projectTitle(conversation), href: href(conversationId), project: owner };
    const project = conversation.coordinator ? projectOf(conversationId) : null;
    const open = project?.open ?? [];
    const carrying = new Map<number, number>();
    if (project) {
      for (const worker of workersFor(conversationId)) {
        if (!live.has(worker.worker) || !isActiveWorker(worker)) continue;
        const seq = threadOfWorker(worker, open);
        if (seq !== null) carrying.set(seq, (carrying.get(seq) ?? 0) + 1);
      }
    }

    // 1. The questions agents ask on cards.
    const threadOf = (asked: DecisionAskedData) => (asked.thread !== undefined ? open.find((candidate) => candidate.seq === asked.thread) : undefined);
    const holdingOf = (asked: DecisionAskedData) => {
      const count = asked.thread !== undefined ? carrying.get(asked.thread) ?? 0 : 0;
      return count > 0 ? `Holding up ${count === 1 ? 'a worker' : `${count} workers`}` : null;
    };
    // The thread's own summary rides in `projectContext`; a card without context falls back to the asking turn's words.
    const backgroundOf = (asked: DecisionAskedData, seq: number) => (asked.context?.length || asked.detail?.trim()
      ? null
      : safely(() => sources.decisionContext?.(conversationId, seq) ?? null, null));
    for (const { seq, ...row } of safely(() => sources.currentDecisions?.(conversationId) ?? [], [] as SessionDecision[])) {
      decisions.push({
        ...row, conversationId, background: seq === null ? null : backgroundOf(row.asked, seq), project: owner, title: decisionTitle(row.asked, threadOf(row.asked)),
        holding: row.asked.optional ? null : row.asked.priorityReason ?? holdingOf(row.asked),
      });
    }
    for (const decision of safely(() => sources.openDecisions(conversationId), [] as OpenDecision[])) {
      const cardThread = decision.asked.thread;
      const thread = threadOf(decision.asked);
      const holdingReason = holdingOf(decision.asked);
      items.push({
        ...base,
        projectContext: contextOf(owner, cardThread),
        id: `decision:${conversationId}:${decision.asked.id}`,
        kind: 'decision',
        ...(decision.asked.requestKind ? { requestKind: decision.asked.requestKind } : {}),
        glyph: 'decision',
        priority: now - decision.shownAt < DAY_MS || holdingReason !== null,
        ...(decision.asked.priorityReason
          ? { priorityReason: decision.asked.priorityReason }
          : holdingReason
            ? { priorityReason: holdingReason }
            : {}),
        title: decisionTitle(decision.asked, thread),
        reason: holdingReason ?? 'Asks you to decide',
        detail: decision.asked.detail ?? backgroundOf(decision.asked, decision.seq),
        ...(decision.asked.context?.length ? { context: decision.asked.context } : {}),
        ...(decision.asked.metrics?.length ? { metrics: decision.asked.metrics } : {}),
        ...(decision.asked.artifact ? { artifact: decision.asked.artifact } : {}),
        ...(decision.asked.ifUnanswered ? { ifUnanswered: decision.asked.ifUnanswered } : {}),
        since: decision.shownAt,
        action: {
          kind: 'decision',
          decisionId: decision.asked.id,
          question: decision.asked.question,
          options: decision.asked.options.map((option) => ({
            label: option.label,
            ...(option.consequence ? { description: option.consequence } : {}),
            ...(option.recommended ? { recommended: true } : {}),
          })),
          ...(cardThread !== undefined ? { threadSeq: cardThread } : {}),
          ...(thread && !thread.parked ? { canPark: true } : {}),
        },
      });
    }
  }

  // 2. Plugin-provided gentle nudges and check-ins.
  for (const pluginItem of sources.pluginItems ?? []) {
    items.push(pluginItem);
  }

  const visible = sources.isDismissed
    ? items.filter((item) => {
      const sig = alertSignature(item);
      return !sig || !sources.isDismissed!(item.id, sig);
    })
    : items;

  visible.sort((a, b) => Number(b.priority) - Number(a.priority) || b.since - a.since);
  decisions.sort((a, b) => b.since - a.since);
  return {
    items: visible,
    decisions,
    priorityCount: visible.filter((item) => item.priority).length,
    totalCount: visible.length,
    generatedAt: now,
  };
}

/** What a question is called in a list: its own name, its thread's, or itself. */
export function decisionTitle(asked: DecisionAskedData, thread: ProjectOpenThread | undefined): string {
  return asked.title ?? ((thread && threadName(thread)) || asked.question);
}

function threadName(thread: ProjectOpenThread): string | null {
  const name = thread.name ? withoutThreadRefs(thread.name).trim() : '';
  return name || null;
}

/** One session's unreadable record leaves its items out, logged, rather than failing the whole feed. */
function safely<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch (error) {
    logger.warn('Inbox could not read part of a session', { error: error instanceof Error ? error.message : String(error) });
    return fallback;
  }
}
