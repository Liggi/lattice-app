import { describe, expect, it } from 'vitest';
import type { ProjectProgressSignal, ProjectStallReason } from '../../src/types/project-progress';
import type { ProjectOpenThread } from '../../src/types/project-state';
import { heldUp } from '../../src/web/chat/project/held-up';

const thread = (over: Partial<ProjectOpenThread>): ProjectOpenThread => ({
  seq: 7, at: 1, text: 'Print the pocket map', summary: null, evidence: [], label: null, name: 'Printing', owner: { kind: 'coordinator' },
  nextAction: null, waitingOn: null, workers: [], events: [], updatedAt: 1, waitingSince: 5, ...over,
});
const progress = (stalls: Partial<ProjectStallReason>[], over: Partial<ProjectProgressSignal> = {}): ProjectProgressSignal => ({
  phase: 'stalled', summary: '', activeCount: 0, waits: [], needsYouCount: 0, recoveryPending: false,
  stalls: stalls.map((stall) => ({ kind: 'job_failed', summary: '', recoverable: false, session: 'conv-a', since: 1, ...stall })), ...over,
});
const read = (open: ProjectOpenThread[], signal: ProjectProgressSignal | null = null, asked: number[] = []) =>
  heldUp({ record: { open }, progress: signal, questions: asked.map((seq) => ({ asked: { id: 'q', question: '?', options: [], thread: seq } })) }).map(({ what, why, yours }) => [what, why, yours]);

describe('what is held up', () => {
  it('says what a thread waits on and what comes after, in the coordinator’s words', () => {
    expect(read([
      thread({ waitingOn: { kind: 'resource', text: 'the printer to reopen on Monday [12]' }, nextAction: 'Print 40 copies' }),
      thread({ seq: 8, name: 'Tides', owner: { kind: 'user' }, label: 'Choose the paper' }),
      thread({ seq: 9, name: 'Names', owner: { kind: 'external', who: 'the harbour office' } }),
    ])).toEqual([
      ['Tides', 'Waiting for you: Choose the paper', true],
      ['Printing', 'Waiting on the printer to reopen on Monday. Next: Print 40 copies', false],
      ['Names', 'Waiting on the harbour office', false],
    ]);
  });

  it('leaves out work that agents have, what was put aside, and a question already on a card', () => {
    expect(read([
      thread({}),
      thread({ waitingOn: { kind: 'worker', text: 'the map', worker: 'conv-a' } }),
      thread({ waitingOn: { kind: 'dependency', text: '[8]', thread: 8 } }),
      thread({ owner: { kind: 'user' }, parked: { at: 1, reason: 'later', by: 'user' } }),
      thread({ seq: 11, owner: { kind: 'user' } }),
    ], progress([{ jobLabel: 'Check the map' }]), [11])).toEqual([]);
  });

  it('gives an agent’s failures that nobody has in hand one row, and doesn’t claim to know what they hold up', () => {
    const lost = { jobLabel: 'Print the map', unattended: true, since: 9 } as const;
    expect(read([], progress([lost]))).toEqual([['“Print the map” failed, and no agent is working on it', 'Ask the coordinator to look into it. Lattice can’t tell what else depends on it.', true]]);
    expect(read([], progress([{ ...lost, jobLabel: 'Fold the map', since: 2 }, lost], { pausedBy: 'user' }))).toEqual([
      ['“Print the map” and 1 other job failed, and no agent is working on them', 'You stopped this project, so nothing happens until you write to the coordinator. Lattice can’t tell what else depends on them.', true],
    ]);
  });
});
