/**
 * Regression suite for the actual automatic inbox delivery boundary.
 *
 * Verifies that explicit user stops and pause instructions are respected across
 * EVERY automatic delivery path (`worker-report-delivery.ts`, `event-side-effects.ts`
 * on inferred `turn:end`, normal `turn:end` and `run:end`, startup `drainAllInboxes()`,
 * and background `handOverNow`), while preserving genuine user resumes (reading queued
 * reports once), intentional direct sends, decision replies, `--interrupt` recovery,
 * restart carry-on, and normal unrelated work.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import request from 'supertest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { SessionManager, type ProcessAdapter } from '@liggi/agent-ui-harness/server';
import { initEventMessageReader } from '../../src/harness/event-message-reader.js';
import { SqliteEventStorageAdapter } from '../../src/harness/sqlite-event-storage.js';
import { createHarnessRoutes } from '../../src/harness/routes.js';
import { createEventSideEffectsCallback } from '../../src/harness/event-side-effects.js';
import { ActiveConversationRegistry } from '../../src/services/process/active-conversation-registry.js';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider.js';
import { ConversationService } from '../../src/services/sessions/conversation-service.js';
import { SessionInfoService } from '../../src/services/sessions/session-info-service.js';
import { __resetTurnAdmissionForTests } from '../../src/services/sessions/turn-admission.js';
import { clearFoldCache } from '../../src/services/sessions/fold-cache.js';

let currentManager: SessionManager | null = null;
let immediateEnabled = true;
let serverPort = 3999;

vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => currentManager,
}));

vi.mock('../../src/services/infrastructure/config-service.js', () => ({
  ConfigService: {
    getInstance: () => ({
      getConfig: () => ({
        server: { host: '127.0.0.1', port: serverPort },
        messaging: { immediateDelivery: immediateEnabled },
      }),
    }),
  },
}));

vi.mock('../../src/services/insights/insights-engine.js', () => ({
  InsightsEngine: { getInstance: () => ({ onInputSent: vi.fn(), onAgentWrote: vi.fn(), onTurnEnd: vi.fn(async () => {}) }) },
}));
vi.mock('../../src/services/notification-service.js', () => ({
  NotificationService: { getInstance: () => ({ notifyTurnFinished: vi.fn(async () => {}) }) },
}));
vi.mock('../../src/services/sessions/context-compaction.js', () => ({
  maybeAutoCompact: vi.fn(async () => false),
  buildContextResourceNote: () => '',
  buildCoordinatorRestore: () => '',
}));
vi.mock('../../src/services/sessions/worker-report-summary.js', () => ({
  noteWorkerReport: vi.fn(),
}));
vi.mock('../../src/services/sessions/worker-wait-phrase.js', () => ({
  noteWorkerWaits: vi.fn(),
}));
vi.mock('../../src/services/sessions/worker-activity.js', () => ({
  noteWorkerActivity: vi.fn(),
  noteWorkerRuntimeChange: vi.fn(),
}));
vi.mock('../../src/services/sessions/coordinator-follow-through.js', () => ({
  checkCoordinatorFollowThrough: vi.fn(),
}));
vi.mock('../../src/services/sessions/held-delivery-settlement.js', () => ({
  settleHeldDeliveries: vi.fn(async () => {}),
}));
vi.mock('../../src/services/sessions/wait-watch.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/sessions/wait-watch.js')>();
  return { ...actual, checkWaitingWorkers: vi.fn(async () => {}) };
});

const inbox = await import('../../src/services/sessions/session-inbox.js');
const { deliverWorkerReport, noteUserStoppedWorker } = await import('../../src/services/sessions/worker-report-delivery.js');
const { handOverNow } = await import('../../src/services/sessions/immediate-delivery.js');
const { reapIdleSessions, IDLE_REAP_AFTER_MS } = await import('../../src/services/sessions/idle-session-reaper.js');

interface FakeHarness {
  manager: SessionManager;
  sendCalls: Array<{ sessionId: string; input: string }>;
  statusBySession: Map<string, string>;
  append: (sessionId: string, type: string, data?: unknown, meta?: SessionEvent['meta'], timestamp?: number) => SessionEvent;
  onStop?: (sessionId: string) => void;
}

function createFakeHarness(storage: SqliteEventStorageAdapter): FakeHarness {
  const seqBySession = new Map<string, number>();
  const listenersBySession = new Map<string, Set<(e: SessionEvent) => void>>();
  const sendCalls: Array<{ sessionId: string; input: string }> = [];
  const statusBySession = new Map<string, string>();
  let clock = Date.now();

  const harness: FakeHarness = {
    sendCalls,
    statusBySession,
    append(sessionId, type, data = {}, meta, timestamp) {
      const nextSeq = (seqBySession.get(sessionId) ?? 0) + 1;
      seqBySession.set(sessionId, nextSeq);
      clock = Math.max(clock + 1, timestamp ?? Date.now());
      const ev = {
        sessionId,
        runId: 'run-1',
        seq: nextSeq,
        timestamp: clock,
        type,
        data,
        ...(meta ? { meta } : {}),
      } as SessionEvent;
      storage.write(ev);
      if (type === 'input:sent') statusBySession.set(sessionId, 'streaming');
      else if (type === 'stop:requested') statusBySession.set(sessionId, 'stopping');
      else if (type === 'turn:end' || type === 'run:end') statusBySession.set(sessionId, 'idle');
      for (const fn of listenersBySession.get(sessionId) ?? []) fn(ev);
      return ev;
    },
    manager: null as unknown as SessionManager,
  };

  const getLog = (sessionId: string) => ({
    append(type: string, data: unknown, _runId: string, _sid: string, meta?: SessionEvent['meta']) {
      return harness.append(sessionId, type, data, meta);
    },
    all: () => storage.read(sessionId),
    latest: () => {
      const all = storage.read(sessionId);
      return all.length > 0 ? all[all.length - 1] : undefined;
    },
    subscribe: (fn: (e: SessionEvent) => void) => {
      const set = listenersBySession.get(sessionId) ?? new Set();
      set.add(fn);
      listenersBySession.set(sessionId, set);
      return () => set.delete(fn);
    },
  });

  harness.manager = {
    getLog,
    getRunId: () => 'run-1',
    countInStorage: (sessionId: string) => storage.read(sessionId).length,
    readFromStorage: (sessionId: string) => storage.read(sessionId),
    inspect: (sessionId: string) => ({
      processAlive: true,
      status: statusBySession.get(sessionId) ?? 'idle',
      resumeId: 'resume-1',
      runId: 'run-1',
    }),
    start: vi.fn(async () => ({ runId: 'run-1', processId: 'p-1' })),
    send: vi.fn(async (sessionId: string, input: string) => {
      sendCalls.push({ sessionId, input });
      harness.append(sessionId, 'input:sent', { text: input });
    }),
    stop: vi.fn(async (sessionId: string) => {
      harness.append(sessionId, 'stop:requested', {});
      harness.onStop?.(sessionId);
    }),
    steer: vi.fn(async () => ({ status: 'rejected' as const, reason: 'no active turn' })),
    reconcileProviderTurn: vi.fn(() => false),
  } as unknown as SessionManager;

  return harness;
}

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 25));
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for async delivery');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('automatic inbox delivery boundary — stop/pause gating & preserved paths', () => {
  let storage: SqliteEventStorageAdapter;
  let harness: FakeHarness;
  let app: express.Express;
  let server: Server;
  let onEvent: (event: SessionEvent) => void;
  let sessionInfo: SessionInfoService;
  let coordinatorId: string;
  let worker1Id: string;
  let worker2Id: string;
  let unrelatedCoordinatorId: string;
  let unrelatedWorkerId: string;

  beforeEach(async () => {
    immediateEnabled = true;
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
    __resetTurnAdmissionForTests();
    inbox.__resetRetryCircuitForTests();
    clearFoldCache();
    sessionInfo = new SessionInfoService(':memory:');
    await sessionInfo.initialize();

    storage = new SqliteEventStorageAdapter(DatabaseProvider.getInstance().getDb());
    initEventMessageReader(storage);

    harness = createFakeHarness(storage);
    currentManager = harness.manager;

    app = express();
    app.use(express.json());
    app.use('/api/harness', createHarnessRoutes(harness.manager, {
      resolveResumeSessionId: () => 'resume-1',
      resolveProvider: () => 'codex',
      resolveWorkingDirectory: () => '/tmp',
      interruptWaitMs: 30,
    }));

    // Bind one explicit 127.0.0.1 HTTP server per test instead of nesting
    // supertest `request(app)` calls inside a stubbed `fetch`. Supertest's
    // ephemeral `listen(0)` binds the IPv6 wildcard `[::]` and rewrites it to
    // `127.0.0.1`, which on macOS can collide with sibling tests bound to
    // `127.0.0.1:0` on the same port and route the inner drain request to the
    // wrong server (returning 404 → `delivery: 'saved'`).
    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    serverPort = (server.address() as AddressInfo).port;

    onEvent = createEventSideEffectsCallback(new ActiveConversationRegistry());

    const convs = ConversationService.getInstance();
    coordinatorId = convs.createConversation({
      workingDirectory: '/tmp/boundary-test',
      provider: 'codex',
      providerSessionId: 'coord-1',
      coordinator: true,
    }).conversationId;
    worker1Id = convs.createConversation({
      workingDirectory: '/tmp/boundary-test',
      provider: 'claude',
      providerSessionId: 'w-1',
      pickedUpFrom: coordinatorId,
    }).conversationId;
    worker2Id = convs.createConversation({
      workingDirectory: '/tmp/boundary-test',
      provider: 'claude',
      providerSessionId: 'w-2',
      pickedUpFrom: coordinatorId,
    }).conversationId;

    unrelatedCoordinatorId = convs.createConversation({
      workingDirectory: '/tmp/boundary-test',
      provider: 'codex',
      providerSessionId: 'coord-2',
      coordinator: true,
    }).conversationId;
    unrelatedWorkerId = convs.createConversation({
      workingDirectory: '/tmp/boundary-test',
      provider: 'claude',
      providerSessionId: 'w-3',
      pickedUpFrom: unrelatedCoordinatorId,
    }).conversationId;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    vi.restoreAllMocks();
    currentManager = null;
    __resetTurnAdmissionForTests();
    inbox.__resetRetryCircuitForTests();
    clearFoldCache();
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
  });

  it('holds a real worker report queued across a manual Stop, inferred turn:end, run:end, later reports, and startup drain, then a genuine user resume reads it ONCE', async () => {
    // 1. Coordinator starts a turn.
    harness.append(coordinatorId, 'run:start', {});
    harness.append(coordinatorId, 'user:sent', {});
    harness.append(coordinatorId, 'input:sent', { text: 'Coordinate the migration' });

    // 2. Worker 1 finishes while coordinator is mid-turn and delivers a real report.
    harness.append(worker1Id, 'input:sent', { text: 'Run migration' });
    harness.append(worker1Id, 'content', { blocks: [{ type: 'text', text: 'Migration passed all checks.' }], messageId: 'm1' });
    harness.append(worker1Id, 'turn:end', {});
    await deliverWorkerReport(worker1Id);

    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(1);
    expect(harness.sendCalls).toHaveLength(0);

    // 3. User presses Stop on the coordinator; inferred turn:end, normal turn:end, and run:end all fire side effects.
    harness.append(coordinatorId, 'stop:requested', {});
    const inferredEnd = harness.append(coordinatorId, 'turn:end', {}, { inferred: true, source: 'recovery' });
    onEvent(inferredEnd);
    await flushAsync();
    expect(harness.sendCalls).toHaveLength(0);

    const normalEnd = harness.append(coordinatorId, 'turn:end', {});
    onEvent(normalEnd);
    await flushAsync();
    expect(harness.sendCalls).toHaveLength(0);

    const stoppedRunEnd = harness.append(coordinatorId, 'run:end', { reason: 'stopped' });
    onEvent(stoppedRunEnd);
    await flushAsync();
    expect(harness.sendCalls).toHaveLength(0);

    // 4. Worker 2 also finishes and calls deliverWorkerReport directly -> recorded & queued, MUST NOT wake stopped coordinator.
    harness.append(worker2Id, 'input:sent', { text: 'Verify staging' });
    harness.append(worker2Id, 'content', { blocks: [{ type: 'text', text: 'Staging verification complete.' }], messageId: 'm2' });
    harness.append(worker2Id, 'turn:end', {});
    await deliverWorkerReport(worker2Id);
    expect(harness.sendCalls).toHaveLength(0);
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(2);

    // 5. Server restart startup drain runs -> MUST NOT wake stopped coordinator.
    await inbox.drainAllInboxes();
    expect(harness.sendCalls).toHaveLength(0);
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(2);

    // 6. Genuine user resume via POST /send -> reads both queued reports + user message in ONE turn.
    const res = await request(server)
      .post(`/api/harness/${coordinatorId}/send`)
      .send({ input: 'Ok resume and review the reports' });
    expect(res.status).toBe(200);
    await waitFor(() => harness.sendCalls.length === 1 && inbox.unreadInboxItems(coordinatorId).length === 0);

    expect(harness.sendCalls).toHaveLength(1);
    expect(harness.sendCalls[0].input).toContain('Migration passed all checks.');
    expect(harness.sendCalls[0].input).toContain('Staging verification complete.');
    expect(harness.sendCalls[0].input).toContain('Ok resume and review the reports');
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(0);

    // 7. Turn ends and another drain/startup pass runs -> reports are NOT re-read.
    const resumeEnd = harness.append(coordinatorId, 'turn:end', {});
    onEvent(resumeEnd);
    await inbox.drainAllInboxes();
    await flushAsync();
    expect(harness.sendCalls).toHaveLength(1);
  });

  it('delivers a mid-turn user pause instruction once, then holds later worker reports across worker-report-delivery, turn:end, and startup drains until resumed', async () => {
    // Coordinator is mid-turn; user queues "pause here".
    harness.append(coordinatorId, 'run:start', {});
    harness.append(coordinatorId, 'user:sent', {});
    harness.append(coordinatorId, 'input:sent', { text: 'Start deployment checks' });

    const pauseRes = await request(server)
      .post(`/api/harness/${coordinatorId}/send`)
      .send({ input: 'pause here for now' });
    expect(pauseRes.status).toBe(200);
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(1);

    // Running turn finishes -> "pause here for now" MUST be delivered (must not pause itself before delivery).
    const firstEnd = harness.append(coordinatorId, 'turn:end', {});
    onEvent(firstEnd);
    await waitFor(() => harness.sendCalls.length === 1 && inbox.unreadInboxItems(coordinatorId).length === 0);
    expect(harness.sendCalls).toHaveLength(1);
    expect(harness.sendCalls[0].input).toContain('pause here for now');

    // Coordinator finishes acknowledging the pause.
    const pauseAckEnd = harness.append(coordinatorId, 'turn:end', {});
    onEvent(pauseAckEnd);
    await flushAsync();
    expect(harness.sendCalls).toHaveLength(1);

    // Now worker 1 reports via deliverWorkerReport -> MUST be held!
    harness.append(worker1Id, 'input:sent', { text: 'Check logs' });
    harness.append(worker1Id, 'content', { blocks: [{ type: 'text', text: 'Logs look clean.' }], messageId: 'm-log' });
    harness.append(worker1Id, 'turn:end', {});
    await deliverWorkerReport(worker1Id);
    await inbox.drainAllInboxes();
    await flushAsync();

    expect(harness.sendCalls).toHaveLength(1);
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(1);

    // User genuinely resumes -> queued report is delivered once with the resume message.
    const resumeRes = await request(server)
      .post(`/api/harness/${coordinatorId}/send`)
      .send({ input: 'go ahead and continue' });
    expect(resumeRes.status).toBe(200);
    await waitFor(() => harness.sendCalls.length === 2 && inbox.unreadInboxItems(coordinatorId).length === 0);

    expect(harness.sendCalls).toHaveLength(2);
    expect(harness.sendCalls[1].input).toContain('Logs look clean.');
    expect(harness.sendCalls[1].input).toContain('go ahead and continue');
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(0);
  });

  it('preserves intentional sends, decision replies, --interrupt recovery, restart carry-on, and normal unrelated work', async () => {
    // 1. Normal unrelated coordinator (not stopped/paused) still drains worker reports immediately.
    harness.append(unrelatedWorkerId, 'input:sent', { text: 'Build UI' });
    harness.append(unrelatedWorkerId, 'content', { blocks: [{ type: 'text', text: 'UI build green.' }], messageId: 'm-ui' });
    harness.append(unrelatedWorkerId, 'turn:end', {});
    await deliverWorkerReport(unrelatedWorkerId);
    expect(harness.sendCalls).toHaveLength(1);
    expect(harness.sendCalls[0].sessionId).toBe(unrelatedCoordinatorId);
    expect(harness.sendCalls[0].input).toContain('UI build green.');

    // 2. Stop coordinatorId -> background handOverNow (worker-stopped) does NOT wake it,
    //    while a genuine user decision reply via handOverNow DOES wake it.
    harness.append(coordinatorId, 'run:start', {});
    harness.append(coordinatorId, 'input:sent', { text: 'Working' });
    harness.append(coordinatorId, 'stop:requested', {});
    harness.append(coordinatorId, 'turn:end', {});

    await noteUserStoppedWorker(worker1Id);
    await flushAsync();
    expect(harness.sendCalls.filter((c) => c.sessionId === coordinatorId)).toHaveLength(0);
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(1);

    const decisionInboxId = inbox.enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'decision',
      text: 'Answered: Approve rollout',
    });
    await handOverNow(coordinatorId, decisionInboxId);
    await flushAsync();
    const coordCallsAfterDecision = harness.sendCalls.filter((c) => c.sessionId === coordinatorId);
    expect(coordCallsAfterDecision).toHaveLength(1);
    expect(coordCallsAfterDecision[0].input).toContain('Approve rollout');

    // 3. Explicit fromAgent send on a stopped idle session still delivers directly.
    harness.append(coordinatorId, 'stop:requested', {});
    harness.append(coordinatorId, 'turn:end', {});
    const agentRes = await request(server)
      .post(`/api/harness/${coordinatorId}/send`)
      .send({ input: 'Direct peer answer', from: worker2Id });
    expect(agentRes.status).toBe(200);
    expect(agentRes.body).toMatchObject({ delivery: 'now' });
    expect(harness.sendCalls.filter((c) => c.sessionId === coordinatorId)).toHaveLength(2);

    // 4. Timed-out --interrupt recovery: interrupt tags its row (`interrupt:*`) so when
    //    the cancelled turn later ends, event-side-effects drains it instead of treating it as a bare Stop.
    harness.append(coordinatorId, 'turn:end', {});
    harness.append(coordinatorId, 'input:sent', { text: 'Stuck turn' });
    const intRes = await request(server)
      .post(`/api/harness/${coordinatorId}/send`)
      .send({ input: 'Switch to plan B', interrupt: true });
    expect(intRes.status).toBe(200);
    expect(intRes.body).toMatchObject({ delivery: 'saved', interrupted: false });
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(1);

    const delayedEnd = harness.append(coordinatorId, 'turn:end', {});
    onEvent(delayedEnd);
    await waitFor(
      () => harness.sendCalls.filter((c) => c.sessionId === coordinatorId).length === 3
        && inbox.unreadInboxItems(coordinatorId).length === 0,
    );
    const coordCallsAfterInterrupt = harness.sendCalls.filter((c) => c.sessionId === coordinatorId);
    expect(coordCallsAfterInterrupt).toHaveLength(3);
    expect(coordCallsAfterInterrupt[2].input).toContain('Switch to plan B');
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(0);

    // 5. Restart carry-on (`restart-resume:*`) drains via drainAllInboxes even if the cut-off turn was a pause ack.
    harness.append(unrelatedCoordinatorId, 'turn:end', {});
    harness.append(unrelatedCoordinatorId, 'user:sent', {});
    harness.append(unrelatedCoordinatorId, 'input:sent', { text: 'pause here' });
    harness.append(unrelatedCoordinatorId, 'run:end', { reason: 'server_restart' });
    inbox.enqueueInboxItem({
      sessionId: unrelatedCoordinatorId,
      source: 'agent',
      sender: 'the server',
      text: 'The Lattice server restarted while your last turn was still running.',
      deliveryId: 'restart-resume:999',
    });
    await inbox.drainAllInboxes();
    await flushAsync();
    const unrelatedCalls = harness.sendCalls.filter((c) => c.sessionId === unrelatedCoordinatorId);
    expect(unrelatedCalls).toHaveLength(2);
    expect(unrelatedCalls[1].input).toContain('Lattice server restarted');
  });

  describe('after the idle reaper retires the coordinator\'s process', () => {
    // The real session manager, reaper, side effects, inbox and send route over one event log; only the CLI is fake.
    let clis: FakeCli[];
    let manager: SessionManager;

    beforeEach(async () => {
      clis = [];
      vi.spyOn(SessionInfoService, 'getInstance').mockReturnValue(sessionInfo);
      await serve();
      await manager.start(coordinatorId, { prompt: 'Coordinate the migration' });
      clis[0].finishTurn();
      await waitFor(() => manager.getStatus(coordinatorId) === 'idle');
    });

    /** Serve with a new session manager, as a server start does. */
    async function serve(): Promise<void> {
      manager = new SessionManager(fakeCliAdapter(clis), { storage, onEvent });
      currentManager = manager;
      await new Promise<void>((resolve) => server.close(() => resolve()));
      const next = express();
      next.use(express.json());
      next.use('/api/harness', createHarnessRoutes(manager, {
        resolveResumeSessionId: () => 'resume-1',
        resolveProvider: () => 'codex',
        resolveWorkingDirectory: () => '/tmp',
      }));
      server = await new Promise<Server>((resolve) => {
        const listening = next.listen(0, '127.0.0.1', () => resolve(listening));
      });
      serverPort = (server.address() as AddressInfo).port;
    }

    async function retireIdle(): Promise<string[]> {
      return (await reapIdleSessions(sessionInfo, Date.now() + IDLE_REAP_AFTER_MS + 60_000)).reaped;
    }

    async function report(worker: string, text: string): Promise<void> {
      harness.append(worker, 'input:sent', { text: 'Go' });
      harness.append(worker, 'content', { blocks: [{ type: 'text', text }], messageId: `m-${text}` });
      harness.append(worker, 'turn:end', {});
      await deliverWorkerReport(worker);
    }

    const turnsWith = (text: string) => storage.read(coordinatorId)
      .filter((e) => e.type === 'input:sent' && (e.data as { text: string }).text.includes(text)).length;
    const runEnds = () => storage.read(coordinatorId)
      .filter((e) => e.type === 'run:end').map((e) => (e.data as { reason: string }).reason);

    it('gives a report its own turn once, whether it lands during the retirement or after it', async () => {
      expect(await retireIdle()).toEqual([coordinatorId]);
      await report(worker1Id, 'Migration passed.');
      expect(clis).toHaveLength(1);
      expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(1);

      clis[0].exit();
      await waitFor(() => clis.length === 2 && !inbox.hasUnreadInboxItems(coordinatorId));
      expect(turnsWith('Migration passed.')).toBe(1);

      clis[1].finishTurn();
      await waitFor(() => manager.getStatus(coordinatorId) === 'idle');
      await retireIdle();
      clis[1].exit();
      await waitFor(() => runEnds().length === 2);
      await report(worker2Id, 'Staging verified.');
      await waitFor(() => clis.length === 3 && !inbox.hasUnreadInboxItems(coordinatorId));

      clis[2].finishTurn();
      await inbox.drainAllInboxes();
      await flushAsync();
      expect(clis).toHaveLength(3);
      expect([turnsWith('Migration passed.'), turnsWith('Staging verified.')]).toEqual([1, 1]);
      expect(runEnds()).toEqual(['idle_timeout', 'idle_timeout']);
    });

    it('still holds a report behind a Stop made before the retirement, across a server restart', async () => {
      await manager.send(coordinatorId, 'Carry on');
      await manager.stop(coordinatorId);
      clis[0].finishTurn();
      await waitFor(() => manager.getStatus(coordinatorId) === 'idle');
      expect(await retireIdle()).toEqual([coordinatorId]);
      clis[0].exit();
      await waitFor(() => runEnds().length === 1);

      await report(worker1Id, 'Migration passed.');
      await serve();
      await inbox.drainAllInboxes();
      await flushAsync();
      expect(clis).toHaveLength(1);
      expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(1);

      await request(server).post(`/api/harness/${coordinatorId}/send`).send({ input: 'ok, resume' }).expect(200);
      await waitFor(() => clis.length === 2 && !inbox.hasUnreadInboxItems(coordinatorId));
      expect(turnsWith('Migration passed.')).toBe(1);
    });

    it('holds a report behind a Stop pressed while the process is being retired', async () => {
      await retireIdle();
      await manager.stop(coordinatorId);
      await report(worker1Id, 'Migration passed.');
      clis[0].exit();
      await waitFor(() => runEnds().length === 1);
      await flushAsync();
      expect(runEnds()).toEqual(['stopped']);
      expect(clis).toHaveLength(1);
      expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(1);
    });
  });
});

interface FakeCli {
  finishTurn(): void;
  exit(): void;
}

/** A CLI that stays up between turns and goes only when the test says so, whatever signal it is sent. */
function fakeCliAdapter(clis: FakeCli[]): ProcessAdapter {
  return {
    async spawn() {
      const lines: string[] = [];
      let wake = (): void => {};
      let alive = true;
      let resolveExit!: (exit: { code: number; signal?: string }) => void;
      const exited = new Promise<{ code: number; signal?: string }>((resolve) => { resolveExit = resolve; });
      const emit = (line: unknown): void => { lines.push(JSON.stringify(line)); wake(); };
      emit({ type: 'system', subtype: 'init', session_id: 'resume-1', tools: [], model: 'fake', cwd: '/tmp' });
      clis.push({
        finishTurn: () => emit({ type: 'result', subtype: 'success', is_error: false, session_id: 'resume-1', usage: {} }),
        exit: () => { alive = false; wake(); resolveExit({ code: 1, signal: 'SIGTERM' }); },
      });
      return {
        pid: 1,
        get alive() { return alive; },
        exited,
        write: () => {},
        signal: () => {},
        stdout: (async function* () {
          while (alive || lines.length > 0) {
            if (lines.length > 0) yield lines.shift()!;
            else await new Promise<void>((resolve) => { wake = resolve; });
          }
        })(),
      };
    },
  };
}
