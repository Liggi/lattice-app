/**
 * What to call the sessions that have written to a conversation. The id stays
 * the identity; this is only what it can be called on screen.
 *
 * Resolved from the data that already names a session, at read time rather
 * than stamped onto the message when it is sent: a name written at send time
 * would leave the messages already in the log unnamed, and would keep a name
 * the dispatch has since moved on from. A worker is named by the task its
 * coordinator dispatched it on, a coordinator by the outcome it is running,
 * and a session that neither describes keeps its id.
 */

import type Database from 'better-sqlite3';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { PROJECT_NOTED_EVENT } from '../../types/project-state.js';
import { getEventsVersion } from '../../session-history/repository.js';
import type { SessionReference } from '../../types/worker-events.js';

export type SenderRole = 'worker' | 'coordinator';

export interface SenderIdentity {
  /** The task or outcome that names this session. Never a person's name. */
  name: string;
  role: SenderRole;
}

function db(): Database.Database {
  return DatabaseProvider.getInstance().getDb();
}

/**
 * The sessions that have sent an agent message to this conversation. Only the
 * distinct senders, so the lookups below run once each per request and not
 * once per message; no conversation in the log has had more than four.
 */
function sendersTo(conversationId: string): string[] {
  const rows = db().prepare(
    `SELECT DISTINCT sender FROM session_inbox
      WHERE session_id = ? AND source = 'agent' AND sender IS NOT NULL AND sender != ''`,
  ).all(conversationId) as Array<{ sender: string }>;
  return rows.map(row => row.sender);
}

/**
 * The task a session is on, from the `worker:started` its coordinator wrote
 * and any `worker:reassigned` after it. Scans the dispatch events rather than
 * one session's log, because the sender's own log is not where its task is
 * recorded. Both types carry `$.task` and the latest seq wins, so a reused
 * worker is attributed by what it is doing now rather than by the assignment
 * it finished. No index serves `$.worker`, and reading every dispatch's JSON
 * cost 2.5s a boot from a cold cache (2026-09-30), so the map is built once
 * and rebuilt only when the index count of dispatch events changes.
 */
let dispatchCache: {
  db: Database.Database;
  count: number;
  tasks: Map<string, string>;
  /** Every task each worker was given, oldest first, with when it was given. */
  history: Map<string, Array<{ at: number; task: string }>>;
} | null = null;

function dispatchedTasks(senders: readonly string[]): Map<string, string> {
  if (senders.length === 0) return new Map();
  const cache = readDispatches();
  const tasks = new Map<string, string>();
  for (const sender of senders) {
    const task = cache.tasks.get(sender);
    if (task) tasks.set(sender, task);
  }
  return tasks;
}

interface Dispatch { worker: string | null; task: string | null; at: number }
/** Every dispatch read so far, by where it is. An event never changes, so only new ones are read. */
let dispatches: { db: Database.Database; read: Map<string, Dispatch> } | null = null;
const DISPATCHED = `type IN ('worker:started', 'worker:reassigned')`;

/** Where every dispatch is, oldest first. The index alone answers this. */
const dispatchPlaces = (database: Database.Database): Array<{ session: string; seq: number }> =>
  database.prepare(`SELECT session_id AS session, seq FROM harness_events WHERE ${DISPATCHED} ORDER BY seq ASC`).all() as Array<{ session: string; seq: number }>;

/** Reads those not read yet, some at a time. After a restart that is all of them, and in one go it held the server for 1.3 seconds (6,664 dispatches, 26 December 2026). */
export function* readAssignments(places = dispatchPlaces(db())): Generator<void> {
  const database = db();
  if (dispatches?.db !== database) dispatches = { db: database, read: new Map() };
  const { read } = dispatches, one = database.prepare(`SELECT json_extract(data, '$.worker') AS worker, json_extract(data, '$.task') AS task, timestamp AS at FROM harness_events WHERE session_id = ? AND seq = ?`);
  let n = 0;
  for (const { session, seq } of places) {
    const key = `${session} ${seq}`;
    if (read.has(key)) continue;
    read.set(key, one.get(session, seq) as Dispatch);
    if ((n += 1) % 100 === 0) yield;
  }
}

function readDispatches(): NonNullable<typeof dispatchCache> {
  const database = db();
  const { count } = database.prepare(`SELECT COUNT(*) AS count FROM harness_events WHERE ${DISPATCHED}`).get() as { count: number };
  if (dispatchCache?.db !== database || dispatchCache.count !== count) {
    const places = dispatchPlaces(database);
    for (const _ of readAssignments(places));
    const rows = places.map(({ session, seq }) => dispatches!.read.get(`${session} ${seq}`)!);
    const latest = new Map<string, string | null>();
    const history = new Map<string, Array<{ at: number; task: string }>>();
    for (const row of rows) {
      if (!row.worker) continue;
      latest.set(row.worker, row.task);
      const trimmed = row.task?.trim();
      if (trimmed) history.set(row.worker, [...(history.get(row.worker) ?? []), { at: row.at, task: trimmed }]);
    }
    for (const given of history.values()) given.sort((a, b) => a.at - b.at);
    const tasks = new Map<string, string>();
    for (const [worker, task] of latest) {
      const trimmed = task?.trim();
      if (trimmed) tasks.set(worker, trimmed);
    }
    dispatchCache = { db: database, count, tasks, history };
  }
  return dispatchCache;
}

/**
 * The task a worker was on at a moment: the last one it was given by then, or
 * its first when the moment is before any. Null for a session no coordinator
 * dispatched.
 */
export type WorkerTaskAt = (sessionId: string, at: number) => string | null;

/** Everything each worker was sent to do, oldest first. The same task twice running is one: a move writes it again. */
export function dispatchedTasksOf(worker: string): Array<{ at: number; task: string }> {
  return (readDispatches().history.get(worker) ?? []).filter(({ task }, i, all) => task !== all[i - 1]?.task);
}

/** Reads the dispatch events once and answers `WorkerTaskAt` from them. */
export function dispatchedTaskLookup(): WorkerTaskAt {
  const { history } = readDispatches();
  return (sessionId, at) => {
    const given = history.get(sessionId);
    if (!given?.length) return null;
    let task = given[0].task;
    for (const entry of given) {
      if (entry.at > at) break;
      task = entry.task;
    }
    return task;
  };
}

/**
 * The outcome a coordinator is running, which is how a coordinator is named:
 * its latest outcome note, as the project fold takes it. Read directly rather
 * than by folding the coordinator's whole log, which is a thousand events for
 * a busy one and runs on every /workers request. Kept until the sender writes
 * another note: finding the newest outcome among a thousand notes read their
 * JSON on every conversation-details request, 9s in ten minutes on 3045
 * (2026-09-30).
 */
const outcomes = new Map<string, { db: Database.Database; maxSeq: number; count: number; outcome: string | null }>();

function coordinatorOutcome(sender: string): string | null {
  const database = db();
  const version = getEventsVersion(sender, [PROJECT_NOTED_EVENT]);
  const held = outcomes.get(sender);
  if (held?.db === database && held.maxSeq === version.maxSeq && held.count === version.count) return held.outcome;
  const outcome = readCoordinatorOutcome(database, sender);
  outcomes.set(sender, { db: database, ...version, outcome });
  return outcome;
}

function readCoordinatorOutcome(database: Database.Database, sender: string): string | null {
  const row = database.prepare(
    `SELECT json_extract(data, '$.text') AS text FROM harness_events
      WHERE session_id = ? AND type = ?
        AND json_extract(data, '$.kind') = 'outcome' AND json_type(data, '$.text') = 'text'
      ORDER BY seq DESC LIMIT 1`,
  ).get(sender, PROJECT_NOTED_EVENT) as { text: string } | undefined;
  const outcome = row?.text.trim();
  return outcome ? outcome : null;
}

/**
 * Names for every session that has written to this conversation. A sender
 * that resolves to nothing — deleted, or never described — is left out, and
 * the thread shows the id it declared.
 */
export function senderIdentities(conversationId: string): Record<string, SenderIdentity> {
  const identities: Record<string, SenderIdentity> = {};
  const senders = sendersTo(conversationId);
  const tasks = dispatchedTasks(senders);
  for (const sender of senders) {
    const task = tasks.get(sender);
    if (task) {
      identities[sender] = { name: task, role: 'worker' };
      continue;
    }
    const outcome = coordinatorOutcome(sender);
    if (outcome) identities[sender] = { name: outcome, role: 'coordinator' };
  }
  return identities;
}

const CONVERSATION_ID = /(?<![A-Za-z0-9_-])conv-[A-Za-z0-9_-]+/g;

function sessionRow(id: string): { custom_name: string | null; project_name: string | null; picked_up_from: string | null; coordinator: number | null } | null {
  const row = db().prepare(
    `SELECT s.custom_name, s.project_name, c.picked_up_from, c.coordinator
       FROM conversations c LEFT JOIN sessions s ON s.session_id = c.conversation_id
      WHERE c.conversation_id = ?`,
  ).get(id) as { custom_name: string | null; project_name: string | null; picked_up_from: string | null; coordinator: number | null } | undefined;
  return row ?? null;
}

/** A project's name: the user's, else the generated one, else its outcome. Null for a session that runs no project. */
function projectName(coordinator: string): string | null {
  const row = sessionRow(coordinator);
  if (!row?.coordinator) return null;
  return row?.custom_name?.trim() || row?.project_name?.trim() || coordinatorOutcome(coordinator);
}

/**
 * Names for the sessions a panel's wait lines mention by full id, other than
 * the ones in `known` (its workers and coordinator), which it names itself. A
 * session is named the way the sidebar names it — the user's name, a
 * project's name, the task it was dispatched on, a coordinator's outcome —
 * and an id no session has is reported as not found rather than guessed at.
 */
export function sessionReferences(texts: readonly string[], known: ReadonlySet<string>, coordinator: string): Record<string, SessionReference> {
  const ids = new Set<string>();
  for (const text of texts) for (const match of text.matchAll(CONVERSATION_ID)) if (!known.has(match[0])) ids.add(match[0]);
  if (ids.size === 0) return {};
  const tasks = dispatchedTasks([...ids]);
  const references: Record<string, SessionReference> = {};
  for (const id of ids) {
    const row = sessionRow(id);
    if (!row) {
      references[id] = { found: false, name: null, project: null };
      continue;
    }
    const name = row.custom_name?.trim() || row.project_name?.trim() || tasks.get(id) || coordinatorOutcome(id);
    const home = row.coordinator ? null : row.picked_up_from;
    references[id] = { found: true, name, project: home && home !== coordinator ? projectName(home) : null };
  }
  return references;
}
