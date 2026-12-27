/**
 * What the project can't get on with, as things are now. Each has something
 * behind it: the coordinator's own record of what a thread waits on, or a
 * failure the server found no agent dealing with (`unattended`, in
 * `project-reconciler.ts`). A failure an agent has in hand isn't here, and
 * anything here goes once it is no longer so.
 */
import type { ShownOpenDecision } from '@/types/decisions';
import { jobName } from '../components/shared/job-summary';
import { encodeLocalJobId } from '@/types/jobs';
import type { ProjectProgressSignal } from '@/types/project-progress';
import { waitedThread, waitWords, withoutThreadRefs, type ProjectState } from '@/types/project-state';
import { isNeedsYou } from '@/types/state-of-play';

export interface HeldUp {
  key: string;
  what: string;
  /** Why, and what follows from it as far as anybody has said. */
  why: string;
  /** Nothing more happens until the user does something. */
  yours: boolean;
  /** When it began, where the conversation says more. Null when a job has it. */
  at: number | null;
  /** Whose work it is, when it is a worker's. */
  worker?: string;
  /** The job to open, by its id in Jobs. */
  job?: string;
}

const sentence = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** What is held up, the user's own to deal with first. A thread asked about on an open card is left to the card. */
export function heldUp({ record, progress, questions }: {
  record: Pick<ProjectState, 'open'> | null;
  progress: ProjectProgressSignal | null;
  questions: readonly Pick<ShownOpenDecision, 'asked'>[];
}): HeldUp[] {
  const held: HeldUp[] = [], stalls = progress?.stalls ?? [];
  const stuck = stalls.find(({ kind, worker }) => kind === 'retry_circuit_open' && !worker);
  if (stuck) held.push({ key: 'coordinator', what: 'The coordinator stopped after several errors in a row', why: 'Send it a message to try again.', yours: true, at: stuck.since ?? null });

  // One row for each agent, however many of its jobs failed: they are dealt with together.
  const failed = new Map<string, typeof stalls>();
  for (const stall of stalls) if (stall.unattended && stall.session && stall.jobLabel) failed.set(stall.session, [...failed.get(stall.session) ?? [], stall]);
  for (const [session, jobs] of failed) {
    const [latest] = [...jobs].sort((a, b) => (b.since ?? 0) - (a.since ?? 0)), others = jobs.length - 1;
    held.push({
      key: `job-${session}`, yours: true, at: null, worker: session, job: encodeLocalJobId(session, latest.jobLabel!),
      what: others > 0 ? `“${jobName({ label: latest.jobLabel! })}” and ${others} other ${others > 1 ? 'jobs' : 'job'} failed, and no agent is working on them` : `“${jobName({ label: latest.jobLabel! })}” failed, and no agent is working on it`,
      why: `${progress?.pausedBy === 'user' ? 'You stopped this project, so nothing happens until you write to the coordinator.' : 'Ask the coordinator to look into it.'} Lattice can’t tell what else depends on ${others > 0 ? 'them' : 'it'}.`,
    });
  }

  const asked = new Set(questions.map(({ asked: { thread } }) => thread));
  for (const thread of record?.open ?? []) {
    if (thread.parked || asked.has(thread.seq)) continue;
    const { waitingOn: wait, owner, nextAction } = thread, yours = isNeedsYou(thread);
    const base = { key: `thread-${thread.seq}`, what: withoutThreadRefs(thread.name ?? thread.label ?? thread.text), yours, at: thread.waitingSince };
    const next = nextAction && withoutThreadRefs(nextAction);
    if (yours) {
      const ask = thread.ask ?? (thread.name ? thread.label : null) ?? next;
      held.push({ ...base, why: ask ? `Waiting for you: ${withoutThreadRefs(ask)}` : 'Waiting for you' });
    } else if (wait ? wait.kind !== 'worker' && waitedThread(wait) === null : owner?.kind === 'external') {
      const on = wait ? waitWords(wait, record!.open) : owner?.kind === 'external' ? owner.who : '';
      held.push({ ...base, why: next ? `Waiting on ${sentence(on)} Next: ${next}` : `Waiting on ${on}` });
    }
  }
  return held.sort((a, b) => Number(b.yours) - Number(a.yours));
}
