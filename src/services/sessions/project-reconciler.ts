/**
 * Project resumption reconciler and runtime-grounded progress signals.
 *
 * Reconciles outstanding project work against actual runtime state so agreed
 * work resumes without requiring a manual user check-in, while preserving
 * quiet turns, intentional pauses, parked threads, open user decisions,
 * manual stops and restart carry-on.
 *
 * Five reconciliation paths, each idempotent via `delivery_id` so recovery
 * never loops or repeats a worker's side effects:
 *
 *  1. Provider/runtime mismatch: close phantom `'streaming'` when the live
 *     provider authoritatively reports no active turn (`reconcileProviderTurn`).
 *  2. Stranded unread inbox items: drain idle sessions that still have unread
 *     non-ride-along rows — gated on stop/pause/decision/parked guards so
 *     background reports cannot restart stopped, paused or parked work, while
 *     new direct user input and genuine replies always get through.
 *  3. Finished tracked jobs: when a `lattice run` / tracked job finishes cleanly
 *     (`finishedAt` set), or ends with its exit unknown, and neither its worker nor the coordinator has acted
 *     since the grace window (including when an unrelated turn ended after it),
 *     notify the coordinator once (`job-finished:...`).
 *  4. Early worker exit without reporting: when a dispatched worker (`phase ===
 *     'working'`) is idle/exited with nothing armed, queued or manually stopped
 *     and never reported/asked, notify the coordinator once (`worker-exited:...`)
 *     so it can inspect side effects and decide — never blindly re-running work.
 *  5. Open actionable work with no executor: when a coordinator has unaddressed
 *     worker attention or an open ready non-parked thread (with an explicit
 *     owner) with no live worker, no running job, no legitimate wait, no open
 *     decision and no manual pause, ask the coordinator once per underlying
 *     assignment (`reconcile-attention:...` / `reconcile-actionable:...`).
 */

import { isDeliberateStop } from '@liggi/agent-ui-harness/protocol';
import { getHarnessSessionManager } from '../../harness/setup.js';
import { getEventStorage } from '../../harness/event-message-reader.js';
import { deriveSessionStatusFromEvents } from '../../harness/derive-session-status.js';
import type { PendingWork } from '../../harness/derive-pending-work.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { isNeedsYou } from '../../types/state-of-play.js';
import { waitWords, type ProjectOpenThread, type ProjectState } from '../../types/project-state.js';
import { needsLook, quietSince } from '../../types/job-stall.js';
import { RIDE_ALONG_SOURCES, SERVER_SENDER } from '../../types/inbox.js';
import type { WorkerRuntime, WorkerState } from '../../types/worker-events.js';
import {
  deriveProjectProgressSignal,
  type ProjectActiveItem,
  type ProjectProgressSignal,
  type ProjectStallReason,
  type ProjectStallWakeState,
  type ProjectWaitDetail,
} from '../../types/project-progress.js';
import { userName } from '../user-profile.js';
import {
  USER_INITIATED_SOURCES,
  autoDrainHoldReason,
  isUserPauseInstruction,
  readLatestUserPause,
  stripAllServerContext,
} from './auto-drain-guard.js';
import { ConversationService } from './conversation-service.js';
import { endedAt, EXIT_UNKNOWN_REASON, type JobProgress } from './job-progress.js';
import { jobWatch } from './job-watch.js';
import { unhandledFailures } from './job-stall-watch.js';
import { openDecisions, type OpenDecision } from './open-decision.js';
import { readProjectState } from './project-state.js';
import {
  drainInbox,
  enqueueInboxItem,
  hasUnreadInboxItems,
  isRetryCircuitOpen,
  retryCircuitState,
  sessionHasDeliveryInFlight,
  sessionsWithUnreadInbox,
  uncertainInboxReservations,
  unreadInboxItems,
  type InboxRow,
} from './session-inbox.js';
import { noteStatusChanged } from './session-status-changes.js';
import {
  ACTIVE_WINDOW_MS,
  alreadyQueued,
  classifyWait,
  coordinatorsWithEventsSince,
  isArchived,
  unarmedWaitReason,
  type Liveness,
} from './wait-watch.js';
import { foldedWorkerStates, markWorkedSinceReport } from './worker-events.js';
import { readWorkerRuntime } from './worker-runtime.js';

const logger = createLogger('ProjectReconciler');

const SENDER = SERVER_SENDER;

/** Grace window after a job finishes cleanly before treating it as unnoticed. */
export const FINISHED_JOB_GRACE_MS = 30_000;
/** Grace window after a worker's last event before flagging an unreported early exit. */
export const EARLY_EXIT_GRACE_MS = 30_000;
/** Grace window after a coordinator turn before reconciling an executor-less ready thread. */
export const ACTIONABLE_GRACE_MS = 60_000;
/** Grace window after server_restart / process_lost so restart carry-on settles first. */
export const RESTART_SETTLE_GRACE_MS = 60_000;
/** Do not wake projects over stale work older than 24h. */
export const RECONCILE_STALE_WINDOW_MS = 24 * 60 * 60_000;
/** Lookback before server boot for a tracked job that finished right during a restart. */
const PRE_BOOT_JOB_GRACE_MS = 10 * 60_000;
/** Same grace window session-inbox uses for an unresolved immediate delivery. */
const IN_FLIGHT_GRACE_MS = 120_000;
/** Bounded status window used for cached liveness + turn metadata reads. */
const SNAPSHOT_STATUS_WINDOW = 200;

export { isUserPauseInstruction, stripAllServerContext };

/** Wall-clock baseline when this server process started (prevents awakening historical projects on upgrade). */
const RECONCILER_STARTED_AT = Date.now();

/**
 * Terminal completion wording for `Next:` lines when no open unparked threads
 * remain. Deliberately avoids matching active waits ("When it finishes...",
 * "Waiting for...") or imperative tasks ("Complete the build").
 */
const CONCLUDED_NEXT_RE = /^(?:none\b|nothing\b|no\s+further\b|(?:all\s+)?(?:done|completed|finished)\b|(?:all\s+)?complete(?:\s*(?:[.!;,—–-]|$)))/i;

/**
 * Terminal completion wording for `Now:` lines when no open unparked threads
 * remain. Does NOT match active waits ("Now: Waiting for the build") or
 * imperative prose ("Now: Complete the build").
 */
const CONCLUDED_NOW_RE = /^Now:[ \t]*(?:(?:all\s+)?(?:done|completed|finished)\b|(?:all\s+)?complete(?:\s*(?:[.!;,—–-]|$)))/im;

/**
 * Concluded or explicitly paused story wording that suppresses speculative
 * Action 5 (executor-less ready thread) wakes, without ever suppressing
 * concrete finished-job or early-worker-exit signals or active waits like
 * "Now: Waiting for the build" / "Next: When it finishes, check the output".
 */
const STORY_CONCLUDED_OR_PAUSED_NEXT_RE = /^(?:none\b|nothing\b|no\s+further\b|paused?\b|parked\b|on\s+hold\b|revisit\s+only\b|(?:all\s+)?(?:done|completed|finished)\b|(?:all\s+)?complete(?:\s*(?:[.!;,—–-]|$)))/i;
const STORY_CONCLUDED_OR_PAUSED_NOW_RE = /^Now:[ \t]*(?:paused\b|on\s+hold\b|(?:all\s+)?(?:done|completed|finished)\b|(?:all\s+)?complete(?:\s*(?:[.!;,—–-]|$)))/im;

/**
 * Deferred/paused per-thread `nextAction` phrasing for Action 5 only.
 * Excludes imperative "Complete <object>" ("Complete the build").
 */
const THREAD_DEFERRED_NEXT_RE = /^(?:none\b|nothing\b|no\s+further\b|paused?\b|wait(?:ing)?\b|watch\b|parked\b|revisit\s+only\b|if\b|when\b|on\s+hold\b|(?:all\s+)?(?:done|completed|finished)\b|(?:all\s+)?complete(?:\s*(?:[.!;,—–-]|$)))/i;

export interface ReconcileProjectResult {
  providerMismatchesFixed: string[];
  drainedSessions: string[];
  finishedJobsNotified: string[];
  earlyWorkerExitsNotified: string[];
  actionableWorkNotified: boolean;
}

export interface ProjectReconcilerDeps {
  runtime?: (sessionId: string) => WorkerRuntime;
  liveness?: (sessionId: string, runtime: WorkerRuntime) => Liveness;
  queued?: (sessionId: string) => boolean;
  unreadRows?: (sessionId: string) => InboxRow[];
  inFlight?: (sessionId: string) => boolean;
  circuitOpen?: (sessionId: string) => boolean;
  archived?: (sessionId: string) => boolean;
  jobs?: (sessions: string[], now: number) => JobProgress[];
  workers?: (coordinator: string) => WorkerState[];
  projectState?: (coordinator: string) => ProjectState;
  hasOpenDecision?: (coordinator: string) => boolean;
  openDecisions?: (coordinator: string) => OpenDecision[];
  reconcileProviderTurn?: (sessionId: string) => boolean;
  providerMismatch?: (sessionId: string) => boolean;
  drain?: (sessionId: string) => Promise<void>;
  enqueue?: typeof enqueueInboxItem;
  alreadyQueued?: (sessionId: string, deliveryId: string) => boolean;
  uncertainCount?: (sessionId: string) => number;
  sessionMeta?: (sessionId: string) => SessionTurnSnapshot;
  /**
   * Sessions already drained earlier in the same sweep, so `reconcileProject`
   * does not fall through and enqueue a second wake on a session just woken.
   */
  justDrained?: ReadonlySet<string>;
  /**
   * Epoch-ms baseline below which historical projects without fresh pending-work
   * evidence are not automatically woken on upgrade. Defaults to 0 in standalone
   * `reconcileProject` calls and to server startup time in `reconcileAllProjects`.
   */
  upgradeBaselineMs?: number;
}

export interface SessionTurnSnapshot {
  lastEventAt: number | null;
  /** Backwards-compatible latest real turn timestamp (end or start). */
  lastRealTurnAt: number | null;
  /** Start timestamp of the newest non-command turn (`input:sent` with `source !== 'command'`). */
  lastRealTurnStartAt?: number | null;
  /** End timestamp of the newest real turn (`turn:end` excluding compact and recovery-inferred). */
  lastRealTurnEndAt?: number | null;
  /** End of the newest real turn that ran to its end: no error, and nobody stopped it. */
  lastCleanTurnEndAt?: number | null;
  manuallyStopped: boolean;
  /** Timestamp of the stop event when `manuallyStopped` is true. */
  stoppedAt?: number | null;
  /** Event seq of the stop event when `manuallyStopped` is true. */
  stoppedSeq?: number | null;
  userPaused: boolean;
  /** Timestamp of the latest user pause instruction when `userPaused` is true. */
  userPausedAt?: number | null;
  /** Seq of the newest `user:sent` event when present. */
  lastUserSentSeq?: number | null;
  restartCutOffAt: number | null;
  exitSummary: string;
}

interface CachedSessionSnapshot {
  seq: number;
  derivedStatus: string;
  pendingWork: PendingWork | null;
  processAlive: boolean;
  compacting: boolean;
  meta: SessionTurnSnapshot;
}

type DeliveryRecordStatus =
  | { state: 'none' }
  | { state: 'queued'; at: number }
  | { state: 'sent'; at: number };

const snapshotCache = new Map<string, CachedSessionSnapshot>();
const lastProgressSignature = new Map<string, string>();
const MAX_SNAPSHOT_CACHE = 512;

/** Test seam: clears the per-session bounded snapshot and sweep-change caches. */
export function __resetReconcilerCachesForTests(): void {
  snapshotCache.clear();
  lastProgressSignature.clear();
}

function progressSignature(signal: ProjectProgressSignal): string {
  const activeKey = (signal.active ?? []).map((a) => `${a.kind}:${a.worker ?? a.jobLabel ?? ''}`).join(',');
  const stallKey = signal.stalls.map((s) => `${s.kind}:${s.wake ?? ''}${s.unattended ? ':unattended' : ''}:${s.worker ?? s.jobLabel ?? s.threadSeq ?? ''}`).join(',');
  const waitKey = signal.waits.map((w) => `${w.resumesBy}:${w.automatic ? '1' : '0'}:${w.worker ?? w.jobLabel ?? w.threadSeq ?? ''}`).join(',');
  return `${signal.phase}|${signal.pausedBy ?? ''}|${signal.activeCount}|${signal.needsYouCount}|${signal.recoveryPending ? '1' : '0'}|${activeKey}|${stallKey}|${waitKey}`;
}

function maybeNotifyProgressChanged(coordinator: string, now: number, deps: ProjectReconcilerDeps): void {
  try {
    const signal = readProjectProgress(coordinator, now, deps);
    if (!signal) return;
    const sig = progressSignature(signal);
    const prev = lastProgressSignature.get(coordinator);
    lastProgressSignature.set(coordinator, sig);
    if (lastProgressSignature.size > MAX_SNAPSHOT_CACHE) {
      lastProgressSignature.delete(lastProgressSignature.keys().next().value!);
    }
    if (prev !== undefined && prev !== sig) {
      notifyProjectStatusChanged(coordinator);
    }
  } catch {
    // Non-fatal in isolated tests.
  }
}

function setCachedSnapshot(sessionId: string, entry: CachedSessionSnapshot): void {
  snapshotCache.delete(sessionId);
  snapshotCache.set(sessionId, entry);
  if (snapshotCache.size > MAX_SNAPSHOT_CACHE) {
    snapshotCache.delete(snapshotCache.keys().next().value!);
  }
}

function isServiceJob(job: JobProgress): boolean {
  return 'service' in job && Boolean((job as { service?: boolean }).service);
}

/**
 * Bounded, `maxSeq`-cached read of a session's liveness and turn metadata.
 * Steady-state polls on idle sessions cost a single `maxSeq` PK seek and zero
 * status-window reads.
 */
function readCachedSessionSnapshot(sessionId: string): CachedSessionSnapshot {
  const storage = getEventStorage();
  const seq = storage.maxSeq(sessionId);
  const hit = snapshotCache.get(sessionId);
  if (hit && hit.seq === seq) return hit;

  if (seq === 0) {
    const empty: CachedSessionSnapshot = {
      seq: 0,
      derivedStatus: 'idle',
      pendingWork: null,
      processAlive: false,
      compacting: false,
      meta: {
        lastEventAt: null,
        lastRealTurnAt: null,
        lastRealTurnStartAt: null,
        lastRealTurnEndAt: null,
        lastCleanTurnEndAt: null,
        manuallyStopped: false,
        stoppedAt: null,
        stoppedSeq: null,
        userPaused: false,
        userPausedAt: null,
        lastUserSentSeq: null,
        restartCutOffAt: null,
        exitSummary: 'no recorded events',
      },
    };
    setCachedSnapshot(sessionId, empty);
    return empty;
  }

  const events = storage.readStatusWindow(sessionId, SNAPSHOT_STATUS_WINDOW);
  const derived = deriveSessionStatusFromEvents(events);
  const lastEventAt = events[events.length - 1]?.timestamp ?? null;

  let lastRealTurnStartAt: number | null = null;
  let lastRealTurnEndAt: number | null = null;
  let lastCleanTurnEndAt: number | null = null;
  /** An end that looks clean, until the start of its turn shows that nobody stopped it. */
  let cleanEnd: number | null = null;
  let manuallyStopped = false;
  let stoppedAt: number | null = null;
  let stoppedSeq: number | null = null;
  let restartCutOffAt: number | null = null;
  let exitSummary = 'ended quietly without a report';

  let seenTurnStart = false;
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    const isProviderReconcile = Boolean(ev.meta?.inferred && ev.meta?.source === 'recovery');

    if (ev.type === 'input:sent') {
      const data = ev.data as { source?: string } | undefined;
      if (data?.source !== 'command') {
        lastRealTurnStartAt ??= ev.timestamp;
        lastCleanTurnEndAt ??= cleanEnd;
      }
    } else if (ev.type === 'turn:end' && !isProviderReconcile) {
      const data = ev.data as { compact?: boolean; error?: { message?: string } } | undefined;
      if (!data?.compact && lastRealTurnEndAt === null) {
        lastRealTurnEndAt = ev.timestamp;
      }
      cleanEnd = data?.compact || data?.error ? null : ev.timestamp;
    } else if (ev.type === 'stop:requested') {
      cleanEnd = null;
    }

    if (!seenTurnStart) {
      if (ev.type === 'stop:requested') {
        if (isDeliberateStop(ev)) {
          manuallyStopped = true;
          stoppedAt = ev.timestamp;
          stoppedSeq = ev.seq;
        }
      } else if (ev.type === 'run:end') {
        const data = ev.data as { reason?: string; code?: number | null; signal?: string } | undefined;
        if (data?.reason === 'server_restart' || data?.reason === 'process_lost') {
          restartCutOffAt = ev.timestamp;
          exitSummary = `run ended (${data.reason})`;
        } else if (data?.reason === 'stopped') {
          manuallyStopped = true;
          if (stoppedAt === null) stoppedAt = ev.timestamp;
          if (stoppedSeq === null) stoppedSeq = ev.seq;
          exitSummary = 'stopped';
        } else if (data?.reason === 'error' || data?.reason === 'process_exit') {
          const how = data.signal ? `signal ${data.signal}` : `code ${data.code ?? 'unknown'}`;
          exitSummary = `process exited (${how})`;
        } else if (data?.reason && data.reason !== 'idle_timeout') {
          exitSummary = `process ended (${data.reason})`;
        }
      } else if (ev.type === 'run:error') {
        const msg = (ev.data as { message?: string } | undefined)?.message;
        exitSummary = msg ? `run failed (${msg})` : 'run failed';
      } else if (ev.type === 'turn:end' && !isProviderReconcile) {
        const err = (ev.data as { error?: { message?: string } } | undefined)?.error;
        if (err?.message) exitSummary = `turn ended with error (${err.message})`;
      } else if (ev.type === 'input:sent' || ev.type === 'run:start') {
        const isCommand = ev.type === 'input:sent' && (ev.data as { source?: string } | undefined)?.source === 'command';
        if (!isCommand) seenTurnStart = true;
      }
    }
  }

  lastCleanTurnEndAt ??= cleanEnd;

  const pause = readLatestUserPause(sessionId);
  const lastRealTurnAt = lastRealTurnEndAt !== null && lastRealTurnStartAt !== null
    ? Math.max(lastRealTurnEndAt, lastRealTurnStartAt)
    : lastRealTurnEndAt ?? lastRealTurnStartAt;

  const entry: CachedSessionSnapshot = {
    seq,
    derivedStatus: derived.status,
    pendingWork: derived.pendingWork,
    processAlive: derived.processAlive,
    compacting: derived.compacting,
    meta: {
      lastEventAt,
      lastRealTurnAt,
      lastRealTurnStartAt,
      lastRealTurnEndAt,
      lastCleanTurnEndAt,
      manuallyStopped,
      stoppedAt,
      stoppedSeq,
      userPaused: pause.paused,
      userPausedAt: pause.at,
      lastUserSentSeq: pause.lastUserSentSeq,
      restartCutOffAt,
      exitSummary,
    },
  };
  setCachedSnapshot(sessionId, entry);
  return entry;
}

/**
 * Read minimal turn/stop/pause/restart facts for one session from its event log.
 * Bounded and cached by `maxSeq`.
 */
export function readSessionTurnSnapshot(sessionId: string): SessionTurnSnapshot {
  return readCachedSessionSnapshot(sessionId).meta;
}

function readBoundedLiveness(sessionId: string, runtime: WorkerRuntime): Liveness {
  const snap = readCachedSessionSnapshot(sessionId);
  return {
    active: runtime === 'working' || runtime === 'starting' || runtime === 'stopping'
      || snap.derivedStatus === 'ongoing' || snap.derivedStatus === 'stopping' || snap.compacting,
    pendingWork: snap.pendingWork !== null,
    processAlive: snap.processAlive,
  };
}

function readBoundedWorkerRuntime(sessionId: string): WorkerRuntime {
  const manager = getHarnessSessionManager();
  if (!manager) return 'unknown';
  const live = manager.inspect(sessionId);
  if (live) {
    if (live.status === 'starting') return 'starting';
    if (live.status === 'streaming') return 'working';
    if (live.status === 'stopping') return 'stopping';
    return live.processAlive ? 'idle' : 'exited';
  }
  const snap = readCachedSessionSnapshot(sessionId);
  return snap.seq === 0 ? 'unknown' : 'exited';
}

function defaultProviderMismatch(sessionId: string): boolean {
  return Boolean(getHarnessSessionManager()?.inspect(sessionId)?.runtimeMismatch);
}

function defaultReconcileProviderTurn(sessionId: string): boolean {
  return Boolean(getHarnessSessionManager()?.reconcileProviderTurn?.(sessionId));
}

function readDeliveryStatus(sessionId: string, deliveryId: string): DeliveryRecordStatus {
  try {
    const row = DatabaseProvider.getInstance().getDb().prepare(
      `SELECT created_at, read_at FROM session_inbox
        WHERE session_id = ? AND delivery_id = ?
        ORDER BY rowid DESC LIMIT 1`,
    ).get(sessionId, deliveryId) as { created_at: string; read_at: string | null } | undefined;
    if (!row) return { state: 'none' };
    if (row.read_at) return { state: 'sent', at: Date.parse(row.read_at) };
    return { state: 'queued', at: Date.parse(row.created_at) };
  } catch {
    return { state: 'none' };
  }
}

function readDeliveryStatusLike(sessionId: string, likePattern: string): DeliveryRecordStatus {
  try {
    const row = DatabaseProvider.getInstance().getDb().prepare(
      `SELECT created_at, read_at FROM session_inbox
        WHERE session_id = ? AND delivery_id LIKE ?
        ORDER BY CASE WHEN read_at IS NOT NULL THEN 0 ELSE 1 END, rowid DESC
        LIMIT 1`,
    ).get(sessionId, likePattern) as { created_at: string; read_at: string | null } | undefined;
    if (!row) return { state: 'none' };
    if (row.read_at) return { state: 'sent', at: Date.parse(row.read_at) };
    return { state: 'queued', at: Date.parse(row.created_at) };
  } catch {
    return { state: 'none' };
  }
}

function latestReportSeqForWorker(coordinator: string, worker: string): number | null {
  try {
    const row = DatabaseProvider.getInstance().getDb().prepare(
      `SELECT MAX(seq) AS seq FROM harness_events
        WHERE session_id = ? AND type = 'worker:reported' AND json_extract(data, '$.worker') = ?`,
    ).get(coordinator, worker) as { seq: number | null } | undefined;
    return row?.seq ?? null;
  } catch {
    return null;
  }
}

function hasRecentWorkerStopOrAbandonNotice(coordinator: string, worker: string, sinceMs: number): boolean {
  try {
    const sinceIso = new Date(sinceMs).toISOString();
    const row = DatabaseProvider.getInstance().getDb().prepare(
      `SELECT 1 FROM session_inbox
        WHERE session_id = ? AND created_at >= ?
          AND ((source = 'worker-stopped' AND worker = ?)
            OR delivery_id LIKE ?)
        LIMIT 1`,
    ).get(coordinator, sinceIso, worker, `job-abandoned:${worker}:%`);
    return row !== undefined;
  } catch {
    return false;
  }
}

function formatClock(ms: number): string {
  return new Date(ms).toTimeString().slice(0, 5);
}

/** When a job ended with nobody told: it finished, or its process went without an exit code. A failure is told elsewhere (`unhandledFailures`). */
function unnoticedEndOf(job: JobProgress): number | undefined {
  return job.finishedAt ?? (job.stopped === EXIT_UNKNOWN_REASON ? job.reportedAt : undefined);
}

export function finishedJobNoticeLine(job: JobProgress, ownerWorker: WorkerState | null): string {
  const at = formatClock(job.finishedAt ?? job.reportedAt);
  const countPart = job.total > 0 ? ` (${job.done.toLocaleString('en-GB')} of ${job.total.toLocaleString('en-GB')})` : '';
  const exitPart = job.exitCode === 0 ? ', exit 0' : '';
  const who = ownerWorker
    ? `started by ${ownerWorker.worker} (${ownerWorker.task})`
    : 'started by you';
  if (job.finishedAt === undefined) {
    return `Tracked job "${job.label}" (${who}) ended by ${at}${countPart} without reporting an exit code, so whether it worked is unknown, and no turn has acted on it since. ` +
      'Check its output before you rely on it or run it again; do not override any pause or limit. ' +
      'If nothing further is needed, update the project record and end with NO_REPLY.';
  }
  return (
    `Tracked job "${job.label}" (${who}) finished cleanly at ${at}${countPart}${exitPart}, and no turn has acted on it since. ` +
    'Verify the output and advance any already-authorised next step; do not re-run completed work or override any pause or limit. ' +
    'If nothing further is needed, update the project record and end with NO_REPLY.'
  );
}

export function earlyWorkerExitLine(state: WorkerState, exitSummary: string): string {
  return (
    `Worker ${state.worker} (${state.task}) stopped without reporting back (${exitSummary}). ` +
    'It has no running turn, no armed wait and nothing queued, and was not manually stopped. ' +
    `Inspect its transcript (\`session transcript ${state.worker}\`) and check what side effects already occurred before deciding whether to resume, replace or report. ` +
    'Do not repeat completed side effects.'
  );
}

export function actionableWorkReconcileLine(
  reason: 'attention' | 'threads',
  details: string,
): string {
  return (
    `[Private project reconciliation from Lattice. This grants no new permission.] ` +
    `${reason === 'attention' ? 'Unaddressed worker reports/questions remain open' : 'Open ready project work has no active worker, running job or armed wait'}: ${details}. ` +
    'Check the actual state and advance only unfinished work already authorised, without repeating completed side effects. ' +
    'If the work is intentionally paused, blocked on the user or finished, update/park/close the thread (or ask the user) and end with NO_REPLY unless they need a reply.'
  );
}

function readWorkersBounded(coordinator: string): WorkerState[] {
  const folded = foldedWorkerStates(coordinator);
  return markWorkedSinceReport(folded);
}

function resolveDeps(deps: ProjectReconcilerDeps) {
  const manager = getHarnessSessionManager();
  const livenessBase = deps.liveness ?? readBoundedLiveness;
  const openDecisionsFn = deps.openDecisions ?? openDecisions;
  const hasOpenDecisionFn = deps.hasOpenDecision ?? ((id: string) => openDecisionsFn(id).length > 0);
  return {
    runtime: deps.runtime ?? (manager ? readBoundedWorkerRuntime : readWorkerRuntime),
    liveness: livenessBase,
    queued: deps.queued ?? ((id: string) => hasUnreadInboxItems(id)),
    unreadRows: deps.unreadRows ?? ((id: string) => unreadInboxItems(id)),
    inFlight: deps.inFlight ?? ((id: string) => sessionHasDeliveryInFlight(id, IN_FLIGHT_GRACE_MS)),
    circuitOpen: deps.circuitOpen ?? isRetryCircuitOpen,
    archived: deps.archived ?? isArchived,
    jobs: deps.jobs ?? ((sessions: string[], now: number) => jobWatch().store.forSessions(sessions, now)),
    workers: deps.workers ?? readWorkersBounded,
    projectState: deps.projectState ?? readProjectState,
    openDecisions: openDecisionsFn,
    hasOpenDecision: hasOpenDecisionFn,
    reconcileProviderTurn: deps.reconcileProviderTurn ?? defaultReconcileProviderTurn,
    providerMismatch: deps.providerMismatch ?? defaultProviderMismatch,
    drain: deps.drain ?? drainInbox,
    enqueue: deps.enqueue ?? enqueueInboxItem,
    alreadyQueued: deps.alreadyQueued ?? alreadyQueued,
    hasCustomAlreadyQueued: Boolean(deps.alreadyQueued),
    uncertainCount: deps.uncertainCount ?? ((id: string) => uncertainInboxReservations(id).length),
    sessionMeta: deps.sessionMeta ?? readSessionTurnSnapshot,
    justDrained: deps.justDrained,
    upgradeBaselineMs: deps.upgradeBaselineMs,
    manager,
  };
}

function parkedWorkerSets(project: ProjectState): { parkedWorkers: Set<string>; parkedThreadSeqs: Set<number> } {
  const parkedThreads = project.open.filter((thread) => thread.parked);
  const parkedWorkers = new Set(parkedThreads.flatMap((thread) => [
    ...(thread.owner?.kind === 'worker' ? [thread.owner.worker] : []),
    ...(thread.workers ?? []),
  ]));
  const parkedThreadSeqs = new Set(parkedThreads.map((thread) => thread.seq));
  return { parkedWorkers, parkedThreadSeqs };
}

function isWorkerParkedInParent(workerId: string, d: ReturnType<typeof resolveDeps>): boolean {
  const conv = ConversationService.getInstance().getConversation(workerId);
  const parent = conv?.pickedUpFrom;
  if (!parent || parent === workerId) return false;
  if (!ConversationService.getInstance().getConversation(parent)?.coordinator) return false;
  const project = d.projectState(parent);
  const { parkedWorkers, parkedThreadSeqs } = parkedWorkerSets(project);
  if (parkedWorkers.has(workerId)) return true;
  const workerState = d.workers(parent).find((w) => w.worker === workerId);
  return Boolean(workerState && workerState.thread !== null && parkedThreadSeqs.has(workerState.thread));
}

/**
 * Whether the project has NO open unparked work and is explicitly finished
 * (either outcome + closed threads, or terminal completion story wording).
 * Never treats open work, active waits ("Now: Waiting for the build",
 * "Next: When it finishes, check the output"), or imperative tasks
 * ("Complete the build") as finished.
 */
function isProjectFinished(project: ProjectState): boolean {
  const openUnparked = project.open.filter((t) => !t.parked);
  if (openUnparked.length > 0) return false;
  if (project.outcome && project.closed.length > 0) return true;
  if (project.story?.text) {
    const nextMatch = /^Next:[ \t]*(.+)$/im.exec(project.story.text)?.[1]?.trim();
    if (nextMatch && CONCLUDED_NEXT_RE.test(nextMatch)) return true;
    if (CONCLUDED_NOW_RE.test(project.story.text)) return true;
  }
  return false;
}

/**
 * Whether the project's story note explicitly declares the work concluded or
 * paused (`Now: done`, `Next: none`, `Now: paused`, `Next: on hold`). Used
 * only for speculative Action 5 (executor-less ready thread) checks — never
 * for concrete finished-job or early-worker-exit signals, and never matching
 * active waits or imperative prose like "Complete the build".
 */
function isStoryConcludedOrPaused(project: ProjectState): boolean {
  if (!project.story?.text) return false;
  const nextMatch = /^Next:[ \t]*(.+)$/im.exec(project.story.text)?.[1]?.trim();
  if (nextMatch && STORY_CONCLUDED_OR_PAUSED_NEXT_RE.test(nextMatch)) return true;
  return STORY_CONCLUDED_OR_PAUSED_NOW_RE.test(project.story.text);
}

/**
 * Shared drain gate used by BOTH `reconcileAllProjects` and `reconcileProject`.
 *
 * Delegates explicit stop/pause checks to `autoDrainHoldReason` (the same
 * policy enforced inside `drainInbox`), and additionally protects open
 * decision cards and parked workers from background sweep drains while never
 * holding a genuine user reply behind a decision.
 */
function canAutoDrainSession(
  sessionId: string,
  meta: SessionTurnSnapshot,
  hasDecision: boolean,
  parked: boolean,
  rows: readonly InboxRow[],
): boolean {
  const nonRideAlong = rows.filter((row) => !RIDE_ALONG_SOURCES.includes(row.source));
  if (nonRideAlong.length === 0) return false;

  const holdReason = autoDrainHoldReason(sessionId, {
    manuallyStopped: meta.manuallyStopped,
    stoppedAt: meta.stoppedAt ?? null,
    stoppedSeq: meta.stoppedSeq ?? null,
    userPaused: meta.userPaused,
    userPausedAt: meta.userPausedAt ?? null,
    lastUserSentSeq: meta.lastUserSentSeq ?? null,
  }, nonRideAlong);
  if (holdReason !== null) return false;

  const userRows = nonRideAlong.filter((row) => USER_INITIATED_SOURCES.has(row.source));

  if (hasDecision) {
    // Never hold a genuine user reply behind an open decision card,
    // while keeping background worker/server items from waking the coordinator.
    return userRows.length > 0;
  }

  if (parked) {
    return userRows.length > 0;
  }

  return true;
}

function ownerAssignmentKey(thread: ProjectOpenThread): string {
  if (!thread.owner) return 'none';
  if (thread.owner.kind === 'worker') return `worker:${thread.owner.worker}`;
  if (thread.owner.kind === 'external') return `external:${thread.owner.who}`;
  return thread.owner.kind;
}

/**
 * Stable identity for one ready thread's underlying assignment. Intentionally
 * excludes `updatedAt`, `label`, `summary`, and `nextAction` wording so
 * cosmetic updates never trigger a second wake on the same assignment.
 */
export function actionableThreadKey(thread: ProjectOpenThread): string {
  return `${thread.seq}:${thread.waitingSince}:${ownerAssignmentKey(thread)}`;
}

function isThreadActionableWithoutExecutor(
  thread: ProjectOpenThread,
  workersById: Map<string, { state: WorkerState; live: Liveness; queued: boolean; manuallyStopped: boolean; justDrained?: boolean }>,
): boolean {
  if (thread.parked) return false;
  // Unreconciled historical threads (`owner === null`) do not declare readiness.
  if (!thread.owner) return false;
  if (thread.owner.kind === 'user' || thread.owner.kind === 'external') return false;
  if (thread.waitingOn !== null) return false;
  if (thread.nextAction && THREAD_DEFERRED_NEXT_RE.test(thread.nextAction.trim())) return false;

  if (thread.owner.kind === 'worker') {
    const ownerInfo = workersById.get(thread.owner.worker);
    if (ownerInfo) {
      if (ownerInfo.live.active || ownerInfo.live.pendingWork || ownerInfo.queued || ownerInfo.manuallyStopped || ownerInfo.justDrained) {
        return false;
      }
    }
  }

  for (const workerId of thread.workers) {
    const info = workersById.get(workerId);
    if (!info) continue;
    if (info.live.active || info.live.pendingWork || info.queued || info.justDrained) return false;
  }

  return true;
}

function workerBelongsToThread(worker: WorkerState, thread: ProjectOpenThread): boolean {
  return worker.thread === thread.seq
    || thread.workers.includes(worker.worker)
    || (thread.owner?.kind === 'worker' && thread.owner.worker === worker.worker);
}

/**
 * Check whether the coordinator already received a reconciliation wake for this
 * thread's current underlying assignment (`thread.waitingSince`) — whether via
 * `reconcile-actionable`, a finished job wake, a worker-exit wake, or an
 * attention wake. Prevents duplicate wakes across paths for the same work.
 */
function threadAssignmentDeliveryStatus(
  coordinator: string,
  thread: ProjectOpenThread,
  jobs: readonly JobProgress[],
  workersById: Map<string, { state: WorkerState; meta: SessionTurnSnapshot }>,
  attention: ProjectState['attention'],
  d: ReturnType<typeof resolveDeps>,
): DeliveryRecordStatus {
  const key = actionableThreadKey(thread);
  const direct = readDeliveryStatusLike(coordinator, `reconcile-actionable:${coordinator}:%|${key}|%`);
  if (direct.state !== 'none') return direct;

  // Check if a job wake already woke the coordinator for work at or after `waitingSince`.
  for (const job of jobs) {
    const ended = unnoticedEndOf(job);
    if (isServiceJob(job) || ended === undefined || ended < thread.waitingSince) continue;
    const relevant = job.session === coordinator
      || (workersById.has(job.session) && workerBelongsToThread(workersById.get(job.session)!.state, thread));
    if (!relevant) continue;
    const jobDeliveryId = `job-finished:${job.session}:${job.label}:${job.startedAt}`;
    const status = readDeliveryStatus(coordinator, jobDeliveryId);
    if (status.state !== 'none') return status;
    if (d.hasCustomAlreadyQueued && d.alreadyQueued(coordinator, jobDeliveryId)) {
      return { state: 'sent', at: ended };
    }
  }

  // Check if a worker-exit wake already woke the coordinator for a worker on this thread.
  for (const { state, meta } of workersById.values()) {
    if (!workerBelongsToThread(state, thread)) continue;
    const lastAt = Math.max(state.since, meta.lastEventAt ?? state.since);
    if (lastAt < thread.waitingSince) continue;
    const exitDeliveryId = `worker-exited:${state.worker}:${state.since}`;
    const status = readDeliveryStatus(coordinator, exitDeliveryId);
    if (status.state !== 'none') return status;
    if (d.hasCustomAlreadyQueued && d.alreadyQueued(coordinator, exitDeliveryId)) {
      return { state: 'sent', at: lastAt };
    }
  }

  // Check if an attention wake already woke the coordinator since `waitingSince`.
  for (const item of attention) {
    if (item.at < thread.waitingSince) continue;
    if (item.thread !== null && item.thread !== thread.seq) continue;
    const attnStatus = readDeliveryStatusLike(coordinator, `reconcile-attention:${coordinator}:%|${item.seq}|%`);
    if (attnStatus.state !== 'none') return attnStatus;
  }

  return { state: 'none' };
}

/**
 * Whether a coordinator's own turn history proves it already had a chance to
 * handle `job`. An unrelated turn that started BEFORE the job ended and
 * ended AFTER it (or a `/compact` control turn) does NOT count unless the
 * coordinator launched `job` inline within that same turn.
 */
function coordinatorActedAfterJob(
  coordinator: string,
  job: JobProgress,
  coordMeta: SessionTurnSnapshot,
): boolean {
  const ended = unnoticedEndOf(job);
  if (ended === undefined) return false;
  const startAt = coordMeta.lastRealTurnStartAt !== undefined
    ? coordMeta.lastRealTurnStartAt
    : coordMeta.lastRealTurnAt;
  const endAt = coordMeta.lastRealTurnEndAt !== undefined
    ? coordMeta.lastRealTurnEndAt
    : coordMeta.lastRealTurnAt;

  // A fresh real turn started after the job finished.
  if (startAt !== null && startAt > ended) return true;

  // A foreground job launched by the coordinator inside that same real turn
  // and completed before that turn ended.
  if (
    job.session === coordinator
    && startAt !== null
    && endAt !== null
    && startAt <= job.startedAt
    && endAt >= ended
  ) {
    return true;
  }

  return false;
}

function effectiveUpgradeBaseline(now: number, explicit?: number): number {
  if (explicit !== undefined) return explicit;
  // In production (`now >= RECONCILER_STARTED_AT`), apply server boot baseline;
  // in synthetic-clock unit tests with small epoch timestamps, do not apply wall clock.
  return now >= RECONCILER_STARTED_AT ? RECONCILER_STARTED_AT : 0;
}

function notifyProjectStatusChanged(coordinator: string): void {
  try {
    noteStatusChanged(coordinator);
  } catch {
    // Non-fatal in isolated unit tests.
  }
}

/**
 * Reconcile one coordinator project against actual runtime state.
 * Never throws. Safe to run periodically.
 */
export async function reconcileProject(
  coordinator: string,
  now: number = Date.now(),
  deps: ProjectReconcilerDeps = {},
): Promise<ReconcileProjectResult> {
  const result: ReconcileProjectResult = {
    providerMismatchesFixed: [],
    drainedSessions: [],
    finishedJobsNotified: [],
    earlyWorkerExitsNotified: [],
    actionableWorkNotified: false,
  };
  const d = resolveDeps(deps);
  const upgradeBaseline = deps.upgradeBaselineMs ?? 0;

  let isProjectArchived = false;
  try {
    if (d.archived(coordinator)) {
      isProjectArchived = true;
      return result;
    }

    const workers = d.workers(coordinator);
    const project = d.projectState(coordinator);
    const { parkedWorkers, parkedThreadSeqs } = parkedWorkerSets(project);
    const liveWorkers = workers.filter((w) => !d.archived(w.worker));

    // 1. Reconcile any provider/runtime status mismatch first (coordinator + live workers).
    const allSessionIds = [coordinator, ...liveWorkers.map((w) => w.worker)];
    for (const sessionId of allSessionIds) {
      if (d.reconcileProviderTurn(sessionId)) {
        result.providerMismatchesFixed.push(sessionId);
        snapshotCache.delete(sessionId);
      }
    }

    const coordHasDecision = d.hasOpenDecision(coordinator);
    const justDrained = new Set<string>(d.justDrained ?? []);

    // 2. Drain stranded unread inbox rows on idle sessions — strictly gated on
    //    stop, pause, open decision and parked-thread checks.
    for (const sessionId of allSessionIds) {
      if (justDrained.has(sessionId)) continue;
      const rt = d.runtime(sessionId);
      if (rt === 'unknown') continue;
      const live = d.liveness(sessionId, rt);
      if (live.active) continue;
      if (d.circuitOpen(sessionId) || d.inFlight(sessionId)) continue;
      if (!d.queued(sessionId)) continue;

      const meta = d.sessionMeta(sessionId);
      const hasDecision = sessionId === coordinator ? coordHasDecision : d.hasOpenDecision(sessionId);
      const workerEntry = sessionId === coordinator ? null : liveWorkers.find((w) => w.worker === sessionId) ?? null;
      const parked = workerEntry !== null
        && (parkedWorkers.has(workerEntry.worker) || (workerEntry.thread !== null && parkedThreadSeqs.has(workerEntry.thread)));

      if (!canAutoDrainSession(sessionId, meta, hasDecision, parked, d.unreadRows(sessionId))) {
        continue;
      }

      await d.drain(sessionId);
      result.drainedSessions.push(sessionId);
      justDrained.add(sessionId);
      snapshotCache.delete(sessionId);
    }

    if (result.providerMismatchesFixed.length > 0 || result.drainedSessions.length > 0) {
      notifyProjectStatusChanged(coordinator);
    }

    // If the coordinator was just drained in this sweep (or in `reconcileAllProjects`),
    // never fall through using pre-drain idle state to enqueue a second wake.
    if (justDrained.has(coordinator)) {
      return result;
    }

    // Read fresh coordinator runtime + turn snapshot AFTER any reconciliation/drains.
    const coordRuntime = d.runtime(coordinator);
    const coordLive = coordRuntime === 'unknown'
      ? { active: false, pendingWork: false, processAlive: false }
      : d.liveness(coordinator, coordRuntime);
    const coordMeta = d.sessionMeta(coordinator);

    // If coordinator is busy, has unread items still pending, is circuit-broken,
    // manually stopped/paused, or waiting on an open decision card, do not enqueue
    // new reconciliation wakes on top.
    if (
      coordLive.active
      || coordLive.pendingWork
      || d.queued(coordinator)
      || d.inFlight(coordinator)
      || d.circuitOpen(coordinator)
      || coordHasDecision
      || coordMeta.manuallyStopped
      || coordMeta.userPaused
    ) {
      return result;
    }

    // Respect restart carry-on grace window so we don't race boot carry-on.
    if (coordMeta.restartCutOffAt !== null && now - coordMeta.restartCutOffAt < RESTART_SETTLE_GRACE_MS) {
      return result;
    }

    // Do not auto-wake projects that have no open unparked work and are explicitly finished.
    if (isProjectFinished(project)) {
      return result;
    }

    const closedThreadSeqs = new Set(project.closed.map((t) => t.seq));
    const openUnparkedThreads = project.open.filter((t) => !t.parked);

    // Precompute worker runtime snapshots once for Actions 3-5 (fresh after Step 2).
    const workersById = new Map<string, {
      state: WorkerState;
      runtime: WorkerRuntime;
      live: Liveness;
      queued: boolean;
      meta: SessionTurnSnapshot;
      parked: boolean;
      manuallyStopped: boolean;
      justDrained: boolean;
    }>();
    for (const w of liveWorkers) {
      const runtime = d.runtime(w.worker);
      const live = runtime === 'unknown'
        ? { active: false, pendingWork: false, processAlive: false }
        : d.liveness(w.worker, runtime);
      const queued = d.queued(w.worker);
      const meta = d.sessionMeta(w.worker);
      const parked = parkedWorkers.has(w.worker) || (w.thread !== null && parkedThreadSeqs.has(w.thread));
      workersById.set(w.worker, {
        state: w,
        runtime,
        live,
        queued,
        meta,
        parked,
        manuallyStopped: meta.manuallyStopped,
        justDrained: justDrained.has(w.worker),
      });
    }

    const jobs = d.jobs([coordinator, ...workers.map((w) => w.worker)], now);
    let enqueuedForCoordinator = false;
    const workersNotifiedByJob = new Set<string>();

    // 3. Cleanly finished tracked jobs that went unnoticed.
    for (const job of jobs) {
      if (isServiceJob(job)) continue;
      const ended = unnoticedEndOf(job);
      if (ended === undefined || job.abandoned) continue;
      if (now - ended < FINISHED_JOB_GRACE_MS) continue;
      if (now - ended >= RECONCILE_STALE_WINDOW_MS) continue;

      // On upgrade, avoid waking over historical finished jobs from before boot
      // (allow a short pre-boot lookback only when open unparked work exists).
      if (upgradeBaseline > 0 && ended < upgradeBaseline) {
        if (openUnparkedThreads.length === 0 || ended < upgradeBaseline - PRE_BOOT_JOB_GRACE_MS) {
          continue;
        }
      }

      if (coordinatorActedAfterJob(coordinator, job, coordMeta)) continue;

      let ownerWorker: WorkerState | null = null;
      if (job.session !== coordinator) {
        const info = workersById.get(job.session);
        if (!info || info.parked) continue;
        if (info.state.thread !== null && closedThreadSeqs.has(info.state.thread)) continue;
        ownerWorker = info.state;
        if (info.live.active || info.live.pendingWork || info.queued || info.justDrained) continue;
        if (info.state.phase !== 'working' && info.state.since >= ended) continue;
      }

      const deliveryId = `job-finished:${job.session}:${job.label}:${job.startedAt}`;
      if (d.alreadyQueued(coordinator, deliveryId)) continue;

      d.enqueue({
        sessionId: coordinator,
        source: 'agent',
        sender: SENDER,
        text: finishedJobNoticeLine(job, ownerWorker),
        deliveryId,
      });
      logger.info('Finished tracked job went unnoticed; notified coordinator', {
        coordinator,
        jobSession: job.session,
        label: job.label,
        endedAt: ended,
      });
      result.finishedJobsNotified.push(job.label);
      if (ownerWorker) workersNotifiedByJob.add(ownerWorker.worker);
      enqueuedForCoordinator = true;
    }

    // 4. Dispatched workers that exited/stopped early without reporting or asking.
    for (const info of workersById.values()) {
      const { state, runtime, live, queued, meta, parked } = info;
      if (parked || info.justDrained) continue;
      if (workersNotifiedByJob.has(state.worker)) continue;
      if (state.phase !== 'working') continue;
      if (state.thread !== null && closedThreadSeqs.has(state.thread)) continue;
      if (runtime === 'unknown') continue;
      if (live.active || live.pendingWork || queued) continue;
      if (d.circuitOpen(state.worker)) continue;
      if (meta.manuallyStopped) continue;
      if (meta.restartCutOffAt !== null && now - meta.restartCutOffAt < RESTART_SETTLE_GRACE_MS) continue;

      const lastActivity = meta.lastEventAt ?? state.since;
      if (now - lastActivity < EARLY_EXIT_GRACE_MS) continue;
      if (now - state.since < EARLY_EXIT_GRACE_MS) continue;
      if (now - lastActivity >= RECONCILE_STALE_WINDOW_MS) continue;
      if (upgradeBaseline > 0 && lastActivity < upgradeBaseline) continue;

      if (hasRecentWorkerStopOrAbandonNotice(coordinator, state.worker, state.since)) continue;

      const deliveryId = `worker-exited:${state.worker}:${state.since}`;
      if (d.alreadyQueued(coordinator, deliveryId)) continue;

      d.enqueue({
        sessionId: coordinator,
        source: 'agent',
        sender: SENDER,
        text: earlyWorkerExitLine(state, meta.exitSummary),
        deliveryId,
      });
      logger.info('Dispatched worker stopped without reporting; notified coordinator', {
        coordinator,
        worker: state.worker,
        exitSummary: meta.exitSummary,
      });
      result.earlyWorkerExitsNotified.push(state.worker);
      enqueuedForCoordinator = true;
    }

    // 5. Open actionable work with no executor (only when nothing else is active, armed, waiting on a verified wake or user, concluded/paused by story, or already notified above).
    if (!enqueuedForCoordinator && !isStoryConcludedOrPaused(project)) {
      const roster = liveWorkers.map((w) => w.worker);
      const anyActiveWorker = [...workersById.values()].some(
        (info) => !info.parked && (info.live.active || info.live.pendingWork || info.queued || info.justDrained),
      );
      const anyRunningJob = jobs.some((job) => !isServiceJob(job) && endedAt(job) === undefined);
      const anyVerifiedRestartWait = [...workersById.values()].some(
        (info) => !info.parked
          && info.state.phase === 'reported'
          && Boolean(info.state.waitingOn)
          && !info.state.workedSinceReport
          && classifyWait(info.state.waitingOn!, [coordinator, ...roster]).kind === 'restart',
      );
      const anyNeedsYouThread = project.open.some((thread) => isNeedsYou(thread));
      const coordLastActive = coordMeta.lastRealTurnAt ?? coordMeta.lastEventAt;
      const withinGrace = coordLastActive !== null && now - coordLastActive < ACTIONABLE_GRACE_MS;
      const tooStale = coordLastActive !== null && now - coordLastActive >= RECONCILE_STALE_WINDOW_MS;

      if (!anyActiveWorker && !anyRunningJob && !anyVerifiedRestartWait && !anyNeedsYouThread && !withinGrace && !tooStale) {
        const freshAttention = project.attention.filter((item) => {
          if (upgradeBaseline > 0 && item.at < upgradeBaseline && (coordLastActive === null || coordLastActive < upgradeBaseline)) {
            return false;
          }
          const status = readDeliveryStatusLike(coordinator, `reconcile-attention:${coordinator}:%|${item.seq}|%`);
          return status.state === 'none';
        });

        if (freshAttention.length > 0) {
          const seqKey = freshAttention.map((a) => a.seq).sort((a, b) => a - b).join('|');
          const deliveryId = `reconcile-attention:${coordinator}:|${seqKey}|`;
          if (!d.alreadyQueued(coordinator, deliveryId)) {
            const summary = freshAttention
              .slice(0, 3)
              .map((a) => `${a.worker} [${a.seq}] (${a.kind})`)
              .join(', ');
            d.enqueue({
              sessionId: coordinator,
              source: 'coordination-check',
              text: actionableWorkReconcileLine('attention', summary),
              deliveryId,
            });
            logger.info('Unaddressed worker attention with idle coordinator; queued reconciliation', {
              coordinator,
              attentionCount: freshAttention.length,
            });
            result.actionableWorkNotified = true;
            enqueuedForCoordinator = true;
          }
        } else {
          const actionableThreads = project.open.filter((thread) => {
            if (!isThreadActionableWithoutExecutor(thread, workersById)) return false;
            if (upgradeBaseline > 0) {
              const latestActivity = Math.max(thread.waitingSince, coordLastActive ?? 0);
              if (latestActivity < upgradeBaseline) return false;
            }
            const status = threadAssignmentDeliveryStatus(coordinator, thread, jobs, workersById, project.attention, d);
            return status.state === 'none';
          });

          if (actionableThreads.length > 0) {
            const keys = actionableThreads.map((thread) => actionableThreadKey(thread)).sort();
            const deliveryId = `reconcile-actionable:${coordinator}:|${keys.join('|')}|`;
            if (!d.alreadyQueued(coordinator, deliveryId)) {
              const summary = actionableThreads
                .slice(0, 3)
                .map((t) => `[${t.seq}] ${t.label ?? t.text}${t.nextAction ? ` (next: ${t.nextAction})` : ''}`)
                .join('; ');
              d.enqueue({
                sessionId: coordinator,
                source: 'coordination-check',
                text: actionableWorkReconcileLine('threads', summary),
                deliveryId,
              });
              logger.info('Open actionable threads with no executor; queued reconciliation', {
                coordinator,
                threads: actionableThreads.map((t) => t.seq),
              });
              result.actionableWorkNotified = true;
              enqueuedForCoordinator = true;
            }
          }
        }
      }
    }

    if (enqueuedForCoordinator) {
      await d.drain(coordinator);
      if (!result.drainedSessions.includes(coordinator)) {
        result.drainedSessions.push(coordinator);
      }
      snapshotCache.delete(coordinator);
      notifyProjectStatusChanged(coordinator);
    }
  } catch (err) {
    logger.error('Project reconciliation failed', err, { coordinator });
  } finally {
    if (!isProjectArchived) {
      // Push session-status-changed when a time-based transition (e.g. a wait
      // crossing its grace period into a stall) changes the project's progress
      // signal without emitting any turn/session lifecycle event.
      maybeNotifyProgressChanged(coordinator, now, { ...deps, upgradeBaselineMs: upgradeBaseline });
    }
  }

  return result;
}

/** Coordinators with any recent project, worker or turn activity (including projects without workers). */
export function activeProjects(sinceMs: number): string[] {
  return coordinatorsWithEventsSince(
    ['worker:reported', 'worker:started', 'worker:answered', 'project:noted', 'turn:end', 'input:sent'],
    sinceMs,
  );
}

/**
 * Periodic server sweep: reconciles provider/runtime mismatches across all live
 * sessions, drains stranded unread inboxes (gated by stop/pause/decision/parked
 * checks), and reconciles all recently active coordinator projects.
 */
export async function reconcileAllProjects(
  now: number = Date.now(),
  deps: ProjectReconcilerDeps = {},
): Promise<void> {
  const d = resolveDeps(deps);
  const drainedInSweep = new Set<string>();
  const upgradeBaselineMs = effectiveUpgradeBaseline(now, deps.upgradeBaselineMs);

  try {
    // Reconcile any live session (even non-projects) whose log disagrees with its provider.
    if (d.manager) {
      for (const sessionId of d.manager.getSessionIds()) {
        if (d.reconcileProviderTurn(sessionId)) {
          snapshotCache.delete(sessionId);
          logger.info('Periodic sweep reconciled provider turn mismatch', { sessionId });
        }
      }
    }

    // Drain any idle non-archived session with stranded unread inbox items,
    // respecting stop, pause, open-decision and parked-worker guards.
    for (const sessionId of sessionsWithUnreadInbox()) {
      if (d.archived(sessionId) || d.circuitOpen(sessionId) || d.inFlight(sessionId)) continue;
      const runtime = d.runtime(sessionId);
      if (runtime !== 'unknown' && d.liveness(sessionId, runtime).active) continue;

      const meta = d.sessionMeta(sessionId);
      const hasDecision = d.hasOpenDecision(sessionId);
      const parked = isWorkerParkedInParent(sessionId, d);
      if (!canAutoDrainSession(sessionId, meta, hasDecision, parked, d.unreadRows(sessionId))) {
        continue;
      }

      await d.drain(sessionId);
      drainedInSweep.add(sessionId);
      snapshotCache.delete(sessionId);
    }

    // Reconcile every recently active coordinator project.
    for (const coordinator of activeProjects(now - ACTIVE_WINDOW_MS)) {
      await reconcileProject(coordinator, now, {
        ...deps,
        justDrained: drainedInSweep,
        upgradeBaselineMs,
      });
    }
  } catch (err) {
    logger.error('Periodic project reconciliation sweep failed', err);
  }
}

/**
 * Event-driven hook called when a managed job finishes cleanly via
 * `POST /api/conv/:id/jobs/finish`. Notifies status subscribers immediately,
 * then waits `FINISHED_JOB_GRACE_MS` so any live foreground turn or worker
 * report naturally consumes it first before reconciling the coordinator.
 */
export function scheduleFinishedJobReconcile(
  sessionId: string,
  delayMs: number = FINISHED_JOB_GRACE_MS,
): void {
  const resolveCoordinator = (): string | null => {
    const conv = ConversationService.getInstance().getConversation(sessionId);
    const coordinator = conv?.coordinator ? sessionId : conv?.pickedUpFrom ?? null;
    if (!coordinator) return null;
    return ConversationService.getInstance().getConversation(coordinator)?.coordinator ? coordinator : null;
  };

  const immediateCoordinator = resolveCoordinator();
  if (immediateCoordinator) notifyProjectStatusChanged(immediateCoordinator);

  const timer = setTimeout(() => {
    void (async () => {
      const coordinator = resolveCoordinator();
      if (!coordinator) return;
      await reconcileProject(coordinator);
    })().catch((err) => {
      logger.warn('Scheduled finished-job reconciliation failed', {
        sessionId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, delayMs);
  timer.unref?.();
}

function stallWakeFromDelivery(
  delivery: DeliveryRecordStatus,
  canAutoWake: boolean,
): { wake: ProjectStallWakeState; recoverable: boolean; sentAt?: number } {
  if (delivery.state === 'sent') {
    return {
      wake: 'sent',
      recoverable: false,
      ...(Number.isFinite(delivery.at) ? { sentAt: delivery.at } : {}),
    };
  }
  if (delivery.state === 'queued' && canAutoWake) {
    return { wake: 'pending', recoverable: true };
  }
  if (canAutoWake) {
    return { wake: 'pending', recoverable: true };
  }
  return { wake: 'none', recoverable: false };
}

function oldestUnreadTimestamp(rows: readonly InboxRow[]): number | undefined {
  let min: number | undefined;
  for (const row of rows) {
    if (RIDE_ALONG_SOURCES.includes(row.source)) continue;
    const ts = Date.parse(row.created_at);
    if (Number.isFinite(ts) && (min === undefined || ts < min)) min = ts;
  }
  return min;
}

function oldestUncertainTimestamp(sessionId: string): number | undefined {
  try {
    const rows = uncertainInboxReservations(sessionId);
    let min: number | undefined;
    for (const row of rows) {
      const ts = Date.parse(row.reserved_at ?? row.created_at);
      if (Number.isFinite(ts) && (min === undefined || ts < min)) min = ts;
    }
    return min;
  } catch {
    return undefined;
  }
}

/**
 * Compute the single UI-safe progress signal for a coordinator project, using
 * the exact same runtime-truth rules as `reconcileProject`. Returns null for
 * non-coordinator sessions.
 */
export function readProjectProgress(
  coordinator: string,
  now: number = Date.now(),
  deps: ProjectReconcilerDeps = {},
): ProjectProgressSignal | null {
  const conv = ConversationService.getInstance().getConversation(coordinator);
  if (!conv?.coordinator) return null;

  const d = resolveDeps(deps);
  const upgradeBaseline = effectiveUpgradeBaseline(now, deps.upgradeBaselineMs);

  // Per-call memoized liveness so `unarmedWaitReason` never re-reads a worker.
  const memoLiveness = new Map<string, Liveness>();
  const getLiveness = (sessionId: string, runtime: WorkerRuntime): Liveness => {
    if (runtime === 'unknown') return { active: false, pendingWork: false, processAlive: false };
    const cached = memoLiveness.get(sessionId);
    if (cached) return cached;
    const live = d.liveness(sessionId, runtime);
    memoLiveness.set(sessionId, live);
    return live;
  };

  const project = d.projectState(coordinator);
  const workers = d.workers(coordinator).filter((w) => !d.archived(w.worker));
  const { parkedWorkers, parkedThreadSeqs } = parkedWorkerSets(project);
  const roster = workers.map((w) => w.worker);
  const everyThread = [...project.open, ...project.closed];
  const closedThreadSeqs = new Set(project.closed.map((t) => t.seq));

  const coordRuntime = d.runtime(coordinator);
  const coordLive = getLiveness(coordinator, coordRuntime);
  const coordMeta = d.sessionMeta(coordinator);
  const coordMismatch = d.providerMismatch(coordinator);
  const coordActive = coordLive.active && !coordMismatch;
  const coordCircuitOpen = d.circuitOpen(coordinator);
  const coordManuallyPaused = coordMeta.manuallyStopped || coordMeta.userPaused;
  const coordCanAutoWake = !coordManuallyPaused && !coordCircuitOpen;

  const waits: ProjectWaitDetail[] = [];
  const stalls: ProjectStallReason[] = [];
  const active: ProjectActiveItem[] = [];
  let activeWorkers = 0;
  let activeJobs = 0;
  const workingSinceCandidates: number[] = [];

  if (coordActive) {
    active.push({ kind: 'coordinator' });
    const startAt = coordMeta.lastRealTurnStartAt ?? coordMeta.lastEventAt;
    if (startAt !== null) workingSinceCandidates.push(startAt);
  }

  if (coordMismatch) {
    const wake: ProjectStallWakeState = coordCanAutoWake ? 'pending' : 'none';
    stalls.push({
      kind: 'runtime_mismatch',
      summary: 'Session looks active in the log while the provider has no active turn',
      recoverable: wake === 'pending',
      wake,
      ...(coordMeta.lastEventAt !== null ? { since: coordMeta.lastEventAt } : {}),
    });
  }

  const coordUncertain = d.uncertainCount(coordinator);
  if (coordUncertain > 0) {
    const since = oldestUncertainTimestamp(coordinator);
    stalls.push({
      kind: 'uncertain_delivery',
      summary: `${coordUncertain} held message${coordUncertain === 1 ? '' : 's'} need confirmation before continuing`,
      recoverable: false,
      wake: 'none',
      ...(since !== undefined ? { since } : {}),
    });
  }

  if (coordCircuitOpen) {
    const openedAt = retryCircuitState(coordinator)?.openedAt;
    stalls.push({
      kind: 'retry_circuit_open',
      summary: 'Automatic delivery paused after repeated failures',
      recoverable: false,
      wake: 'none',
      ...(typeof openedAt === 'number' ? { since: openedAt } : {}),
    });
  }

  const coordQueued = d.queued(coordinator);
  const coordUnreadRows = coordQueued ? d.unreadRows(coordinator) : [];
  const coordUnreadSince = oldestUnreadTimestamp(coordUnreadRows);
  const coordHasDecisionCard = d.hasOpenDecision(coordinator);
  const coordCanDrainQueued = coordQueued
    && !coordActive
    && !coordCircuitOpen
    && canAutoDrainSession(coordinator, coordMeta, coordHasDecisionCard, false, coordUnreadRows);

  if (coordQueued && !coordActive && coordCircuitOpen) {
    stalls.push({
      kind: 'unread_inbox_stuck',
      summary: 'Unread updates are waiting while automatic delivery is paused',
      recoverable: false,
      wake: 'none',
      ...(coordUnreadSince !== undefined ? { since: coordUnreadSince } : {}),
    });
  } else if (coordCanDrainQueued) {
    waits.push({
      what: 'Queued report or update',
      resumesBy: 'inbox_delivery',
      mechanism: 'inbox delivery runs',
      automatic: true,
      ...(coordUnreadSince !== undefined ? { since: coordUnreadSince } : {}),
    });
  }

  if (coordLive.pendingWork && !coordActive) {
    const coordSnap = readCachedSessionSnapshot(coordinator);
    if (coordSnap.pendingWork === 'scheduled_wakeup') {
      waits.push({
        what: 'Scheduled check-in',
        resumesBy: 'scheduled_wakeup',
        mechanism: 'scheduled wakeup timer fires',
        automatic: true,
        ...(coordMeta.lastEventAt !== null ? { since: coordMeta.lastEventAt } : {}),
      });
    } else if (coordSnap.pendingWork || coordLive.pendingWork) {
      waits.push({
        what: 'Background task in coordinator session',
        resumesBy: 'background_task',
        mechanism: 'background task completes',
        automatic: true,
        ...(coordMeta.lastEventAt !== null ? { since: coordMeta.lastEventAt } : {}),
      });
    }
  }

  // Tracked jobs (running, waiting, stalled, failed). Read before workers/threads
  // so thread waits and assignment-reconcile checks can inspect them too.
  const jobs = d.jobs([coordinator, ...workers.map((w) => w.worker)], now);
  const runningJobSessions = new Set<string>();
  for (const job of jobs) {
    if (isServiceJob(job)) continue;
    if (endedAt(job) === undefined) {
      runningJobSessions.add(job.session);
      if (needsLook(job, now)) {
        const stallAt = quietSince(job);
        const delivery = readDeliveryStatus(coordinator, `job-stall:${job.session}:${job.label}:${stallAt}`);
        const wakeInfo = stallWakeFromDelivery(delivery, coordCanAutoWake);
        stalls.push({
          kind: 'job_stalled',
          summary: `Job "${job.label}" appears stalled`,
          ...wakeInfo,
          since: stallAt,
          jobLabel: job.label,
        });
      } else if (job.waiting) {
        waits.push({
          what: job.waiting,
          resumesBy: 'job_completion',
          mechanism: `tracked job "${job.label}" finishes`,
          automatic: true,
          since: job.movedAt || job.startedAt,
          jobLabel: job.label,
        });
      } else {
        activeJobs += 1;
        active.push({ kind: 'job', jobLabel: job.label });
        workingSinceCandidates.push(job.startedAt);
      }
    }
  }
  /**
   * Whether no agent has a failure in hand. One has it when it is at work or
   * about to be, when whoever ran the job has reported or asked since it knew,
   * or when somebody who was told finished a turn after that. A turn that was
   * stopped or ended in an error dealt with nothing, and neither did one of an
   * agent that never heard of it.
   */
  const isUnattended = (failed: JobProgress, wake: ProjectStallWakeState, told: { who: string; at: number }[]): boolean => {
    const ended = endedAt(failed) ?? failed.reportedAt;
    // Being told and starting the turn that reads it are two moments.
    if (wake === 'pending' || now - Math.max(ended, ...told.map(({ at }) => at)) < EARLY_EXIT_GRACE_MS) return false;
    if (coordActive || coordLive.pendingWork) return false;
    // Stopping an agent stops what it was running, which is no failure.
    if (failed.stopped?.startsWith('Stopped by ') && d.sessionMeta(failed.session).manuallyStopped) return false;
    const worker = workers.find((w) => w.worker === failed.session);
    if (worker) {
      // Put aside on purpose, with whatever became of it.
      if (parkedWorkers.has(worker.worker) || (worker.thread !== null && parkedThreadSeqs.has(worker.thread))) return false;
      // It has the exit code of a job it ran itself, and hears of one it left running.
      const knew = failed.background === undefined ? ended : told.find(({ who }) => who === worker.worker)?.at ?? Infinity;
      if (worker.phase !== 'working' && worker.since >= knew) return false;
      const live = getLiveness(worker.worker, d.runtime(worker.worker));
      if ((live.active && !d.providerMismatch(worker.worker)) || live.pendingWork) return false;
    }
    return !told.some(({ who, at }) => (d.sessionMeta(who).lastCleanTurnEndAt ?? 0) >= at);
  };
  for (const failed of unhandledFailures(jobs, now, true)) {
    if (isServiceJob(failed)) continue;
    // Whoever left a job running is told how it ended. The coordinator is told of the rest, and of that too when its worker can't be (job-stall-watch.ts).
    const inBackground = failed.background !== undefined, id = `${failed.session}:${failed.label}:${failed.startedAt}`;
    const { manuallyStopped, userPaused } = d.sessionMeta(failed.session);
    const own = inBackground ? stallWakeFromDelivery(readDeliveryStatus(failed.session, `job-ended:${id}`), !manuallyStopped && !userPaused && !d.circuitOpen(failed.session)) : null;
    const toCoordinator = readDeliveryStatus(coordinator, `job-failed:${id}`);
    const notices = [
      ...(own ? [{ who: failed.session, ...own }] : []),
      // It gets none about its own, nor about one whose worker has read that it failed.
      ...(!own || (failed.session !== coordinator && (own.wake !== 'sent' || toCoordinator.state !== 'none')) ? [{ who: coordinator, ...stallWakeFromDelivery(toCoordinator, coordCanAutoWake) }] : []),
    ];
    const { who: _who, ...wakeInfo } = notices.find(({ wake }) => wake === 'pending') ?? notices.find(({ wake }) => wake === 'sent') ?? notices[0];
    const unattended = isUnattended(failed, wakeInfo.wake, notices.flatMap(({ who, sentAt }) => (sentAt === undefined ? [] : [{ who, at: sentAt }])));
    // Its own session hears of it, so it is only in the way when that comes to nothing.
    if (inBackground && !unattended) continue;
    stalls.push({
      kind: 'job_failed',
      summary: `Job "${failed.label}" failed (exit ${failed.exitCode})`,
      ...wakeInfo,
      since: endedAt(failed) ?? failed.reportedAt,
      jobLabel: failed.label,
      session: failed.session,
      ...(unattended ? { unattended: true } : {}),
    });
  }

  const workersById = new Map<string, {
    state: WorkerState;
    live: Liveness;
    queued: boolean;
    meta: SessionTurnSnapshot;
    manuallyStopped: boolean;
  }>();
  const userWaitRe = new RegExp(
    `\\b(${userName().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|you|your|user|decision|decide|approval|approve|go-ahead|sign-off)\\b`,
    'i',
  );

  for (const w of workers) {
    const parked = parkedWorkers.has(w.worker) || (w.thread !== null && parkedThreadSeqs.has(w.thread));
    if (parked) continue;

    const rt = d.runtime(w.worker);
    const live = getLiveness(w.worker, rt);
    const queued = d.queued(w.worker);
    const meta = d.sessionMeta(w.worker);
    const workerMismatch = d.providerMismatch(w.worker);
    const workerActive = live.active && !workerMismatch;
    workersById.set(w.worker, {
      state: w,
      live: { ...live, active: workerActive },
      queued,
      meta,
      manuallyStopped: meta.manuallyStopped,
    });

    if (workerMismatch) {
      const wake: ProjectStallWakeState = coordCanAutoWake ? 'pending' : 'none';
      stalls.push({
        kind: 'runtime_mismatch',
        summary: `Worker ${w.worker} looks active while its provider has no active turn`,
        recoverable: wake === 'pending',
        wake,
        ...(meta.lastEventAt !== null ? { since: meta.lastEventAt } : {}),
        worker: w.worker,
      });
    } else if (workerActive) {
      activeWorkers += 1;
      active.push({ kind: 'worker', worker: w.worker });
      workingSinceCandidates.push(meta.lastRealTurnStartAt ?? w.since);
    } else if (d.circuitOpen(w.worker)) {
      const openedAt = retryCircuitState(w.worker)?.openedAt;
      stalls.push({
        kind: 'retry_circuit_open',
        summary: `Worker ${w.worker} hit repeated failures`,
        recoverable: false,
        wake: 'none',
        ...(typeof openedAt === 'number' ? { since: openedAt } : {}),
        worker: w.worker,
      });
    } else if (w.phase === 'reported' && w.waitingOn && !w.workedSinceReport) {
      const unarmed = unarmedWaitReason(coordinator, w, roster, {
        runtime: d.runtime,
        liveness: getLiveness,
        queued: d.queued,
      });
      if (unarmed) {
        const reportSeq = latestReportSeqForWorker(coordinator, w.worker);
        const escalated = reportSeq !== null
          ? readDeliveryStatus(coordinator, `unarmed-wait-coordinator:${coordinator}:${reportSeq}`)
          : ({ state: 'none' } as DeliveryRecordStatus);
        const wakeInfo = stallWakeFromDelivery(escalated, coordCanAutoWake);
        stalls.push({
          kind: 'unarmed_wait',
          summary: `Worker ${w.worker} is waiting on ${w.waitingOn}, but nothing will wake it`,
          ...wakeInfo,
          since: w.since,
          worker: w.worker,
        });
      } else {
        const classified = classifyWait(w.waitingOn, [coordinator, ...roster]);
        if (classified.kind === 'restart') {
          waits.push({
            what: w.waitingOn,
            resumesBy: 'server_restart',
            mechanism: 'wakes on server restart',
            automatic: true,
            since: w.since,
            worker: w.worker,
          });
        } else if (classified.kind === 'worker') {
          waits.push({
            what: w.waitingOn,
            resumesBy: 'worker_report',
            mechanism: 'resumes when the other worker reports',
            automatic: true,
            since: w.since,
            worker: w.worker,
          });
        } else if (live.pendingWork) {
          const wSnap = readCachedSessionSnapshot(w.worker);
          const isWakeup = wSnap.pendingWork === 'scheduled_wakeup';
          waits.push({
            what: w.waitingOn,
            resumesBy: isWakeup ? 'scheduled_wakeup' : 'background_task',
            mechanism: isWakeup ? 'scheduled wakeup timer fires' : 'resumes when armed task completes',
            automatic: true,
            since: w.since,
            worker: w.worker,
          });
        } else if (classified.kind === 'exempt' && userWaitRe.test(w.waitingOn)) {
          waits.push({
            what: w.waitingOn,
            resumesBy: 'user_action',
            mechanism: 'waiting for user input',
            automatic: false,
            since: w.since,
            worker: w.worker,
          });
        } else {
          waits.push({
            what: w.waitingOn,
            resumesBy: 'external_dependency',
            mechanism: 'no automatic wake; waiting for handoff',
            automatic: false,
            since: w.since,
            worker: w.worker,
          });
        }
      }
    } else if (
      w.phase === 'working'
      && !live.pendingWork
      && !queued
      && !meta.manuallyStopped
      && rt !== 'unknown'
      && (w.thread === null || !closedThreadSeqs.has(w.thread))
    ) {
      const lastAt = meta.lastEventAt ?? w.since;
      if (now - lastAt >= EARLY_EXIT_GRACE_MS && now - w.since >= EARLY_EXIT_GRACE_MS) {
        const delivery = readDeliveryStatus(coordinator, `worker-exited:${w.worker}:${w.since}`);
        const eligibleForWake = coordCanAutoWake
          && !isProjectFinished(project)
          && (upgradeBaseline === 0 || lastAt >= upgradeBaseline)
          && now - lastAt < RECONCILE_STALE_WINDOW_MS;
        const wakeInfo = stallWakeFromDelivery(delivery, eligibleForWake);
        stalls.push({
          kind: 'worker_exited_unreported',
          summary: `Worker ${w.worker} stopped without reporting (${meta.exitSummary})`,
          ...wakeInfo,
          since: lastAt,
          worker: w.worker,
        });
      }
    } else if (live.pendingWork) {
      const wSnap = readCachedSessionSnapshot(w.worker);
      const isWakeup = wSnap.pendingWork === 'scheduled_wakeup';
      waits.push({
        what: w.task,
        resumesBy: isWakeup ? 'scheduled_wakeup' : 'background_task',
        mechanism: isWakeup
          ? `worker ${w.worker} scheduled wakeup fires`
          : `worker ${w.worker} finishes its background task`,
        automatic: true,
        since: meta.lastEventAt ?? w.since,
        worker: w.worker,
      });
    }
  }

  // Open threads: user waits (deduplicated with a linked decision card),
  // dependency/external waits, and executor-less ready threads.
  const openUnparked = project.open.filter((t) => !t.parked);
  const parkedThreadsList = project.open.filter((t) => t.parked);
  const parkedThreads = parkedThreadsList.length;
  const needsYouThreads = openUnparked.filter((t) => isNeedsYou(t));

  const cards = d.openDecisions(coordinator);
  // A card about a thread already listed is that thread's, not another wait.
  const cardsAlone = cards.filter((card) => !needsYouThreads.some((t) => t.seq === card.asked.thread));
  const needsYouCount = needsYouThreads.length + (cards.length > 0 ? cardsAlone.length : coordHasDecisionCard ? 1 : 0);

  const needsYouSinceCandidates: number[] = needsYouThreads.map((t) => t.waitingSince);
  needsYouSinceCandidates.push(...cardsAlone.map((card) => card.shownAt));

  for (const thread of openUnparked) {
    if (isNeedsYou(thread)) continue;
    if (thread.waitingOn) {
      if (thread.waitingOn.kind === 'worker') {
        const candidateWorkers = thread.waitingOn.worker
          ? [thread.waitingOn.worker]
          : thread.workers;
        const hasLiveWakeWorker = candidateWorkers.some((id) => {
          const info = workersById.get(id);
          return Boolean(
            (info && (info.live.active || info.live.pendingWork || info.queued))
            || runningJobSessions.has(id),
          );
        });
        if (hasLiveWakeWorker) {
          waits.push({
            what: waitWords(thread.waitingOn, everyThread),
            resumesBy: 'worker_report',
            mechanism: 'worker reports back',
            automatic: true,
            since: thread.waitingSince,
            ...(thread.waitingOn.worker ? { worker: thread.waitingOn.worker } : {}),
            threadSeq: thread.seq,
          });
        } else {
          waits.push({
            what: waitWords(thread.waitingOn, everyThread),
            resumesBy: 'external_dependency',
            mechanism: 'no active worker will wake this automatically',
            automatic: false,
            since: thread.waitingSince,
            ...(thread.waitingOn.worker ? { worker: thread.waitingOn.worker } : {}),
            threadSeq: thread.seq,
          });
        }
      } else {
        waits.push({
          what: waitWords(thread.waitingOn, everyThread),
          resumesBy: 'external_dependency',
          mechanism: `no automatic wake; waiting on ${thread.waitingOn.kind}`,
          automatic: false,
          since: thread.waitingSince,
          threadSeq: thread.seq,
        });
      }
    } else if (thread.owner?.kind === 'external') {
      waits.push({
        what: `${thread.label ?? thread.text} (${thread.owner.who})`,
        resumesBy: 'external_dependency',
        mechanism: `no automatic wake; waiting on ${thread.owner.who}`,
        automatic: false,
        since: thread.waitingSince,
        threadSeq: thread.seq,
      });
    }
  }

  // Flag open actionable work with no executor — aligned with Action 5 in
  // `reconcileProject` so running jobs (including `job.waiting`), armed
  // background tasks / scheduled wakeups, queued worker input, and other
  // verified automatic waits never emit a false `actionable_without_executor`.
  const anyRunningJob = runningJobSessions.size > 0;
  const anyArmedOrQueuedWorker = [...workersById.values()].some(
    (info) => info.live.active || info.live.pendingWork || info.queued,
  );
  const anyVerifiedAutomaticWait = waits.some((w) => w.automatic);
  const inRestartSettle = coordMeta.restartCutOffAt !== null && now - coordMeta.restartCutOffAt < RESTART_SETTLE_GRACE_MS;
  if (
    !coordActive
    && !coordLive.pendingWork
    && !d.inFlight(coordinator)
    && activeWorkers === 0
    && !anyArmedOrQueuedWorker
    && activeJobs === 0
    && !anyRunningJob
    && !anyVerifiedAutomaticWait
    && needsYouCount === 0
    && !coordManuallyPaused
    && !coordCanDrainQueued
    && !inRestartSettle
    && !isProjectFinished(project)
    && !isStoryConcludedOrPaused(project)
  ) {
    const actionableThreads = openUnparked.filter((t) => isThreadActionableWithoutExecutor(t, workersById));
    const lastActive = coordMeta.lastRealTurnAt ?? coordMeta.lastEventAt;
    if (actionableThreads.length > 0 && (lastActive === null || now - lastActive >= ACTIONABLE_GRACE_MS)) {
      const first = actionableThreads[0];
      const delivery = threadAssignmentDeliveryStatus(coordinator, first, jobs, workersById, project.attention, d);
      const eligibleByUpgrade = upgradeBaseline === 0
        || Math.max(first.waitingSince, lastActive ?? 0) >= upgradeBaseline;
      const withinStaleWindow = lastActive === null || now - lastActive < RECONCILE_STALE_WINDOW_MS;
      const wakeInfo = stallWakeFromDelivery(delivery, coordCanAutoWake && eligibleByUpgrade && withinStaleWindow);
      stalls.push({
        kind: 'actionable_without_executor',
        summary: `Ready thread "${first.label ?? first.text}" has no active worker or job`,
        ...wakeInfo,
        since: first.waitingSince,
        threadSeq: first.seq,
      });
    }
  }

  const pausedSince = coordManuallyPaused
    ? (coordMeta.stoppedAt ?? coordMeta.userPausedAt ?? coordMeta.lastEventAt)
    : parkedThreadsList.reduce<number | null>((min, t) => {
        const at = t.parked?.at;
        if (typeof at !== 'number') return min;
        return min === null || at < min ? at : min;
      }, null);

  const finishedSince = project.closed.reduce<number | null>((max, t) => {
    const at = t.closedAt ?? t.updatedAt;
    return max === null || at > max ? at : max;
  }, null) ?? coordMeta.lastRealTurnEndAt ?? coordMeta.lastEventAt;

  return deriveProjectProgressSignal({
    coordinatorActive: coordActive,
    activeWorkers,
    activeJobs,
    active,
    waits,
    stalls,
    needsYouCount,
    parkedThreads,
    openUnparkedThreads: openUnparked.length,
    closedThreads: project.closed.length,
    hasOutcome: Boolean(project.outcome),
    manuallyPaused: coordManuallyPaused,
    recoveryPending: coordCanDrainQueued,
    phaseSince: {
      working: workingSinceCandidates.length > 0 ? Math.min(...workingSinceCandidates) : null,
      needsYou: needsYouSinceCandidates.length > 0 ? Math.min(...needsYouSinceCandidates) : null,
      paused: pausedSince,
      finished: finishedSince,
      idle: coordMeta.lastRealTurnEndAt ?? coordMeta.lastEventAt,
    },
  });
}
