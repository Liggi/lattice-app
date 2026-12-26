/**
 * The line a coordinator gets when a job fails, and what a person is shown of
 * it. The line is written for the agent: who to ask, and what to do about it.
 * It is also the only record of the failure in the project's log, so the
 * short form is read back out of it, which covers the lines already there.
 */
import type { JobProgress } from '../services/sessions/job-progress.js';

/** Who reported the job, as the line names it. */
export type JobOwner =
  | { kind: 'coordinator' }
  | { kind: 'worker'; worker: string; task: string; stopped: boolean };

const count = (n: number): string => n.toLocaleString('en-GB');

/** The line the coordinator gets when a job fails. `readJobFailedLine` reads it, and every one sent before: change them together. */
export function jobFailedLine(job: JobProgress, owner: JobOwner): string {
  const at = job.total ? ` at ${count(job.done)} of ${count(job.total)}` : '';
  const how = job.exitCode === 124 ? `timed out${at}` : `ended${at}: ${job.stopped ?? `exit code ${job.exitCode}`}`;
  const what = `"${job.label}" ${how}`;
  if (owner.kind === 'coordinator') return `A job you started failed: ${what}. Find out why, then rerun it or mark it failed.`;
  const whose = `A job in Running failed: ${what}. It was started by ${owner.worker} (${owner.task}).`;
  return owner.stopped
    ? `${whose} Its worker has stopped: no turn is running and nothing is armed, so nobody will look into it unless you send it something.`
    : `${whose} Its worker is still running and has the exit code.`;
}

const LINE = /^A job (?:in Running|you started) failed: "(.+?)" (timed out|ended)(?: at ([\d,]+ of [\d,]+))?(?:: (.+?))?\. (?:It was started by (\S+) \((.*)\)\. Its worker (is still running|has stopped)\b|Find out why, then rerun it)/s;

/** A name that says the job is a check: "Check the client types", and not "Check out main" or "Check and capture the screens". */
const CHECK = /^(?:re)?check(?:ing)? (?!(?:out|in|and|or|then)\b)/i;
/** Those words again after "Check failed", left off where what follows can stand without them. */
const REPEATED = /^(?:re)?check(?:ing)? (?!(?:that|whether|if|for|on|with|against)\b)(?:the )?/i;

export interface JobFailure {
  title: string;
  /** What was known when the line was sent: how far it got, and whether its worker was still going. */
  detail: string;
  worker?: string;
}

/** The short form of a line `jobFailedLine` wrote; null for any other text. */
export function readJobFailedLine(text: string): JobFailure | null {
  const match = LINE.exec(text);
  if (!match) return null;
  const [, label, how, reached, reason, worker, task, state] = match as unknown as (string | undefined)[] & [string, string, string];
  const check = CHECK.test(label), name = check ? label.replace(REPEATED, '') : label;
  // A signal is something stopping the job, which can be on purpose; the job itself did not fail.
  const ended = how === 'timed out' ? how : reason?.startsWith('Stopped by ') ? 'stopped' : 'failed';
  return {
    title: `${check ? 'Check' : 'Job'} ${ended} · ${name[0].toUpperCase()}${name.slice(1)}`,
    detail: [
      reached && `Reached ${reached}`,
      worker ? `Worker ${state === 'has stopped' ? 'had stopped' : 'was still running'}` : 'Started by the coordinator',
      task,
    ].filter(Boolean).join(' · '),
    worker,
  };
}
