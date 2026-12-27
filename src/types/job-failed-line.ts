/**
 * The line a coordinator gets when a job fails, and how to tell the server's
 * messages about jobs from the rest. They are written for the agent: who to
 * ask, and what to do about it. The log keeps only their words, so that is
 * what they are known by, which covers the ones already there.
 */
import type { JobProgress } from '../services/sessions/job-progress.js';

/** Who reported the job, as the line names it. */
export type JobOwner =
  | { kind: 'coordinator' }
  | { kind: 'worker'; worker: string; task: string; stopped: boolean };

const count = (n: number): string => n.toLocaleString('en-GB');

/** The line the coordinator gets when a job fails. `isJobNotice` knows it by how it starts, as it does every one sent before: change them together. */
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

/**
 * Whether a message of the server's is about how a job is getting on: that it
 * failed, got stuck, was left or has ended. Each is for the agent that has the
 * job, and Jobs shows a person the same.
 */
export function isJobNotice(text: string): boolean {
  return /^(?:A job (?:in Running|you started|you are reporting) (?:failed|is stuck|has stalled): "|Tracked job "|"[^\n]+?" left Running at |"[^\n]+?", which you started in the background, )/.test(text);
}
