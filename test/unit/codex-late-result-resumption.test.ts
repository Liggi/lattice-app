/**
 * A command a Codex coordinator left running finishes after its turn has ended
 * quietly, and its late result once made the session look busy. A worker's
 * report then stayed unread, and the user's next message was steered into a
 * turn that was over. Synthetic data, over the real CodexProcessAdapter ->
 * SessionManager -> session-inbox -> /api/harness/:id/send path.
 */

import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { SessionManager } from '@liggi/agent-ui-harness/server';
import { deriveStatus } from '@liggi/agent-ui-harness/protocol';
import { CodexProcessAdapter, type CodexAppServerLike } from '../../src/harness/codex-process-adapter.js';
import { SqliteEventStorageAdapter } from '../../src/harness/sqlite-event-storage.js';
import { initEventMessageReader } from '../../src/harness/event-message-reader.js';
import { createHarnessRoutes } from '../../src/harness/routes.js';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider.js';
import { SessionInfoService } from '../../src/services/sessions/session-info-service.js';
import { ConversationService } from '../../src/services/sessions/conversation-service.js';
import { __resetTurnAdmissionForTests } from '../../src/services/sessions/turn-admission.js';
import type {
  CodexServerNotification,
  CodexTurn,
  CodexUserInput,
} from '../../src/services/process/codex-app-server-types.js';

let activeManager: SessionManager | null = null;
let serverUrl = '';

vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => activeManager,
}));

vi.mock('../../src/services/infrastructure/config-service.js', () => ({
  ConfigService: {
    getInstance: () => ({
      getConfig: () => ({
        server: { host: '127.0.0.1', port: Number(new URL(serverUrl || 'http://127.0.0.1:0').port) },
        messaging: { immediateDelivery: true },
      }),
    }),
  },
}));

const inbox = await import('../../src/services/sessions/session-inbox.js');

class SyntheticCodexClient extends EventEmitter implements CodexAppServerLike {
  startTurnCalls: Array<{ threadId: string; input: CodexUserInput[] }> = [];
  steerCalls: Array<{ threadId: string; expectedTurnId: string; input: CodexUserInput[] }> = [];
  private turnSeq = 0;

  emitNotification(notification: CodexServerNotification): void {
    this.emit('notification', notification);
  }

  respondToServerRequest(): void {}
  respondToServerRequestError(): void {}
  async refreshChatGptAuth(): Promise<unknown> { return undefined; }

  async startThread(options: { cwd: string; model: string; reasoningEffort: string }) {
    return {
      thread: { id: 'thread-late-result' },
      model: options.model,
      cwd: options.cwd,
      reasoningEffort: options.reasoningEffort,
    };
  }

  async resumeThread(threadId: string, options: { cwd: string; model: string; reasoningEffort: string }) {
    return {
      thread: { id: threadId },
      model: options.model,
      cwd: options.cwd,
      reasoningEffort: options.reasoningEffort,
    };
  }

  async startTurn(options: { threadId: string; input: CodexUserInput[] }): Promise<{ turn: CodexTurn }> {
    this.startTurnCalls.push(options);
    this.turnSeq += 1;
    const turn = { id: `turn-${this.turnSeq}` };
    this.emitNotification({ method: 'turn/started', params: { threadId: options.threadId, turn } });
    return { turn };
  }

  async steerTurn(options: { threadId: string; expectedTurnId: string; input: CodexUserInput[] }): Promise<{ turnId: string }> {
    this.steerCalls.push(options);
    return { turnId: options.expectedTurnId };
  }

  async interruptTurn(): Promise<void> {}
  async startThreadCompaction(): Promise<Record<string, never>> { return {}; }
  async setGoal(): Promise<{ goal: never }> { throw new Error('unused'); }
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('Timed out waiting for condition');
}

describe('post-turn Codex command result must not wedge inbox delivery', () => {
  let httpServer: ReturnType<express.Express['listen']> | null = null;
  let storage: SqliteEventStorageAdapter;
  let coordinatorId: string;
  let client: SyntheticCodexClient;

  beforeEach(async () => {
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
    __resetTurnAdmissionForTests();
    inbox.__resetRetryCircuitForTests();

    await new SessionInfoService(':memory:').initialize();
    storage = new SqliteEventStorageAdapter(DatabaseProvider.getInstance().getDb());
    initEventMessageReader(storage);

    client = new SyntheticCodexClient();
    const adapter = new CodexProcessAdapter(
      (ev) => {
        if (!activeManager) return;
        const log = activeManager.getLog(ev.sessionId);
        if (!log) return;
        const latest = log.latest();
        log.append(ev.type as never, ev.data, latest?.runId ?? 'run-1', ev.sessionId, { rawType: ev.type, source: 'provider' });
      },
      () => client,
    );

    activeManager = new SessionManager(adapter, { storage });

    coordinatorId = ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp/late-result',
      provider: 'codex',
      providerSessionId: 'thread-late-result',
      coordinator: true,
    }).conversationId;

    const app = express();
    app.use(express.json());
    app.use('/api/harness', createHarnessRoutes(activeManager, {
      resolveResumeSessionId: () => 'thread-late-result',
      resolveProvider: () => 'codex',
      resolveWorkingDirectory: () => '/tmp/late-result',
    }));

    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, '127.0.0.1', () => {
        const addr = httpServer!.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        serverUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (activeManager) {
      for (const id of activeManager.getSessionIds()) activeManager.destroy(id);
      activeManager = null;
    }
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
      httpServer = null;
    }
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
  });

  it('delivers a worker report without a user check-in after post-turn commandExecution results land', async () => {
    // 1. Coordinator runs a turn that starts two watched commands and ends quietly on NO_REPLY.
    await activeManager!.start(coordinatorId, {
      prompt: 'Launch synthetic route check and baseline training job.',
      cwd: '/tmp/late-result',
      args: ['--model=gpt-5.5'],
      extra: { provider: 'codex', sessionId: coordinatorId },
    });

    await waitFor(() => activeManager!.getLog(coordinatorId)!.all().some((e) => e.type === 'run:ready'));

    client.emitNotification({
      method: 'item/started',
      params: {
        threadId: 'thread-late-result',
        item: { type: 'commandExecution', id: 'exec-route-probe', command: 'lattice run route-probe' },
        startedAtMs: Date.now(),
      },
    });
    client.emitNotification({
      method: 'item/agentMessage/delta',
      params: { threadId: 'thread-late-result', turnId: 'turn-1', itemId: 'msg-1', delta: 'NO_REPLY' },
    });
    client.emitNotification({
      method: 'thread/status/changed',
      params: { threadId: 'thread-late-result', status: { type: 'idle' } },
    });
    client.emitNotification({
      method: 'turn/completed',
      params: { threadId: 'thread-late-result', turn: { id: 'turn-1', status: 'completed', durationMs: 120 } },
    });

    await waitFor(() => activeManager!.getLog(coordinatorId)!.all().some((e) => e.type === 'turn:end'));
    expect(activeManager!.inspect(coordinatorId)?.status).toBe('idle');

    // 2. Background command finishes AFTER turn:end and emits a tool_result.
    client.emitNotification({
      method: 'item/completed',
      params: {
        threadId: 'thread-late-result',
        item: {
          type: 'commandExecution',
          id: 'exec-route-probe',
          aggregatedOutput: 'Synthetic CPU test submitted\nsucceeded\nexit 0\n',
          exitCode: 0,
          status: 'completed',
        },
        completedAtMs: Date.now(),
      },
    });

    await waitFor(() => activeManager!.getLog(coordinatorId)!.all().some((e) => e.type === 'result'));

    // Crucial invariant: a late tool_result after turn:end with no new turn started must NOT flip status to 'streaming'.
    expect(deriveStatus(activeManager!.getLog(coordinatorId)!.all())).toBe('idle');
    expect(activeManager!.inspect(coordinatorId)?.status).toBe('idle');

    // 3. Worker report queues and drains into the idle coordinator WITHOUT any user check-in.
    const reportId = inbox.enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'worker-report',
      worker: 'conv-synthetic-worker',
      workerModel: 'claude-opus-5-5',
      text: 'The six-run gateway job is built and verified offline. Ready for front to launch.',
      sourceSeq: 47,
    });

    await inbox.drainInbox(coordinatorId);

    // Report must be consumed immediately by a new Codex turn (turn-2), not stranded until a check-in.
    expect(inbox.getInboxItem(reportId)?.read_at).not.toBeNull();
    expect(client.startTurnCalls).toHaveLength(2);
    expect(client.steerCalls).toHaveLength(0);
    expect(client.startTurnCalls[1]?.input[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('The six-run gateway job is built and verified offline'),
    });
  });

  it('recovers instead of stranding queued items if runtime status ever disagrees with an idle Codex provider on /send', async () => {
    await activeManager!.start(coordinatorId, {
      prompt: 'Initial turn.',
      cwd: '/tmp/late-result',
      args: ['--model=gpt-5.5'],
      extra: { provider: 'codex', sessionId: coordinatorId },
    });
    await waitFor(() => activeManager!.getLog(coordinatorId)!.all().some((e) => e.type === 'run:ready'));

    // End turn cleanly so Codex has activeTurnId === null.
    client.emitNotification({
      method: 'turn/completed',
      params: { threadId: 'thread-late-result', turn: { id: 'turn-1', status: 'completed', durationMs: 50 } },
    });
    await waitFor(() => activeManager!.getLog(coordinatorId)!.all().some((e) => e.type === 'turn:end'));

    // Simulate an arbitrary runtime/provider desync where the event log looks 'streaming' (e.g. a late stray content event)
    // even though the live Codex handle has NO active turn.
    const log = activeManager!.getLog(coordinatorId)!;
    log.append('content', { blocks: [{ type: 'text', text: 'late stray delta' }] }, log.latest()!.runId, coordinatorId);
    expect(deriveStatus(log.all())).toBe('streaming');

    // Enqueue an unread worker report while wedged.
    const reportId = inbox.enqueueInboxItem({
      sessionId: coordinatorId,
      source: 'worker-report',
      worker: 'conv-synthetic-worker',
      text: 'Offline verification passed.',
    });

    // User check-in ("where we at") hits the real `/send` route.
    const res = await request(serverUrl)
      .post(`/api/harness/${coordinatorId}/send`)
      .send({ input: 'where we at' });

    expect(res.status).toBe(200);
    // Must reconcile and deliver BOTH the report and the check-in into a real turn rather than rejecting and stranding them.
    await waitFor(() => inbox.getInboxItem(reportId)?.read_at !== null);
    expect(inbox.unreadInboxItems(coordinatorId)).toHaveLength(0);
    expect(client.startTurnCalls).toHaveLength(2);
    const deliveredText = (client.startTurnCalls[1]?.input[0] as { text: string }).text;
    expect(deliveredText).toContain('Offline verification passed.');
    expect(deliveredText).toContain('where we at');
  });
});
