/**
 * Server-side writer and reader for a coordinator's project state. Shapes
 * and the fold live in `src/types/project-state.ts` (shared with the web
 * client); this is the only file that touches the harness for it.
 *
 * The nudge: a coordinator turn that left the record behind gets one line in
 * front of its next input. Either it dispatched or answered a worker and
 * noted nothing, or it ended with a worker's report or question still owed a
 * disposition. It is recorded as a `project:nudged` event so the count is
 * visible (`GET /api/conv/:id/project`) — the discipline has to be seen to
 * hold before anything else answers from this state.
 */

import { getHarnessSessionManager } from '../../harness/setup.js';
import { appendCustomHarnessEvent } from '../../harness/harness-custom-events.js';
import { createLogger } from '../infrastructure/logger.js';
import { getEvents, getEventsVersion, iterateEventsNewestFirst } from '../../session-history/repository.js';
import { cachedFold } from './fold-cache.js';
import { ConversationService } from './conversation-service.js';
import {
  PROJECT_NOTED_EVENT,
  PROJECT_NUDGED_EVENT,
  PROJECT_FOLD_EVENT_TYPES,
  foldProjectState,
  formatAgo,
  staleProjectItems,
  TURN_STALENESS_EVENT_TYPES,
  turnStaleness,
  type ProjectNotedData,
  type ProjectState,
} from '../../types/project-state.js';
import { SERVER_NOTE_END, SERVER_NOTE_PREFIX } from '../../types/worker-events.js';
import { onProjectOutcomeChanged } from './project-name.js';
import { userName } from '../user-profile.js';

const logger = createLogger('ProjectState');

/** How many waiting events the nudge names before it falls back to counting them. */
const NUDGE_ITEMS = 3;
/** Event recording when stale threads were last surfaced to the coordinator. */
export const PROJECT_STALE_SHOWN_EVENT = 'project:stale-shown';
/** Minimum gap before repeating the same unchanged stale-thread reminder. */
export const STALE_REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

interface ProjectStaleShownData {
  threads: number[];
  priority: 'stale' | 'unbound' | null;
}

/**
 * Whether the stale-project reminder should be shown on this turn: once per
 * cooldown window unless a newly stale thread/priority appeared or the session
 * compacted since the last reminder.
 */
function staleReminderDue(
  conversationId: string,
  stale: ReturnType<typeof staleProjectItems>,
  now: number,
): boolean {
  const currentThreads = stale.threads.map((entry) => entry.thread.seq);
  const currentPriority = stale.priority?.reason ?? null;
  for (const event of iterateEventsNewestFirst(conversationId, [PROJECT_STALE_SHOWN_EVENT, 'turn:end'])) {
    if (event.type === 'turn:end') {
      if ((event.data as { compact?: boolean } | undefined)?.compact) return true;
      continue;
    }
    const ts = typeof event.timestamp === 'number' ? event.timestamp : 0;
    if (now - ts >= STALE_REMINDER_COOLDOWN_MS) return true;
    const data = (event.data ?? {}) as Partial<ProjectStaleShownData>;
    const previous = new Set(Array.isArray(data.threads) ? data.threads : []);
    if (currentThreads.some((seq) => !previous.has(seq))) return true;
    if (currentPriority !== null && data.priority !== currentPriority) return true;
    return false;
  }
  return true;
}

export function readProjectState(coordinatorConversationId: string): ProjectState {
  return cachedFold('projectState', coordinatorConversationId, PROJECT_FOLD_EVENT_TYPES, foldProjectState);
}

/** Append one note to the coordinator's log. Returns the event seq (the id an `open` note is closed by), or null. */
export function appendProjectNote(coordinatorConversationId: string, data: ProjectNotedData): number | null {
  const manager = getHarnessSessionManager();
  if (!manager) {
    logger.warn('No harness session manager; project note dropped', { coordinator: coordinatorConversationId, kind: data.kind });
    return null;
  }
  // Read before appending: the project's name is regenerated when its outcome
  // actually changes, so the comparison needs the outcome this note replaces.
  const previousOutcome = data.kind === 'outcome'
    ? readProjectState(coordinatorConversationId).outcome
    : null;
  const appended = appendCustomHarnessEvent(manager, coordinatorConversationId, PROJECT_NOTED_EVENT, data);
  if (!appended) {
    logger.warn('Project note not appended', { coordinator: coordinatorConversationId, kind: data.kind });
    return null;
  }
  // Only an outcome note reaches this. Progress notes — update, close, now,
  // priority — deliberately do not rename a project; that they could is the
  // whole defect this replaces.
  if (data.kind === 'outcome') {
    onProjectOutcomeChanged(coordinatorConversationId, previousOutcome, data.text, data.name);
  }
  return appended.seq;
}

/** `unaddressedAfterTurn` over the log, reading only the last turn's events and the cached project state. */
function unaddressedSinceLastInput(coordinatorConversationId: string) {
  // Seqs start at 1, so 0 is a log with no input yet.
  const lastInput = getEventsVersion(coordinatorConversationId, ['input:sent']).maxSeq;
  const turn = getEvents(coordinatorConversationId, { fromSeq: lastInput + 1, types: TURN_STALENESS_EVENT_TYPES });
  const attention = readProjectState(coordinatorConversationId).attention;
  return turnStaleness(turn, lastInput > 0 ? lastInput : Infinity, attention);
}

/**
 * The line to put in front of a coordinator's next input when its last turn
 * left the record behind; empty otherwise. Records the nudge.
 *
 * Two cases. The turn changed the roster and wrote no note at all — the
 * original check. And the turn ended with a worker's report or question,
 * one that was already waiting when the turn began, still owed a
 * disposition: the case a `--now` note used to satisfy, which is how a
 * finding could be delivered, acknowledged and dropped. The second names
 * the events, so answering it is a command rather than a hunt.
 */
export function buildProjectStateNudge(coordinatorConversationId: string, cli: string): string {
  const conversation = ConversationService.getInstance().getConversation(coordinatorConversationId);
  if (!conversation?.coordinator) return '';
  const { stale, pending, unnoted } = unaddressedSinceLastInput(coordinatorConversationId);
  if (!stale) return '';
  const manager = getHarnessSessionManager();
  if (manager) appendCustomHarnessEvent(manager, coordinatorConversationId, PROJECT_NUDGED_EVENT, {});
  logger.info('Project state nudge', {
    coordinator: coordinatorConversationId,
    unnoted,
    pending: pending.map((item) => item.seq),
  });

  const lines: string[] = [];
  if (pending.length > 0) {
    // A coordinator that predates this record has every report it ever
    // received waiting at once — dozens, on a long-running one — and a nudge
    // naming all of them is a wall nobody works through. Name the newest few
    // and count the rest; `session state` has the whole list.
    const newest = pending.slice(-NUDGE_ITEMS);
    const older = pending.length - newest.length;
    const listed = newest.map((item) => `[${item.seq}] the ${item.kind} from ${item.worker}`).join(', ');
    lines.push(
      `${SERVER_NOTE_PREFIX} Still waiting on you to say what it changed: ${listed}`
        + (older > 0 ? `, and ${older} older (\`${cli} session state ${coordinatorConversationId}\` lists them).` : '.'),
      `Say it on the thread it belongs to (\`${cli} session note ${coordinatorConversationId} --thread <id> --next "…" --addresses <seq>\`),`,
      `close that thread with the evidence, or answer the question (\`${cli} session send <worker> --from ${coordinatorConversationId} --answers <seq> --summary "…" --message "…"\`).`,
      'Deciding it needs nothing is a disposition too — record it and move on.]',
    );
  } else {
    lines.push(
      `${SERVER_NOTE_PREFIX} Your last turn dispatched or answered a worker and left the project state untouched.`,
      `Note what changed first (\`${cli} session note ${coordinatorConversationId} --decide/--open/--thread/--close/--now …\`), then act on the message below.]`,
    );
  }
  lines.push(SERVER_NOTE_END, '');
  return lines.join('\n');
}

/**
 * The line put in front of a coordinator's input listing what nothing has
 * touched for a day — open threads and a priority that is stale or bound to
 * no thread — or '' when there is none or the same set was already surfaced
 * within the cooldown window (unless the coordinator compacted or a newly
 * stale item appeared).
 */
export function buildStaleProjectLine(coordinatorConversationId: string, cli: string, now = Date.now()): string {
  const conversation = ConversationService.getInstance().getConversation(coordinatorConversationId);
  if (!conversation?.coordinator) return '';
  const stale = staleProjectItems(readProjectState(coordinatorConversationId), now);
  if (stale.threads.length === 0 && !stale.priority) return '';
  if (!staleReminderDue(coordinatorConversationId, stale, now)) return '';
  const conv = coordinatorConversationId;
  const lines: string[] = [];
  if (stale.threads.length > 0) {
    lines.push(
      `${SERVER_NOTE_PREFIX} Nothing has touched these open threads for over a day. For each, decide one of: close it with the evidence`,
      `if its outcome is met (\`${cli} session note ${conv} --close <id> --with "…"\`), park it if nobody is working it`,
      `(\`--park <id> --with "<why, and what would bring it back>"\`), or update it if it is genuinely still moving.`,
    );
    for (const { thread, idleMs } of stale.threads) {
      const waiting = thread.waitingOn ? `; waiting on ${thread.waitingOn.text}` : '';
      lines.push(`- [${thread.seq}] ${thread.text} (untouched ${formatAgo(idleMs)}${waiting})`);
    }
  }
  if (stale.priority) {
    const lead = lines.length === 0 ? `${SERVER_NOTE_PREFIX} ` : '';
    lines.push(lead + (stale.priority.reason === 'unbound'
      ? `The priority "${stale.priority.text}" names no thread, so nothing clears it when its work ends: bind it (\`--priority "…" --thread <id>\`) or replace it.`
      : `The priority "${stale.priority.text}" is on one of those threads; if the project has moved on, set the priority to what it is on now.`));
  }
  lines[lines.length - 1] += ']';
  lines.push(SERVER_NOTE_END, '');
  const threadSeqs = stale.threads.map((entry) => entry.thread.seq);
  const priorityReason = stale.priority?.reason ?? null;
  const manager = getHarnessSessionManager();
  if (manager) {
    appendCustomHarnessEvent(manager, conv, PROJECT_STALE_SHOWN_EVENT, {
      threads: threadSeqs,
      priority: priorityReason,
    } satisfies ProjectStaleShownData);
  }
  logger.info('Stale project items shown', {
    coordinator: conv,
    threads: threadSeqs,
    priority: priorityReason,
  });
  return lines.join('\n');
}

/**
 * For a worker report landing on an open thread: the thread's outcome and the
 * question to settle now, whether the report means that outcome is met.
 * Threads that do not close at the report were found never to close at all,
 * so the moment the report arrives is when this is asked. '' when the report
 * is on no open thread.
 */
export function reportThreadPrompt(coordinatorConversationId: string, reportSeq: number | null | undefined, cli: string): string {
  if (typeof reportSeq !== 'number') return '';
  const state = readProjectState(coordinatorConversationId);
  const thread = state.open.find((candidate) => (candidate.events ?? []).some((event) => event.seq === reportSeq));
  if (!thread) return '';
  return (
    `[This report is on thread [${thread.seq}]: "${thread.text}". If it means that outcome is met, close the thread now ` +
    `(\`${cli} session note ${coordinatorConversationId} --close ${thread.seq} --addresses ${reportSeq} --with "<the evidence>"\`) ` +
    'and put anything still unverified in that evidence. Leftover work gets a thread of its own only if it has been agreed; ' +
    `a follow-up that needs ${userName()}'s go is a question to them, not a reason to keep this one open.]`
  );
}
