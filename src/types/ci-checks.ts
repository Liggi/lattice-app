/**
 * What a job waiting on CI is waiting for, from the checks it waits on: the
 * check holding it up, and when the wait should end where recent runs give a
 * basis. Checks run in parallel, so the wait ends when the last one does.
 */

import type { JobPullCheck, JobPullRequest } from './jobs.js';

/** A healthy read is a minute old at most; one older than this, or one whose next read failed, is history. */
export const CHECKS_STALE_MS = 5 * 60_000;

export interface CiWaitSummary {
  failed: JobPullCheck[];
  running: JobPullCheck[];
  queued: JobPullCheck[];
  /** The check to name on the row: a failure first, else the running check expected to finish last, else a queued one. */
  holdup: JobPullCheck | null;
  /** Estimated end of the whole wait, only when every unfinished check is running, has a usual time and is within it. */
  endsAt: number | null;
  /** Whether the checks shown are no longer current. */
  stale: boolean;
  /** Only some of the checks were read, so the counts and bar are partial. */
  incomplete: boolean;
}

/** When a running check should end from its usual time, or null without one or once it has run past it. */
export function expectedEnd(check: JobPullCheck, now: number): number | null {
  if (check.outcome !== 'running' || !check.startedAt || !check.typicalMs) return null;
  const end = check.startedAt + check.typicalMs;
  return end >= now ? end : null;
}

export function ciWaitSummary(pull: JobPullRequest, now: number): CiWaitSummary {
  const failed = pull.checks.filter((c) => c.outcome === 'failed' || c.outcome === 'cancelled');
  const running = pull.checks.filter((c) => c.outcome === 'running');
  const queued = pull.checks.filter((c) => c.outcome === 'queued');
  const stale = Boolean(pull.readError) || now - pull.readAt > CHECKS_STALE_MS;
  const incomplete = Boolean(pull.incomplete);
  const ends = running.map((c) => expectedEnd(c, now));
  // Checks not read could still be queued or slower, so a partial read gives no end.
  const endsAt = !stale && !incomplete && queued.length === 0 && running.length > 0 && ends.every((e) => e !== null) ? Math.max(...(ends as number[])) : null;
  const longest = [...running].sort((a, b) => (expectedEnd(b, now) ?? Infinity) - (expectedEnd(a, now) ?? Infinity) || (a.startedAt ?? 0) - (b.startedAt ?? 0))[0];
  return { failed, running, queued, holdup: failed[0] ?? longest ?? queued[0] ?? null, endsAt, stale, incomplete };
}
