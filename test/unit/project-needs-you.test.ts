/**
 * Project Needs you: candidates come from the project record, Jev scores each
 * once per change in the background, and the project lights when any thread's
 * act × (1 − parked) is over the bar.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectOpenThread } from '../../src/types/project-state.js';
import type { OpenDecision } from '../../src/services/sessions/open-decision.js';

let open: ProjectOpenThread[] = [];
let priority: { text: string } | null = null;
let maxSeq = 1;
let workerEvents: { type: string; timestamp: number; data: unknown }[] = [];
let answeredBefore: number | null = null;
let card: OpenDecision | null = null;
let replies = new Map<string, number>();
const judgeNouls = vi.fn();
const outputSince = vi.fn((_worker: string, _since: number) => false);

vi.mock('../../src/services/sessions/project-state.js', () => ({ readProjectState: () => ({ open, priority, now: null, answeredBefore }) }));
vi.mock('../../src/harness/event-message-reader.js', () => ({ getEventStorage: () => ({ maxSeq: () => maxSeq }) }));
vi.mock('../../src/services/infrastructure/typesafe-client.js', () => ({ judgeNouls: (...args: unknown[]) => judgeNouls(...args) }));
vi.mock('../../src/services/infrastructure/database-provider.js', () => ({
  DatabaseProvider: { getInstance: () => ({ getDb: () => ({ prepare: () => ({ get: (id: string) => ({ coordinator: id === 'conv-p' ? 1 : 0 }) }) }) }) },
}));
vi.mock('../../src/services/sessions/session-info-service.js', () => ({
  SessionInfoService: { getInstance: () => ({ getSessionInfoSync: () => ({ custom_name: 'Project' }) }) },
}));
vi.mock('../../src/services/sessions/open-decision.js', () => ({ openDecisions: () => (card ? [card] : []) }));
vi.mock('../../src/services/sessions/worker-events.js', async () => {
  const { foldWorkerStates } = await import('../../src/types/worker-events.js');
  return { foldedWorkerStates: () => foldWorkerStates(workerEvents), workerOutputSince: (w: string, t: number) => outputSince(w, t) };
});
vi.mock('../../src/services/sessions/held-replies.js', () => ({ repliesOf: () => replies }));
vi.mock('../../src/services/user-profile.js', () => ({ userName: () => 'Alex' }));

const { projectNeedsYou, projectWorkingOn, projectWorkerTasks, projectWorkerWaits, __resetNeedsYouForTests } = await import('../../src/services/sessions/project-needs-you.js');

function thread(seq: number, overrides: Partial<ProjectOpenThread> = {}): ProjectOpenThread {
  return {
    seq, at: 0, text: `thread ${seq}`, summary: null, evidence: [], label: null, name: null, owner: { kind: 'user' } as ProjectOpenThread['owner'],
    nextAction: null, waitingOn: { kind: 'decision', text: `decide ${seq}` } as ProjectOpenThread['waitingOn'],
    workers: [], events: [], updatedAt: 1000, waitingSince: 500, ...overrides,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('projectNeedsYou', () => {
  beforeEach(() => {
    __resetNeedsYouForTests();
    judgeNouls.mockReset();
    maxSeq = 1;
  });

  it('is null for a conversation that is not a project', () => {
    expect(projectNeedsYou('conv-s')).toBeNull();
  });

  it("gives the project's Working on line without its thread references", () => {
    priority = { text: 'First live-written scene in game, then the agent-played fresh game (thread [948])' };
    expect(projectWorkingOn('conv-p')).toBe('First live-written scene in game, then the agent-played fresh game');
    expect(projectWorkingOn('conv-s')).toBeNull();
    priority = null;
  });

  it('names each worker by the task it was dispatched on, as the right panel does', () => {
    workerEvents = [{ type: 'worker:started', timestamp: 1, data: { worker: 'conv-w', provider: 'claude', task: 'Screenshot every sidebar tooltip' } }];
    expect(projectWorkerTasks('conv-p')).toEqual({ 'conv-w': 'Screenshot every sidebar tooltip' });
    expect(projectWorkerTasks('conv-s')).toBeNull();
    workerEvents = [];
  });

  it("gives each worker's declared wait until it has output since the report", () => {
    workerEvents = [
      { type: 'worker:started', timestamp: 1, data: { worker: 'conv-w', provider: 'claude', task: 'Restart' } },
      { type: 'worker:reported', timestamp: 2, data: { worker: 'conv-w', text: 'Waiting on: the next restart\n\nBuilt it.' } },
      { type: 'worker:started', timestamp: 3, data: { worker: 'conv-x', provider: 'claude', task: 'Done' } },
      { type: 'worker:reported', timestamp: 4, data: { worker: 'conv-x', text: 'Built it.' } },
    ];
    expect(projectWorkerWaits('conv-p')).toEqual({ 'conv-w': 'the next restart' });
    outputSince.mockReturnValue(true);
    expect(projectWorkerWaits('conv-p')).toEqual({});
    outputSince.mockReturnValue(false);
    expect(projectWorkerWaits('conv-s')).toBeNull();
    workerEvents = [];
  });

  it('scores candidates in the background and lights only those over the bar', async () => {
    open = [
      thread(1),
      thread(2),
      thread(3, { owner: { kind: 'coordinator' }, waitingOn: { kind: 'decision', text: "Gui's OK" } as ProjectOpenThread['waitingOn'] }),
    ];
    judgeNouls.mockImplementation(async (state: string) => (state.includes('thread 1')
      ? { nouls: { act: 0.9, parked: 0.1 } }
      : { nouls: { act: 0.8, parked: 0.5 } }));

    expect(projectNeedsYou('conv-p')).toEqual([]);
    await settle();
    expect(judgeNouls).toHaveBeenCalledTimes(2);
    expect(projectNeedsYou('conv-p')).toEqual([{ seq: 1, text: 'decide 1', thread: 'thread 1', since: 500, score: 0.81 }]);
    expect(judgeNouls).toHaveBeenCalledTimes(2);
  });

  it('keeps a score until the thread changes', async () => {
    open = [thread(1)];
    judgeNouls.mockResolvedValue({ nouls: { act: 0.9, parked: 0.1 } });
    projectNeedsYou('conv-p');
    await settle();
    projectNeedsYou('conv-p');
    expect(judgeNouls).toHaveBeenCalledTimes(1);

    open = [thread(1, { updatedAt: 2000 })];
    maxSeq = 2;
    judgeNouls.mockResolvedValue({ nouls: { act: 0.9, parked: 0.9 } });
    projectNeedsYou('conv-p');
    await settle();
    expect(judgeNouls).toHaveBeenCalledTimes(2);
    expect(projectNeedsYou('conv-p')).toEqual([]);
  });

  it('pauses an ask answered by a later message until the coordinator has ended a turn on it', async () => {
    open = [thread(1, { waitingSince: 500 }), thread(2, { waitingSince: 900 })];
    judgeNouls.mockResolvedValue({ nouls: { act: 0.9, parked: 0.1 } });
    answeredBefore = 700;
    projectNeedsYou('conv-p');
    await settle();
    expect(projectNeedsYou('conv-p')?.map(item => item.seq)).toEqual([2]);
    expect(judgeNouls).toHaveBeenCalledTimes(1);

    answeredBefore = null;
    maxSeq = 2;
    projectNeedsYou('conv-p');
    await settle();
    expect(projectNeedsYou('conv-p')?.map(item => item.seq)).toEqual([1, 2]);
  });

  it('leaves out a thread the user answered from its row or card, until a new ask', async () => {
    open = [thread(1, { waitingSince: 500 }), thread(2, { waitingSince: 500 })];
    judgeNouls.mockResolvedValue({ nouls: { act: 0.9, parked: 0.1 } });
    replies = new Map([['t:1', 600]]);
    projectNeedsYou('conv-p');
    await settle();
    expect(projectNeedsYou('conv-p')?.map(item => item.seq)).toEqual([2]);

    open = [thread(1, { waitingSince: 700, updatedAt: 1100 }), thread(2, { waitingSince: 500 })];
    maxSeq = 2;
    projectNeedsYou('conv-p');
    await settle();
    expect(projectNeedsYou('conv-p')?.map(item => item.seq)).toEqual([1, 2]);
    replies = new Map();
  });

  it('names a thread asked a question by its label, not by a wait the question has moved past', async () => {
    open = [thread(1, { label: 'Build which first?', ask: 'Which visit gets built first?' }), thread(2, { label: 'Pick one' })];
    judgeNouls.mockResolvedValue({ nouls: { act: 0.9, parked: 0.1 } });
    projectNeedsYou('conv-p');
    await settle();
    expect(projectNeedsYou('conv-p')?.map(item => item.text)).toEqual(['Build which first?', 'decide 2']);
  });

  it("scores the project's open question card like a thread, until the user writes after it", async () => {
    open = [];
    card = {
      asked: { id: 'd1', question: 'Ship it tonight?', options: [{ label: 'Yes', consequence: 'Release goes out' }, { label: 'No', consequence: 'Wait a day' }] },
      seq: 40,
      shownAt: 800,
    };
    judgeNouls.mockResolvedValue({ nouls: { act: 0.95, parked: 0 } });
    expect(projectNeedsYou('conv-p')).toEqual([]);
    await settle();
    expect(judgeNouls.mock.calls[0][0]).toContain('Ship it tonight?');
    expect(projectNeedsYou('conv-p')).toEqual([{ seq: 40, text: 'Ship it tonight?', thread: 'Ship it tonight?', since: 800, score: 0.95 }]);

    answeredBefore = 900;
    maxSeq = 2;
    expect(projectNeedsYou('conv-p')).toEqual([]);
    expect(judgeNouls).toHaveBeenCalledTimes(1);
    answeredBefore = null;
    card = null;
  });
});
