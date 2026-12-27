import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { initEventMessageReader } from '../../src/harness/event-message-reader.js';
import { SqliteEventStorageAdapter } from '../../src/harness/sqlite-event-storage.js';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider.js';
import { ConversationService } from '../../src/services/sessions/conversation-service.js';
import { SessionInfoService } from '../../src/services/sessions/session-info-service.js';
import { clearFoldCache } from '../../src/services/sessions/fold-cache.js';
import { onStatusChanged } from '../../src/services/sessions/session-status-changes.js';
import {
  ACTIONABLE_GRACE_MS,
  EARLY_EXIT_GRACE_MS,
  FINISHED_JOB_GRACE_MS,
  RESTART_SETTLE_GRACE_MS,
  __resetReconcilerCachesForTests,
  activeProjects,
  isUserPauseInstruction,
  readProjectProgress,
  readSessionTurnSnapshot,
  reconcileAllProjects,
  reconcileProject,
  stripAllServerContext,
  type ProjectReconcilerDeps,
  type SessionTurnSnapshot,
} from '../../src/services/sessions/project-reconciler.js';
import { checkJobStalls } from '../../src/services/sessions/job-stall-watch.js';
import { activeCoordinators } from '../../src/services/sessions/wait-watch.js';
import {
  __resetRetryCircuitForTests,
  enqueueInboxItem,
  markInboxItemsRead,
  unreadInboxItems,
} from '../../src/services/sessions/session-inbox.js';
import { emptyProjectState, type ProjectOpenThread, type ProjectState } from '../../src/types/project-state.js';
import { SERVER_NOTE_END, SERVER_NOTE_PREFIX, type WorkerState } from '../../src/types/worker-events.js';
import { EXIT_UNKNOWN_REASON, type JobProgress } from '../../src/services/sessions/job-progress.js';

vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => null,
}));

let storage: SqliteEventStorageAdapter;
let coordinatorId: string;
let workerId: string;
let seq = 0;

function append(sessionId: string, type: string, data: unknown = {}, timestamp = Date.now(), meta?: SessionEvent['meta']): SessionEvent {
  const event = { sessionId, seq: ++seq, runId: 'run-1', timestamp, type, data, ...(meta ? { meta } : {}) } as SessionEvent;
  storage.write(event);
  return event;
}

function setInboxCreatedAt(id: string, ms: number): void {
  DatabaseProvider.getInstance().getDb()
    .prepare('UPDATE session_inbox SET created_at = ? WHERE id = ?')
    .run(new Date(ms).toISOString(), id);
}

function makeThread(over: Partial<ProjectOpenThread> = {}): ProjectOpenThread {
  return {
    seq: 100,
    at: 1_000,
    text: 'Ship reliability fix',
    summary: null,
    evidence: [],
    label: 'Reliability fix',
    name: 'Reliability',
    owner: { kind: 'coordinator' },
    nextAction: 'Verify results and launch next batch',
    waitingOn: null,
    workers: [],
    events: [],
    updatedAt: 1_000,
    waitingSince: 1_000,
    ...over,
  };
}

function makeWorker(over: Partial<WorkerState> = {}): WorkerState {
  return {
    worker: workerId,
    provider: 'claude',
    model: 'claude-opus-5-5',
    task: 'Deploy inbox gallery',
    thread: 100,
    startedAt: 1_000,
    phase: 'working',
    question: null,
    since: 1_000,
    waitingOn: null,
    ...over,
  };
}

function makeJob(over: Partial<JobProgress> = {}): JobProgress {
  return {
    session: coordinatorId,
    label: 'Check first training run',
    done: 1,
    total: 1,
    startedAt: 1_000,
    startDone: 0,
    reportedAt: 2_000,
    movedAt: 2_000,
    exitCode: 0,
    finishedAt: 2_000,
    ...over,
  };
}

function idleMeta(over: Partial<SessionTurnSnapshot> = {}): SessionTurnSnapshot {
  return {
    lastEventAt: 1_000,
    lastRealTurnAt: 1_000,
    lastRealTurnStartAt: 900,
    lastRealTurnEndAt: 1_000,
    manuallyStopped: false,
    stoppedAt: null,
    userPaused: false,
    userPausedAt: null,
    restartCutOffAt: null,
    exitSummary: 'ended quietly without a report',
    ...over,
  };
}

function baseDeps(over: Partial<ProjectReconcilerDeps> = {}): ProjectReconcilerDeps {
  return {
    runtime: () => 'idle',
    liveness: () => ({ active: false, pendingWork: false, processAlive: true }),
    inFlight: () => false,
    circuitOpen: () => false,
    archived: () => false,
    jobs: () => [],
    workers: () => [],
    projectState: () => emptyProjectState(),
    hasOpenDecision: () => false,
    openDecisions: () => [],
    reconcileProviderTurn: () => false,
    providerMismatch: () => false,
    drain: vi.fn(async () => {}),
    uncertainCount: () => 0,
    sessionMeta: () => idleMeta(),
    ...over,
  };
}

beforeEach(async () => {
  seq = 0;
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  __resetRetryCircuitForTests();
  __resetReconcilerCachesForTests();
  clearFoldCache();
  await new SessionInfoService(':memory:').initialize();
  storage = new SqliteEventStorageAdapter(DatabaseProvider.getInstance().getDb());
  initEventMessageReader(storage);

  coordinatorId = ConversationService.getInstance().createConversation({
    workingDirectory: '/tmp/reconciler-test',
    provider: 'codex',
    providerSessionId: 'coord-1',
    coordinator: true,
  }).conversationId;

  workerId = ConversationService.getInstance().createConversation({
    workingDirectory: '/tmp/reconciler-test',
    provider: 'claude',
    providerSessionId: 'worker-1',
    pickedUpFrom: coordinatorId,
  }).conversationId;
});

afterEach(() => {
  vi.restoreAllMocks();
  __resetReconcilerCachesForTests();
  clearFoldCache();
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

describe('which coordinators the watches look at', () => {
  it('counts the time an event carries, not the order it was stored in', () => {
    append(coordinatorId, 'worker:reported', {}, 5_000);
    append(coordinatorId, 'worker:reported', {}, 1_000);
    append(coordinatorId, 'content', {}, 9_000);
    append(workerId, 'worker:reported', {}, 9_000);
    expect(activeCoordinators(5_000)).toEqual([coordinatorId]);
    expect(activeCoordinators(5_001)).toEqual([]);
    expect(activeProjects(5_001)).toEqual([]);
    append(coordinatorId, 'turn:end', {}, 6_000);
    expect(activeProjects(6_000)).toEqual([coordinatorId]);
    expect(activeCoordinators(6_000)).toEqual([]);
  });
});

describe('reconcileProject — automatic resumption without check-in', () => {
  it('fixes a provider/runtime mismatch and drains unread worker reports', async () => {
    const drain = vi.fn(async () => {});
    const reconcileProviderTurn = vi.fn((id: string) => id === coordinatorId);
    enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'worker-report',
      worker: workerId,
      text: 'Job built and verified offline.',
    });

    const res = await reconcileProject(coordinatorId, 100_000, baseDeps({
      reconcileProviderTurn,
      drain,
    }));

    expect(res.providerMismatchesFixed).toEqual([coordinatorId]);
    expect(res.drainedSessions).toEqual([coordinatorId]);
    expect(drain).toHaveBeenCalledWith(coordinatorId);
  });

  it('wakes an idle coordinator once when a tracked prerequisite job finishes cleanly and goes unnoticed', async () => {
    const now = 2_000 + FINISHED_JOB_GRACE_MS + 5_000;
    const drain = vi.fn(async () => {});
    const job = makeJob({ finishedAt: 2_000, exitCode: 0 });
    const deps = baseDeps({
      jobs: () => [job],
      sessionMeta: () => idleMeta({ lastRealTurnAt: 1_500, lastRealTurnStartAt: 1_400, lastRealTurnEndAt: 1_500 }),
      drain,
    });

    const first = await reconcileProject(coordinatorId, now, deps);
    expect(first.finishedJobsNotified).toEqual([job.label]);
    expect(drain).toHaveBeenCalledTimes(1);
    const queued = unreadInboxItems(coordinatorId);
    expect(queued).toHaveLength(1);
    expect(queued[0].text).toContain('finished cleanly');
    expect(queued[0].text).toContain('do not re-run completed work');

    // Even after the coordinator reads the notice and stays quiet (NO_REPLY), a second pass must NOT re-queue.
    markInboxItemsRead([queued[0].id]);
    const second = await reconcileProject(coordinatorId, now + 120_000, deps);
    expect(second.finishedJobsNotified).toEqual([]);
    expect(unreadInboxItems(coordinatorId)).toHaveLength(0);
  });

  it('says so when a job nobody noticed ended without an exit code, instead of calling it finished', async () => {
    const job = makeJob({ reportedAt: 2_000, finishedAt: undefined, exitCode: undefined, stopped: EXIT_UNKNOWN_REASON });
    const res = await reconcileProject(coordinatorId, 2_000 + FINISHED_JOB_GRACE_MS + 5_000, baseDeps({
      jobs: () => [job],
      sessionMeta: () => idleMeta({ lastRealTurnAt: 1_500, lastRealTurnStartAt: 1_400, lastRealTurnEndAt: 1_500 }),
    }));
    expect(res.finishedJobsNotified).toEqual([job.label]);
    const [notice] = unreadInboxItems(coordinatorId);
    expect(notice.text).toContain('without reporting an exit code, so whether it worked is unknown');
    expect(notice.text).not.toContain('finished');
  });

  it('skips a finished job when the coordinator already started a real turn after it finished, or ran it inline', async () => {
    const now = 10_000 + FINISHED_JOB_GRACE_MS;
    const job = makeJob({ startedAt: 1_500, finishedAt: 2_000, exitCode: 0 });

    // Case 1: Fresh real turn started after the job finished.
    const afterTurn = await reconcileProject(coordinatorId, now, baseDeps({
      jobs: () => [job],
      sessionMeta: () => idleMeta({ lastRealTurnAt: 3_500, lastRealTurnStartAt: 3_000, lastRealTurnEndAt: 3_500 }),
    }));
    expect(afterTurn.finishedJobsNotified).toEqual([]);

    // Case 2: Coordinator launched the job inline within its own turn (startedAt >= turnStart && finishedAt <= turnEnd).
    const inlineTurn = await reconcileProject(coordinatorId, now, baseDeps({
      jobs: () => [job],
      sessionMeta: () => idleMeta({ lastRealTurnAt: 2_500, lastRealTurnStartAt: 1_000, lastRealTurnEndAt: 2_500 }),
    }));
    expect(inlineTurn.finishedJobsNotified).toEqual([]);
    expect(unreadInboxItems(coordinatorId)).toHaveLength(0);
  });

  it('does NOT silently treat a late job result during an unrelated turn or /compact as handled', async () => {
    const now = 10_000 + FINISHED_JOB_GRACE_MS;
    // Background job started in an earlier turn (t=500), finished at t=1500
    // while an unrelated coordinator turn (t=1000..2000) was running.
    const bgJob = makeJob({ label: 'panel-s0', startedAt: 500, finishedAt: 1_500, exitCode: 0 });
    append(coordinatorId, 'input:sent', { text: 'unrelated side question' }, 1_000);
    append(coordinatorId, 'turn:end', {}, 2_000);
    // Followed by a /compact command turn that is even newer (t=2500..2600).
    append(coordinatorId, 'input:sent', { text: '/compact', source: 'command' }, 2_500);
    append(coordinatorId, 'turn:end', { compact: true }, 2_600);

    const res = await reconcileProject(coordinatorId, now, baseDeps({
      jobs: () => [bgJob],
      sessionMeta: undefined, // read real event log
    }));
    expect(res.finishedJobsNotified).toEqual(['panel-s0']);
    expect(unreadInboxItems(coordinatorId)).toHaveLength(1);

    // Also verify a worker's job finishing during an unrelated coordinator turn is NOT skipped.
    markInboxItemsRead(unreadInboxItems(coordinatorId).map((r) => r.id));
    const workerJob = makeJob({ session: workerId, label: 'worker-eval', startedAt: 1_100, finishedAt: 1_600, exitCode: 0 });
    const workerRes = await reconcileProject(coordinatorId, now, baseDeps({
      workers: () => [makeWorker({ phase: 'working', since: 900 })],
      jobs: () => [workerJob],
      sessionMeta: (id) => id === coordinatorId ? readSessionTurnSnapshot(coordinatorId) : idleMeta({ lastEventAt: 1_000 }),
    }));
    expect(workerRes.finishedJobsNotified).toEqual(['worker-eval']);
  });

  it('notifies the coordinator once (without restarting the worker) when a dispatched worker exits early without reporting', async () => {
    const now = 1_000 + EARLY_EXIT_GRACE_MS + 5_000;
    const drain = vi.fn(async () => {});
    const worker = makeWorker({ phase: 'working', since: 1_000 });
    const deps = baseDeps({
      workers: () => [worker],
      runtime: (id) => (id === workerId ? 'exited' : 'idle'),
      liveness: (id) => ({ active: false, pendingWork: false, processAlive: id === coordinatorId }),
      sessionMeta: (id) => id === workerId
        ? idleMeta({ lastEventAt: 1_500, exitSummary: 'process exited (code 1)' })
        : idleMeta({ lastRealTurnAt: 1_000 }),
      drain,
    });

    const first = await reconcileProject(coordinatorId, now, deps);
    expect(first.earlyWorkerExitsNotified).toEqual([workerId]);
    expect(unreadInboxItems(workerId)).toHaveLength(0);
    const coordRows = unreadInboxItems(coordinatorId);
    expect(coordRows).toHaveLength(1);
    expect(coordRows[0].text).toContain(workerId);
    expect(coordRows[0].text).toContain('Do not repeat completed side effects');

    markInboxItemsRead([coordRows[0].id]);
    const second = await reconcileProject(coordinatorId, now + 120_000, deps);
    expect(second.earlyWorkerExitsNotified).toEqual([]);
  });

  it('respects manual worker stops and restart carry-on races', async () => {
    const now = 1_000 + EARLY_EXIT_GRACE_MS + 5_000;
    const worker = makeWorker({ phase: 'working', since: 1_000 });

    const stoppedRes = await reconcileProject(coordinatorId, now, baseDeps({
      workers: () => [worker],
      sessionMeta: (id) => id === workerId ? idleMeta({ manuallyStopped: true, stoppedAt: 1_200 }) : idleMeta(),
    }));
    expect(stoppedRes.earlyWorkerExitsNotified).toEqual([]);

    const restartRes = await reconcileProject(coordinatorId, 10_000 + RESTART_SETTLE_GRACE_MS - 5_000, baseDeps({
      workers: () => [worker],
      sessionMeta: (id) => id === workerId ? idleMeta({ lastEventAt: 10_000, restartCutOffAt: 10_000 }) : idleMeta(),
    }));
    expect(restartRes.earlyWorkerExitsNotified).toEqual([]);

    // Worker has a queued carry-on note: draining it in Step 2 must NOT fall through
    // and flag the worker as an unreported early exit in the same sweep.
    const drain = vi.fn(async (id: string) => {
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });
    enqueueInboxItem({
      sessionId: workerId,
      source: 'agent',
      sender: 'the server',
      text: 'The Lattice server restarted...',
      deliveryId: 'restart-resume:42',
    });
    const carryOnRes = await reconcileProject(coordinatorId, now + RESTART_SETTLE_GRACE_MS, baseDeps({
      workers: () => [worker],
      drain,
    }));
    expect(carryOnRes.drainedSessions).toEqual([workerId]);
    expect(carryOnRes.earlyWorkerExitsNotified).toEqual([]);
  });

  it('does not fall through with a stale pre-drain idle snapshot to enqueue a second wake after draining', async () => {
    const now = 1_000 + ACTIONABLE_GRACE_MS + 5_000;
    const drain = vi.fn(async (id: string) => {
      // Simulate real drain marking the report read and starting a turn
      // while mocked liveness still returns pre-drain idle.
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });

    enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'worker-report',
      worker: workerId,
      text: 'Build succeeded.',
    });

    const state: ProjectState = {
      ...emptyProjectState(),
      outcome: 'Ship fix',
      open: [makeThread()],
    };
    const res = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => state,
      jobs: () => [makeJob({ finishedAt: 2_000, exitCode: 0 })],
      drain,
    }));

    expect(res.drainedSessions).toEqual([coordinatorId]);
    expect(drain).toHaveBeenCalledTimes(1);
    expect(res.finishedJobsNotified).toEqual([]);
    expect(res.actionableWorkNotified).toBe(false);
    expect(unreadInboxItems(coordinatorId)).toHaveLength(0);
  });

  it('bounds ready-thread retries when only label/summary/nextAction change, sibling threads close, or job/worker wake already ran', async () => {
    const now = 1_000 + ACTIONABLE_GRACE_MS + 5_000;
    const drain = vi.fn(async (id: string) => {
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });

    // 1. Touching only label/summary/nextAction (updatedAt changes, waitingSince unchanged) must NOT re-wake.
    let thread100 = makeThread({ seq: 100, updatedAt: 1_000, waitingSince: 1_000 });
    let thread101 = makeThread({ seq: 101, label: 'Second task', updatedAt: 1_000, waitingSince: 1_000 });
    let openThreads: ProjectOpenThread[] = [thread100, thread101];
    const deps = baseDeps({
      projectState: () => ({ ...emptyProjectState(), outcome: 'Ship fix', open: openThreads }),
      drain,
    });

    const first = await reconcileProject(coordinatorId, now, deps);
    expect(first.actionableWorkNotified).toBe(true);
    expect(drain).toHaveBeenCalledTimes(1);

    // Agent updates label, summary, and nextAction on 100, and closes 101.
    thread100 = { ...thread100, label: 'Renamed label', summary: 'Updated summary', nextAction: 'Tweaked next wording', updatedAt: now + 10_000 };
    openThreads = [thread100];
    const second = await reconcileProject(coordinatorId, now + 120_000, deps);
    expect(second.actionableWorkNotified).toBe(false);
    expect(drain).toHaveBeenCalledTimes(1);

    // Genuine new assignment (e.g. unparked or blocker cleared -> waitingSince advances) wakes ONCE.
    thread100 = { ...thread100, waitingSince: now + 130_000, updatedAt: now + 130_000 };
    openThreads = [thread100];
    const third = await reconcileProject(coordinatorId, now + 200_000, deps);
    expect(third.actionableWorkNotified).toBe(true);
    expect(drain).toHaveBeenCalledTimes(2);
  });

  it('does not wake twice when a job-finished or worker-exited wake is followed by the ready-thread path', async () => {
    const now = 2_000 + ACTIONABLE_GRACE_MS + 5_000;
    const drain = vi.fn(async (id: string) => {
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });

    // Case A: Job finishes -> Step 3 wakes coordinator -> next sweep must NOT wake again via Step 5 for the same assignment.
    const thread100 = makeThread({ seq: 100, waitingSince: 1_000 });
    const job = makeJob({ finishedAt: 2_000, exitCode: 0 });
    const jobDeps = baseDeps({
      projectState: () => ({ ...emptyProjectState(), outcome: 'Ship fix', open: [thread100] }),
      jobs: () => [job],
      sessionMeta: () => idleMeta({ lastRealTurnAt: 1_000, lastRealTurnStartAt: 900, lastRealTurnEndAt: 1_000 }),
      drain,
    });

    const j1 = await reconcileProject(coordinatorId, now, jobDeps);
    expect(j1.finishedJobsNotified).toEqual([job.label]);
    expect(j1.actionableWorkNotified).toBe(false);
    const j2 = await reconcileProject(coordinatorId, now + 120_000, jobDeps);
    expect(j2.finishedJobsNotified).toEqual([]);
    expect(j2.actionableWorkNotified).toBe(false);
    expect(drain).toHaveBeenCalledTimes(1);

    // Case B: Worker exits early on thread 200 -> Step 4 wakes coordinator -> next sweep must NOT wake again via Step 5.
    const thread200 = makeThread({ seq: 200, waitingSince: 5_000, workers: [workerId] });
    const worker = makeWorker({ thread: 200, phase: 'working', since: 5_500 });
    const workerDeps = baseDeps({
      projectState: () => ({ ...emptyProjectState(), outcome: 'Ship fix', open: [thread200] }),
      workers: () => [worker],
      runtime: (id) => (id === workerId ? 'exited' : 'idle'),
      liveness: (id) => ({ active: false, pendingWork: false, processAlive: id === coordinatorId }),
      sessionMeta: (id) => id === workerId
        ? idleMeta({ lastEventAt: 6_000, exitSummary: 'process exited (code 1)' })
        : idleMeta({ lastRealTurnAt: 5_000 }),
      drain,
    });

    const w1 = await reconcileProject(coordinatorId, now + 10_000, workerDeps);
    expect(w1.earlyWorkerExitsNotified).toEqual([workerId]);
    expect(w1.actionableWorkNotified).toBe(false);
    const w2 = await reconcileProject(coordinatorId, now + 130_000, workerDeps);
    expect(w2.earlyWorkerExitsNotified).toEqual([]);
    expect(w2.actionableWorkNotified).toBe(false);
    expect(drain).toHaveBeenCalledTimes(2);
  });

  it('does not override intentional pauses, parked threads, open decisions, user-owned waits, manual stops, unreconciled threads, or concluded projects', async () => {
    const now = 1_000 + ACTIONABLE_GRACE_MS + 5_000;

    // Parked thread
    const parked = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ parked: { at: 1_000, reason: 'later', by: 'user' } })] }),
    }));
    expect(parked.actionableWorkNotified).toBe(false);

    // Unreconciled historical thread (`owner: null`)
    const unreconciled = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ owner: null })] }),
    }));
    expect(unreconciled.actionableWorkNotified).toBe(false);

    // Concluded story (`Next: none`)
    const concludedStory = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({
        ...emptyProjectState(),
        open: [makeThread()],
        story: { seq: 50, at: 1_000, text: 'Now: done.\nNext: none.', closedSince: 0, changedSince: 0 },
      }),
    }));
    expect(concludedStory.actionableWorkNotified).toBe(false);

    // Open decision card
    const decision = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread()] }),
      hasOpenDecision: () => true,
    }));
    expect(decision.actionableWorkNotified).toBe(false);

    // User-owned thread (Needs you)
    const userOwned = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({
        ...emptyProjectState(),
        open: [
          makeThread({ seq: 101, owner: { kind: 'user' }, waitingOn: { kind: 'decision', text: 'Approve rollout' } }),
          makeThread({ seq: 102, owner: { kind: 'coordinator' } }),
        ],
      }),
    }));
    expect(userOwned.actionableWorkNotified).toBe(false);

    // Explicit dependency wait on thread
    const depWait = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({
        ...emptyProjectState(),
        open: [makeThread({ waitingOn: { kind: 'dependency', text: 'Waiting on upstream release' } })],
      }),
    }));
    expect(depWait.actionableWorkNotified).toBe(false);

    // User pause message
    const pausedByUser = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread()] }),
      sessionMeta: () => idleMeta({ userPaused: true, userPausedAt: 1_000 }),
    }));
    expect(pausedByUser.actionableWorkNotified).toBe(false);

    // Manual Stop
    const manuallyStopped = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread()] }),
      sessionMeta: () => idleMeta({ manuallyStopped: true, stoppedAt: 1_000 }),
    }));
    expect(manuallyStopped.actionableWorkNotified).toBe(false);

    // Normal quiet turn with no open threads (finished/idle)
    const quiet = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), outcome: 'Done', closed: [makeThread({ closedAt: 1_000 })] }),
    }));
    expect(quiet.actionableWorkNotified).toBe(false);
    expect(unreadInboxItems(coordinatorId)).toHaveLength(0);
  });

  it('lets concrete job completions and early worker exits resume active wait stories, and does not treat "Complete the build" as completion', async () => {
    const now = 2_000 + ACTIONABLE_GRACE_MS + 5_000;
    const drain = vi.fn(async (id: string) => {
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });
    const waitingStory = {
      seq: 50,
      at: 1_000,
      text: 'Now: Waiting for the build\nNext: When it finishes, check the output',
      closedSince: 0,
      changedSince: 0,
    };

    // 1. Ordinary wait story WITH open work + finished tracked job -> MUST resume.
    const buildJob = makeJob({ label: 'build-app', startedAt: 1_100, finishedAt: 2_000, exitCode: 0 });
    const jobWithOpen = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread()], story: waitingStory }),
      jobs: () => [buildJob],
      sessionMeta: () => idleMeta({ lastRealTurnAt: 1_000, lastRealTurnStartAt: 900, lastRealTurnEndAt: 1_000 }),
      drain,
    }));
    expect(jobWithOpen.finishedJobsNotified).toEqual(['build-app']);

    // 2. Ordinary wait story WITHOUT open threads + finished tracked job -> MUST resume.
    const buildJob2 = makeJob({ label: 'build-app-2', startedAt: 1_200, finishedAt: 2_100, exitCode: 0 });
    const jobNoThreads = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), story: waitingStory }),
      jobs: () => [buildJob2],
      sessionMeta: () => idleMeta({ lastRealTurnAt: 1_000, lastRealTurnStartAt: 900, lastRealTurnEndAt: 1_000 }),
      drain,
    }));
    expect(jobNoThreads.finishedJobsNotified).toEqual(['build-app-2']);

    // 3. Ordinary wait story WITH open work + early worker exit -> MUST resume (and progress marks wake pending).
    const earlyWorker = makeWorker({ phase: 'working', since: 1_000, thread: 100 });
    const earlyDeps = baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ seq: 100, workers: [workerId] })], story: waitingStory }),
      workers: () => [earlyWorker],
      runtime: (id) => (id === workerId ? 'exited' : 'idle'),
      liveness: (id) => ({ active: false, pendingWork: false, processAlive: id === coordinatorId }),
      sessionMeta: (id) => id === workerId
        ? idleMeta({ lastEventAt: 1_500, exitSummary: 'process exited (code 1)' })
        : idleMeta({ lastRealTurnAt: 1_000 }),
      drain,
    });
    const progressBefore = readProjectProgress(coordinatorId, now, earlyDeps);
    expect(progressBefore?.stalls.find((s) => s.kind === 'worker_exited_unreported')).toMatchObject({
      recoverable: true,
      wake: 'pending',
    });
    const earlyRes = await reconcileProject(coordinatorId, now, earlyDeps);
    expect(earlyRes.earlyWorkerExitsNotified).toEqual([workerId]);

    // 4. Imperative prose "Complete the build" in story AND thread nextAction is NOT completion.
    const imperativeStory = {
      seq: 60,
      at: 1_000,
      text: 'Now: Complete the build\nNext: Complete the build',
      closedSince: 0,
      changedSince: 0,
    };
    const imperativeThread = makeThread({ seq: 205, waitingSince: 1_000, nextAction: 'Complete the build' });
    const impRes = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [imperativeThread], story: imperativeStory }),
      drain,
    }));
    expect(impRes.actionableWorkNotified).toBe(true);

    // 5. Terminal "Complete." with no open threads IS treated as finished.
    const terminalJob = makeJob({ label: 'old-job', startedAt: 1_100, finishedAt: 2_000, exitCode: 0 });
    const terminalStory = {
      seq: 70,
      at: 1_000,
      text: 'Now: Complete.\nNext: Complete.',
      closedSince: 0,
      changedSince: 0,
    };
    const termRes = await reconcileProject(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), story: terminalStory }),
      jobs: () => [terminalJob],
      drain,
    }));
    expect(termRes.finishedJobsNotified).toEqual([]);
  });

  it('pushes session-status-changed when a grace-period transition changes the project progress phase', async () => {
    const changed: string[] = [];
    const unsubscribe = onStatusChanged((id) => changed.push(id));
    try {
      const deps = baseDeps({
        projectState: () => ({ ...emptyProjectState(), outcome: 'Ship fix', open: [makeThread({ waitingSince: 1_000 })] }),
        sessionMeta: () => idleMeta({ lastRealTurnAt: 1_000, lastEventAt: 1_000 }),
        alreadyQueued: () => true, // prevent enqueue so only time-based phase transition happens
      });

      // Within grace: phase is idle (records baseline).
      await reconcileProject(coordinatorId, 1_000 + 10_000, deps);
      expect(changed).toEqual([]);

      // Past ACTIONABLE_GRACE_MS: phase transitions idle -> stalled without any harness event!
      await reconcileProject(coordinatorId, 1_000 + ACTIONABLE_GRACE_MS + 5_000, deps);
      expect(changed).toEqual([coordinatorId]);
    } finally {
      unsubscribe();
    }
  });
});

describe('reconcileAllProjects & reconcileProject — sweep drain gating and upgrade safety', () => {
  it('blocks draining queued reports on manual stop, user pause, open decision, parked worker, and manual worker stop', async () => {
    const now = 200_000;
    append(coordinatorId, 'turn:end', {}, now - 5_000);

    // 1. Report queued BEFORE manual stop must NOT drain in either sweep.
    const reportId = enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'worker-report',
      worker: workerId,
      text: 'Finished build.',
    });
    setInboxCreatedAt(reportId, 10_000);

    const drainStopped = vi.fn(async () => {});
    const stoppedDeps = baseDeps({
      sessionMeta: () => idleMeta({ manuallyStopped: true, stoppedAt: 12_000 }),
      drain: drainStopped,
      upgradeBaselineMs: 0,
    });
    await reconcileAllProjects(now, stoppedDeps);
    await reconcileProject(coordinatorId, now, stoppedDeps);
    expect(drainStopped).not.toHaveBeenCalled();

    // 2. Report queued while user-paused must NOT drain in either sweep.
    const drainPaused = vi.fn(async () => {});
    const pausedDeps = baseDeps({
      sessionMeta: () => idleMeta({ userPaused: true, userPausedAt: 12_000 }),
      drain: drainPaused,
      upgradeBaselineMs: 0,
    });
    await reconcileAllProjects(now, pausedDeps);
    await reconcileProject(coordinatorId, now, pausedDeps);
    expect(drainPaused).not.toHaveBeenCalled();

    // 3. Report queued while an open decision card waits on user must NOT drain in either sweep.
    const drainDecision = vi.fn(async () => {});
    const decisionDeps = baseDeps({
      hasOpenDecision: () => true,
      drain: drainDecision,
      upgradeBaselineMs: 0,
    });
    await reconcileAllProjects(now, decisionDeps);
    await reconcileProject(coordinatorId, now, decisionDeps);
    expect(drainDecision).not.toHaveBeenCalled();

    // Clear coordinator inbox, test worker cases.
    markInboxItemsRead([reportId]);

    // 4. Queued agent message to a worker on a parked thread must NOT drain in either sweep.
    const workerMsgId = enqueueInboxItem({
      sessionId: workerId,
      source: 'agent',
      sender: coordinatorId,
      text: 'Continue old work',
    });
    setInboxCreatedAt(workerMsgId, 10_000);
    const drainParked = vi.fn(async () => {});
    const parkedDeps = baseDeps({
      workers: () => [makeWorker({ thread: 100 })],
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ seq: 100, parked: { at: 9_000, reason: 'parked', by: 'user' }, workers: [workerId] })] }),
      drain: drainParked,
      upgradeBaselineMs: 0,
    });
    await reconcileAllProjects(now, parkedDeps);
    await reconcileProject(coordinatorId, now, parkedDeps);
    expect(drainParked).not.toHaveBeenCalled();

    // 5. Queued agent message to a manually stopped worker must NOT drain in either sweep.
    const drainStoppedWorker = vi.fn(async () => {});
    const stoppedWorkerDeps = baseDeps({
      workers: () => [makeWorker({ thread: 100 })],
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ seq: 100, workers: [workerId] })] }),
      sessionMeta: (id) => id === workerId ? idleMeta({ manuallyStopped: true, stoppedAt: 12_000 }) : idleMeta(),
      drain: drainStoppedWorker,
      upgradeBaselineMs: 0,
    });
    await reconcileAllProjects(now, stoppedWorkerDeps);
    await reconcileProject(coordinatorId, now, stoppedWorkerDeps);
    expect(drainStoppedWorker).not.toHaveBeenCalled();
  });

  it('allows new direct user input after stop/pause and never holds a genuine reply behind a decision', async () => {
    const now = 200_000;
    append(coordinatorId, 'turn:end', {}, now - 5_000);

    // 1. New direct user input queued AFTER stop legitimately resumes work.
    const userAfterStop = enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'user',
      text: 'ok continue now',
    });
    setInboxCreatedAt(userAfterStop, 20_000);
    const drain1 = vi.fn(async (id: string) => {
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });
    await reconcileAllProjects(now, baseDeps({
      sessionMeta: () => idleMeta({ manuallyStopped: true, stoppedAt: 12_000 }),
      drain: drain1,
      upgradeBaselineMs: 0,
    }));
    expect(drain1).toHaveBeenCalledWith(coordinatorId);

    // 2. Genuine user reply (or decision answer) is NEVER held behind an open decision card.
    const replyWhileDecision = enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'decision',
      text: 'Answered: Option A',
    });
    setInboxCreatedAt(replyWhileDecision, 25_000);
    const drain2 = vi.fn(async (id: string) => {
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });
    await reconcileAllProjects(now, baseDeps({
      hasOpenDecision: () => true,
      drain: drain2,
      upgradeBaselineMs: 0,
    }));
    expect(drain2).toHaveBeenCalledWith(coordinatorId);

    // 3. After reconcileAllProjects drains coordinator, reconcileProject in the same sweep
    //    must NOT fall through to enqueue a second wake for an open ready thread.
    const reportId = enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'worker-report',
      worker: workerId,
      text: 'All checks green.',
    });
    setInboxCreatedAt(reportId, 30_000);
    const drain3 = vi.fn(async (id: string) => {
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });
    await reconcileAllProjects(now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), outcome: 'Ship fix', open: [makeThread()] }),
      drain: drain3,
      upgradeBaselineMs: 0,
    }));
    expect(drain3).toHaveBeenCalledTimes(1);
    expect(unreadInboxItems(coordinatorId)).toHaveLength(0);
  });

  it('does not awaken historical projects on upgrade without evidence of pending work, while still draining real unread inboxes', async () => {
    const upgradeBaselineMs = 500_000;
    const now = upgradeBaselineMs + ACTIONABLE_GRACE_MS + 10_000;
    // Historical activity from 2 hours before upgrade.
    const histTs = upgradeBaselineMs - 2 * 60 * 60_000;
    append(coordinatorId, 'turn:end', {}, histTs);

    const drain = vi.fn(async (id: string) => {
      markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
    });
    const histDeps = baseDeps({
      projectState: () => ({
        ...emptyProjectState(),
        outcome: 'Old project',
        open: [makeThread({ seq: 100, at: histTs, updatedAt: histTs, waitingSince: histTs })],
      }),
      workers: () => [makeWorker({ phase: 'working', since: histTs })],
      jobs: () => [makeJob({ startedAt: histTs - 10_000, finishedAt: histTs, exitCode: 0 })],
      sessionMeta: () => idleMeta({ lastEventAt: histTs, lastRealTurnAt: histTs, lastRealTurnStartAt: histTs - 1_000, lastRealTurnEndAt: histTs }),
      drain,
      upgradeBaselineMs,
    });

    await reconcileAllProjects(now, histDeps);
    expect(drain).not.toHaveBeenCalled();
    expect(unreadInboxItems(coordinatorId)).toHaveLength(0);

    // With concrete pending work (a durable unread report in session_inbox), it DOES drain!
    enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'worker-report',
      worker: workerId,
      text: 'Stranded report from before restart.',
    });
    await reconcileAllProjects(now, histDeps);
    expect(drain).toHaveBeenCalledTimes(1);
    expect(drain).toHaveBeenCalledWith(coordinatorId);
  });
});

describe('pause detection — exact user instruction parsing', () => {
  it('distinguishes real pause instructions from negations, bug descriptions, and server context', () => {
    // True pauses
    expect(isUserPauseInstruction('stop')).toBe(true);
    expect(isUserPauseInstruction('please stop for now')).toBe(true);
    expect(isUserPauseInstruction('pause here until tomorrow')).toBe(true);
    expect(isUserPauseInstruction('hold off for now')).toBe(true);
    expect(isUserPauseInstruction('leave it for now')).toBe(true);
    expect(isUserPauseInstruction('wait for me')).toBe(true);
    expect(isUserPauseInstruction('let me review this first')).toBe(true);
    expect(isUserPauseInstruction('park this for later')).toBe(true);
    expect(isUserPauseInstruction("don't proceed yet")).toBe(true);
    expect(isUserPauseInstruction('do not continue until I check')).toBe(true);

    // Must NOT match negations or prose describing stops/pauses
    expect(isUserPauseInstruction("don't stop")).toBe(false);
    expect(isUserPauseInstruction("don’t stop until all checks pass")).toBe(false);
    expect(isUserPauseInstruction('do not pause the benchmark')).toBe(false);
    expect(isUserPauseInstruction('never stop retrying')).toBe(false);
    expect(isUserPauseInstruction('it seems like the project has just stopped')).toBe(false);
    expect(isUserPauseInstruction('fix the stop button and pause detection')).toBe(false);
    expect(isUserPauseInstruction('a report already queued when you stop could start work again')).toBe(false);
    expect(isUserPauseInstruction('why did it pause?')).toBe(false);

    // Strips all server context blocks cleanly
    const withServerBlocks = `${SERVER_NOTE_PREFIX} Pause and stop rules apply here.]\n${SERVER_NOTE_END}\n\nkeep going`;
    expect(stripAllServerContext(withServerBlocks)).toBe('keep going');
    expect(isUserPauseInstruction(stripAllServerContext(withServerBlocks))).toBe(false);
  });

  it('reads actual user instruction in mixed batches, ignores server context, and keeps pause after unrelated automated turns', () => {
    const t = 1_000;
    // 1. Direct send with server context containing "pause" / "stop" -> user text says "don't stop" -> NOT paused.
    append(coordinatorId, 'user:sent', {}, t);
    append(coordinatorId, 'input:sent', {
      text: `${SERVER_NOTE_PREFIX} Respect any pause or stop.]\n${SERVER_NOTE_END}\ndon't stop until tests pass`,
    }, t + 1);
    append(coordinatorId, 'turn:end', {}, t + 2);
    expect(readSessionTurnSnapshot(coordinatorId).userPaused).toBe(false);

    // 2. Mixed batch: worker report says "I'll pause and stop here", user says "keep going" -> NOT paused.
    append(coordinatorId, 'input:queued', { id: 'q-wr-1', source: 'worker-report', text: 'please pause and stop here' }, t + 10);
    append(coordinatorId, 'user:sent', {}, t + 11);
    append(coordinatorId, 'input:queued', { id: 'q-u-1', source: 'user', text: 'keep going' }, t + 12);
    append(coordinatorId, 'input:sent', { text: '[From the server: 2 items...]\n[End of server note]\n[Worker ...]\nplease pause and stop here\n\n[From User · 10:00]\nkeep going' }, t + 13);
    append(coordinatorId, 'turn:end', {}, t + 14);
    expect(readSessionTurnSnapshot(coordinatorId).userPaused).toBe(false);

    // 3. Mixed batch: worker report says "ready to continue", user says "pause here" -> PAUSED!
    append(coordinatorId, 'input:queued', { id: 'q-wr-2', source: 'worker-report', text: 'ready to continue' }, t + 20);
    append(coordinatorId, 'user:sent', {}, t + 21);
    append(coordinatorId, 'input:queued', { id: 'q-u-2', source: 'user', text: 'pause here until tomorrow' }, t + 22);
    append(coordinatorId, 'input:sent', { text: 'batched...' }, t + 23);
    append(coordinatorId, 'turn:end', {}, t + 24);
    expect(readSessionTurnSnapshot(coordinatorId).userPaused).toBe(true);

    // 4. 15 unrelated automated turns happen after the pause -> STILL PAUSED!
    for (let i = 0; i < 15; i++) {
      append(coordinatorId, 'input:sent', { text: `[Worker conv-w${i}] automated update ${i}` }, t + 100 + i * 2);
      append(coordinatorId, 'turn:end', {}, t + 101 + i * 2);
    }
    expect(readSessionTurnSnapshot(coordinatorId).userPaused).toBe(true);

    // 5. New direct user message clears the pause!
    append(coordinatorId, 'user:sent', {}, t + 500);
    append(coordinatorId, 'input:sent', { text: 'ok resume now' }, t + 501);
    append(coordinatorId, 'turn:end', {}, t + 502);
    expect(readSessionTurnSnapshot(coordinatorId).userPaused).toBe(false);

    // 6. Pause again, then decision answer clears the pause!
    append(coordinatorId, 'user:sent', {}, t + 600);
    append(coordinatorId, 'input:sent', { text: 'stop for now' }, t + 601);
    append(coordinatorId, 'turn:end', {}, t + 602);
    expect(readSessionTurnSnapshot(coordinatorId).userPaused).toBe(true);

    append(coordinatorId, 'input:queued', { id: 'q-dec-1', source: 'decision', text: 'Answered: Ship it' }, t + 700);
    append(coordinatorId, 'decision:answered', { id: 'dec-1', answer: 'Ship it', inboxId: 'q-dec-1' }, t + 701);
    append(coordinatorId, 'user:sent', {}, t + 702);
    append(coordinatorId, 'turn:end', {}, t + 703);
    expect(readSessionTurnSnapshot(coordinatorId).userPaused).toBe(false);
  });
});

describe('readSessionTurnSnapshot — idle retirement', () => {
  it('is not a Stop, and does not hide one made before it', () => {
    append(coordinatorId, 'input:sent', { text: 'go' }, 1_000);
    append(coordinatorId, 'turn:end', {}, 1_001);
    append(coordinatorId, 'stop:requested', { reason: 'idle_timeout' }, 2_000);
    append(coordinatorId, 'run:end', { reason: 'idle_timeout' }, 2_001);
    expect(readSessionTurnSnapshot(coordinatorId)).toMatchObject({ manuallyStopped: false, exitSummary: 'ended quietly without a report' });

    append(coordinatorId, 'input:sent', { text: 'go on' }, 3_000);
    append(coordinatorId, 'stop:requested', {}, 3_001);
    append(coordinatorId, 'turn:end', {}, 3_002);
    append(coordinatorId, 'stop:requested', { reason: 'idle_timeout' }, 4_000);
    append(coordinatorId, 'run:end', { reason: 'idle_timeout' }, 4_001);
    expect(readSessionTurnSnapshot(coordinatorId)).toMatchObject({ manuallyStopped: true, stoppedAt: 3_001 });
  });
});

describe('readProjectProgress — UI-safe progress signals', () => {
  it('distinguishes working, waiting (with resume mechanism & automatic flag), needs_you, stalled, paused, finished, and quiet idle', () => {
    const now = 1_000 + ACTIONABLE_GRACE_MS + 5_000;

    // 1. Working (active worker) — active list names the worker
    const working = readProjectProgress(coordinatorId, now, baseDeps({
      workers: () => [makeWorker({ phase: 'working', since: 2_000 })],
      runtime: (id) => (id === workerId ? 'working' : 'idle'),
      liveness: (id) => ({ active: id === workerId, pendingWork: false, processAlive: true }),
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ workers: [workerId] })] }),
    }));
    expect(working).toMatchObject({
      phase: 'working',
      activeCount: 1,
      active: [{ kind: 'worker', worker: workerId }],
      stalls: [],
    });

    // 2. Waiting on tracked waiting job — states how it will resume and automatic: true
    const waitingJob = readProjectProgress(coordinatorId, now, baseDeps({
      jobs: () => [makeJob({ finishedAt: undefined, exitCode: undefined, waiting: 'GPU queue to report outcome', reportedAt: now - 10_000, movedAt: now - 10_000 })],
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ waitingOn: { kind: 'dependency', text: 'GPU queue' } })] }),
    }));
    expect(waitingJob?.phase).toBe('waiting');
    expect(waitingJob?.waits[0]).toMatchObject({
      what: 'GPU queue to report outcome',
      resumesBy: 'job_completion',
      automatic: true,
      mechanism: 'tracked job "Check first training run" finishes',
    });
    expect(waitingJob?.waits[1]).toMatchObject({
      resumesBy: 'external_dependency',
      automatic: false,
    });

    // 3. Needs you (open decision card)
    const needsYou = readProjectProgress(coordinatorId, now, baseDeps({
      hasOpenDecision: () => true,
      openDecisions: () => [{ asked: { id: 'd1', question: 'Deploy?', options: [] }, seq: 50, shownAt: 4_000 }],
      projectState: () => ({ ...emptyProjectState(), open: [makeThread()] }),
    }));
    expect(needsYou).toMatchObject({ phase: 'needs_you', needsYouCount: 1, since: 4_000 });

    // 4. Stalled — provider/runtime mismatch (excluded from active!)
    const mismatch = readProjectProgress(coordinatorId, now, baseDeps({
      runtime: () => 'working',
      liveness: () => ({ active: true, pendingWork: false, processAlive: true }),
      providerMismatch: (id) => id === coordinatorId,
    }));
    expect(mismatch?.phase).toBe('stalled');
    expect(mismatch?.active).toEqual([]);
    expect(mismatch?.stalls[0]).toMatchObject({ kind: 'runtime_mismatch', recoverable: true, wake: 'pending' });

    // 5. Stalled — open ready thread with no executor
    const orphanedThread = readProjectProgress(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread()] }),
    }));
    expect(orphanedThread?.phase).toBe('stalled');
    expect(orphanedThread?.stalls[0]).toMatchObject({
      kind: 'actionable_without_executor',
      threadSeq: 100,
      recoverable: true,
      wake: 'pending',
      since: 1_000,
    });

    // 6. Paused (parked threads vs manual pause)
    const parked = readProjectProgress(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ parked: { at: 3_000, reason: 'later', by: 'user' } })] }),
    }));
    expect(parked).toMatchObject({ phase: 'paused', pausedBy: 'parked', since: 3_000, stalls: [] });

    // 7. Finished (outcome set, all threads closed)
    const finished = readProjectProgress(coordinatorId, now, baseDeps({
      projectState: () => ({ ...emptyProjectState(), outcome: 'Complete', closed: [makeThread({ closedAt: 2_000 })] }),
    }));
    expect(finished).toMatchObject({ phase: 'finished', since: 2_000, stalls: [] });

    // 8. Normal quiet turn (idle, no open threads)
    const idle = readProjectProgress(coordinatorId, now, baseDeps({
      projectState: () => emptyProjectState(),
    }));
    expect(idle).toMatchObject({ phase: 'idle', stalls: [] });
  });

  it('says a failed job is unattended only when no agent has it in hand', () => {
    const ended = 100_000, now = ended + 10 * 60_000;
    const failed = makeJob({ session: workerId, label: 'Print the map', finishedAt: undefined, exitCode: 1, stopped: 'Exited with code 1', reportedAt: ended });
    const read = (over: Partial<ProjectReconcilerDeps> = {}, job = failed) => readProjectProgress(coordinatorId, now, baseDeps({
      jobs: () => [job],
      workers: () => [makeWorker({ since: 2_000 })],
      projectState: () => ({ ...emptyProjectState(), open: [makeThread({ workers: [workerId] })] }),
      ...over,
    }))?.stalls.find(({ kind }) => kind === 'job_failed');
    const only = (id: string, over: Partial<SessionTurnSnapshot>) => (each: string) => idleMeta(each === id ? over : {});

    // The coordinator is about to be told.
    expect(read()).toMatchObject({ wake: 'pending', session: workerId });
    expect(read()?.unattended).toBeUndefined();
    // It can't be: the user stopped it.
    const stopped = { sessionMeta: only(coordinatorId, { manuallyStopped: true }) };
    expect(read(stopped)?.unattended).toBe(true);
    // Whoever ran it is still at work, or has reported since, or was put aside.
    expect(read({ ...stopped, liveness: (id) => ({ active: id === workerId, pendingWork: false, processAlive: true }) })?.unattended).toBeUndefined();
    expect(read({ ...stopped, workers: () => [makeWorker({ phase: 'reported', since: ended + 1 })] })?.unattended).toBeUndefined();
    expect(read({ ...stopped, projectState: () => ({ ...emptyProjectState(), open: [makeThread({ workers: [workerId], parked: { at: 1, reason: 'later', by: 'user' } })] }) })?.unattended).toBeUndefined();
    // It went down with the worker the user stopped.
    expect(read({ sessionMeta: () => idleMeta({ manuallyStopped: true }) }, { ...failed, stopped: 'Stopped by SIGTERM' })?.unattended).toBeUndefined();

    // Told, and it finished a turn after that; or that turn came to nothing.
    enqueueInboxItem({ sessionId: coordinatorId, source: 'agent', sender: 'the server', text: 'failed', deliveryId: `job-failed:${workerId}:Print the map:1000` });
    DatabaseProvider.getInstance().getDb().prepare('UPDATE session_inbox SET read_at = ? WHERE session_id = ?').run(new Date(ended + 60_000).toISOString(), coordinatorId);
    expect(read()).toMatchObject({ wake: 'sent' });
    expect(read({ sessionMeta: only(coordinatorId, { lastRealTurnStartAt: ended + 60_000, lastRealTurnEndAt: ended + 90_000, lastCleanTurnEndAt: null }) })?.unattended).toBe(true);
    expect(read({ sessionMeta: only(coordinatorId, { lastRealTurnStartAt: ended + 60_000, lastRealTurnEndAt: ended + 90_000, lastCleanTurnEndAt: ended + 90_000 }) })?.unattended).toBeUndefined();

    // One left running in the background is its own session's to hear of, and is only listed when that came to nothing.
    const left = { ...failed, background: '/tmp/out.log' };
    expect(read({}, left)).toBeUndefined();
    expect(read({ sessionMeta: () => idleMeta({ manuallyStopped: true }) }, left)?.unattended).toBe(true);
  });

  it('keeps a failure the coordinator never heard of, whatever else it does, until it has', async () => {
    const ended = 100_000, now = ended + 10 * 60_000, later = { lastRealTurnStartAt: ended + 60_000, lastRealTurnEndAt: ended + 90_000, lastCleanTurnEndAt: ended + 90_000 };
    const left = makeJob({ session: workerId, label: 'Print the map', finishedAt: undefined, exitCode: 1, stopped: 'Exited with code 1', reportedAt: ended, background: '/tmp/out.log' });
    const read = (coordinator: Partial<SessionTurnSnapshot>, at = now) => readProjectProgress(coordinatorId, at, baseDeps({
      jobs: () => [left], workers: () => [makeWorker({ since: 2_000 })],
      sessionMeta: (id) => idleMeta(id === coordinatorId ? coordinator : { manuallyStopped: true }),
      // Whole turns of its own about something else, with nothing that can reach it by itself.
      circuitOpen: (id) => id === coordinatorId,
    }))?.stalls.find(({ kind }) => kind === 'job_failed');
    expect(read(later)?.unattended).toBe(true);

    // The worker was stopped before it could hear, so the coordinator is told instead, and has it once it finishes a turn after that.
    storage.write({ sessionId: workerId, seq: 1, runId: 'r', timestamp: 1, type: 'input:sent', data: {} } as never);
    storage.write({ sessionId: workerId, seq: 2, runId: 'r', timestamp: 2, type: 'stop:requested', data: { source: 'user' } } as never);
    enqueueInboxItem({ sessionId: workerId, source: 'agent', sender: 'the server', text: 'ended', deliveryId: `job-ended:${workerId}:Print the map:1000` });
    storage.write({ sessionId: coordinatorId, seq: 1, runId: 'r', timestamp: 1, type: 'worker:started', data: { worker: workerId, provider: 'claude', model: null, task: 'Print' } } as never);
    storage.write({ sessionId: coordinatorId, seq: 2, runId: 'r', timestamp: 2, type: 'stop:requested', data: { source: 'user' } } as never);
    const sent = await checkJobStalls(coordinatorId, now, { jobs: () => [left] });
    expect(sent).toEqual([expect.stringContaining('Its worker has stopped')]);
    expect(await checkJobStalls(coordinatorId, now, { jobs: () => [left] })).toEqual([]);
    expect(read(later)?.unattended).toBe(true);
    DatabaseProvider.getInstance().getDb().prepare('UPDATE session_inbox SET read_at = ? WHERE session_id = ?').run(new Date(ended + 120_000).toISOString(), coordinatorId);
    expect(read(later)?.unattended).toBe(true);
    expect(read({ ...later, lastCleanTurnEndAt: ended + 150_000 })).toBeUndefined();
  });

  it('knows a turn that ran to its end from one that was stopped or failed', () => {
    const put = (type: string, timestamp: number, data: unknown = {}) => { storage.write({ sessionId: coordinatorId, seq: ++seq, runId: 'r', timestamp, type, data } as never); };
    put('input:sent', 100); put('turn:end', 200);
    expect(readSessionTurnSnapshot(coordinatorId).lastCleanTurnEndAt).toBe(200);
    put('input:sent', 300); put('turn:end', 400, { error: { message: 'overloaded' } });
    put('input:sent', 500); put('stop:requested', 550, { source: 'user' }); put('turn:end', 600);
    expect(readSessionTurnSnapshot(coordinatorId)).toMatchObject({ lastRealTurnEndAt: 600, lastCleanTurnEndAt: 200 });
    put('input:sent', 700); put('turn:end', 800);
    expect(readSessionTurnSnapshot(coordinatorId).lastCleanTurnEndAt).toBe(800);
  });

  it('aligns readProjectProgress and reconcileProject so a ready thread plus a tracked waiting job or verified pending wake never emits a false actionable_without_executor stall', async () => {
    const now = 1_000 + ACTIONABLE_GRACE_MS + 5_000;
    const readyThread = makeThread({ seq: 300, owner: { kind: 'coordinator' }, waitingOn: null, waitingSince: 1_000 });
    const drain = vi.fn(async () => {});

    // 1. Ready coordinator-owned thread + running tracked job with `job.waiting` -> waiting, NO false stall!
    const waitingJobDeps = baseDeps({
      jobs: () => [makeJob({
        label: 'gpu-eval',
        finishedAt: undefined,
        exitCode: undefined,
        waiting: 'GPU queue to report outcome',
        reportedAt: now - 5_000,
        movedAt: now - 5_000,
      })],
      projectState: () => ({ ...emptyProjectState(), outcome: 'Ship eval', open: [readyThread] }),
      drain,
    });
    const waitingJobProgress = readProjectProgress(coordinatorId, now, waitingJobDeps);
    expect(waitingJobProgress?.phase).toBe('waiting');
    expect(waitingJobProgress?.stalls).toEqual([]);
    expect(waitingJobProgress?.waits).toEqual([
      expect.objectContaining({
        what: 'GPU queue to report outcome',
        resumesBy: 'job_completion',
        automatic: true,
        jobLabel: 'gpu-eval',
      }),
    ]);
    const waitingJobSweep = await reconcileProject(coordinatorId, now, waitingJobDeps);
    expect(waitingJobSweep.actionableWorkNotified).toBe(false);

    // 2. Ready thread + coordinator armed pendingWork (background task / scheduled wakeup) -> waiting, NO false stall!
    const coordPendingDeps = baseDeps({
      liveness: (id) => ({ active: false, pendingWork: id === coordinatorId, processAlive: true }),
      projectState: () => ({ ...emptyProjectState(), outcome: 'Ship eval', open: [readyThread] }),
      drain,
    });
    const coordPendingProgress = readProjectProgress(coordinatorId, now, coordPendingDeps);
    expect(coordPendingProgress?.phase).toBe('waiting');
    expect(coordPendingProgress?.stalls).toEqual([]);
    expect((await reconcileProject(coordinatorId, now, coordPendingDeps)).actionableWorkNotified).toBe(false);

    // 3. Ready thread + worker armed pendingWork -> waiting, NO false stall!
    const workerPendingDeps = baseDeps({
      workers: () => [makeWorker({ phase: 'working', since: 1_000, thread: 301 })],
      liveness: (id) => ({ active: false, pendingWork: id === workerId, processAlive: true }),
      projectState: () => ({ ...emptyProjectState(), outcome: 'Ship eval', open: [readyThread] }),
      drain,
    });
    const workerPendingProgress = readProjectProgress(coordinatorId, now, workerPendingDeps);
    expect(workerPendingProgress?.phase).toBe('waiting');
    expect(workerPendingProgress?.stalls).toEqual([]);
    expect((await reconcileProject(coordinatorId, now, workerPendingDeps)).actionableWorkNotified).toBe(false);

    // 4. Ready thread + worker waiting on verified server restart -> waiting, NO false stall!
    const restartWaitDeps = baseDeps({
      workers: () => [makeWorker({ phase: 'reported', waitingOn: 'the next quiet restart', since: 1_000, thread: 301 })],
      projectState: () => ({ ...emptyProjectState(), outcome: 'Ship eval', open: [readyThread] }),
      drain,
    });
    const restartWaitProgress = readProjectProgress(coordinatorId, now, restartWaitDeps);
    expect(restartWaitProgress?.phase).toBe('waiting');
    expect(restartWaitProgress?.stalls).toEqual([]);
    expect((await reconcileProject(coordinatorId, now, restartWaitDeps)).actionableWorkNotified).toBe(false);

    // 5. Contrast: ready thread + ONLY a non-automatic external wait on another thread -> STILL flags actionable_without_executor!
    const nonAutoDeps = baseDeps({
      projectState: () => ({
        ...emptyProjectState(),
        outcome: 'Ship eval',
        open: [
          readyThread,
          makeThread({ seq: 302, waitingOn: { kind: 'dependency', text: 'Upstream release' } }),
        ],
      }),
      drain,
    });
    const nonAutoProgress = readProjectProgress(coordinatorId, now, nonAutoDeps);
    expect(nonAutoProgress?.phase).toBe('stalled');
    expect(nonAutoProgress?.stalls.map((s) => s.kind)).toContain('actionable_without_executor');
    expect((await reconcileProject(coordinatorId, now, nonAutoDeps)).actionableWorkNotified).toBe(true);
  });
});
