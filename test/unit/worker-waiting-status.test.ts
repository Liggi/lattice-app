import { describe, expect, it } from 'vitest';
import { foldWorkerStates, openTurnWait, workerIsWorking, workerRuntimeWord, workerWaitPhrase, workerWaitingOn, type WorkerCardState, type WorkerEventLike } from '../../src/types/worker-events';
import { workerStateLine } from '../../src/web/chat/components/InsightsPanel/WorkersSection';
import Database from 'better-sqlite3';
import { markWorkedSinceReport, workerOutputSince } from '../../src/services/sessions/worker-events';
import { SqliteEventStorageAdapter } from '../../src/harness/sqlite-event-storage';

/**
 * A worker that stops to wait on something other than the coordinator says so
 * on its report's first line. On 2026-09-23 three workers waiting on a restart
 * read Reported for hours, which looks finished.
 */
const started: WorkerEventLike = {
  type: 'worker:started',
  timestamp: 1000,
  data: { worker: 'conv-w', provider: 'claude', model: null, task: 'Fix the stall' },
};
const report = (text: string, timestamp = 2000): WorkerEventLike => ({
  type: 'worker:reported',
  timestamp,
  data: { worker: 'conv-w', model: null, text },
});

function card(events: WorkerEventLike[], over: Partial<WorkerCardState> = {}): WorkerCardState {
  const [state] = foldWorkerStates([started, ...events]);
  return { ...state, contextTokens: null, archived: false, reportReached: true, activity: null, runtime: 'idle', queued: false, ...over };
}

describe('a worker waiting on something shows the wait', () => {
  it('reads the phrase from the marker line, with markdown and on the next line', () => {
    expect(workerWaitPhrase('Waiting on: the next quiet restart.\n\nFix is built.')).toBe('the next quiet restart');
    expect(workerWaitPhrase('**Waiting on:** conv-X\'s file list')).toBe('conv-X\'s file list');
    expect(workerWaitPhrase('Waiting on:\nthe release runner')).toBe('the release runner');
    // 2026-10-11: the underscore went, and the id named no session.
    expect(workerWaitPhrase('**Waiting on:** the playset worker (conv-RFO_uvBVLWKT) to _finish_')).toBe('the playset worker (conv-RFO_uvBVLWKT) to finish');
    expect(workerWaitPhrase('Waiting on: conv-_7lQ810Aum_ and snake_case_name')).toBe('conv-_7lQ810Aum_ and snake_case_name');
  });

  it('is not a wait without the marker as the first line', () => {
    expect(workerWaitPhrase('Fix is built.\nWaiting on: the restart')).toBeNull();
    expect(workerWaitPhrase('Waiting on the restart, then done.')).toBeNull();
    expect(workerWaitPhrase('Waiting on:')).toBeNull();
    // A worker saying it is not waiting; the card read "Waiting on nothing".
    expect(workerWaitPhrase('Waiting on: nothing.\n\nDone.')).toBeNull();
    expect(workerWaitPhrase('Waiting on: none — all shipped')).toBeNull();
    expect(workerWaitPhrase('Waiting on: nothing-burger CI')).toBe('nothing-burger CI');
  });

  it('shows Waiting on in place of Reported, on the card and for the roster', () => {
    const worker = card([report('Waiting on: the next quiet restart\n\nBuilt.')]);
    expect(workerStateLine(worker, false)).toEqual({ state: 'Waiting on the next quiet restart', needsYou: false, waiting: true });
    expect(workerWaitingOn(worker)).toBe('the next quiet restart');
  });

  it('clears when the worker resumes', () => {
    const resumed = card([report('Waiting on: the restart')], { runtime: 'working' });
    expect(workerWaitingOn(resumed)).toBeNull();
    expect(workerStateLine(resumed, false).state).toBe('Working');
  });

  // 2026-09-26: a Monitor firing opened a turn by itself, then a restart
  // carry-on note another. Neither wrote to the coordinator's log, and once
  // the worker was between turns the roster read the old wait again.
  it('stays cleared after a resumed turn ends, whatever started it', () => {
    const [state] = markWorkedSinceReport(
      foldWorkerStates([started, report('Waiting on: Alex approving the publish')]),
      (worker, since) => worker === 'conv-w' && since === 2000,
    );
    expect(state.workedSinceReport).toBe(true);
    const idle = { ...state, contextTokens: null, archived: false, reportReached: true, activity: null, runtime: 'idle' as const, queued: false };
    expect(workerWaitingOn(idle)).toBeNull();
    expect(workerStateLine(idle, false).state).toBe('Reported');
  });

  // 2026-09-29: a worker ended on "Waiting on: four read-only code lookups"
  // and its card read Reported while they ran, because the lookups' own tool
  // calls land in the worker's log and were counted as the worker resuming.
  it('holds while only its background subagents write output', () => {
    const db = new Database(':memory:');
    try {
      new SqliteEventStorageAdapter(db);
      const insert = db.prepare(`INSERT INTO harness_events (session_id, seq, run_id, timestamp, type, data, meta) VALUES ('conv-w', ?, 'run-1', ?, 'content', ?, NULL)`);
      insert.run(1, 1500, JSON.stringify({ blocks: [], parentToolUseId: null }));
      insert.run(2, 2500, JSON.stringify({ blocks: [], parentToolUseId: 'toolu_lookup' }));
      expect(workerOutputSince('conv-w', 2000, db)).toBe(false);
      insert.run(3, 3000, JSON.stringify({ blocks: [], parentToolUseId: null }));
      expect(workerOutputSince('conv-w', 2000, db)).toBe(true);
    } finally {
      db.close();
    }
  });

  it('holds while the worker has done nothing since the report', () => {
    const [state] = markWorkedSinceReport(foldWorkerStates([started, report('Waiting on: CI')]), () => false);
    expect(workerWaitingOn({ ...state, runtime: 'idle', queued: false })).toBe('CI');
  });

  it('clears when it reports again without a wait', () => {
    const worker = card([report('Waiting on: the restart'), report('Restarted and verified.', 3000)]);
    expect(workerStateLine(worker, false).state).toBe('Reported');
  });

  it('clears when it is sent new work', () => {
    const worker = card([report('Waiting on: the restart'), { type: 'worker:answered', timestamp: 3000, data: { worker: 'conv-w' } }]);
    expect(worker.waitingOn).toBeNull();
    expect(workerStateLine(worker, false).state).toBe('Stopped');
  });
});

// 24 Dec 2026: Antigravity keeps one turn open while a background command runs,
// so a worker 40 minutes into a benchmark showed as working and its wait as nothing.
describe('a wait inside a turn that is still open', () => {
  const say = (text: string) => ({ type: 'content', data: { blocks: [{ type: 'text', text }], parentToolUseId: null } });
  const call = (id: string) => ({ type: 'content', data: { blocks: [{ type: 'tool_use', id }], parentToolUseId: null } });
  const done = (id: string) => ({ type: 'result', data: { blocks: [{ type: 'tool_result', tool_use_id: id }], parentToolUseId: null } });
  const input = { type: 'input:sent', data: { text: 'go' } };
  const end = { type: 'turn:end', data: {} };
  const wait = (...events: Array<{ type: string; data: unknown }>) => openTurnWait([...events].reverse());

  it('is what the turn last said, while something it started is unfinished', () => {
    expect(wait(input, call('bench'), say('Waiting on: the benchmark\n\nStarted it.'))).toBe('the benchmark');
    // Other work, a message from someone and unrelated events in between do not hide the command.
    expect(wait(input, call('bench'), call('read'), done('read'), input, say('Waiting on: the benchmark'), { type: 'task:updated', data: {} }))
      .toBe('the benchmark');
  });

  it('ends with the next output, tool result, message or turn end', () => {
    const waiting = [input, call('bench'), say('Waiting on: the benchmark')];
    for (const next of [say('Halfway.'), call('check'), done('bench'), input, end, { type: 'run:end', data: {} }]) {
      expect(wait(...waiting, next)).toBeNull();
    }
  });

  it('is not claimed when nothing is running, or when the turn is only quiet', () => {
    expect(wait(input, call('bench'), done('bench'), say('Waiting on: the benchmark'))).toBeNull();
    expect(wait(input, call('bench'), end, input, say('Waiting on: the benchmark'))).toBeNull();
    expect(wait(input, call('bench'))).toBeNull();
    expect(wait(input, call('bench'), say('Started the benchmark.'))).toBeNull();
  });

  it('shows on the card and roster in place of Working, over an older report, but not over a question', () => {
    const waiting = card([report('First part done.')], { runtime: 'working', turnWait: 'the benchmark' });
    expect(workerStateLine(waiting, false)).toEqual({ state: 'Waiting on the benchmark', needsYou: false, waiting: true });
    expect(workerIsWorking(waiting)).toBe(false);
    expect(workerWaitingOn({ ...waiting, phase: 'asked' })).toBeNull();
    const resumed = { ...waiting, turnWait: null };
    expect(workerStateLine(resumed, false).state).toBe('Working');
    expect(workerIsWorking(resumed)).toBe(true);
  });
});

describe('work a worker armed before its turn ended', () => {
  // 2026-09-29: a worker's own subagents were still reading code and its card
  // said Reported.
  it('reads Working while its own subagents run, over a declared wait', () => {
    const worker = card([report('Waiting on: four read-only code lookups')], { pendingWork: 'subagent' });
    expect(workerStateLine(worker, false).state).toBe('Working');
    expect(workerStateLine(card([report('Done.')], { pendingWork: 'workflow' }), false).state).toBe('Working');
  });

  it('reads Waiting on a background command or wake-up, keeping a declared reason', () => {
    expect(workerStateLine(card([report('Done, CI running.')], { pendingWork: 'background_task' }), false).state)
      .toBe('Waiting on a background command');
    expect(workerStateLine(card([report('Waiting on: CI')], { pendingWork: 'background_task' }), false).state).toBe('Waiting on CI');
    expect(workerStateLine(card([report('Done.')], { pendingWork: 'scheduled_wakeup' }), false).state)
      .toBe('Waiting on a scheduled wake-up');
  });

  it('applies to a worker that has not reported yet, instead of Stopped', () => {
    expect(workerStateLine(card([], { pendingWork: 'subagent' }), false).state).toBe('Working');
    expect(workerStateLine(card([], { pendingWork: 'background_task' }), false).state).toBe('Waiting on a background command');
  });

  it('reports normally once nothing is pending, and ignores pending work on a process not idle', () => {
    expect(workerStateLine(card([report('Done.')], { pendingWork: null }), false).state).toBe('Reported');
    expect(workerRuntimeWord({ runtime: 'exited', queued: false, pendingWork: 'subagent' })).toBe('Stopped');
  });
});

describe('the short wait phrase on the row', async () => {
  const { buildWaitPrompt, usableWaitPhrase } = await import('../../src/services/sessions/worker-wait-phrase.js');

  it('takes a phrase that finishes "Waiting for", dropping a repeated lead-in and punctuation', () => {
    expect(usableWaitPhrase('a turn on the PC')).toBe('a turn on the PC');
    expect(usableWaitPhrase('"Waiting for the next restart."')).toBe('the next restart');
  });

  it('refuses one that would not fit a phone row, so the row keeps the worker\'s words', () => {
    expect(usableWaitPhrase('')).toBeNull();
    expect(usableWaitPhrase('front to hand me the CK3 PC slot once the Stellaris run has finished')).toBeNull();
  });

  // 2026-10-10: five workers wrote one wait five ways; reusing the panel's
  // phrase is what makes the rows read the same.
  it('shows the writer the phrases already on the panel', () => {
    const { user } = buildWaitPrompt('Port Social Relations Expanded', 'front to hand me the CK3 PC slot', [
      { wait: 'front\'s message that the CK3 slot is mine', phrase: 'a turn on the PC' },
    ]);
    expect(user).toContain('front\'s message that the CK3 slot is mine\n  → a turn on the PC');
  });

  // 2026-10-10: "the Chinese re-ranking to finish (background job bwwmwfqln, …)".
  it('tells the writer to drop task ids but keep session ids', () => {
    const { system } = buildWaitPrompt('Build the mottos pilot', 'the re-ranking (background job bwwmwfqln)', []);
    expect(system).toContain('Leave out every other internal id');
    expect(system).toContain('keep that id exactly as written');
  });
});
