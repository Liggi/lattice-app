/**
 * Real-server reads for `readProjectProgress` and `GET /api/sessions/status`:
 * - verifies edge cases over real SQLite events, project folds, decisions and inbox rows
 * - verifies bounded reads and zero steady-state status-window re-reads on a
 *   representative 20-worker synthetic roster
 */

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { initEventMessageReader } from '../../src/harness/event-message-reader.js';
import { SqliteEventStorageAdapter } from '../../src/harness/sqlite-event-storage.js';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider.js';
import { ConversationService } from '../../src/services/sessions/conversation-service.js';
import { SessionInfoService } from '../../src/services/sessions/session-info-service.js';
import { clearFoldCache } from '../../src/services/sessions/fold-cache.js';
import { __resetNeedsYouForTests } from '../../src/services/sessions/project-needs-you.js';
import {
  ACTIONABLE_GRACE_MS,
  __resetReconcilerCachesForTests,
  readProjectProgress,
  reconcileProject,
} from '../../src/services/sessions/project-reconciler.js';
import {
  __resetRetryCircuitForTests,
  enqueueInboxItem,
  markInboxItemsRead,
  unreadInboxItems,
} from '../../src/services/sessions/session-inbox.js';
import {
  __resetStatusCachesForTests,
  createSessionStatusRoutes,
} from '../../src/routes/session/session-status.routes.js';
import { DECISION_ASKED_EVENT } from '../../src/types/decisions.js';
import { PROJECT_NOTED_EVENT } from '../../src/types/project-state.js';

vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => null,
}));

let storage: SqliteEventStorageAdapter;
let sessionInfoService: SessionInfoService;
let seqBySession = new Map<string, number>();

function append(sessionId: string, type: string, data: unknown = {}, timestamp = Date.now()): SessionEvent {
  const nextSeq = (seqBySession.get(sessionId) ?? 0) + 1;
  seqBySession.set(sessionId, nextSeq);
  const event = { sessionId, seq: nextSeq, runId: 'run-1', timestamp, type, data } as SessionEvent;
  storage.write(event);
  return event;
}

function createCoordinator(name = 'Coord'): string {
  const conv = ConversationService.getInstance().createConversation({
    workingDirectory: '/tmp/progress-status-test',
    provider: 'codex',
    providerSessionId: `ps-${Math.random().toString(36).slice(2)}`,
    coordinator: true,
  });
  sessionInfoService.updateSessionInfo(conv.conversationId, { custom_name: name });
  return conv.conversationId;
}

function createWorker(coordinatorId: string): string {
  return ConversationService.getInstance().createConversation({
    workingDirectory: '/tmp/progress-status-test',
    provider: 'claude',
    providerSessionId: `pw-${Math.random().toString(36).slice(2)}`,
    pickedUpFrom: coordinatorId,
  }).conversationId;
}

beforeEach(async () => {
  seqBySession = new Map();
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  __resetRetryCircuitForTests();
  __resetReconcilerCachesForTests();
  __resetStatusCachesForTests();
  __resetNeedsYouForTests();
  clearFoldCache();
  sessionInfoService = new SessionInfoService(':memory:');
  await sessionInfoService.initialize();
  storage = new SqliteEventStorageAdapter(DatabaseProvider.getInstance().getDb());
  initEventMessageReader(storage);
});

afterEach(() => {
  vi.restoreAllMocks();
  __resetReconcilerCachesForTests();
  __resetStatusCachesForTests();
  __resetNeedsYouForTests();
  clearFoldCache();
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

describe('readProjectProgress — real server reads', () => {
  it('counts a decision card linked to a needs_you thread once, and counts an unlinked card separately', () => {
    const coord = createCoordinator();
    const t = 10_000;
    append(coord, 'run:start', {}, t);
    const opened = append(coord, PROJECT_NOTED_EVENT, {
      kind: 'open',
      text: 'Choose deployment strategy',
      by: 'coordinator',
      owner: { kind: 'user' },
      waitingOn: { kind: 'decision', text: 'Pick blue/green or canary' },
    }, t + 10);
    append(coord, DECISION_ASKED_EVENT, {
      id: 'dec-linked',
      question: 'Pick blue/green or canary?',
      options: [{ label: 'Canary', consequence: 'Roll out to 10%' }],
      thread: opened.seq,
    }, t + 20);
    append(coord, 'turn:end', {}, t + 30);

    const linked = readProjectProgress(coord, t + ACTIONABLE_GRACE_MS + 10_000, {
      runtime: () => 'idle',
      jobs: () => [],
    });
    expect(linked).toMatchObject({
      phase: 'needs_you',
      needsYouCount: 1,
      since: t + 10,
    });

    // Replace with an unlinked card: now the thread + the separate card count as 2.
    append(coord, DECISION_ASKED_EVENT, {
      id: 'dec-unlinked',
      question: 'Also approve budget?',
      options: [{ label: 'Yes', consequence: 'Proceed' }],
    }, t + 40);
    append(coord, 'turn:end', {}, t + 50);

    const unlinked = readProjectProgress(coord, t + ACTIONABLE_GRACE_MS + 10_000, {
      runtime: () => 'idle',
      jobs: () => [],
    });
    expect(unlinked).toMatchObject({
      phase: 'needs_you',
      needsYouCount: 2,
    });
  });

  it('reports waiting (inbox_delivery) rather than finished when a queued report sits on an otherwise finished project', () => {
    const coord = createCoordinator();
    const worker = createWorker(coord);
    const t = 10_000;
    append(coord, PROJECT_NOTED_EVENT, { kind: 'outcome', text: 'Ship recovery', by: 'coordinator' }, t);
    const opened = append(coord, PROJECT_NOTED_EVENT, {
      kind: 'open',
      text: 'Verify checks',
      by: 'coordinator',
      owner: { kind: 'coordinator' },
    }, t + 10);
    append(coord, PROJECT_NOTED_EVENT, {
      kind: 'close',
      ref: opened.seq,
      text: 'Verified',
      by: 'coordinator',
    }, t + 20);
    append(coord, 'turn:end', {}, t + 30);

    // Queue an unread worker report on this otherwise finished project.
    const rowId = enqueueInboxItem({
      sessionId: coord,
      source: 'worker-report',
      worker,
      text: 'Late benchmark note.',
    });

    const withQueued = readProjectProgress(coord, t + ACTIONABLE_GRACE_MS + 10_000, {
      runtime: () => 'idle',
      jobs: () => [],
    });
    expect(withQueued?.phase).toBe('waiting');
    expect(withQueued?.recoveryPending).toBe(true);
    expect(withQueued?.waits).toEqual([
      expect.objectContaining({
        resumesBy: 'inbox_delivery',
        automatic: true,
      }),
    ]);

    // Once read, it honestly transitions to finished.
    markInboxItemsRead([rowId]);
    const finished = readProjectProgress(coord, t + ACTIONABLE_GRACE_MS + 20_000, {
      runtime: () => 'idle',
      jobs: () => [],
    });
    expect(finished).toMatchObject({
      phase: 'finished',
      recoveryPending: false,
      since: t + 20,
    });
  });

  it('reports pausedBy user with wake: none on paused/stopped work, and wake: sent + sentAt on already-reconciled work', async () => {
    const coord = createCoordinator();
    const t = 10_000;
    append(coord, PROJECT_NOTED_EVENT, { kind: 'outcome', text: 'Ship recovery', by: 'coordinator' }, t);
    append(coord, PROJECT_NOTED_EVENT, {
      kind: 'open',
      text: 'Run final verification',
      by: 'coordinator',
      owner: { kind: 'coordinator' },
      nextAction: 'Run suite',
    }, t + 10);
    append(coord, 'input:sent', { text: 'start' }, t + 15);
    append(coord, 'turn:end', {}, t + 20);

    const now = t + ACTIONABLE_GRACE_MS + 10_000;

    // 1. Before reconciliation: stall has wake: 'pending', recoverable: true.
    const before = readProjectProgress(coord, now, { runtime: () => 'idle', jobs: () => [] });
    expect(before?.phase).toBe('stalled');
    expect(before?.stalls[0]).toMatchObject({
      kind: 'actionable_without_executor',
      wake: 'pending',
      recoverable: true,
      since: t + 10,
    });

    // 2. Reconcile wakes coordinator once and marks it read; coordinator stays quiet.
    await reconcileProject(coord, now, {
      runtime: () => 'idle',
      jobs: () => [],
      drain: async (id) => {
        markInboxItemsRead(unreadInboxItems(id).map((r) => r.id));
      },
    });
    const afterReconcile = readProjectProgress(coord, now + 120_000, { runtime: () => 'idle', jobs: () => [] });
    expect(afterReconcile?.phase).toBe('stalled');
    expect(afterReconcile?.stalls[0]).toMatchObject({
      kind: 'actionable_without_executor',
      wake: 'sent',
      recoverable: false,
      since: t + 10,
    });
    expect(typeof afterReconcile?.stalls[0].sentAt).toBe('number');

    // 3. User sends a pause instruction -> phase becomes paused (pausedBy: 'user') and recoveryPending: false.
    append(coord, 'user:sent', {}, now + 130_000);
    append(coord, 'input:sent', { text: 'pause here for today' }, now + 130_001);
    append(coord, 'turn:end', {}, now + 130_002);

    const paused = readProjectProgress(coord, now + 200_000, { runtime: () => 'idle', jobs: () => [] });
    expect(paused).toMatchObject({
      phase: 'paused',
      pausedBy: 'user',
      recoveryPending: false,
      since: now + 130_000,
    });
  });

  it('does not claim an automatic wake for dead-worker waits, external dependencies, or exempt user waits', () => {
    const coord = createCoordinator();
    const idleWorker = createWorker(coord);
    const liveWorker = createWorker(coord);
    const t = 10_000;

    append(coord, 'worker:started', { worker: idleWorker, provider: 'claude', model: null, task: 'Idle task' }, t);
    append(coord, 'worker:reported', { worker: idleWorker, model: null, text: "Waiting on: the user's approval before deploy" }, t + 10);
    append(coord, PROJECT_NOTED_EVENT, {
      kind: 'open',
      text: 'Blocked on idle worker',
      by: 'coordinator',
      owner: { kind: 'coordinator' },
      waitingOn: { kind: 'worker', worker: idleWorker, text: 'Idle worker result' },
    }, t + 30);
    append(coord, PROJECT_NOTED_EVENT, {
      kind: 'open',
      text: 'Blocked on external review',
      by: 'coordinator',
      owner: { kind: 'external', who: 'Robin' },
    }, t + 40);
    append(coord, 'turn:end', {}, t + 50);

    // Give idleWorker a closed turn so its runtime is idle, not active.
    append(idleWorker, 'run:start', {}, t);
    append(idleWorker, 'turn:end', {}, t + 10);

    const progress = readProjectProgress(coord, t + 100_000, {
      runtime: () => 'idle',
      liveness: () => ({ active: false, pendingWork: false, processAlive: true }),
      jobs: () => [],
    });
    expect(progress?.phase).toBe('waiting');
    // None of these three waits have a verified automatic wake mechanism!
    expect(progress?.waits.every((w) => w.automatic === false)).toBe(true);
    expect(progress?.waits.some((w) => w.resumesBy === 'worker_report')).toBe(false);
    expect(progress?.waits.some((w) => w.resumesBy === 'user_action' && w.worker === idleWorker)).toBe(true);

    // Contrast: when a worker IS armed (pendingWork), a thread waiting on it DOES claim automatic: true.
    append(coord, 'worker:started', { worker: liveWorker, provider: 'claude', model: null, task: 'Armed task' }, t + 60);
    append(coord, PROJECT_NOTED_EVENT, {
      kind: 'open',
      text: 'Blocked on armed worker',
      by: 'coordinator',
      owner: { kind: 'coordinator' },
      waitingOn: { kind: 'worker', worker: liveWorker, text: 'Armed worker result' },
    }, t + 70);
    const withArmed = readProjectProgress(coord, t + 100_000, {
      runtime: () => 'idle',
      liveness: (id) => ({ active: false, pendingWork: id === liveWorker, processAlive: true }),
      jobs: () => [],
    });
    expect(withArmed?.phase).toBe('waiting');
    // Automatic waits sort first ahead of manual/external waits.
    expect(withArmed?.waits[0]?.automatic).toBe(true);
    expect(withArmed?.waits.some((w) => w.resumesBy === 'worker_report' && w.automatic === true && w.worker === liveWorker)).toBe(true);
  });
});

describe('GET /api/sessions/status — bounded reads on a representative 20-worker roster', () => {
  it('bounds status-window size to <=200 on cold poll and performs zero window re-reads on steady-state polls', async () => {
    const coord = createCoordinator('Big Project');
    const workers: string[] = [];
    const baseTs = Date.now() - 120_000;

    append(coord, 'run:start', { config: { extra: { provider: 'codex' } } }, baseTs);
    append(coord, PROJECT_NOTED_EVENT, { kind: 'outcome', text: 'Large roster project', by: 'coordinator' }, baseTs + 1);
    const thread = append(coord, PROJECT_NOTED_EVENT, {
      kind: 'open',
      text: 'Run 20-worker sweep',
      by: 'coordinator',
      owner: { kind: 'coordinator' },
    }, baseTs + 2);

    // Seed many user:sent and input:sent events on coordinator to verify no full-log spread occurs.
    for (let i = 0; i < 40; i++) {
      append(coord, 'user:sent', {}, baseTs + 10 + i * 3);
      append(coord, 'input:sent', { text: `check ${i}` }, baseTs + 11 + i * 3);
      append(coord, 'turn:end', {}, baseTs + 12 + i * 3);
    }

    for (let i = 0; i < 20; i++) {
      const w = createWorker(coord);
      workers.push(w);
      append(coord, 'worker:started', {
        worker: w,
        provider: 'claude',
        model: 'claude-opus-5-5',
        task: `Shard ${i}`,
        thread: thread.seq,
      }, baseTs + 200 + i);
      append(coord, 'worker:reported', {
        worker: w,
        model: 'claude-opus-5-5',
        text: `Shard ${i} finished.`,
      }, baseTs + 300 + i);

      // Give each worker 60 events so a 1000-window vs 200-window spy catches any oversize read.
      append(w, 'run:start', { config: { extra: { provider: 'claude' } } }, baseTs + 200 + i);
      for (let j = 0; j < 25; j++) {
        append(w, 'input:sent', { text: `step ${j}` }, baseTs + 210 + j * 2);
        append(w, 'turn:end', {}, baseTs + 211 + j * 2);
      }
    }

    // Instrument storage.readStatusWindow to track every call and its requested limit.
    const windowCalls: Array<{ sessionId: string; limit: number }> = [];
    const origReadStatusWindow = storage.readStatusWindow.bind(storage);
    storage.readStatusWindow = (sessionId: string, limit = 200): SessionEvent[] => {
      windowCalls.push({ sessionId, limit });
      return origReadStatusWindow(sessionId, limit);
    };

    const app = express();
    app.use('/api/sessions', createSessionStatusRoutes({
      activeConversationRegistry: { getAll: () => [], get: () => undefined } as never,
      sessionInfoService,
      harnessSessionManager: {
        hasSession: (id: string) => id === coord || workers.includes(id),
        getStatus: () => 'idle',
        getSessionIds: () => [coord, ...workers],
      },
    }));

    // 1. Cold poll: every window read must be strictly bounded (<= 200, never 1000!).
    const first = await request(app).get(`/api/sessions/status?ids=${coord}`).expect(200);
    expect(first.body.sessions[coord].projectProgress).toBeDefined();
    expect(first.body.sessions[coord].projectProgress.phase).toBe('stalled');
    expect(windowCalls.length).toBeGreaterThan(0);
    expect(windowCalls.every((c) => c.limit <= 200)).toBe(true);

    // A worker asked for with its project answers for both, and for nothing else.
    const pair = await request(app).get(`/api/sessions/status?ids=${workers[0]}&withProject=true`).expect(200);
    expect(Object.keys(pair.body.sessions).sort()).toEqual([coord, workers[0]].sort());

    // 2. Five steady-state polls with no new events: ZERO additional readStatusWindow calls!
    const countAfterCold = windowCalls.length;
    for (let poll = 0; poll < 5; poll++) {
      const again = await request(app).get(`/api/sessions/status?ids=${coord}`).expect(200);
      expect(again.body.sessions[coord].projectProgress.phase).toBe('stalled');
    }
    expect(windowCalls.length).toBe(countAfterCold);

    // 3. Adding one new event to a single worker re-reads ONLY that one worker (1 call, limit <= 200).
    append(workers[0], 'turn:end', {}, Date.now());
    await request(app).get(`/api/sessions/status?ids=${coord}`).expect(200);
    const delta = windowCalls.slice(countAfterCold);
    expect(delta).toEqual([{ sessionId: workers[0], limit: 200 }]);
  });
});
