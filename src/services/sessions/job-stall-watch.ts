/**
 * Telling a coordinator when a job in its Running list stops moving
 * (2026-10-10, thread 36890; Jason: "feels like the coordinator should be
 * aware if jobs just stop or stall"). The panel already turns a stalled job
 * amber, but only someone looking at it sees that. Each pass checks the live
 * jobs of every recently active coordinator against the same rule the panel
 * uses (`types/job-stall.ts`), and the first time a job is found stalled its
 * coordinator gets one line from the server. Nothing more while it stays
 * stalled; once it moves, the next stall gets its own line, since the line
 * is keyed by when the job last moved.
 *
 * Before that, a worker's open jobs are ended when the worker has stopped
 * working on them (2026-10-10, thread 38188): no turn running, nothing armed
 * or queued, and no `Waiting on:` in its last report. Every job Jason saw as
 * stalled in CK3's Running list that night was one of these, with no process
 * behind it. The job leaves Running as stopped (`job-progress.ts`) and the
 * coordinator gets one line. A worker that declared a wait keeps its jobs,
 * and the stall rule below still applies to them. So does a job whose own
 * process (`--pid`) is still running: its count is real, whoever watches it.
 *
 * A job that has not finished its first item in time, or whose count can't
 * be read, is reported the same way, in its own words.
 *
 * A job that fails (a non-zero exit under `lattice run`) gets one line too,
 * so the agent can find out why and restart it or mark it as failed. Jobs only shows how
 * work is going, so a failure nobody was told about sat there unread. A
 * failure its session already reran, within a minute of it ending, is left
 * alone: the worker has it in hand. One a worker left running in the
 * background is the worker's own to hear of (`job-ended-notice.ts`), and gets
 * the line only when the worker can't be woken to hear it.
 *
 * Left alone: finished and stopped jobs (they are not stuck, they ended), jobs
 * of a worker archived out of a live project (its coordinator is done with
 * it; a fixture project's workers are archived from the start, so there the
 * check still runs), jobs of workers on a parked thread, and jobs that last
 * moved over a day ago, whose stall long predates anyone acting on this line.
 */

import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { createLogger } from '../infrastructure/logger.js';
import { jobFailedLine, type JobOwner } from '../../types/job-failed-line.js';
import { cannotRead, hasStarted, isIndeterminateJob, needsLook, quietSince } from '../../types/job-stall.js';
import { endedAt, type JobProgress } from './job-progress.js';
import { processAlive } from './job-count.js';
import { jobWatch } from './job-watch.js';
import { readProjectState } from './project-state.js';
import { readSessionPauseState } from './auto-drain-guard.js';
import { drainInbox, enqueueInboxItem, hasUnreadInboxItems, isRetryCircuitOpen, unreadInboxItems } from './session-inbox.js';
import { ACTIVE_WINDOW_MS, activeCoordinators, alreadyQueued, isArchived, readLiveness } from './wait-watch.js';
import { readWorkerStates } from './worker-events.js';
import { readWorkerRuntime } from './worker-runtime.js';
import type { WorkerState } from '../../types/worker-events.js';
import { SERVER_SENDER } from '../../types/inbox.js';

const logger = createLogger('JobStallWatch');

const SENDER = SERVER_SENDER;

/** A job that last moved longer ago than this is not reported: its stall is old news. */
const STALE_STALL_MS = 24 * 60 * 60_000;

/** The line the coordinator gets. Exported for tests. */
export function jobStallLine(job: JobProgress, owner: JobOwner, now: number): string {
  const error = cannotRead(job);
  const what = error !== null
    ? `"${job.label}" can't read its count: ${error}`
    : isIndeterminateJob(job)
      ? `"${job.label}" has produced no output for ${minutes(now - quietSince(job))}`
      : !hasStarted(job)
      ? `"${job.label}" has not finished its first item ${minutes(now - job.startedAt)} after it started${job.each ? ` (its agent said one takes about ${minutes(job.each)})` : ''}${job.lastOutputAt ? `, and its command has printed nothing for ${minutes(now - quietSince(job))}` : ''}`
      : `"${job.label}" is at ${count(job.done)} of ${count(job.total)} and has not moved for ${minutes(now - job.movedAt)}${rhythm(job)}`;
  if (owner.kind === 'coordinator') return `A job you started is stuck: ${what}.`;
  const whose = `A job in Running is stuck: ${what}. It was started by ${owner.worker} (${owner.task}).`;
  return owner.stopped
    ? `${whose} Its worker has stopped: no turn is running and nothing is armed, so nobody is watching it unless you send it something.`
    : `${whose} Its worker is still running.`;
}

/** A failure retried within this long of ending was taken over by its session; the pass runs every minute. */
const RETRY_LEAD_MS = 60_000;

/** Failed under `lattice run`, not ended by the server or a Stop, not already rerun by its session, and not one its session is messaged about unless `withBackground`. Exported for tests. */
export function unhandledFailures(jobs: JobProgress[], now: number, withBackground = false): JobProgress[] {
  return jobs.filter((job) => {
    if ((job.background !== undefined && !withBackground) || job.abandoned || job.exitCode === undefined || job.exitCode === 0 || job.stopped === undefined) return false;
    const ended = endedAt(job) ?? job.reportedAt;
    if (now - ended >= STALE_STALL_MS) return false;
    return !jobs.some((other) => other !== job && other.session === job.session
      && other.startedAt > job.startedAt && other.startedAt >= ended - RETRY_LEAD_MS
      && ((job.command && other.command === job.command) || other.label.toLowerCase().startsWith(job.label.toLowerCase())));
  });
}

/**
 * When the server last told a coordinator that this run of a job stalled,
 * could not be read or failed: what Jobs shows as "Agent notified". Null
 * when it has not.
 *
 * Each prefix is a range of delivery ids (';' is the character after ':'), so
 * the index answers it. As LIKE it read all 41,628 inbox rows, about 12ms for
 * every failed or stalled job on every /api/jobs request: with two jobs
 * reporting and pages open that froze a busy server for a third of the time.
 */
export function jobNoticeAt(session: string, label: string, since: number): number | null {
  const lookup = DatabaseProvider.getInstance().getDb().prepare(
    `SELECT MAX(created_at) AS at FROM session_inbox
      WHERE delivery_id >= ? AND delivery_id < ? AND created_at >= ?`,
  );
  const from = new Date(since).toISOString();
  const times = ['job-stall', 'job-unreadable', 'job-failed'].flatMap((kind) => {
    const prefix = `${kind}:${session}:${label}`;
    const { at } = lookup.get(`${prefix}:`, `${prefix};`, from) as { at: string | null };
    return at ? [Date.parse(at)] : [];
  });
  return times.length > 0 ? Math.max(...times) : null;
}

/** " (it usually moves every 7 min)", from the measured moves. */
function rhythm(job: JobProgress): string {
  const moves = (job.samples ?? []).slice(1);
  return moves.length >= 2 ? ` (it usually moves every ${minutes((moves.at(-1)!.at - moves[0].at) / (moves.length - 1))})` : '';
}

/** Why the server ends a job whose worker stopped working on it; the panel shows it under the job. */
export const ABANDONED_REASON = 'Its worker stopped without finishing it';

/** The line the coordinator gets when it does. Exported for tests. */
export function jobAbandonedLine(job: JobProgress, worker: string, task: string): string {
  return `"${job.label}" left Running at ${count(job.done)} of ${count(job.total)}: ${worker} (${task}) ended its turn ` +
    'without finishing it, with nothing running or armed, no wait declared and no process of the job\'s running, so the server marked it stopped. ' +
    'If the job should go on, send the worker something.';
}

/**
 * Whether a worker's background job failed with nobody to hear of it: the
 * message is unread, and the worker was stopped or paused, or keeps failing, so
 * nothing will wake it. What went down with a worker that was stopped is no failure.
 */
function isUnheard(job: JobProgress): boolean {
  if (job.stopped?.startsWith('Stopped by ')) return false;
  const id = `job-ended:${job.session}:${job.label}:${job.startedAt}`;
  if (!unreadInboxItems(job.session).some((row) => row.delivery_id === id)) return false;
  const { manuallyStopped, userPaused } = readSessionPauseState(job.session);
  return manuallyStopped || userPaused || isRetryCircuitOpen(job.session);
}

/** Injection seams for tests. */
export interface JobStallDeps {
  jobs?: (sessions: string[]) => JobProgress[];
  workerStopped?: (worker: string) => boolean;
  abandon?: (job: JobProgress) => JobProgress | null;
  alive?: (pid: number) => boolean;
}

/** Whether the worker said in its last report that it is waiting on something, and has not worked since. */
function declaredWait(state: WorkerState): boolean {
  return state.phase === 'reported' && !state.workedSinceReport && Boolean(state.waitingOn);
}

/**
 * The running jobs whose worker has stopped working on them, with that
 * worker: it has no turn running, nothing armed or queued, and no wait
 * declared. The coordinator's own jobs are never among them, nor a job whose
 * own process is still running. Exported for tests.
 */
export function abandonedJobs(
  running: JobProgress[],
  workers: WorkerState[],
  stopped: (worker: string) => boolean,
  alive: (pid: number) => boolean = processAlive,
): Array<{ job: JobProgress; state: WorkerState }> {
  const asked = new Map<string, boolean>();
  return running.flatMap((job) => {
    const state = workers.find((worker) => worker.worker === job.session);
    if (!state || declaredWait(state)) return [];
    if (job.pid !== undefined && alive(job.pid)) return [];
    if (!asked.has(state.worker)) asked.set(state.worker, stopped(state.worker));
    return asked.get(state.worker) ? [{ job, state }] : [];
  });
}

function workerHasStopped(worker: string): boolean {
  const runtime = readWorkerRuntime(worker);
  if (runtime === 'unknown') return false;
  const live = readLiveness(worker, runtime);
  return !live.active && !live.pendingWork && !hasUnreadInboxItems(worker);
}

/**
 * Send the coordinator one line for each of its jobs that has newly stalled.
 * Returns the lines sent. Never throws.
 */
export async function checkJobStalls(coordinator: string, now: number = Date.now(), deps: JobStallDeps = {}): Promise<string[]> {
  const sent: string[] = [];
  try {
    const workers = readWorkerStates(coordinator);
    const store = jobWatch().store;
    const jobsOf = deps.jobs ?? ((sessions: string[]) => store.forSessions(sessions, now));
    const stoppedOf = deps.workerStopped ?? workerHasStopped;
    const abandon = deps.abandon ?? ((job: JobProgress) => store.abandon(job.session, job.label, ABANDONED_REASON, now));
    const all = jobsOf([coordinator, ...workers.map((state) => state.worker)]);
    const running = all.filter((job) => !job.finishedAt && !job.stopped);

    const left = new Set<JobProgress>();
    for (const { job, state } of abandonedJobs(running, workers, stoppedOf, deps.alive)) {
      if (!abandon(job)) continue;
      left.add(job);
      logger.info('A worker stopped without ending its job; ended it', { coordinator, session: job.session, label: job.label });
      const deliveryId = `job-abandoned:${job.session}:${job.label}:${job.startedAt}`;
      // A job quiet for over a day is cleared without a line: nobody is waiting on it.
      if (now - job.movedAt >= STALE_STALL_MS || alreadyQueued(coordinator, deliveryId)) continue;
      const text = jobAbandonedLine(job, state.worker, state.task);
      enqueueInboxItem({ sessionId: coordinator, source: 'agent', sender: SENDER, text, deliveryId });
      sent.push(text);
    }

    const live = running.filter((job) => !left.has(job) && needsLook(job, now) && now - quietSince(job) < STALE_STALL_MS);
    const failed = unhandledFailures(all, now, true)
      .filter((job) => job.background === undefined || (job.session !== coordinator && isUnheard(job)))
      .filter((job) => !alreadyQueued(coordinator, `job-failed:${job.session}:${job.label}:${job.startedAt}`));
    if (live.length === 0 && failed.length === 0) {
      if (sent.length > 0) await drainInbox(coordinator);
      return sent;
    }

    const project = readProjectState(coordinator);
    const parkedThreads = project.open.filter((thread) => thread.parked);
    const parked = new Set(parkedThreads.flatMap((thread) => [
      ...(thread.owner?.kind === 'worker' ? [thread.owner.worker] : []),
      ...(thread.workers ?? []),
    ]));
    const parkedSeqs = new Set(parkedThreads.map((thread) => thread.seq));
    const projectArchived = isArchived(coordinator);

    const ownerOf = (job: JobProgress): JobOwner | null => {
      if (job.session === coordinator) return { kind: 'coordinator' };
      const state = workers.find((worker) => worker.worker === job.session);
      if (!state) return null;
      if (parked.has(state.worker) || (state.thread !== null && parkedSeqs.has(state.thread))) return null;
      if (!projectArchived && isArchived(state.worker)) return null;
      return { kind: 'worker', worker: state.worker, task: state.task, stopped: stoppedOf(state.worker) };
    };

    for (const job of failed) {
      const owner = ownerOf(job);
      if (!owner) continue;
      // An unread message makes a worker look busy, but this one can't be woken to read it.
      const text = jobFailedLine(job, owner.kind === 'worker' && job.background !== undefined ? { ...owner, stopped: true } : owner);
      enqueueInboxItem({ sessionId: coordinator, source: 'agent', sender: SENDER, text, deliveryId: `job-failed:${job.session}:${job.label}:${job.startedAt}` });
      logger.info('A job failed; told its coordinator', { coordinator, session: job.session, label: job.label, exitCode: job.exitCode });
      sent.push(text);
    }

    for (const job of live) {
      const owner = ownerOf(job);
      if (!owner) continue;
      // Keyed by the last sign of life (move, or output for a job judged by output), or by when reads began failing, so each new stretch gets one line.
      const deliveryId = cannotRead(job) !== null
        ? `job-unreadable:${job.session}:${job.label}:${job.readError!.since}`
        : `job-stall:${job.session}:${job.label}:${quietSince(job)}`;
      if (alreadyQueued(coordinator, deliveryId)) continue;
      const text = jobStallLine(job, owner, now);
      enqueueInboxItem({ sessionId: coordinator, source: 'agent', sender: SENDER, text, deliveryId });
      logger.info('A job stalled; told its coordinator', { coordinator, session: job.session, label: job.label, movedAt: job.movedAt, quietSince: quietSince(job) });
      sent.push(text);
    }
    if (sent.length > 0) await drainInbox(coordinator);
  } catch (err) {
    logger.error('Checking for stalled jobs failed', err, { coordinator });
  }
  return sent;
}

/** The periodic pass: every recently active coordinator. */
export async function checkAllJobStalls(now: number = Date.now()): Promise<void> {
  for (const coordinator of activeCoordinators(now - ACTIVE_WINDOW_MS)) {
    await checkJobStalls(coordinator, now);
  }
}

function minutes(ms: number): string {
  const total = Math.max(1, Math.round(ms / 60_000));
  if (total < 90) return `${total} min`;
  return `${Math.round(total / 30) / 2} hours`;
}

function count(n: number): string {
  return n.toLocaleString('en-GB');
}
