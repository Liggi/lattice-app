/**
 * Worker events — what a coordinator's transcript records about the workers
 * it dispatched. The server writes these into the coordinator's own event
 * log (see `appendCustomHarnessEvent`); nothing here is model output.
 *
 * A worker is one persistent object (a card in the coordinator's right
 * panel). The thread only logs its events: started, reported, and the
 * coordinator's messages to it. A question the worker asks is not a thread
 * item at all — the card shows it while it is open, and once the coordinator
 * answers, one quiet line carries the substance of the answer. A question
 * the coordinator decides is the user's never appears raw: the coordinator asks
 * in its own words (2026-09-19 flow agreement).
 *
 * Shared by the server (writer, `/workers` endpoint) and the web client
 * (thread rendering, Workers panel), so this module has no dependencies.
 */

import type { DecisionListing } from './decisions.js';
import type { ProjectState } from './project-state.js';
import type { UnreadInboxSummary } from './inbox.js';
import type { PendingWork } from '../harness/derive-pending-work.js';
import type { Character, PersonBrief } from './character.js';
import type { Place } from '../utils/project-places.js';
import type { Station } from '../utils/worker-stations.js';

export const WORKER_EVENT_TYPES = [
  'worker:started',
  'worker:reassigned',
  'worker:asked',
  'worker:answered',
  'worker:reported',
  'worker:moved',
] as const;
export type WorkerEventType = (typeof WORKER_EVENT_TYPES)[number];

export function isWorkerEventType(type: string): type is WorkerEventType {
  return (WORKER_EVENT_TYPES as readonly string[]).includes(type);
}

export interface WorkerStartedData {
  worker: string;
  provider: string;
  model: string | null;
  /** One line saying what the worker is to find out or do. */
  task: string;
  /**
   * The open thread this worker was dispatched onto (`session new --thread`),
   * which is the seq of its `open` note. What the worker then reports or asks
   * is attributed to that thread, so closing it accounts for those events.
   */
  thread?: number;
  /**
   * Set when the worker was not dispatched here but moved in from another
   * project (`session move-worker`). It carries where the worker stood there,
   * so its card opens on that rather than on a fresh Working.
   */
  movedFrom?: { coordinator: string; project: string | null; phase: WorkerPhase };
}

/**
 * The worker left this project for another one (`session move-worker`).
 * Written in the log of the project it left. The worker's card goes, the way
 * an archived one does, and so does anything it reported here that nobody had
 * accounted for: that was copied to the new project, which answers for it now.
 */
export interface WorkerMovedData {
  worker: string;
  /** The coordinator it now reports to. */
  to: string;
  /** That project's name when it moved, for the thread line; null when it had none. */
  project: string | null;
  task: string;
}

/**
 * The coordinator gave a worker it is reusing a different assignment.
 *
 * A worker is named by the task it was dispatched on, and a coordinator that
 * sends an idle worker to do something else leaves that name describing work
 * that finished, which left reused workers under their old assignment name
 * and confused the project view. This is the coordinator
 * saying what the worker is on now, declared on the send (`--task`) rather
 * than guessed from the message, so an ordinary follow-up on the same task
 * says nothing and keeps the name it has.
 *
 * It renames; it does not redispatch. The `worker:started` that opened the
 * worker stays in the log exactly as written, and so does every report and
 * answer under the old name — the history is what those events are for. The
 * lifecycle is untouched too: `phase`, the open question and `startedAt` all
 * belong to events that actually moved them, and a rename that quietly
 * discharged a question the worker is still waiting on would be the same
 * loophole `--answers` exists to close.
 */
export interface WorkerReassignedData {
  worker: string;
  /** One line for what the worker is to find out or do now. */
  task: string;
  /** What it was called until this event, so the history row can read as a change. */
  previousTask: string;
  /**
   * The open thread the new work is (`send --thread`). Absent means the new
   * work is on no thread: the worker has left the one it was dispatched onto,
   * so it no longer carries it, is not stopped when it is dismissed, and does
   * not stand in for it on the panel.
   */
  thread?: number;
}

/** The worker's turn ended on a question for the coordinator. */
export interface WorkerAskedData {
  worker: string;
  /** The question: the worker's final message of the turn, marker included. */
  text: string;
  /** Set on a copy carried over by a move; see `WorkerReportedData.movedFrom`. */
  movedFrom?: MovedEventOrigin;
  /** The thread it counts against here, when a move carried it with its thread. */
  thread?: number;
}

/**
 * Where a report or question copied in by a move was first written. The
 * original stays in the other project's log; this is the same text, owed a
 * disposition here instead.
 */
export interface MovedEventOrigin {
  coordinator: string;
  project: string | null;
  seq: number;
}

/** The coordinator sent the worker a message (`lattice session send --from <coordinator>`). */
export interface WorkerAnsweredData {
  worker: string;
  text: string;
  /** One line the coordinator gave for the thread; null when it gave none. */
  summary: string | null;
  /** The worker's open question at the time, so the exchange can be read as a pair; null when there was none. */
  question: string | null;
  /** The coordinator declared (`--passed-on`) that this is the user's decision relayed, not its own. */
  passedOn: boolean;
  /**
   * The seq of the worker's question this message answers (`--answers`),
   * which is what discharges it. Absent on an ordinary message: a
   * coordinator also sends resource updates, corrections and pauses, and
   * treating any of those as the answer would let a pending question be
   * closed by saying anything at all.
   */
  answers?: number;
}

/**
 * The worker's turn ended with a report (anything that is not a question).
 * `text` is the worker's final message of the turn — the reply it ended on,
 * not the progress lines it wrote between tool calls. Events written before
 * 2026-09-20 hold the whole turn instead, progress lines first.
 */
export interface WorkerReportedData {
  worker: string;
  model: string | null;
  text: string;
  /** Set on a copy carried over by a move, still owed a disposition when it moved. */
  movedFrom?: MovedEventOrigin;
  /** The thread it counts against here, when a move carried it with its thread. */
  thread?: number;
  /**
   * A turn its own finished task woke, which only repeated that it is still
   * waiting (`isBareWaitRepeat`). Recorded so the card shows the current wait,
   * but not sent to the coordinator, so it is not owed a disposition and the
   * thread does not show it. On 2026-09-29 one worker's four subagents sent
   * its coordinator five reports saying only how many were left.
   */
  quietRepeat?: boolean;
}

/**
 * A short, readable account of a report, written for the user and shown at the
 * top of the report card with the report itself underneath it.
 *
 * Its own event type rather than a field on `WorkerReportedData`, because the
 * report has to reach the coordinator the moment it arrives and this is a
 * model call that happens afterwards. The log is append-only, so the summary
 * lands later and the card picks it up by `reportSeq`. A card with no summary
 * event shows the report as stored, which is what every report written before
 * 2026-09-21 does and what a closed `generation.workerReportSummary` leaves.
 *
 * Deliberately outside `WORKER_EVENT_TYPES`: it is not a move the coordinator
 * made, it does not belong in the history list or the phase fold, and it must
 * not become its own thread item.
 *
 * It is never delivered to the coordinator. The coordinator reads the report
 * as the worker wrote it (`session-inbox.ts`), and a condensed retelling in
 * its context would be a second, softer version of the same claim with no way
 * to tell them apart.
 */
export const WORKER_REPORT_SUMMARY_EVENT = 'worker:report-summary';

export interface WorkerReportSummaryData {
  worker: string;
  /** The seq of the `worker:reported` event this summarises. */
  reportSeq: number;
  /** The result in a few words, no full stop: "Header and sidebar simplified". */
  title: string;
  /**
   * The facts the card shows under the title, one per line: what changed,
   * what is running and what is not, what was checked, what remains. Lines
   * rather than a paragraph because the card is read at a glance and parallel
   * facts do not survive being run together.
   */
  text: string;
  model: string;
}

/** Longest title that still reads as a result line rather than a sentence. */
const MAX_SUMMARY_TITLE_CHARS = 80;
/**
 * More facts than this and the card has become a second report.
 *
 * The prompt asks for four at most; this tolerates one over. The bound exists
 * to keep the card short, and rejecting a fifth line does not shorten
 * anything — it drops the summary and puts the whole clipped report back on
 * the card, which is what the feature exists to avoid. The heaviest report of
 * the four checked on 2026-09-21 is the one that overshot, and it is also the
 * one least worth reading raw.
 */
const MAX_SUMMARY_POINTS = 5;
/** Longest single fact that is still taken in at a glance. */
const MAX_SUMMARY_POINT_CHARS = 180;

/**
 * The facts in a summary body: one per line, with whatever bullet marker the
 * writer used stripped. The card decides how a fact is marked, not the model,
 * so a body written with dashes and one written without render the same.
 */
export function reportSummaryPoints(text: string): string[] {
  return text
    .split('\n')
    // Backticks come off: the card renders these as plain text, so a path the
    // writer marked up as code would otherwise show its backticks.
    .map((line) => line.trim().replace(/^[-*\u2022]\s*/, '').replace(/`/g, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

/**
 * The title and facts a writer produced, before any length bound is applied,
 * or null when there is no title or no fact to bound.
 */
export function reportSummaryDraft(raw: string): { title: string; points: string[] } | null {
  const lines = raw.split('\n');
  const titleIdx = lines.findIndex((line) => line.trim().length > 0);
  if (titleIdx < 0) return null;
  const title = lines[titleIdx].trim().replace(/^#+\s*/, '').replace(/[*_`]/g, '').replace(/[.:]+$/, '').trim();
  const points = reportSummaryPoints(lines.slice(titleIdx + 1).join('\n'));
  if (!title || points.length === 0) return null;
  return { title, points };
}

/**
 * What in a draft is over the card's bounds, each named in words the writer
 * can act on — "Line 2 is 214 characters; the most is 180" — so a draft that
 * is only too long can be sent back to be shortened rather than lost. Empty
 * when it fits.
 */
export function reportSummaryOverLimits(draft: { title: string; points: string[] }): string[] {
  const problems: string[] = [];
  if (draft.title.length > MAX_SUMMARY_TITLE_CHARS) {
    problems.push(`The first line is ${draft.title.length} characters; the most is ${MAX_SUMMARY_TITLE_CHARS}.`);
  }
  if (draft.points.length > MAX_SUMMARY_POINTS) {
    problems.push(`There are ${draft.points.length} lines under the first; the most is ${MAX_SUMMARY_POINTS}.`);
  }
  draft.points.forEach((point, i) => {
    if (point.length > MAX_SUMMARY_POINT_CHARS) {
      problems.push(`Line ${i + 1} under the first is ${point.length} characters; the most is ${MAX_SUMMARY_POINT_CHARS}.`);
    }
  });
  return problems;
}

/**
 * The title and body a writer produced, or null when what came back does not
 * fit the card. Null is not an error worth showing: the card falls back to
 * the report itself, which was always readable.
 *
 * The body is stored one fact per line, which is what the card renders. A
 * writer that answered in a paragraph produces one long line; the per-line
 * bound is what stops that reaching the card as a block of prose.
 */
export function usableReportSummary(raw: string): { title: string; text: string } | null {
  const draft = reportSummaryDraft(raw);
  if (!draft || reportSummaryOverLimits(draft).length > 0) return null;
  return { title: draft.title, text: draft.points.join('\n') };
}

/**
 * Marker line a worker puts first when its final message is a question the
 * coordinator must answer before it can continue. Matched case-insensitively
 * after stripping markdown emphasis and heading marks.
 */
export const WORKER_QUESTION_MARKER = 'Question for front';

export function isWorkerQuestion(text: string): boolean {
  const firstLine = text.split('\n').map((line) => line.trim()).find((line) => line.length > 0) ?? '';
  const bare = firstLine.replace(/^[#*_\s]+/, '').replace(/[*_]+/g, '');
  return bare.toLowerCase().startsWith(WORKER_QUESTION_MARKER.toLowerCase());
}

/** The question without its marker line, for display. Text that has no marker is returned as is. */
export function stripWorkerQuestionMarker(text: string): string {
  if (!isWorkerQuestion(text)) return text;
  const lines = text.split('\n');
  const index = lines.findIndex((line) => line.trim().length > 0);
  const rest = lines[index].replace(/^[#*_\s]*question for front\s*[:—-]?\s*[*_]*/i, '').trim();
  const remaining = [...(rest ? [rest] : []), ...lines.slice(index + 1)].join('\n').trim();
  return remaining || text;
}

/**
 * Marker line a worker puts first when its report ends a turn it has stopped
 * to wait on something other than the coordinator: "Waiting on: the next
 * quiet restart". Without it a waiting worker's card read Reported for hours,
 * which looks finished.
 */
export const WORKER_WAIT_MARKER = 'Waiting on';

/**
 * What a report says the worker is waiting on, or null when it is not a wait.
 * The phrase is the rest of the marker line, or the next line when the marker
 * stands alone. Same leniency about markdown as `isWorkerQuestion`.
 */
export function workerWaitPhrase(text: string): string | null {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  // Emphasis markers come off, but never out of a session id, which can hold
  // underscores anywhere (conv-RFO_uvBVLWKT read conv-RFOuvBVLWKT, 11 Oct).
  const bare = (line: string) => line.replace(/^[#*_\s]+/, '')
    .replace(/(conv-[A-Za-z0-9_-]+)|\*+|(?<![A-Za-z0-9-])_+|_+(?![A-Za-z0-9-])/g, (marker, id?: string) => id ?? '').trim();
  const match = /^waiting on\s*:\s*(.*)$/i.exec(bare(lines[0] ?? ''));
  if (!match) return null;
  const phrase = (match[1] || bare(lines[1] ?? '')).replace(/\.$/, '').trim();
  // "Waiting on: nothing." is a worker saying it is not waiting; the card
  // read "Waiting on nothing" for it.
  if (/^(nothing|none|n\/a)\s*($|[—–:;,.(]|\s-)/i.test(phrase)) return null;
  return phrase || null;
}

interface TurnEventBlock { type?: string; text?: unknown; id?: string; tool_use_id?: string }

/** The events that say where a turn stands; any other type is passed over. */
export const TURN_WAIT_EVENT_TYPES = [
  'content', 'result', 'input:sent', 'input:incorporated', 'turn:end', 'stop:requested',
  'run:start', 'run:ready', 'run:end', 'run:error',
] as const;

/**
 * What a session's open turn is waiting on, or null when it is not waiting.
 * Antigravity keeps one turn open while a background command or timer it
 * started runs, so its wait is never a report and the session reads as running.
 *
 * Two things have to hold. The last thing the turn did is say `Waiting on: …`,
 * so any output, tool result or message since then is the session at work
 * again. And something the turn started has not finished: in a week of
 * Antigravity workers, 25 of 176 such lines were written just as the command
 * ended, and the worker carried on at once (24 Dec 2026). Silence alone is
 * never a wait.
 */
export function openTurnWait(newestFirst: Iterable<{ type: string; data: unknown }>): string | null {
  let wait: string | null = null;
  const finished = new Set<string>();
  for (const event of newestFirst) {
    if (!(TURN_WAIT_EVENT_TYPES as readonly string[]).includes(event.type)) continue;
    const data = event.data as { parentToolUseId?: string | null; blocks?: TurnEventBlock[]; compact?: boolean } | null | undefined;
    if (data?.parentToolUseId != null) continue;
    const blocks = Array.isArray(data?.blocks) ? data.blocks : [];
    if (wait === null) {
      wait = event.type === 'content' ? declaredWaitIn(blocks) : null;
      if (wait === null) return null;
    }
    if (event.type.startsWith('run:') || (event.type === 'turn:end' && !data?.compact)) return null;
    for (const block of blocks) {
      if (block.type === 'tool_result' && block.tool_use_id) finished.add(block.tool_use_id);
      else if (block.type === 'tool_use' && block.id && !finished.has(block.id)) return wait;
    }
  }
  return null;
}

/** The wait a message ends on; null when it ends on a tool call or on any other text. */
export function declaredWaitIn(blocks: readonly TurnEventBlock[]): string | null {
  const last = blocks.at(-1);
  return last?.type === 'text' && typeof last.text === 'string' ? workerWaitPhrase(last.text) : null;
}

/** Whether the text is a `Waiting on:` line and nothing more: no findings, no body under it. */
export function isBareWait(text: string): boolean {
  if (!workerWaitPhrase(text)) return false;
  const lines = text.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length === 1) return true;
  // The marker alone on its line, the phrase on the next.
  return lines.length === 2 && /^[#*_\s]*waiting on\s*:[*_\s]*$/i.test(lines[0]);
}

/**
 * Whether a reply from a turn the worker's own task started tells the
 * coordinator nothing its last report did not: a bare wait after a wait, or
 * the last report word for word. A finished subagent wakes its parent twice,
 * for the handback and for the task notice, and both turns end on the same
 * reply (2026-09-29: a final report reached front twice, two seconds apart).
 * `last` is the worker's standing in the coordinator's log and the text of
 * its latest report; only a worker still at 'reported' counts, since a
 * message or new assignment since then makes any reply news again.
 */
export function isQuietRepeat(
  reply: string,
  last: { phase: WorkerPhase; waitingOn?: string | null; text: string | null } | null,
): boolean {
  if (last?.phase !== 'reported') return false;
  return (isBareWait(reply) && Boolean(last.waitingOn)) || reply === last.text;
}

/**
 * Prefixes of the messages the server delivers into a coordinator on a
 * worker's behalf. The coordinator's thread hides these inputs — the worker
 * event carries the same content in its own shape — while agents reading
 * the transcript still see them.
 */
export const WORKER_REPORT_INPUT_PREFIX = '[Report from worker ';
export const WORKER_QUESTION_INPUT_PREFIX = '[Question from worker ';

export function isWorkerInput(text: string): boolean {
  return text.startsWith(WORKER_REPORT_INPUT_PREFIX) || text.startsWith(WORKER_QUESTION_INPUT_PREFIX);
}

/**
 * After a coordinator's context is compacted, the server prepends its
 * standing preamble and worker roster to the next input (see
 * `context-compaction.ts`). The block is bounded by these two lines so the
 * thread can show the message the way it was written, and so the delivery
 * queue can still recognise a worker report underneath it.
 */
export const CONTEXT_RESTORE_PREFIX = '[Context restored after compaction.';
export const CONTEXT_RESTORE_END = '[End of restored context]';

/**
 * A shorter server-written block for one-line notices (the project-state
 * nudge, see `project-state.ts`), bounded the same way. Either block can
 * precede an input, in any order; both are stripped for display.
 */
export const SERVER_NOTE_PREFIX = '[From the server:';
export const SERVER_NOTE_END = '[End of server note]';

/** The input without any restored-context or server-note blocks in front of it. */
export function stripContextRestore(text: string): string {
  let rest = text;
  for (;;) {
    const marker = rest.startsWith(CONTEXT_RESTORE_PREFIX)
      ? CONTEXT_RESTORE_END
      : rest.startsWith(SERVER_NOTE_PREFIX) ? SERVER_NOTE_END : null;
    if (!marker) return rest;
    const end = rest.indexOf(marker);
    if (end < 0) return rest;
    rest = rest.slice(end + marker.length).replace(/^\n+/, '');
  }
}

/**
 * A coordinator's, worker's or New-screen session's first input carries the server-written
 * preamble from `pickup-prompts.ts` ahead of the caller's own text, ending in
 * a `---` line the preamble itself never contains. The thread shows only the
 * text the caller wrote; `conversations.initial_prompt` already does.
 */
export const PREAMBLE_OPENINGS = ['You are `front`:', 'Picked up from ', 'This session runs in Lattice, '] as const;
export const PREAMBLE_END = '\n---\n';

/** The input without a coordinator or worker preamble in front of it. */
export function stripPreamble(text: string): string {
  if (!PREAMBLE_OPENINGS.some((opening) => text.startsWith(opening))) return text;
  const end = text.indexOf(PREAMBLE_END);
  if (end < 0) return text;
  return text.slice(end + PREAMBLE_END.length).replace(/^\n+/, '');
}

// ---------------------------------------------------------------------------
// Worker state, folded from a coordinator's events

export type WorkerPhase = 'working' | 'asked' | 'reported';

export interface WorkerState {
  worker: string;
  provider: string;
  model: string | null;
  task: string;
  /** The open thread it was dispatched onto; null when it was dispatched without one. */
  thread: number | null;
  startedAt: number;
  phase: WorkerPhase;
  /** Open question text while phase is 'asked'. */
  question: string | null;
  /** Timestamp of the event that set the current phase. */
  since: number;
  /** What the latest report says the worker stopped to wait on; null when it did not. See `workerWaitPhrase`. */
  waitingOn?: string | null;
  /**
   * The worker has produced output since its latest report, so that report no
   * longer says where it stands. Read from the worker's own log by the server
   * (`readWorkerStates`); the fold cannot see it. Absent means not checked.
   */
  workedSinceReport?: boolean;
  /**
   * The coordinator has given it a different assignment since its dispatch
   * (`worker:reassigned`). From then on `thread` alone says which thread it
   * carries: an older thread that still lists it is one it has left.
   */
  movedOn?: boolean;
  /** The threads it was on before, oldest first, each with when it left it. Absent until it has moved on. */
  earlier?: { thread: number | null; until: number }[];
}

export interface WorkerEventLike {
  type: string;
  timestamp: number;
  data: unknown;
}

/** Fold worker events (oldest first) into one state per worker, in dispatch order. */
export function foldWorkerStates(events: readonly WorkerEventLike[]): WorkerState[] {
  const byWorker = new Map<string, WorkerState>();
  for (const event of events) {
    if (!isWorkerEventType(event.type)) continue;
    const data = event.data as { worker?: string };
    if (!data?.worker) continue;
    switch (event.type) {
      case 'worker:started': {
        const started = event.data as WorkerStartedData;
        byWorker.set(started.worker, {
          worker: started.worker,
          provider: started.provider,
          model: started.model ?? null,
          task: started.task,
          thread: typeof started.thread === 'number' ? started.thread : null,
          startedAt: event.timestamp,
          // A worker moved in is wherever it stood in the project it left. An
          // open question comes over as its own copied event right after this.
          phase: started.movedFrom?.phase === 'reported' ? 'reported' : 'working',
          question: null,
          since: event.timestamp,
        });
        break;
      }
      case 'worker:moved':
        // Not this project's any more. Its events here stay in the history.
        byWorker.delete(data.worker);
        break;
      case 'worker:reassigned': {
        const state = byWorker.get(data.worker);
        if (!state) break;
        // The name and the thread the new work is on. The lifecycle was put
        // there by events that meant it, and stays.
        const reassigned = event.data as WorkerReassignedData;
        state.task = reassigned.task;
        (state.earlier ??= []).push({ thread: state.thread, until: event.timestamp });
        state.thread = typeof reassigned.thread === 'number' ? reassigned.thread : null;
        state.movedOn = true;
        break;
      }
      case 'worker:asked': {
        const state = byWorker.get(data.worker);
        if (!state) break;
        state.phase = 'asked';
        state.waitingOn = null;
        state.question = (event.data as WorkerAskedData).text;
        state.since = event.timestamp;
        break;
      }
      case 'worker:answered': {
        const state = byWorker.get(data.worker);
        if (!state) break;
        state.phase = 'working';
        state.question = null;
        state.waitingOn = null;
        state.since = event.timestamp;
        break;
      }
      case 'worker:reported': {
        const state = byWorker.get(data.worker);
        if (!state) break;
        state.phase = 'reported';
        state.question = null;
        state.since = event.timestamp;
        state.waitingOn = workerWaitPhrase((event.data as WorkerReportedData).text ?? '');
        if ((event.data as WorkerReportedData).model) state.model = (event.data as WorkerReportedData).model;
        break;
      }
    }
  }
  return [...byWorker.values()];
}

/**
 * How many of the most recently active workers a compact list keeps even when
 * they are finished. A coordinator often gives a finished worker its next
 * piece of work: replaying 3,157 restores after a compaction, 90% of the
 * finished workers it was next in touch with were among the latest 8, and 91%
 * among the latest 10 (2026-12-24).
 */
const RECENT_WORKERS_LISTED = 8;

/**
 * The workers a compact list shows, in the order given: every one that is not
 * settled, and the most recently active. Used by the restored context and
 * `session workers`, so the two name the same workers.
 */
export function compactWorkerList<T extends Pick<WorkerState, 'since'>>(workers: readonly T[], settled: (worker: T) => boolean): T[] {
  const recent = new Set([...workers].sort((a, b) => b.since - a.since).slice(0, RECENT_WORKERS_LISTED));
  return workers.filter((worker) => recent.has(worker) || !settled(worker));
}

/** What a compact list says about the workers it leaves out; '' when it leaves out none. `all` is the command that lists them. */
export function settledWorkersNote(count: number, all: string): string {
  if (count === 0) return '';
  return `${count} older finished worker${count === 1 ? ' is' : 's are'} archived and not listed: nothing running or queued, no open thread, and no question or report still to be dealt with. \`${all}\` lists every worker.`;
}

/**
 * What `GET /api/conv/:id/workers` returns per worker: the folded state plus
 * what lives outside the coordinator's log. `archived` is the coordinator's
 * call that the worker is done (it archives the session); `reportReached`
 * says whether the worker's latest report or question has been sent into the
 * coordinator's session yet (see `worker-delivery-queue.ts`).
 */
/**
 * What a worker's process is doing now. Derived in
 * `services/sessions/worker-runtime.ts`; kept here because the card renders
 * it. `unknown` means the harness could not be asked — it is not a stopped
 * worker, and must never be shown as one.
 */
export type WorkerRuntime =
  | 'working'
  | 'starting'
  | 'stopping'
  | 'idle'
  | 'exited'
  | 'unknown';

export interface WorkerCardState extends WorkerState {
  contextTokens: number | null;
  /**
   * The context size at which the server compacts this worker, so the card's
   * icon can draw how full it is. Optional: older servers omit it.
   */
  contextLimitTokens?: number;
  archived: boolean;
  /**
   * When it was last brought back from the archive, however that was done; null
   * if it never has been. A message or a new assignment for a worker who is
   * already here leaves it alone. Absent from an older server.
   */
  returnedAt?: number | null;
  /**
   * Archived with nothing left for the coordinator to act on
   * (`isSettled`), which is what a compact list leaves out. Absent when
   * the parent keeps no project record, or the server predates the field; then
   * nothing is left out.
   */
  settled?: boolean;
  reportReached: boolean;
  /**
   * What the worker's process is doing now, from the harness — see
   * `services/sessions/worker-runtime.ts` for how it is derived and why
   * liveness alone is not enough to answer it.
   *
   * Separate from `phase` on purpose. `phase` is the assignment lifecycle
   * folded from the coordinator's log, and nothing in that fold represents a
   * process ending: a worker stopped or exited without reporting leaves no
   * event, so its phase stays wherever it was. A worker can be `working` and
   * `exited`, which is unfinished work, not finished work.
   *
   * Optional because a client can be newer than the server it is talking to,
   * and absent must not be read as stopped.
   */
  runtime?: WorkerRuntime;
  /**
   * Whether anything is waiting in the worker's inbox that it has not taken
   * into a turn yet. An idle worker with a message queued is about to run
   * again, which is not the same as one that has stopped.
   */
  queued?: boolean;
  /**
   * What the worker's open turn is waiting on (see `openTurnWait`). Served only
   * while `runtime` is `working`; null otherwise. Not a report: the turn is
   * still open and the coordinator has been sent nothing.
   */
  turnWait?: string | null;
  /**
   * Work the worker armed that is still running after its turn ended: its own
   * subagents, a workflow, a background command or Monitor, a scheduled
   * wake-up. Served only while `runtime` is `idle`; null otherwise.
   */
  pendingWork?: PendingWork | null;
  /**
   * One short phrase for what the worker is doing now ("Testing the
   * composer"), written from its own work evidence — see
   * `services/sessions/worker-activity.ts`. Null whenever there is none to
   * show, which is ordinary: the card falls back to its lifecycle line and
   * never says the activity is missing.
   */
  activity: string | null;
  /**
   * The declared wait shortened to finish "Waiting for …" ("a turn on the
   * PC"), written by `services/sessions/worker-wait-phrase.ts`. Null until it
   * is written; the card shows the worker's own words meanwhile.
   */
  waitPhrase?: string | null;
  /**
   * Who this is in the harbour and on the Moon, and which place its work has
   * put it at: see `services/sessions/worker-stations.ts`. Null for an
   * archived worker, and for one there is no room for.
   */
  station?: Station | null;
  /**
   * What the coordinator's profile calls this worker when it is not the
   * profile's usual kind: "Chief of staff", or a worker role such as "Fable".
   * Absent for the usual workers and on the built-in profile.
   */
  role?: { label: string; chiefOfStaff: boolean };
}

/** A role on a coordinator's profile and the workers that have filled it, archived ones included. */
export interface ProfileRole {
  label: string;
  chiefOfStaff: boolean;
  /** Worker ids in dispatch order; empty when the role has not been used. */
  workers: string[];
  /** The chief of staff only: how many times the coordinator has written to it. */
  consults?: number;
}

/** The coordinator's profile and how each of its roles has been used. Absent on the built-in profile. */
export interface ProfileRoster {
  name: string;
  roles: ProfileRole[];
}

/**
 * Whether a worker that has reported is working again. It reported, and then
 * something started it up once more — the user typing into its own session, or
 * an input arriving that was not a coordinator `session send`. None of that
 * writes to the coordinator's log, so the fold leaves the phase on
 * `reported` while a turn is in progress (phase `reported`, runtime `working`,
 * card reading Reported).
 *
 * Only positive evidence of activity counts. `unknown` is an unavailable
 * harness and an absent field is a server older than it, and reading either
 * as a running worker would flip every reported card to Working the moment
 * the runtime could not be asked.
 */
export function workerResumedAfterReport(worker: Pick<WorkerCardState, 'phase' | 'runtime' | 'queued' | 'pendingWork'>): boolean {
  if (worker.phase !== 'reported') return false;
  return worker.runtime === 'working' || worker.runtime === 'starting' || worker.runtime === 'stopping'
    || worker.queued === true || workerPendingState(worker) === 'working';
}

/**
 * What work a worker armed before its turn ended says about it while no turn
 * runs. Its own subagents or workflow running are the worker working; a
 * background command, Monitor or scheduled wake-up is the worker waiting on
 * it. On 2026-09-29 a worker whose four subagents were still reading code
 * showed as Reported, which reads as finished.
 */
export function workerPendingState(worker: Pick<WorkerCardState, 'runtime' | 'pendingWork'>): 'working' | 'waiting' | null {
  if (worker.runtime !== 'idle') return null;
  switch (worker.pendingWork) {
    case 'subagent':
    case 'workflow':
      return 'working';
    case 'background_task':
    case 'scheduled_wakeup':
      return 'waiting';
    default:
      return null;
  }
}

/**
 * Whether work is happening now. The cube and the activity phrase both claim
 * it, so this follows the runtime rather than the assignment phase.
 */
export function workerIsWorking(worker: Pick<WorkerCardState, 'phase' | 'runtime' | 'queued' | 'pendingWork' | 'turnWait'>): boolean {
  if (worker.turnWait) return false;
  return workerPendingState(worker) === 'working' || ((worker.phase === 'working' || workerResumedAfterReport(worker))
    && worker.runtime !== 'idle' && worker.runtime !== 'exited' && worker.runtime !== 'stopping');
}

const PENDING_WAIT_WORDS: Record<'background_task' | 'scheduled_wakeup', string> = {
  background_task: 'a background command',
  scheduled_wakeup: 'a scheduled wake-up',
};

/**
 * What a worker is waiting on, while it still is: what its open turn says, or
 * what its last report said. For a report, resuming clears it
 * without a new report — a turn in progress, or any output since the report,
 * which stays true after that turn ends — and the next report replaces it. Shared by the panel and the CLI
 * roster for the same reason as `workerRuntimeWord`.
 */
export function workerWaitingOn(worker: Pick<WorkerCardState, 'phase' | 'runtime' | 'queued' | 'waitingOn' | 'workedSinceReport' | 'pendingWork' | 'turnWait'>): string | null {
  if (worker.phase === 'asked') return null;
  if (worker.turnWait) return worker.turnWait;
  if (workerResumedAfterReport(worker)) return null;
  if (worker.phase === 'reported' && !worker.workedSinceReport && worker.waitingOn) return worker.waitingOn;
  // Armed work stands in for a wait the worker did not declare, or one its
  // later output cleared: the command is still running, so it is waiting.
  const pending = worker.pendingWork;
  if (worker.runtime === 'idle' && (pending === 'background_task' || pending === 'scheduled_wakeup')) return PENDING_WAIT_WORDS[pending];
  return null;
}

/**
 * What to call a worker whose assignment is unfinished, from what its process
 * is actually doing.
 *
 * Shared because it was not, and that is how the bug half-survived its own
 * fix. The panel and the CLI roster render the same worker from the same
 * endpoint through two separate pieces of code; correcting only the panel left
 * `lattice session workers` printing the literal word "working" for a process
 * that had exited, which is the same false claim in the other window.
 *
 * Callers own their own casing and their own handling of archived, asked and
 * reported — this answers only the unfinished case.
 */
export function workerRuntimeWord(worker: Pick<WorkerCardState, 'runtime' | 'queued' | 'pendingWork'>): string {
  if (workerPendingState(worker) === 'working') return 'Working';
  switch (worker.runtime) {
    case 'working':
    case 'starting':
      return 'Working';
    case 'stopping':
      return 'Stopping';
    case 'idle':
    case 'exited':
      // Both mean no turn is in progress. Unless something is waiting in its
      // inbox, in which case it is about to pick the work up again.
      return worker.queued ? 'Queued' : 'Stopped';
    default:
      // 'unknown', or absent from a server older than the field. Neither is
      // evidence of a stopped worker, so keep the lifecycle word rather than
      // inventing a runtime claim.
      return 'Working';
  }
}

/** `GET /project`: the written state, plus what is queued at the workers carrying its open threads. */
export type ProjectStateResponse = ProjectState & {
  unread?: Record<string, UnreadInboxSummary>;
  /** The coordinator's unresolved question cards. */
  questions?: DecisionListing[];
};

/** A session named in a wait line, as `GET /workers` resolves it. */
export interface SessionReference {
  found: boolean;
  /** What the sidebar would call it; null when nothing names it yet. */
  name: string | null;
  /** The project it belongs to, when that is not the panel's own. */
  project: string | null;
}

export interface WorkersResponse {
  workers: WorkerCardState[];
  history: WorkerHistoryRow[];
  /** The coordinator's written project state (see `project-state.ts`); null when the conversation is not a coordinator. */
  project: ProjectState | null;
  /**
   * Where this conversation is in the harbour and on the Moon. A worker is in
   * its project's place, so there `workersPlace` gives the others in it.
   * Absent from a server that predates it.
   */
  place?: Place | null;
  /** Who the conversation is with. Null for somebody who works for another session; absent from a server that predates it. */
  character?: Character | null;
  /**
   * Who is here, by conversation: this one, whoever leads its project and its
   * own workers. Somebody put away is left out. Absent from a server that
   * predates it.
   */
  people?: Record<string, PersonBrief>;
  /**
   * A coordinator's: when the user last replied about each thread (`t:<seq>`)
   * and card (`d:<id>`), read from its whole log (`repliedAt`), for the
   * panel's Your calls. The page's own events may not reach back that far.
   */
  repliedAt?: Record<string, number>;
  /**
   * What to call each session that has written to this conversation, keyed by
   * its id. A sender missing here is shown as the id it declared.
   */
  senders: Record<string, { name: string; role: 'worker' | 'coordinator' }>;
  /**
   * What to call each session a wait line names by full id, other than this
   * panel's workers and coordinator. `found: false` means no session has
   * that id. Absent from a server that predates it.
   */
  references?: Record<string, SessionReference>;
  /**
   * What each worker has been sent and has not taken into a turn yet, keyed
   * by its id. A worker with nothing waiting is absent. Absent altogether
   * from a server that predates it, which the CLI renders as saying nothing
   * rather than as nothing waiting.
   */
  unread?: Record<string, UnreadInboxSummary>;
  /**
   * The newest seq in the conversation's log when the server began reading
   * it: everything up to here is reflected. A client that has seen nothing
   * newer need not ask again.
   */
  asOfSeq?: number;
  /** A coordinator on a profile other than the built-in one: its roles and who filled them. */
  profile?: ProfileRoster;
}

// ---------------------------------------------------------------------------
// History, folded from the same events

export type WorkerHistoryTag = 'dispatch' | 'reassign' | 'question' | 'answer' | 'relay' | 'report' | 'move';

/**
 * One coordinator move for the panel's History list: what happened, in one
 * line, and when. Built from the worker events alone, so it is the same
 * every time it is read and no model is involved. Oldest first.
 */
export interface WorkerHistoryRow {
  tag: WorkerHistoryTag;
  worker: string;
  text: string;
  at: number;
}

/** The first non-blank line of a message: the line it leads with, unshortened. */
export function firstLine(text: string): string {
  return text.split('\n').map((line) => line.trim()).find((line) => line.length > 0) ?? '';
}

function providerName(provider: string): string {
  if (provider === 'claude') return 'Claude';
  if (provider === 'codex') return 'Codex';
  return provider;
}

export function foldWorkerHistory(events: readonly WorkerEventLike[]): WorkerHistoryRow[] {
  const rows: WorkerHistoryRow[] = [];
  for (const event of events) {
    if (!isWorkerEventType(event.type)) continue;
    const data = event.data as { worker?: string };
    if (!data?.worker) continue;
    const at = event.timestamp;
    switch (event.type) {
      case 'worker:started': {
        const { provider, task, movedFrom } = event.data as WorkerStartedData;
        rows.push(movedFrom
          ? { tag: 'move', worker: data.worker, text: `Took over a ${providerName(provider)} worker from ${movedFrom.project ?? movedFrom.coordinator}: ${task}`, at }
          : { tag: 'dispatch', worker: data.worker, text: `Started a ${providerName(provider)} worker: ${task}`, at });
        break;
      }
      case 'worker:moved': {
        const { to, project, task } = event.data as WorkerMovedData;
        rows.push({ tag: 'move', worker: data.worker, text: `Moved the worker to ${project ?? to}: ${task}`, at });
        break;
      }
      case 'worker:reassigned': {
        const { task } = event.data as WorkerReassignedData;
        rows.push({ tag: 'reassign', worker: data.worker, text: `Moved the worker on to: ${task}`, at });
        break;
      }
      case 'worker:asked': {
        const { text } = event.data as WorkerAskedData;
        rows.push({ tag: 'question', worker: data.worker, text: `Worker asked: ${firstLine(stripWorkerQuestionMarker(text))}`, at });
        break;
      }
      case 'worker:answered': {
        const { summary, text, passedOn } = event.data as WorkerAnsweredData;
        const line = summary?.trim() || firstLine(text);
        rows.push({
          tag: passedOn ? 'relay' : 'answer',
          worker: data.worker,
          text: passedOn ? `Passed on to the worker: ${line}` : `Told the worker: ${line}`,
          at,
        });
        break;
      }
      case 'worker:reported': {
        if ((event.data as WorkerReportedData).quietRepeat) break;
        const { text } = event.data as WorkerReportedData;
        rows.push({ tag: 'report', worker: data.worker, text: `Worker reported: ${firstLine(text)}`, at });
        break;
      }
    }
  }
  return rows;
}
