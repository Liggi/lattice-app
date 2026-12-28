/**
 * SQLite-backed EventStorageAdapter for the harness EventLog.
 *
 * Stores raw SessionEvents as-is (JSON-serialized data field).
 * No lossy conversion — the event is the source of truth.
 *
 * Uses the same better-sqlite3 connection as the rest of Lattice
 * via DatabaseProvider. Writes are synchronous (called from
 * EventLog.append() which is synchronous).
 */

import type Database from 'better-sqlite3';
import type { EventStorageAdapter } from '@liggi/agent-ui-harness/server';
import type { LostTask, SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { createLogger } from '../services/infrastructure/logger.js';
import { parseJson } from '../utils/json.js';
import { prepared } from '../utils/prepared.js';
import { DECISION_LOG_EVENTS } from '../types/decisions.js';

const logger = createLogger('SqliteEventStorage');

// WITHOUT ROWID: the (session_id, seq) primary key is the clustering key, so
// a session's events are contiguous on disk and full-session reads are
// sequential I/O instead of one random seek per row. Existing installs with
// the old rowid layout keep working (IF NOT EXISTS) — migrate them with
// scripts/rebuild-harness-events-clustered.mjs.
const CREATE_TABLE = `
  CREATE TABLE IF NOT EXISTS harness_events (
    session_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    run_id TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    type TEXT NOT NULL,
    data TEXT NOT NULL,
    meta TEXT,
    PRIMARY KEY (session_id, seq)
  ) WITHOUT ROWID
`;

export const SESSION_TIME_INDEX = 'idx_harness_events_ts';
const CREATE_INDEX = `
  CREATE INDEX IF NOT EXISTS ${SESSION_TIME_INDEX}
  ON harness_events (session_id, timestamp)
`;

// Lets findLatestRunReady do a single index seek + LIMIT 1 instead of
// scanning the (session_id, seq) primary key for a type filter. Important
// for sessions with thousands of stored events, where the run:ready can be
// arbitrarily deep in history.
export const SESSION_TYPE_INDEX = 'idx_harness_events_session_type_seq';
const CREATE_INDEX_TYPE_SEQ = `
  CREATE INDEX IF NOT EXISTS ${SESSION_TYPE_INDEX}
  ON harness_events (session_id, type, seq DESC)
`;

// Lets a lookup by type across all sessions (the worker dispatch events that
// name a message's sender) seek its rows instead of scanning the whole table.
const CREATE_INDEX_GLOBAL_TYPE_SEQ = `
  CREATE INDEX IF NOT EXISTS idx_harness_events_type_seq
  ON harness_events (type, seq)
`;

/**
 * Create the harness_events table and indexes. Idempotent.
 *
 * This adapter is constructed during harness setup, which is late in startup —
 * but other services prepare statements against harness_events before that, and
 * a prepare() on a missing table throws. The schema bootstrap calls this first
 * so the table always exists; keeping the DDL here means it has one owner.
 */
export function ensureHarnessEventsSchema(db: Database.Database): void {
  db.exec(CREATE_TABLE);
  db.exec(CREATE_INDEX);
  db.exec(CREATE_INDEX_TYPE_SEQ);
  db.exec(CREATE_INDEX_GLOBAL_TYPE_SEQ);
}

/**
 * Event types that can change canonical runtime status or pending-work state.
 * Exported so read-only consumers such as the ambient scanner can derive the
 * same lifecycle without maintaining a competing "latest event" heuristic.
 */
export const STATUS_BEARING_EVENT_TYPES = [
  'run:end',
  'run:error',
  'turn:end',
  'stop:requested',
  'content',
  'result',
  'input:sent',
  'run:ready',
  'run:start',
  'task:started',
  'task:updated',
  'task:notification',
  // Carries phase started/completed/failed; drives the sidebar's compacting
  // indicator. deriveStatus explicitly skips it, so including it here cannot
  // change ongoing/idle answers.
  'context:compaction',
  // A delivered message the provider started as a turn of its own
  // (where: 'next-turn'); deriveStatus reads it as the next turn running.
  'input:incorporated',
  // A session's retry circuit opening or closing: an open one is shown as a
  // failure (retry-circuit-breaker.ts).
  'retry:circuit-open',
  'retry:circuit-closed',
] as const;


/** What several readers of a session's status ask for, each after every event it writes. */
const STATUS_WINDOW_LIMIT = 200;
/** More than are working at once: 33 sessions ended a turn in an hour on a busy server. */
const STATUS_WINDOWS_KEPT = 64;
const RUN_MARKERS = new Set<string>(['run:start', 'run:end', 'run:error']);
const TASK_EVENTS = new Set<string>(['task:started', 'task:updated', 'task:notification']);

interface StatusWindow {
  /** The newest event of any type when it was read. */
  seq: number;
  /** Tasks of the latest run from before the window. */
  older: SessionEvent[];
  recent: SessionEvent[];
}

/**
 * The newest seq of each session asked about, kept up to date by the writes
 * below, the only ones there are. A project asks for that of every worker it
 * ever had, up to 207, each time a page reads statuses, workers or jobs, and
 * asking the database was a seventh of all the server did (28 Dec 2026).
 */
const newestSeqs = new WeakMap<Database.Database, Map<string, number>>();
function newestSeqsIn(db: Database.Database): Map<string, number> {
  let bySession = newestSeqs.get(db);
  if (!bySession) newestSeqs.set(db, bySession = new Map<string, number>());
  return bySession;
}

/** Highest stored seq for a session, or 0 if it has no events. */
export function newestSeq(db: Database.Database, sessionId: string): number {
  const bySession = newestSeqsIn(db);
  let seq = bySession.get(sessionId);
  if (seq === undefined) {
    const row = prepared(db, 'SELECT seq FROM harness_events WHERE session_id = ? ORDER BY seq DESC LIMIT 1').get(sessionId) as { seq: number } | undefined;
    bySession.set(sessionId, seq = row?.seq ?? 0);
  }
  return seq;
}

export class SqliteEventStorageAdapter implements EventStorageAdapter {
  private stmtWrite: Database.Statement;
  private stmtReadAfter: Database.Statement;
  private stmtReadBefore: Database.Statement;
  private stmtReadRange: Database.Statement;
  private stmtCount: Database.Statement;
  private stmtCopyFrom: Database.Statement;
  private stmtFindLatestRunReady: Database.Statement;
  private stmtListSessionsWithNonTerminalTail: Database.Statement;
  private stmtListUnfinishedTasks: Database.Statement;
  private stmtReadStatusWindow: Database.Statement;
  private stmtReadStatusAfter: Database.Statement;
  /** The latest whole status windows, for each session's next read to add to. The most recently read is last. */
  private statusWindows = new Map<string, StatusWindow>();
  private stmtReadRunTasksBefore: Database.Statement;
  private stmtReadTail: Database.Statement;
  private stmtReadDecisions: Database.Statement;
  private stmtReadRun: Database.Statement;

  constructor(private readonly db: Database.Database) {
    ensureHarnessEventsSchema(db);

    this.stmtWrite = db.prepare(`
      INSERT OR IGNORE INTO harness_events (session_id, seq, run_id, timestamp, type, data, meta)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    this.stmtReadAfter = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ? AND seq > ?
      ORDER BY seq ASC
      LIMIT ?
    `);

    this.stmtReadBefore = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ? AND seq < ?
      ORDER BY seq DESC
      LIMIT ?
    `);

    this.stmtReadRange = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ? AND seq > ? AND seq < ?
      ORDER BY seq ASC
    `);

    this.stmtCount = db.prepare(`
      SELECT COUNT(*) as count FROM harness_events
      WHERE session_id = ?
    `);

    this.stmtCopyFrom = db.prepare(`
      INSERT OR IGNORE INTO harness_events (session_id, seq, run_id, timestamp, type, data, meta)
      SELECT ?, seq, run_id, timestamp, type, data, meta
      FROM harness_events
      WHERE session_id = ? AND seq <= ?
    `);

    this.stmtFindLatestRunReady = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ? AND type = 'run:ready'
      ORDER BY seq DESC
      LIMIT 1
    `);

    // Tasks started in a session's current process and never reported
    // finished: no process boundary since, and no task:notification or
    // non-running task:updated for the same taskId after it. At boot every
    // one of these belongs to a process this server cannot hear.
    //
    // `finished` is gathered once: looking for each task's end separately
    // parsed every later task event again for every task, and a process that
    // had started a hundred of them held a restart up for seconds.
    this.stmtListUnfinishedTasks = db.prepare(`
      WITH current AS MATERIALIZED (
        SELECT t.session_id, COALESCE((
          SELECT MAX(b.seq) FROM harness_events b
          WHERE b.session_id = t.session_id AND b.type IN ('run:start', 'run:end', 'run:error')
        ), 0) AS since
        FROM (SELECT DISTINCT session_id FROM harness_events WHERE type = 'task:started') t
      ),
      finished AS MATERIALIZED (
        SELECT d.session_id, json_extract(d.data, '$.taskId') AS task_id, MAX(d.seq) AS seq
        FROM current c CROSS JOIN harness_events d
        WHERE d.session_id = c.session_id AND d.seq > c.since
          AND d.type IN ('task:updated', 'task:notification')
          -- A patch with no status (Claude's is_backgrounded) leaves the task running.
          AND (d.type = 'task:notification' OR COALESCE(json_extract(d.data, '$.patch.status'), 'running') != 'running')
        GROUP BY 1, 2
      )
      SELECT s.session_id AS session_id, s.run_id AS run_id,
             json_extract(s.data, '$.taskId') AS task_id,
             json_extract(s.data, '$.taskType') AS task_type,
             json_extract(s.data, '$.description') AS description
      FROM current c CROSS JOIN harness_events s
      WHERE s.session_id = c.session_id AND s.type = 'task:started' AND s.seq > c.since
        AND NOT EXISTS (
          SELECT 1 FROM finished f
          WHERE f.session_id = s.session_id AND f.task_id = json_extract(s.data, '$.taskId') AND f.seq > s.seq
        )
        -- A background task's tool call has already returned; one that has not is a
        -- foreground call, cut off with its turn (see deriveUnfinishedTasks).
        AND EXISTS (
          SELECT 1 FROM harness_events r, json_each(r.data, '$.blocks') b
          WHERE r.session_id = s.session_id AND r.seq > s.seq AND r.type = 'result'
            AND json_extract(b.value, '$.tool_use_id') = json_extract(s.data, '$.toolUseId')
        )
      ORDER BY s.session_id, s.seq
    `);

    // Sessions whose latest "status-bearing" event is non-terminal — i.e.
    // candidates that need recovery on server boot. We exclude terminal
    // types directly (run:end, run:error, turn:end) and also task:* events
    // (they can land *after* turn:end without changing derived status, so
    // a session whose literal last event is task:notification but with a
    // turn:end before it is genuinely idle). The harness's deriveStatus
    // ultimately decides — this query is a coarse pre-filter.
    //
    // Steps from one session id to the next and reads each session's end, so
    // the cost follows the number of sessions and not every event ever stored.
    this.stmtListSessionsWithNonTerminalTail = db.prepare(`
      WITH RECURSIVE stored(session_id) AS (
        SELECT MIN(session_id) FROM harness_events
        UNION ALL
        SELECT (SELECT MIN(he.session_id) FROM harness_events he WHERE he.session_id > stored.session_id)
        FROM stored WHERE stored.session_id IS NOT NULL
      )
      SELECT session_id FROM stored
      WHERE (
        SELECT he.type FROM harness_events he
        WHERE he.session_id = stored.session_id
          AND he.type NOT IN ('task:started', 'task:updated', 'task:notification')
        ORDER BY he.seq DESC
        LIMIT 1
      ) NOT IN ('run:end', 'run:error', 'turn:end')
    `);

    this.stmtReadStatusWindow = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ?
        AND type IN (${STATUS_BEARING_EVENT_TYPES.map(() => '?').join(', ')})
      ORDER BY seq DESC
      LIMIT ?
    `);

    this.stmtReadStatusAfter = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ? AND seq > ?
        AND +type IN (${STATUS_BEARING_EVENT_TYPES.map(() => '?').join(', ')})
      ORDER BY seq ASC
    `);

    // Task lifecycle events of the latest run older than `beforeSeq`: see readStatusWindow.
    this.stmtReadRunTasksBefore = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ?
        AND type IN ('task:started', 'task:updated', 'task:notification')
        AND seq < ?
        AND seq > COALESCE((
          SELECT MAX(seq) FROM harness_events
          WHERE session_id = ? AND type IN ('run:start', 'run:end', 'run:error')
        ), 0)
      ORDER BY seq ASC
    `);

    this.stmtReadTail = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ?
      ORDER BY seq DESC
      LIMIT ?
    `);

    // Seqs from the type index, rows by primary key: see seqsOfTypes. A plain
    // type filter here walked the whole session on every status poll.
    this.stmtReadDecisions = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ?
        AND seq IN (
          SELECT seq FROM harness_events INDEXED BY ${SESSION_TYPE_INDEX}
          WHERE session_id = ? AND type IN (${DECISION_LOG_EVENTS.map(() => '?').join(', ')})
        )
      ORDER BY seq DESC
      LIMIT ?
    `);

    // The run's start from the type index, newest first: a long session's
    // earlier runs are not walked.
    this.stmtReadRun = db.prepare(`
      SELECT * FROM harness_events
      WHERE session_id = ? AND run_id = ?
        AND seq >= (
          SELECT seq FROM harness_events INDEXED BY ${SESSION_TYPE_INDEX}
          WHERE session_id = ? AND type = 'run:start' AND run_id = ?
          ORDER BY seq DESC
          LIMIT 1
        )
      ORDER BY seq ASC
    `);

    logger.info('Event storage initialized');
  }

  write(event: SessionEvent): void {
    this.stmtWrite.run(
      event.sessionId,
      event.seq,
      event.runId,
      event.timestamp,
      event.type,
      JSON.stringify(event.data),
      event.meta ? JSON.stringify(event.meta) : null,
    );
    const newest = newestSeqsIn(this.db), known = newest.get(event.sessionId);
    if (known !== undefined && known < event.seq) newest.set(event.sessionId, event.seq);
  }

  read(sessionId: string, opts?: {
    afterSeq?: number;
    beforeSeq?: number;
    limit?: number;
  }): SessionEvent[] {
    const afterSeq = opts?.afterSeq;
    const beforeSeq = opts?.beforeSeq;
    const limit = opts?.limit ?? 10000;

    let rows: Array<Record<string, unknown>>;

    if (afterSeq !== undefined && beforeSeq !== undefined) {
      rows = this.stmtReadRange.all(sessionId, afterSeq, beforeSeq) as Array<Record<string, unknown>>;
    } else if (beforeSeq !== undefined) {
      rows = this.stmtReadBefore.all(sessionId, beforeSeq, limit) as Array<Record<string, unknown>>;
      rows.reverse();
    } else {
      rows = this.stmtReadAfter.all(sessionId, afterSeq ?? 0, limit) as Array<Record<string, unknown>>;
    }

    return rows.map(rowToEvent);
  }

  readTail(sessionId: string, limit: number): SessionEvent[] {
    const rows = this.stmtReadTail.all(sessionId, limit) as Array<Record<string, unknown>>;
    rows.reverse();
    return rows.map(rowToEvent);
  }

  /** Everything stored of one run, from its run:start on, oldest first. */
  readRun(sessionId: string, runId: string): SessionEvent[] {
    return (this.stmtReadRun.all(sessionId, runId, sessionId, runId) as Array<Record<string, unknown>>).map(rowToEvent);
  }

  count(sessionId: string): number {
    const row = this.stmtCount.get(sessionId) as { count: number };
    return row.count;
  }

  /**
   * Highest stored seq for a session, or 0 if it has no events. seq is strictly
   * increasing per session (events are append-only), so an unchanged maxSeq
   * means no new events — and therefore no possible change in derived status.
   */
  maxSeq(sessionId: string): number {
    return newestSeq(this.db, sessionId);
  }

  /** The session's latest question-card events (`types/decisions.ts`), oldest first. */
  readDecisionEvents(sessionId: string, limit = 50): SessionEvent[] {
    const rows = this.stmtReadDecisions.all(sessionId, sessionId, ...DECISION_LOG_EVENTS, limit) as Array<Record<string, unknown>>;
    rows.reverse();
    return rows.map(rowToEvent);
  }

  /**
   * The latest `limit` status-bearing events, plus every task lifecycle event
   * of the latest run that fell out of that window. A background subagent
   * writes its tool calls into this log, so 200 events can pass in a minute or
   * two and take its `task:started` with them; `derivePendingWork` then called
   * a session with four lookups running idle (2026-09-29). A window of one
   * only asks whether the session has ever run, so it skips the extra read.
   *
   * Pictures come without their data, which says nothing of a status: it was 112MB of the 119MB in the windows of 33
   * sessions (27 Dec 2026). The events are shared between callers, so they are not to be changed.
   */
  readStatusWindow(sessionId: string, limit = STATUS_WINDOW_LIMIT): SessionEvent[] {
    if (limit !== STATUS_WINDOW_LIMIT) {
      const { older, recent } = this.readWholeStatusWindow(sessionId, limit);
      return [...older, ...recent];
    }
    // Events are only ever added. Reading and parsing all 200 again for each reader after each one was the most the
    // server did (27 Dec 2026), so only what has been added is read.
    const seq = this.maxSeq(sessionId);
    let window = this.statusWindows.get(sessionId);
    if (!window || window.seq > seq) window = { seq, ...this.readWholeStatusWindow(sessionId, limit) };
    else if (window.seq < seq) window = { ...this.addTo(window, sessionId, limit), seq };
    this.statusWindows.delete(sessionId);
    this.statusWindows.set(sessionId, window);
    if (this.statusWindows.size > STATUS_WINDOWS_KEPT) this.statusWindows.delete(this.statusWindows.keys().next().value!);
    return [...window.older, ...window.recent];
  }

  private readWholeStatusWindow(sessionId: string, limit: number): Pick<StatusWindow, 'older' | 'recent'> {
    const rows = this.stmtReadStatusWindow.all(
      sessionId,
      ...STATUS_BEARING_EVENT_TYPES,
      limit,
    ) as Array<Record<string, unknown>>;
    rows.reverse();
    const older = rows.length === limit && limit > 1
      ? this.stmtReadRunTasksBefore.all(sessionId, rows[0].seq, sessionId) as Array<Record<string, unknown>>
      : [];
    return { older: older.map(rowToEvent), recent: rows.map(rowWithoutPictures) };
  }

  private addTo(window: StatusWindow, sessionId: string, limit: number): Pick<StatusWindow, 'older' | 'recent'> {
    const added = (this.stmtReadStatusAfter.all(sessionId, window.seq, ...STATUS_BEARING_EVENT_TYPES) as Array<Record<string, unknown>>).map(rowWithoutPictures);
    if (added.length === 0) return window;
    const all = [...window.recent, ...added];
    const from = Math.max(0, all.length - limit);
    const run = all.filter(({ type }) => RUN_MARKERS.has(type)).at(-1)?.seq ?? 0;
    const older = [...window.older, ...all.slice(0, from)].filter(({ type, seq }) => TASK_EVENTS.has(type) && seq > run);
    return { older, recent: all.slice(from) };
  }

  findLatestRunReady(sessionId: string): SessionEvent | null {
    const row = this.stmtFindLatestRunReady.get(sessionId) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToEvent(row) : null;
  }

  /**
   * Returns session IDs whose latest non-task event is *not* a terminal type
   * (run:end / run:error / turn:end). These are the candidates for boot-time
   * recovery — sessions that were mid-stream or mid-stop when the previous
   * server/daemon went down.
   *
   * Coarse pre-filter; the harness's deriveStatus is the authoritative check.
   */
  listSessionsWithNonTerminalTail(): string[] {
    const rows = this.stmtListSessionsWithNonTerminalTail.all() as Array<{ session_id: string }>;
    return rows.map((r) => r.session_id);
  }

  listUnfinishedTasks(): Array<{ sessionId: string; runId: string; task: LostTask }> {
    const rows = this.stmtListUnfinishedTasks.all() as Array<{
      session_id: string; run_id: string; task_id: string; task_type: string | null; description: string | null;
    }>;
    return rows.map((r) => ({
      sessionId: r.session_id,
      runId: r.run_id,
      task: {
        taskId: r.task_id,
        taskType: r.task_type ?? 'unknown',
        ...(r.description ? { description: r.description } : {}),
      },
    }));
  }

  copyFrom(parentSessionId: string, targetSessionId: string, upToSeq: number): void {
    const result = this.stmtCopyFrom.run(targetSessionId, parentSessionId, upToSeq);
    newestSeqsIn(this.db).delete(targetSessionId);
    logger.info('Copied events for branch', {
      parentSessionId,
      targetSessionId,
      upToSeq,
      copied: result.changes,
    });
  }
}

function rowWithoutPictures(row: Record<string, unknown>): SessionEvent {
  const event = rowToEvent(row);
  for (const block of (event.data as { blocks?: Array<{ content?: unknown }> } | null)?.blocks ?? []) {
    if (!Array.isArray(block.content)) continue;
    for (const { type, source } of block.content as Array<{ type?: string; source?: { data?: string } }>) {
      if (type === 'image' && source?.data) source.data = '';
    }
  }
  return event;
}

function rowToEvent(row: Record<string, unknown>): SessionEvent {
  const event: SessionEvent = {
    sessionId: row.session_id as string,
    runId: row.run_id as string,
    seq: row.seq as number,
    timestamp: row.timestamp as number,
    type: row.type as SessionEvent['type'],
    data: parseJson(row.data as string),
  };
  if (row.meta) {
    event.meta = parseJson(row.meta as string) as SessionEvent['meta'];
  }
  return event;
}
