/**
 * What a job's row says, wherever it is: its name, and one line of how it is
 * getting on. Every list of jobs takes its words from here, so a job reads the
 * same in a conversation, a scene, the Board, the tray and Jobs.
 *
 * A row answers what is happening, how far along it is, and whether anything
 * is wrong. What a program printed (a read error, an exit code, a list of
 * everything ahead in a queue) is on the job's page in Jobs, whole.
 */

import { READ_ERROR_LEAD } from '@/types/job-stall';
import { checksAhead, readableCheckName, type CheckAhead } from './browser-checks';
import { MAX_JOB_LABEL, type JobRecord } from '@/types/jobs';
import type { JobProgress } from '@/services/sessions/job-progress';

/** What to call a job. Its label stays what identifies it. */
export function jobName(job: { label: string; title?: string | null }): string {
  return job.title?.trim() || readableCheckName(job.label);
}

/** An option, a file or a path, or a program's own names for things. */
const PROGRAM_TEXT = /(?:^|\s)(?:--[a-z]|[~.]{0,2}\/\w)|\w[=_]\w|\w{2}\.[a-z]{2,4}\b/i;

/**
 * A reason, if it is words for a row rather than something a program printed. No
 * longer than a name may be: of the 87 different waits on record on 27 Dec 2026, the 80
 * that agents wrote have at most 73 letters, and the 7 that a script put together
 * have 108 or more. Nothing is ever cut short: the row does without it and the job's
 * page has it whole.
 */
export function rowReason(reason: string | null | undefined): string | null {
  const text = reason?.trim();
  return text && text.length <= MAX_JOB_LABEL && !text.includes('\n') && !PROGRAM_TEXT.test(text) ? text : null;
}

export function waitWords(reason: string | null | undefined): string {
  if (reason && checksAhead(reason)) return 'Waiting for other browser checks';
  const text = rowReason(reason);
  if (!text) return 'Waiting';
  return /^waiting\b/i.test(text) ? capital(text) : `Waiting for ${text}`;
}

/** How a job that did not finish ended. An exit code or a signal says no more to a reader than that. */
export function endWords(job: Pick<JobProgress, 'exitCode' | 'stopped'>): string {
  if (job.exitCode === 124) return 'Timed out';
  const text = rowReason(job.stopped);
  if (text && !/^(?:exited with code \d+|stopped (?:by SIG[A-Z]+|via lattice jobs CLI))$/i.test(text)) return capital(text);
  return job.exitCode || /^exited/i.test(text ?? '') ? 'Failed' : 'Stopped';
}

export interface JobNote {
  text: string;
  tone: 'plain' | 'caution' | 'failed';
}

/** The line for a job as Jobs and the tray have it. Null when it is simply done. */
export function recordNote(job: JobRecord): JobNote | null {
  switch (job.state) {
    case 'completed': return null;
    case 'failed': return { text: endWords({ exitCode: job.exitCode ?? 1, stopped: job.stateReason ?? undefined }), tone: 'failed' };
    case 'cancelled': return { text: 'Stopped', tone: 'plain' };
    case 'waiting': return { text: waitWords(job.stateReason), tone: 'plain' };
    case 'stalled': return { text: job.stateReason?.startsWith(READ_ERROR_LEAD) ? CANNOT_READ : rowReason(job.stateReason) ?? 'Stalled', tone: 'caution' };
    case 'starting': return { text: 'Starting', tone: 'plain' };
    case 'working': {
      const stage = job.stages?.find((each) => each.status === 'active')?.name ?? rowReason(job.stage);
      return stage && stage !== jobName(job) ? { text: stage, tone: 'plain' } : null;
    }
  }
}

export const CANNOT_READ = 'Can’t read its progress';

/** What the words for a job leave out of what it is doing or why it waits, has stalled or was stopped, for its page. */
export function wholeReason(job: JobRecord): { heading: string; text: string; checks?: CheckAhead[] } | null {
  const stage = job.stage?.trim(), text = job.stateReason?.trim();
  if (job.state === 'working' && stage && rowReason(stage) === null) return { heading: 'Doing now', text: stage };
  if (!text) return null;
  // Said when the wait began, and not again as they end.
  const checks = job.state === 'waiting' ? checksAhead(text) : null;
  if (checks) return { heading: 'Running when it began to wait', text, checks };
  if (job.state === 'waiting' && rowReason(text) === null) return { heading: 'Waiting for', text: capital(text) };
  if (job.state === 'cancelled') return { heading: 'Why it stopped', text: capital(text) };
  if (job.state === 'stalled') {
    if (text.startsWith(READ_ERROR_LEAD)) return { heading: 'Why its progress can’t be read', text: capital(text.slice(READ_ERROR_LEAD.length)) };
    if (rowReason(text) === null) return { heading: 'Why it stalled', text };
  }
  return null;
}

/** What a job without a count is doing, in its own words if they fit. */
export function doingWords(job: JobProgress): string {
  return rowReason(job.stage) ?? rowReason(job.message) ?? 'Running';
}

export function capital(text: string): string {
  const trimmed = text.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/** Jobs that have stopped getting anywhere, before the rest. Both keep the order they came in. */
export function troubleFirst<T>(jobs: readonly T[], inTrouble: (job: T) => boolean): T[] {
  return [...jobs.filter(inTrouble), ...jobs.filter((job) => !inTrouble(job))];
}
