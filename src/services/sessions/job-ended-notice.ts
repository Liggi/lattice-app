/**
 * Telling a session that a job it left running has ended, so that no agent has
 * to stay waiting for one.
 *
 * An agent that starts work with `lattice run --background` can carry on or
 * end its turn. Claude Code wakes a session for its own background commands
 * only, and Codex has none, so the server sends this message instead. It goes
 * to the session that started the job, whichever way the job ended. The line a
 * coordinator gets about a failed job (`job-stall-watch.ts`) would repeat it,
 * so that one is left out.
 */
import { SERVER_SENDER } from '../../types/inbox.js';
import { createLogger } from '../infrastructure/logger.js';
import { endedAt, type JobProgress, type JobProgressStore } from './job-progress.js';
import { drainInbox, enqueueInboxItem } from './session-inbox.js';

const logger = createLogger('JobEndedNotice');

/** Enough for a test run's summary and its first failure; the file has the rest. */
const LINES = 15;

/** The message. Exported for tests. */
export function jobEndedMessage(job: JobProgress): string {
  const count = job.total > 0 ? `, ${job.done.toLocaleString('en-GB')} of ${job.total.toLocaleString('en-GB')} done` : '';
  const failed = job.failedCount ? `, ${job.failedCount.toLocaleString('en-GB')} failed` : '';
  const how = job.finishedAt !== undefined ? 'passed (exit code 0)' : `ended: ${job.stopped}`;
  const tail = (job.logTail ?? []).slice(-LINES);
  return [
    `"${job.label}", which you started in the background, ${how}${count}${failed}.`,
    ...(tail.length > 0 ? ['Its last lines:', '```', ...tail, '```'] : []),
    `Everything it printed: ${job.background}`,
  ].join('\n');
}

/** Sends the message for each background job as it ends, and now for any that ended while no server was there to send it. */
export function tellSessionsOfEndedJobs(store: JobProgressStore, send = deliver): void {
  const tell = (job: JobProgress): void => {
    if (job.background === undefined || endedAt(job) === undefined) return;
    send(job.session, jobEndedMessage(job), `job-ended:${job.session}:${job.label}:${job.startedAt}`);
  };
  store.changes.on('ended', tell);
  for (const job of store.all()) tell(job);
}

/** The inbox takes one item for each delivery id, so a job already told of is not told again. */
function deliver(sessionId: string, text: string, deliveryId: string): void {
  try {
    enqueueInboxItem({ sessionId, source: 'agent', sender: SERVER_SENDER, text, deliveryId });
  } catch (error) {
    logger.error('Could not tell a session that its background job ended', error, { sessionId, deliveryId });
    return;
  }
  void drainInbox(sessionId).catch((error: unknown) => { logger.error('Delivering a background job\'s ending failed', error, { sessionId, deliveryId }); });
}
