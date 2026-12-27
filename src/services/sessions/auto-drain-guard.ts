/**
 * Shared stop/pause detection and automatic inbox delivery boundary guard.
 *
 * Enforces explicit user stops and pause instructions at the actual automatic
 * delivery boundary (`drainInbox`, `drainAllInboxes`, `worker-report-delivery`,
 * `event-side-effects` on `turn:end` / inferred `turn:end` / `run:end`,
 * `handOverNow` for background sources, and periodic reconciliation sweeps),
 * while preserving intentional direct sends, decision replies, user resumes,
 * `--interrupt` recovery, restart carry-on, and normal unrelated work.
 *
 * It also holds everything for a conversation that belongs to another data
 * folder, and is only a copy here (`ConversationService.otherDataFolder`).
 */

import type Database from 'better-sqlite3';
import { isDeliberateStop } from '@liggi/agent-ui-harness/protocol';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { parseJson } from '../../utils/json.js';
import { RIDE_ALONG_SOURCES, type InboxSource } from '../../types/inbox.js';
import {
  CONTEXT_RESTORE_END,
  CONTEXT_RESTORE_PREFIX,
  PREAMBLE_END,
  PREAMBLE_OPENINGS,
  SERVER_NOTE_END,
  SERVER_NOTE_PREFIX,
} from '../../types/worker-events.js';
import { userName } from '../user-profile.js';
import { ConversationService } from './conversation-service.js';

/** Inbox sources that represent direct user action / genuine user replies. */
export const USER_INITIATED_SOURCES: ReadonlySet<InboxSource> = new Set([
  'user',
  'decision',
  'explain',
  'dismissal',
  'reaction',
]);

/**
 * Negated pause/stop expressions that explicitly ask NOT to stop or pause
 * (e.g. "don't stop until green", "do not pause", "never stop").
 */
const NEGATED_PAUSE_RE = /\b(?:don't|do not|never|not|no need to|without)\s+(?:to\s+)?(?:stop(?:ping)?|paus(?:e|ing)|hold(?:ing)?\s+off|wait(?:ing)?\s+for\s+me|park(?:ing)?\s+(?:this|it)|leave\s+(?:this|it))\b/gi;

/**
 * Directive "stop" / "pause" framing so bug reports or prose mentioning stop/pause
 * ("it seems like the project has just stopped", "fix the stop button",
 * "why did it pause?") do not falsely pause automatic recovery.
 */
const DIRECTIVE_STOP_PAUSE_RE = /(?:^|[.!?;,\n]\s*)(?:(?:ok(?:ay)?|alright|hey|actually|please|just|for now|let's|can you|could you|we should|i'd like to|i want to|time to)\s+)*(?:stop|pause)(?:\s+(?:here|now|for now|working|everything|this|it|that|all|there|please|deploys?|runs?|until\b|before\b)|\s*[.!?,;]?$)/i;

/** Unambiguous multi-word user pause/hold instructions. */
const EXPLICIT_PAUSE_PHRASE_RE = /\b(?:(?:please\s+|just\s+|let's\s+)?hold off(?:\s+(?:for now|here|on\b|until\b)|[.!,;]?$)|leave (?:it|this)(?:\s+(?:here|there|for now|alone|as is|be))?(?:[.!,;]?$|\s+(?:for now|until\b))|wait for me|let me (?:read|review|try|look|check)\b|park (?:this|it)\b|put (?:this|it) on hold|don't (?:start|continue|proceed|keep going|run anything|do anything else|resume)|do not (?:start|continue|proceed|keep going|run anything|do anything else|resume))\b/i;

/** Automated/server message openings that are never direct user instructions. */
const AUTOMATED_INPUT_PREFIX_RE = /^\[(?:Worker |Report from |Question from |Private |Permission request |Orientation review)/i;

export interface AutoDrainInboxRow {
  id: string;
  source: InboxSource;
  created_at: string;
  delivery_id: string | null;
}

export interface SessionStopState {
  manuallyStopped: boolean;
  stoppedAt: number | null;
  stoppedSeq: number | null;
}

export interface SessionUserPauseState {
  paused: boolean;
  at: number | null;
  lastUserSentSeq: number | null;
}

export interface SessionPauseState {
  manuallyStopped: boolean;
  stoppedAt: number | null;
  stoppedSeq: number | null;
  userPaused: boolean;
  userPausedAt: number | null;
  lastUserSentSeq: number | null;
}

export type AutoDrainHoldReason = 'stopped' | 'paused' | 'run by another Lattice';

/**
 * Strip every server-written context block and preamble from the start of an
 * `input:sent` string so pause detection only ever inspects actual user text.
 */
export function stripAllServerContext(raw: string): string {
  let rest = raw.trimStart();
  for (;;) {
    let stripped = false;
    if (rest.startsWith(CONTEXT_RESTORE_PREFIX)) {
      const end = rest.indexOf(CONTEXT_RESTORE_END);
      if (end >= 0) {
        rest = rest.slice(end + CONTEXT_RESTORE_END.length).trimStart();
        stripped = true;
      }
    } else if (rest.startsWith(SERVER_NOTE_PREFIX)) {
      const end = rest.indexOf(SERVER_NOTE_END);
      if (end >= 0) {
        rest = rest.slice(end + SERVER_NOTE_END.length).trimStart();
        stripped = true;
      }
    } else if (PREAMBLE_OPENINGS.some((opening) => rest.startsWith(opening))) {
      const end = rest.indexOf(PREAMBLE_END);
      if (end >= 0) {
        rest = rest.slice(end + PREAMBLE_END.length).trimStart();
        stripped = true;
      }
    }
    if (!stripped) return rest;
  }
}

/**
 * When a drained batch `input:sent` mixes multiple items (e.g. a worker report
 * and a user message), extract only the user-attributed segment(s). Returns
 * null if the batch contains no item headers (plain single send).
 */
export function extractUserSegmentsFromBatch(stripped: string): string | null {
  const escapedUser = userName().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const itemHeaderRe = /^\[(From [^\n\]]+|Worker [^\n\]]+|Report from [^\n\]]+|Question from [^\n\]]+|Orientation review[^\n\]]*)\]\n/gm;
  const userHeaderRe = new RegExp(`^From ${escapedUser}(?:\\s*·|$)`, 'i');
  const matches = [...stripped.matchAll(itemHeaderRe)];
  if (matches.length === 0) return null;
  const segments: string[] = [];
  for (let i = 0; i < matches.length; i++) {
    const header = matches[i][1];
    const start = (matches[i].index ?? 0) + matches[i][0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? stripped.length) : stripped.length;
    if (userHeaderRe.test(header)) {
      segments.push(stripped.slice(start, end).trim());
    }
  }
  return segments.join('\n').trim();
}

/**
 * Whether raw user-authored instruction text asks to pause/stop/hold off work.
 * Ignores negated phrases ("don't stop", "do not pause") and descriptive/bug
 * mentions ("it seems like the project has just stopped", "fix the stop button").
 */
export function isUserPauseInstruction(rawText: string): boolean {
  const normalized = rawText
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;
  const withoutNegations = normalized.replace(NEGATED_PAUSE_RE, ' ');
  return DIRECTIVE_STOP_PAUSE_RE.test(withoutNegations) || EXPLICIT_PAUSE_PHRASE_RE.test(withoutNegations);
}

/**
 * True when an `input:queued` row still sits unread in `session_inbox` (not yet
 * delivered to the session). Prevents a newly queued user pause instruction
 * from pausing its own delivery before the session has ever read it.
 */
function isInboxRowStillUnread(db: Database.Database, id: unknown): boolean {
  if (typeof id !== 'string' || !id) return false;
  try {
    const row = db.prepare('SELECT read_at FROM session_inbox WHERE id = ?').get(id) as
      | { read_at: string | null }
      | undefined;
    return row !== undefined && row.read_at === null;
  } catch {
    return false;
  }
}

/**
 * Read whether the session's most recent turn was explicitly stopped by the user
 * (bounded O(log N) query on `harness_events`). Prefers `stop:requested`'s seq
 * and timestamp over a trailing `run:end { reason: 'stopped' }` so a user send
 * issued while the stop was finishing is still recognized as post-stop. The
 * retirement of an idle process is passed over, so a Stop before it still counts.
 */
export function readSessionStopState(sessionId: string): SessionStopState {
  try {
    const db = DatabaseProvider.getInstance().getDb();
    const rows = db.prepare(
      `SELECT seq, type, timestamp, data FROM harness_events
        WHERE session_id = ? AND type IN ('stop:requested', 'run:end', 'input:sent', 'run:start')
        ORDER BY seq DESC LIMIT 16`,
    ).all(sessionId) as Array<{ seq: number; type: string; timestamp: number; data: string }>;

    let manuallyStopped = false;
    let stoppedAt: number | null = null;
    let stoppedSeq: number | null = null;

    for (const row of rows) {
      if (row.type === 'input:sent') {
        const parsed = parseJson(row.data) as { source?: string } | null;
        if (parsed?.source === 'command') continue;
        break;
      }
      if (row.type === 'run:start') {
        break;
      }
      if (!isDeliberateStop({ type: row.type, data: parseJson(row.data) })) continue;
      manuallyStopped = true;
      if (row.type === 'stop:requested' || stoppedSeq === null) {
        stoppedAt = row.timestamp;
        stoppedSeq = row.seq;
      }
    }

    return { manuallyStopped, stoppedAt, stoppedSeq };
  } catch {
    return { manuallyStopped: false, stoppedAt: null, stoppedSeq: null };
  }
}

/**
 * Read the latest delivered direct user instruction for `sessionId` using
 * strictly bounded O(log N) SQLite index seeks (never scanning or spreading the
 * full event log, and never losing a pause after unrelated automated turns).
 */
export function readLatestUserPause(sessionId: string): SessionUserPauseState {
  try {
    const db = DatabaseProvider.getInstance().getDb();
    const lastUserSent = db.prepare(
      `SELECT seq, timestamp FROM harness_events
        WHERE session_id = ? AND type = 'user:sent'
        ORDER BY seq DESC LIMIT 1`,
    ).get(sessionId) as { seq: number; timestamp: number } | undefined;

    if (lastUserSent) {
      const lastUserSentSeq = lastUserSent.seq;
      // Read the tiny contiguous PK window around `user:sent` (at most 11 rows).
      // - held-replies.ts writes `input:queued (user)` at `seq - 1`
      // - decisions.ts writes `decision:answered` at `seq - 1`
      // - routes.ts writes `input:queued (user)` or `input:sent` right after `seq`
      const window = db.prepare(
        `SELECT seq, type, timestamp, data FROM harness_events
          WHERE session_id = ? AND seq >= ? AND seq <= ?
          ORDER BY seq ASC`,
      ).all(sessionId, Math.max(1, lastUserSent.seq - 2), lastUserSent.seq + 8) as Array<{
        seq: number;
        type: string;
        timestamp: number;
        data: string;
      }>;

      const prev = window.find((row) => row.seq === lastUserSent.seq - 1);
      if (prev?.type === 'input:queued') {
        const parsed = parseJson(prev.data) as { id?: string; source?: string; text?: string } | null;
        if (parsed?.source === 'user') {
          if (isInboxRowStillUnread(db, parsed.id)) {
            return { paused: false, at: null, lastUserSentSeq };
          }
          const text = typeof parsed.text === 'string' ? parsed.text : '';
          return isUserPauseInstruction(text)
            ? { paused: true, at: prev.timestamp, lastUserSentSeq }
            : { paused: false, at: null, lastUserSentSeq };
        }
      } else if (prev?.type === 'decision:answered') {
        const ans = parseJson(prev.data) as { answer?: string; inboxId?: string } | null;
        if (isInboxRowStillUnread(db, ans?.inboxId)) {
          return { paused: false, at: null, lastUserSentSeq };
        }
        if (typeof ans?.answer === 'string' && isUserPauseInstruction(ans.answer)) {
          return { paused: true, at: prev.timestamp, lastUserSentSeq };
        }
        return { paused: false, at: null, lastUserSentSeq };
      }

      const after = window.filter((row) => row.seq > lastUserSent.seq);
      for (const row of after) {
        if (row.type === 'input:queued') {
          const parsed = parseJson(row.data) as { id?: string; source?: string; text?: string } | null;
          if (parsed?.source === 'user') {
            if (isInboxRowStillUnread(db, parsed.id)) {
              return { paused: false, at: null, lastUserSentSeq };
            }
            const text = typeof parsed.text === 'string' ? parsed.text : '';
            return isUserPauseInstruction(text)
              ? { paused: true, at: row.timestamp, lastUserSentSeq }
              : { paused: false, at: null, lastUserSentSeq };
          }
          if (parsed?.source === 'decision' || parsed?.source === 'dismissal' || parsed?.source === 'explain') {
            return { paused: false, at: null, lastUserSentSeq };
          }
        }
        if (row.type === 'input:sent') {
          const parsed = parseJson(row.data) as { source?: string; text?: string } | null;
          if (parsed?.source === 'command') continue;
          const stripped = stripAllServerContext(typeof parsed?.text === 'string' ? parsed.text : '');
          const batchUser = extractUserSegmentsFromBatch(stripped);
          const userText = batchUser !== null ? batchUser : stripped;
          return isUserPauseInstruction(userText)
            ? { paused: true, at: lastUserSent.timestamp, lastUserSentSeq }
            : { paused: false, at: null, lastUserSentSeq };
        }
      }

      // Fallback if more than 8 non-input events (e.g. compaction/status notes) fell between user:sent and input:sent.
      const nextInputs = db.prepare(
        `SELECT seq, timestamp, data FROM harness_events
          WHERE session_id = ? AND type = 'input:sent' AND seq > ?
          ORDER BY seq ASC LIMIT 4`,
      ).all(sessionId, lastUserSent.seq) as Array<{ seq: number; timestamp: number; data: string }>;
      for (const row of nextInputs) {
        const parsed = parseJson(row.data) as { source?: string; text?: string } | null;
        if (parsed?.source === 'command') continue;
        const stripped = stripAllServerContext(typeof parsed?.text === 'string' ? parsed.text : '');
        const batchUser = extractUserSegmentsFromBatch(stripped);
        const userText = batchUser !== null ? batchUser : stripped;
        return isUserPauseInstruction(userText)
          ? { paused: true, at: lastUserSent.timestamp, lastUserSentSeq }
          : { paused: false, at: null, lastUserSentSeq };
      }
      return { paused: false, at: null, lastUserSentSeq };
    }

    // Non-coordinator sessions do not write `user:sent`: inspect the newest
    // delivered user message across `session_inbox` (read rows only) and direct
    // non-command `input:sent` events (excluding pickup preambles and automated headers).
    const latestInboxUser = db.prepare(
      `SELECT text, created_at, read_seq FROM session_inbox
        WHERE session_id = ? AND source = 'user' AND read_at IS NOT NULL
        ORDER BY rowid DESC LIMIT 1`,
    ).get(sessionId) as { text: string; created_at: string; read_seq: number | null } | undefined;

    let latestDirectUser: { seq: number; timestamp: number; text: string } | null = null;
    try {
      const recentInputs = db.prepare(
        `SELECT seq, timestamp, data FROM harness_events
          WHERE session_id = ? AND type = 'input:sent'
          ORDER BY seq DESC LIMIT 8`,
      ).all(sessionId) as Array<{ seq: number; timestamp: number; data: string }>;
      for (const row of recentInputs) {
        const parsed = parseJson(row.data) as { source?: string; text?: string } | null;
        if (parsed?.source === 'command') continue;
        const rawText = typeof parsed?.text === 'string' ? parsed.text : '';
        if (!rawText.trim()) continue;
        // Never treat a worker's initial pickup prompt as a direct user pause.
        if (PREAMBLE_OPENINGS.some((opening) => rawText.trimStart().startsWith(opening))) continue;
        const stripped = stripAllServerContext(rawText);
        if (!stripped) continue;
        const batchUser = extractUserSegmentsFromBatch(stripped);
        if (batchUser !== null) {
          if (!batchUser) continue;
          latestDirectUser = { seq: row.seq, timestamp: row.timestamp, text: batchUser };
          break;
        }
        if (AUTOMATED_INPUT_PREFIX_RE.test(stripped)) continue;
        latestDirectUser = { seq: row.seq, timestamp: row.timestamp, text: stripped };
        break;
      }
    } catch {
      // harness_events may not exist in isolated DB tests.
    }

    if (latestInboxUser && (!latestDirectUser || (latestInboxUser.read_seq ?? 0) >= latestDirectUser.seq)) {
      const ts = Date.parse(latestInboxUser.created_at);
      return isUserPauseInstruction(latestInboxUser.text)
        ? { paused: true, at: Number.isFinite(ts) ? ts : null, lastUserSentSeq: null }
        : { paused: false, at: null, lastUserSentSeq: null };
    }
    if (latestDirectUser) {
      return isUserPauseInstruction(latestDirectUser.text)
        ? { paused: true, at: latestDirectUser.timestamp, lastUserSentSeq: null }
        : { paused: false, at: null, lastUserSentSeq: null };
    }
    return { paused: false, at: null, lastUserSentSeq: null };
  } catch {
    return { paused: false, at: null, lastUserSentSeq: null };
  }
}

/** Combined fresh stop + user-pause state for automatic delivery checks. */
export function readSessionPauseState(sessionId: string): SessionPauseState {
  const stop = readSessionStopState(sessionId);
  const pause = readLatestUserPause(sessionId);
  return {
    manuallyStopped: stop.manuallyStopped,
    stoppedAt: stop.stoppedAt,
    stoppedSeq: stop.stoppedSeq,
    userPaused: pause.paused,
    userPausedAt: pause.at,
    lastUserSentSeq: pause.lastUserSentSeq,
  };
}

/**
 * Look up the `input:queued` seqs written after `afterSeq` for `sessionId` so
 * we can tell whether a user row was queued after a Stop even within the same ms.
 */
function queuedRowIdsAfterSeq(sessionId: string, afterSeq: number): Set<string> | null {
  try {
    const db = DatabaseProvider.getInstance().getDb();
    const rows = db.prepare(
      `SELECT data FROM harness_events
        WHERE session_id = ? AND type = 'input:queued' AND seq > ?
        ORDER BY seq DESC LIMIT 32`,
    ).all(sessionId, afterSeq) as Array<{ data: string }>;
    const ids = new Set<string>();
    for (const row of rows) {
      const parsed = parseJson(row.data) as { id?: string } | null;
      if (typeof parsed?.id === 'string') ids.add(parsed.id);
    }
    return ids;
  } catch {
    return null;
  }
}

function rowHasQueuedEventAtOrBeforeSeq(sessionId: string, rowId: string, maxSeq: number): boolean {
  try {
    const db = DatabaseProvider.getInstance().getDb();
    const rows = db.prepare(
      `SELECT data FROM harness_events
        WHERE session_id = ? AND type = 'input:queued' AND seq <= ?
        ORDER BY seq DESC LIMIT 32`,
    ).all(sessionId, maxSeq) as Array<{ data: string }>;
    return rows.some((row) => {
      const parsed = parseJson(row.data) as { id?: string } | null;
      return parsed?.id === rowId;
    });
  } catch {
    return false;
  }
}

/**
 * Whether an automatic inbox drain for `sessionId` must be held because the
 * user explicitly stopped or paused the session, or because this store holds
 * only a copy of it. Returns `null` when draining is allowed.
 */
export function autoDrainHoldReason(
  sessionId: string,
  pauseState: Pick<SessionPauseState, 'manuallyStopped' | 'stoppedAt' | 'stoppedSeq' | 'userPaused' | 'userPausedAt' | 'lastUserSentSeq'>,
  rows: readonly AutoDrainInboxRow[],
): AutoDrainHoldReason | null {
  const nonRideAlong = rows.filter((row) => !RIDE_ALONG_SOURCES.includes(row.source));
  if (nonRideAlong.length === 0) return null;

  if (ConversationService.getInstance().otherDataFolder(sessionId)) return 'run by another Lattice';

  // An `--interrupt` send writes `stop:requested` to cancel the running turn
  // right after queuing its replacement message tagged `interrupt:*`.
  if (nonRideAlong.some((row) => row.delivery_id?.startsWith('interrupt:'))) {
    return null;
  }

  const userRows = nonRideAlong.filter((row) => USER_INITIATED_SOURCES.has(row.source));

  if (pauseState.manuallyStopped) {
    if (userRows.length === 0) return 'stopped';

    if (pauseState.stoppedSeq !== null) {
      if (pauseState.lastUserSentSeq !== null && pauseState.lastUserSentSeq > pauseState.stoppedSeq) {
        return null;
      }
      const afterIds = queuedRowIdsAfterSeq(sessionId, pauseState.stoppedSeq);
      if (afterIds && userRows.some((row) => afterIds.has(row.id))) {
        return null;
      }
      // If the user row has an `input:queued` event at or before `stoppedSeq`,
      // it was queued BEFORE the Stop press and must not undo the Stop.
      const anyPreStopLogged = userRows.some((row) =>
        rowHasQueuedEventAtOrBeforeSeq(sessionId, row.id, pauseState.stoppedSeq!),
      );
      if (anyPreStopLogged && userRows.every((row) => rowHasQueuedEventAtOrBeforeSeq(sessionId, row.id, pauseState.stoppedSeq!))) {
        return 'stopped';
      }
    }

    const stoppedAt = pauseState.stoppedAt ?? 0;
    const anyAfterStop = userRows.some((row) => {
      const createdAt = Date.parse(row.created_at);
      return Number.isFinite(createdAt) && createdAt > stoppedAt;
    });
    return anyAfterStop ? null : 'stopped';
  }

  if (pauseState.userPaused) {
    // Restart carry-on notes are only queued for sessions cut off mid-turn or
    // with lost tasks (`shouldCarryOn`); let them settle even if the cut-off
    // turn was acknowledging a pause instruction.
    if (nonRideAlong.some((row) => row.delivery_id?.startsWith('restart-resume:'))) {
      return null;
    }
    if (userRows.length === 0) return 'paused';
    if (pauseState.lastUserSentSeq !== null) {
      const afterIds = queuedRowIdsAfterSeq(sessionId, pauseState.lastUserSentSeq);
      if (afterIds && userRows.some((row) => afterIds.has(row.id))) {
        return null;
      }
    }
    const pausedAt = pauseState.userPausedAt ?? 0;
    const anyAfterPause = userRows.some((row) => {
      const createdAt = Date.parse(row.created_at);
      return Number.isFinite(createdAt) && createdAt > pausedAt;
    });
    return anyAfterPause ? null : 'paused';
  }

  return null;
}
