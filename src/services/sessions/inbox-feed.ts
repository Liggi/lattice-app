/**
 * The cross-project Inbox (`GET /api/inbox`, `types/inbox-feed.ts`): what is
 * waiting on the user, or has gone wrong, across every open session.
 *
 * - an open question card (`lattice ask`), until answered, dismissed or
 *   settled. It is the only way an agent's question reaches the Inbox: a
 *   thread handed to the user without a card is not listed, because only a
 *   card has passed the cold-read checks (2026-11-28: a plain-text thread ask
 *   dropped its mockups and showed as one button labelled "C"). A fresh card
 *   (under a day) or one holding up an active worker is priority;
 * - a session whose own last run failed, or whose retry circuit is open
 *   (`retry-circuit-breaker.ts`): no agent is awake to send a card about it;
 * - a pull request with failing checks, from the shipping watcher's last read
 *   only: the Inbox never waits on gh. A pull request two projects mention is
 *   listed once, under the first project read. One referenced only by parked
 *   or closed threads drops out of Priority so old PRs do not crowd active work.
 *
 * A stalled job is not listed: the agent that started it looks into it and
 * asks with a card only when it needs the user's call.
 *
 * Everything here reads local state the server already keeps, so the feed
 * answers without network I/O.
 */

import type { InboxFeedResponse, InboxItem } from '../../types/inbox-feed.js';
import type { ProjectOpenThread, ProjectState } from '../../types/project-state.js';
import { withoutThreadRefs } from '../../types/project-state.js';
import { threadOfWorker } from '../../types/state-of-play.js';
import type { WorkerState } from '../../types/worker-events.js';
import type { ProjectShipping } from './project-shipping.js';
import type { OpenDecision } from './open-decision.js';
import type { RunFailure } from '../../harness/derive-session-status.js';
import { alertSignature } from './inbox-dismissals.js';
import { projectContextOf } from './job-orientation.js';
import type { ProjectContext, ProjectRef } from '../../types/project-context.js';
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
  openDecision(conversationId: string): OpenDecision | null;
  /** A coordinator's project record. */
  project(conversationId: string): ProjectState | null;
  /** A coordinator's workers. */
  workers(conversationId: string): WorkerState[];
  /** A session's own last run failure, or its open retry circuit. */
  failure(conversationId: string): RunFailure | null;
  /** A coordinator's last shipping read, without starting one. */
  shipping(conversationId: string): ProjectShipping | null;
  /** Optional fallback context excerpt from the asking turn when a legacy card carries none. */
  decisionContext?(conversationId: string, decisionSeq: number): string | null;
  /** Optional filter for locally dismissed alert items (`failing-pr`, `failed-run`). */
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
  const listedPulls = new Set<string>();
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

    // 1. The open question card.
    const decision = safely(() => sources.openDecision(conversationId), null);
    const cardThread = decision?.asked.thread;
    if (decision) {
      const thread = cardThread !== undefined ? open.find((candidate) => candidate.seq === cardThread) : undefined;
      const holdingWorkers = thread ? (carrying.get(thread.seq) ?? 0) : 0;
      const holdingReason = holdingWorkers > 0 ? `Holding up ${holdingWorkers === 1 ? 'a worker' : `${holdingWorkers} workers`}` : null;
      const hasContext = Boolean(decision.asked.context?.length || decision.asked.detail?.trim());
      // The thread's own summary rides in `projectContext`; the card falls back to the asking turn's words.
      const fallbackDetail = !hasContext
        ? safely(() => sources.decisionContext?.(conversationId, decision.seq) ?? null, null)
        : null;
      items.push({
        ...base,
        projectContext: contextOf(owner, cardThread),
        id: `decision:${conversationId}:${decision.asked.id}`,
        kind: 'decision',
        ...(decision.asked.requestKind ? { requestKind: decision.asked.requestKind } : {}),
        glyph: 'decision',
        priority: now - decision.shownAt < DAY_MS || holdingWorkers > 0,
        ...(decision.asked.priorityReason
          ? { priorityReason: decision.asked.priorityReason }
          : holdingReason
            ? { priorityReason: holdingReason }
            : {}),
        title: (thread && threadName(thread)) || decision.asked.question,
        reason: holdingReason ?? 'Asks you to decide',
        detail: decision.asked.detail ?? fallbackDetail,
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

    // 2. A failed run, or one that stopped retrying.
    const failure = safely(() => sources.failure(conversationId), null);
    if (failure) {
      items.push({
        ...base,
        projectContext: contextOf(owner),
        id: `failed-run:${conversationId}`,
        kind: 'failed-run',
        glyph: 'failed',
        priority: true,
        title: conversation.title,
        reason: failure.circuitBroken ? 'Stopped retrying after repeated failures' : 'Its last run failed',
        detail: failure.message,
        since: failure.at,
        action: { kind: 'retry', errorMessage: failure.message, ...(failure.circuitBroken ? { circuitBroken: true } : {}) },
      });
    }

    // 3. Pull requests with failing checks, from the last read only.
    if (conversation.coordinator) {
      const shipping = safely(() => sources.shipping(conversationId), null);
      for (const item of shipping?.items ?? []) {
        if (item.stage !== 'checks-failing' || listedPulls.has(item.key)) continue;
        listedPulls.add(item.key);
        const pr = pullRef(item.key, item.failedChecks);
        const parkedOnly = pr ? isPrOnlyOnInactiveThreads(project, pr.number) : false;
        items.push({
          ...base,
          projectContext: contextOf(owner),
          id: `failing-pr:${conversationId}:${item.key}`,
          kind: 'failing-pr',
          glyph: 'failed',
          priority: !parkedOnly,
          title: item.title,
          reason: item.stageLabel,
          since: item.at ?? now,
          href: item.href ?? base.href,
          ...(pr ? { pr } : {}),
          action: { kind: 'open', label: 'Open PR' },
        });
      }
    }
  }

  // 4. Plugin-provided gentle nudges and check-ins.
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
  return {
    items: visible,
    priorityCount: visible.filter((item) => item.priority).length,
    totalCount: visible.length,
    generatedAt: now,
  };
}

/** True when a PR number appears only on parked or closed threads, never on an active open thread. */
function isPrOnlyOnInactiveThreads(project: ProjectState | null, prNumber: number): boolean {
  if (!project) return false;
  const pattern = new RegExp(`(?:#|\\bPR\\s+|pull\\/)${prNumber}\\b`, 'i');
  const threadMentions = (thread: Pick<ProjectOpenThread, 'text' | 'name' | 'label' | 'summary' | 'nextAction' | 'evidence'> | ProjectState['closed'][number]): boolean => {
    const parts: string[] = [thread.text, thread.name ?? '', ...(thread.evidence ?? [])];
    if ('label' in thread && thread.label) parts.push(thread.label);
    if ('summary' in thread && thread.summary) parts.push(thread.summary);
    if ('nextAction' in thread && thread.nextAction) parts.push(thread.nextAction);
    return parts.some((part) => pattern.test(part));
  };
  const open = project.open ?? [];
  const closed = project.closed ?? [];
  if (open.some((thread) => !thread.parked && threadMentions(thread))) return false;
  return open.some((thread) => Boolean(thread.parked) && threadMentions(thread))
    || closed.some((thread) => threadMentions(thread));
}

/** "owner/repo#12" as the Inbox names a pull request; a key of another shape gives none. */
function pullRef(key: string, failedChecks: string[] | undefined): InboxItem['pr'] | null {
  const match = /^[^/#]+\/([^/#]+)#(\d+)$/.exec(key);
  return match ? { repo: match[1], number: Number(match[2]), failedChecks: failedChecks ?? [] } : null;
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
