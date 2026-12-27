/**
 * Claude exits saying it could not save its history.
 *
 * On 10 and 19 Nov 2026 the disk filled and 15 Claude processes said so as
 * they exited: 14 in a `session_writes_lost` event, one only on stderr. Most
 * of those sessions resumed without some of what they had done, and neither
 * the thread nor the agent was told. The thread now says so, and the next
 * message that reaches Claude carries one note pointing at Lattice's log.
 */

import { EventEmitter } from 'node:events';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionManager } from '@liggi/agent-ui-harness/server';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import type { ProcessManagerClient } from '../../src/process-daemon/process-manager-client.js';
import type { RawEvent } from '../../src/session-history/types.js';

let stored: RawEvent[] = [];
let harnessManager: unknown = null;
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => harnessManager }));
vi.mock('../../src/services/infrastructure/config-service.js', () => ({
  ConfigService: { getInstance: () => ({ getConfig: () => ({ server: { host: '127.0.0.1', port: 3999, systemPrompt: '' } }) }) },
}));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads(() => stored),
}));

const { DaemonProcessAdapter } = await import('../../src/harness/daemon-process-adapter.js');
const { createHarnessRoutes } = await import('../../src/harness/routes.js');
const { createUnifiedConversationRoutes } = await import('../../src/routes/conversation/unified-conversation.routes.js');
const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { stripContextRestore } = await import('../../src/types/worker-events.js');
const { eventsToMessages } = await import('../../src/web/chat/hooks/useHarnessSession.js');

const quiet = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };

describe('a Claude process that says it could not save its history', () => {
  const NOTICE = { type: 'system', subtype: 'session_writes_lost', error_code: 'ENOSPC', lost: ['transcript'], transcript_session_ids: ['claude-1'], session_id: 'claude-1' };
  const DISK_FULL = 'Error: Claude Code could not save all of this session\'s transcript under /tmp/p because the disk is full (ENOSPC). If you resume this session, part of the conversation may be missing.\n';
  const NOT_ALLOWED = 'Warning: Claude Code couldn\'t save this session\'s transcript under ~/.claude (permission denied, EACCES). If you resume this session, some or all of this conversation may be missing.\n';

  async function exitWith(messages: unknown[], closed: { code: number; stderr?: string }): Promise<{ events: SessionEvent[]; spawned: number }> {
    let spawned = 0;
    const daemon = new (class extends EventEmitter {
      async startConversationOptimistic() { return { streamingId: `stream-${++spawned}` }; }
    })();
    const manager = new SessionManager(new DaemonProcessAdapter(daemon as unknown as ProcessManagerClient), { logger: quiet });
    await manager.start('conv-1', { prompt: 'go', cwd: '/tmp' });
    for (const message of messages) daemon.emit('claude-message', { streamingId: 'stream-1', message });
    daemon.emit('process-closed', { streamingId: 'stream-1', sessionId: 'claude-1', ...closed });
    await vi.waitFor(() => expect(manager.getLog('conv-1')!.all().at(-1)?.type).toMatch(/^run:(end|error)$/));
    return { events: [...manager.getLog('conv-1')!.all()], spawned };
  }

  it.each([
    ['in an event and on stderr', [NOTICE], { code: 0, stderr: DISK_FULL }, 'ENOSPC', 'because the disk was full'],
    ['only on stderr, after a failed turn', [], { code: 1, stderr: `API Error: 529\n${DISK_FULL}` }, 'ENOSPC', 'because the disk was full'],
    ['only on stderr, when it may not write there', [], { code: 0, stderr: NOT_ALLOWED }, 'EACCES', 'because it was not allowed to write'],
  ])('says it %s: recorded once, and the thread warns', async (_where, messages, closed, code, reason) => {
    const { events, spawned } = await exitWith(messages, closed);

    expect(events.filter((event) => event.type === 'context:unsaved').map((event) => event.data)).toEqual([{ code }]);
    const warning = eventsToMessages(events, new Map(events.map((event) => [event.seq, 'claude' as const])))
      .find((message) => message.errorTitle === 'Claude may have forgotten part of this conversation');
    expect(warning?.content).toContain(reason);
    expect(JSON.stringify(warning)).not.toContain('/tmp/p');
    expect(spawned).toBe(1);
  });

  it.each([
    ['only its settings were not saved', [{ ...NOTICE, lost: ['global_config'] }], {}],
    ['another session\'s transcript was not saved', [{ ...NOTICE, transcript_session_ids: ['claude-2'] }], {}],
    ['a tool ran out of disk', [], { stderr: 'Error: ENOSPC: no space left on device, write\n' }],
  ])('is not warned about when %s', async (_what, messages, closed) => {
    const { events } = await exitWith(messages, { code: 0, ...closed });
    expect(events.map((event) => event.type)).not.toContain('context:unsaved');
  });
});

describe('the next message after it', () => {
  const NOTE = 'could not save all of its history';
  let sessionInfo: InstanceType<typeof SessionInfoService>;
  let conversationId: string;

  const store = (type: string, data: unknown = {}, runId = 'run-1'): number => {
    const seq = (stored.at(-1)?.seq ?? 0) + 1;
    stored.push({ conversationId, seq, runId, timestamp: 1_700_000_000_000 + seq, type, data, meta: null });
    return seq;
  };

  beforeEach(async () => {
    stored = [];
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
    sessionInfo = new SessionInfoService(':memory:');
    await sessionInfo.initialize();
    ConversationService.getInstance().initialize(DatabaseProvider.getInstance().getDb());
    ({ conversationId } = ConversationService.getInstance().createConversation({
      workingDirectory: '/tmp/work', provider: 'claude', providerSessionId: 'claude-1', model: 'claude-opus-5',
    }));
  });
  afterEach(() => {
    ConversationService.resetInstance();
    DatabaseProvider.resetInstance();
  });

  function build() {
    // As the real one does: what reached the process is in the log.
    const send = vi.fn(async (_id: string, text: string) => { store('input:sent', { text }); });
    const start = vi.fn(async (_id: string, config: { prompt: string }) => {
      store('input:sent', { text: config.prompt });
      return { runId: 'run-2', processId: 'process-2' };
    });
    const manager = { start, send, getLog: () => null, countInStorage: () => 0, inspect: () => null, readFromStorage: () => [] } as unknown as SessionManager;
    harnessManager = manager;
    const app = express();
    app.use(express.json());
    app.use('/api/harness', createHarnessRoutes(manager, {
      resolveResumeSessionId: () => 'claude-1',
      resolveProvider: () => 'claude',
      resolveWorkingDirectory: () => '/tmp/work',
    }));
    app.use('/api/conv', createUnifiedConversationRoutes({
      conversationService: ConversationService.getInstance(),
      activeConversationRegistry: { get: () => undefined, register: () => {}, allocateRunVersion: () => 1 } as never,
      sessionInfoService: sessionInfo,
      permissionTracker: {} as never,
    }));
    const message = async (body: Record<string, unknown>): Promise<string> => {
      await request(app).post(`/api/harness/${conversationId}/send`).send(body);
      return String(send.mock.calls.at(-1)?.[1]);
    };
    return { app, send, start, message };
  }

  it('carries the note once, pointing at that process, with the words as they were typed', async () => {
    const { message } = build();
    store('run:start', {}, 'run-0');
    const from = store('run:start');
    store('content');
    const to = store('context:unsaved', { code: 'ENOSPC' });
    store('run:end');

    const first = await message({ input: 'carry on' });

    expect(first).toContain(`${NOTE} because the disk was full`);
    expect(first).toContain(`session tools ${conversationId} --from ${from} --to ${to}`);
    expect(stripContextRestore(first)).toBe('carry on');
    expect(await message({ input: 'and then?' })).toBe('and then?');

    // A later process loses some too: told again, about that one.
    const again = store('run:start', {}, 'run-2');
    const end = store('context:unsaved', {}, 'run-2');
    expect(await message({ input: 'still there?' })).toContain(`--from ${again} --to ${end}`);
  });

  it('is sent as it is when nothing was lost, even if it quotes the note', async () => {
    const { message } = build();
    store('run:start');
    store('run:end');
    expect(await message({ input: 'carry on' })).toBe('carry on');

    store('context:unsaved');
    store('input:sent', { text: `what does "[From the server: An earlier Claude process in this conversation ${NOTE}" mean?` });
    expect(await message({ input: 'carry on' })).toContain(NOTE);
  });

  it('keeps the note for the next message when this one does not arrive', async () => {
    const { send, message } = build();
    store('run:start');
    store('context:unsaved', { code: 'ENOSPC' });

    send.mockRejectedValueOnce(new Error('write failed'));
    await message({ input: 'lost on the way' });
    expect(await message({ input: 'carry on' })).toContain(NOTE);
  });

  it('reaches Claude by the routes that start its process again, and with only an attachment', async () => {
    const { app, start, send } = build();
    const image = [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aGk=' } }];
    const lose = () => { store('run:start'); store('context:unsaved'); };

    lose();
    await request(app).post(`/api/harness/${conversationId}/start`).send({ prompt: 'carry on' }).expect(200);
    lose();
    await request(app).post(`/api/conv/${conversationId}/resume`).send({ message: 'carry on' }).expect(200);
    for (const [, config] of start.mock.calls) {
      expect(config.prompt).toContain(NOTE);
      expect(stripContextRestore(config.prompt)).toBe('carry on');
    }
    expect(start).toHaveBeenCalledTimes(2);

    lose();
    await request(app).post(`/api/harness/${conversationId}/send`).send({ attachments: image }).expect(200);
    expect(send.mock.calls[0][1]).toContain(NOTE);
    expect(stripContextRestore(send.mock.calls[0][1])).toBe('');
  });

  it('says nothing to a session that took over with a handover', async () => {
    const { message } = build();
    store('context:unsaved');
    store('coordinator:switch', { phase: 'completed' });
    expect(await message({ input: 'carry on' })).toBe('carry on');
  });
});
