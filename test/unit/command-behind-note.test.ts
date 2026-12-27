/**
 * A command the user typed, with server text in front of it, as it reaches Claude.
 *
 * Claude runs `/review` only when its text block starts with it. Past half the
 * compaction threshold Lattice puts a note in front of every message, so the
 * command arrived as words and Claude answered that it had no such command
 * (2026-12-24). Given the note as a block of its own, Claude 2.1.353 runs the
 * command and still knows what the note said. Whose words they are and whether
 * they may have arrived before decide it, never what the text looks like: a
 * note somebody quotes does not make the line after it a command.
 *
 * A command that may already have run is not sent again at all. Sent as words
 * under a warning, Claude read the warning and ran it anyway; and a restart
 * while Claude held one in its queue ran it twice (both on a private server,
 * 2026-12-24). It waits for the user instead.
 */

import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionManager } from '@liggi/agent-ui-harness/server';
import type { ProcessManagerClient } from '../../src/process-daemon/process-manager-client.js';
import type { ConversationConfig } from '../../src/types/index.js';
import { CONTEXT_RESTORE_END, CONTEXT_RESTORE_PREFIX, SERVER_NOTE_END, SERVER_NOTE_PREFIX } from '../../src/types/worker-events.js';
import { parseJson } from '../../src/utils/json.js';

const NOTE = `${SERVER_NOTE_PREFIX} Context: 120K / 200K.]\n${SERVER_NOTE_END}\n\n`;
const IMAGE = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aGk=' } };
const text = (value: string) => ({ type: 'text', text: value });

let manager: SessionManager;
let port = 0;
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => manager }));
vi.mock('../../src/services/infrastructure/config-service.js', () => ({
  ConfigService: { getInstance: () => ({ getConfig: () => ({ server: { host: '127.0.0.1', port, defaultPermissionMode: 'default' } }) }) },
}));
vi.mock('../../src/services/sessions/unsaved-context.js', () => ({ buildUnsavedContextNote: () => NOTE }));

const { DaemonProcessAdapter } = await import('../../src/harness/daemon-process-adapter.js');
const { createHarnessRoutes } = await import('../../src/harness/routes.js');
const { createUnifiedConversationRoutes } = await import('../../src/routes/conversation/unified-conversation.routes.js');
const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { __resetTurnAdmissionForTests, admitTurn } = await import('../../src/services/sessions/turn-admission.js');
const { settleHeldDeliveries } = await import('../../src/services/sessions/held-delivery-settlement.js');
const { SqliteEventStorageAdapter } = await import('../../src/harness/sqlite-event-storage.js');
const { foldInbox } = await import('../../src/types/inbox.js');
const { deliverIntoRunningTurn } = await import('../../src/services/sessions/immediate-delivery.js');
const inbox = await import('../../src/services/sessions/session-inbox.js');

/** A Claude process as the daemon gives it, which acknowledges what is sent mid-turn. */
class FakeDaemon extends EventEmitter {
  /** The content of every message Claude was given, joined as process-daemon.ts joins the first. */
  received: unknown[] = [];
  /** What it says about a message sent mid-turn. */
  acks = ['queued', 'started'];
  refusesStart: Error | null = null;
  private process = 0;

  async startConversationOptimistic({ initialContent, initialPrompt }: ConversationConfig) {
    this.received.push(initialContent?.length ? [...initialContent, text(initialPrompt)] : initialPrompt);
    if (this.refusesStart) throw this.refusesStart;
    this.process += 1;
    this.emits({ type: 'system', subtype: 'init', session_id: 'claude-1', capabilities: ['msg_lifecycle_v1'] });
    return { streamingId: `s-${this.process}` };
  }

  async sendStdinMessage(_id: string, line: string) {
    const { message, uuid } = parseJson(line) as { message: { content: unknown }; uuid?: string };
    this.received.push(message.content);
    for (const state of uuid ? this.acks : []) this.emits({ type: 'command_lifecycle', command_uuid: uuid, state });
    return true;
  }

  emits(message: unknown) { this.emit('claude-message', { streamingId: `s-${this.process}`, message }); }
  exits() { this.emit('process-closed', { streamingId: `s-${this.process}`, sessionId: 'claude-1', code: 0 }); }
}

let daemon: FakeDaemon;
let server: Server;
let id: string;
let home: string;
const { HOME: realHome, CODEX_HOME: realCodexHome } = process.env;
const status = (value: string) => vi.waitFor(() => expect(manager.getStatus(id)).toBe(value));

beforeEach(async () => {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  __resetTurnAdmissionForTests();
  inbox.__resetRetryCircuitForTests();
  const sessionInfoService = new SessionInfoService(':memory:');
  await sessionInfoService.initialize();
  daemon = new FakeDaemon();
  manager = new SessionManager(new DaemonProcessAdapter(daemon as unknown as ProcessManagerClient), {
    storage: new SqliteEventStorageAdapter(DatabaseProvider.getInstance().getDb()),
  });
  process.env.HOME = home = mkdtempSync(join(tmpdir(), 'command-'));
  delete process.env.CODEX_HOME;
  id = ConversationService.getInstance().createConversation({ workingDirectory: '/tmp', provider: 'claude', providerSessionId: 'claude-1' }).conversationId;
  const app = express();
  app.use(express.json());
  app.use('/api/harness', createHarnessRoutes(manager, {
    resolveResumeSessionId: (sessionId) => sessionId, resolveProvider: () => 'claude', resolveWorkingDirectory: () => '/tmp',
  }));
  app.use('/api/conv', createUnifiedConversationRoutes({
    historyReader: {} as never,
    activeConversationRegistry: { get: () => undefined, register: () => {}, allocateRunVersion: () => 1 } as never,
    sessionInfoService,
    permissionTracker: {} as never,
  }));
  server = await new Promise<Server>((resolve) => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  process.env.HOME = realHome;
  if (realCodexHome !== undefined) process.env.CODEX_HOME = realCodexHome;
  rmSync(home, { recursive: true, force: true });
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

const post = (path: string, body: object) => request(server).post(path).send(body).expect(200);
const send = (input: string, more: object = {}) => post(`/api/harness/${id}/send`, { input, ...more });

async function midTurn() {
  await manager.start(id, { prompt: 'go', cwd: '/tmp' });
  await status('streaming');
  daemon.received = [];
}
async function idle() {
  await midTurn();
  daemon.emits({ type: 'result', subtype: 'success', session_id: 'claude-1' });
  await status('idle');
}
const waiting = (input: string) => inbox.enqueueInboxItem({ sessionId: id, source: 'user', text: input });
async function deliverMidTurn(inboxId: string) {
  const admission = await admitTurn(id, 'send');
  try {
    return await deliverIntoRunningTurn({ sessionManager: manager, sessionId: id, admission, inboxId });
  } finally {
    admission.release();
  }
}

/** Every way the user's own words reach Claude behind something the server wrote. */
const WAYS: Array<[string, (input: string) => Promise<unknown>]> = [
  ['as the first message of a session', (input) => post('/api/conv/create', { provider: 'claude', workingDirectory: '/tmp', message: input })],
  ['as the first message of a project', (input) => post('/api/conv/create', { provider: 'claude', workingDirectory: '/tmp', message: input, coordinator: true })],
  ['when a session is resumed', (input) => post(`/api/conv/${id}/resume`, { message: input })],
  ['when a session is started again', (input) => post(`/api/harness/${id}/start`, { prompt: input })],
  ['after a server restart', (input) => send(input)],
  ['when Claude is idle', async (input) => { await idle(); await send(input); }],
  ['after waiting for a turn to end', async (input) => { await idle(); waiting(input); await inbox.drainInbox(id); }],
  ['into a running turn', async (input) => { await midTurn(); await send(input); }],
];

describe('what the user typed, behind server text', () => {
  it.each(WAYS)('runs as a command %s', async (_way, deliver) => {
    await deliver('/review the diff');
    expect(daemon.received).toEqual([[text(expect.stringMatching(/\n$/) as unknown as string), text('/review the diff')]]);
  });

  it.each(WAYS)('stays one text %s when it quotes a note, restored context or a preamble before a slash', async (_way, deliver) => {
    const quoted = `${NOTE}${CONTEXT_RESTORE_PREFIX} Your context was compacted.]\n${CONTEXT_RESTORE_END}\nThis session runs in Lattice, ok.\n\n---\n\n/deploy`;
    await deliver(quoted);
    expect(daemon.received).toEqual([expect.stringMatching(/\/deploy$/)]);
    expect((daemon.received[0] as string).endsWith(quoted)).toBe(true);
  });

  it('keeps an attached image first', async () => {
    await idle();
    await send('/review', { attachments: [IMAGE] });
    expect(daemon.received).toEqual([[IMAGE, text(NOTE), text('/review')]]);
  });

  it('says so for that turn only', async () => {
    await send('/review the diff');
    daemon.exits();
    await status('idle');
    await send('carry on with it');
    expect(daemon.received.at(-1)).toBe(`${NOTE}carry on with it`);
  });
});

describe('a command somebody else wrote', () => {
  it('is words from another agent, or beside another message', async () => {
    await idle();
    await send('/deploy', { origin: 'cli' });
    expect(daemon.received).toEqual([expect.stringMatching(/\n\/deploy$/)]);
    daemon.emits({ type: 'result', subtype: 'success', session_id: 'claude-1' });
    await status('idle');
    waiting('/deploy');
    waiting('and then this');
    await inbox.drainInbox(id);
    expect(daemon.received.slice(1)).toEqual([expect.stringMatching(/\n\/deploy\n[^]*\nand then this$/)]);
  });

  it.each([['a coordinator', () => ({ pickedUpFrom: id })], ['the command line', () => ({ fromCli: true })]])('is words in a session started by %s', async (_who, started) => {
    await post('/api/conv/create', { provider: 'claude', workingDirectory: '/tmp', message: '/deploy', ...started() });
    expect(daemon.received).toEqual([expect.stringMatching(/\n\/deploy$/)]);
  });
});

describe('a command that may already have run', () => {
  const row = (inboxId: string) => inbox.getInboxItem(inboxId);
  const asksUser = (inboxId: string) => foldInbox([...manager.getLog(id)!.all()]).items.find((item) => item.id === inboxId)?.unsettled;
  const decide = (inboxId: string, as: string) => request(server).post(`/api/harness/${id}/unsettled/${inboxId}`).set('sec-fetch-site', 'same-origin').send({ as });

  /** What Claude's own file has. A queue record names no message, as 2.1.353 writes them. */
  function transcript(...records: object[]) {
    const dir = join(home, '.claude', 'projects', '-tmp');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'claude-1.jsonl'), records.map((record) => JSON.stringify({ timestamp: new Date(Date.now() + 1000).toISOString(), ...record })).join('\n'));
  }
  const queued = { type: 'queue-operation', operation: 'enqueue' };
  const taken = { type: 'queue-operation', operation: 'dequeue' };
  const ran = (inboxId: string) => ({ type: 'user', uuid: row(inboxId)!.reserved_by, message: { role: 'user', content: '<command-name>/deploy</command-name>' } });

  /** Sent into a running turn, which had not taken it when the server last heard. */
  async function sentMidTurn(input: string) {
    await midTurn();
    daemon.acks = ['queued'];
    const inboxId = waiting(input);
    expect((await deliverMidTurn(inboxId)).status).toBe('delivered');
    daemon.received = [];
    return inboxId;
  }
  async function claudeExits() {
    daemon.exits();
    await status('idle');
    await settleHeldDeliveries(id);
    await inbox.drainInbox(id);
  }

  it('is not sent again when its first delivery failed after it left, and goes when the user says so', async () => {
    await idle();
    const inboxId = waiting('/deploy');
    const words = waiting('/tmp/notes.md has the list');
    const real = port;
    port = 1;
    await inbox.drainInbox(id);
    port = real;
    await inbox.drainInbox(id);

    expect(daemon.received).toEqual([expect.stringMatching(/may have reached you already;[^]*\n\/tmp\/notes\.md has the list$/)]);
    expect(row(words)!.read_at).not.toBeNull();
    expect(row(inboxId)).toMatchObject({ read_at: null, reservation_state: 'unsettled' });
    expect(asksUser(inboxId)).toBe(true);

    await decide(inboxId, 'send').unset('sec-fetch-site').expect(403);
    await decide(inboxId, 'again').expect(400);
    daemon.emits({ type: 'result', subtype: 'success', session_id: 'claude-1' });
    await status('idle');
    await decide(inboxId, 'send').expect(200);
    await vi.waitFor(() => expect(row(inboxId)!.read_at).not.toBeNull());
    expect(daemon.received.slice(1)).toEqual([[text(NOTE), text('/deploy')]]);
    await decide(inboxId, 'send').expect(404);
  });

  it('leaves the thread when the user removes it', async () => {
    const inboxId = await sentMidTurn('/deploy');
    transcript();
    await claudeExits();
    expect(asksUser(inboxId)).toBe(true);
    await decide(inboxId, 'remove').expect(200);
    expect(row(inboxId)).toBeUndefined();
    expect(asksUser(inboxId)).toBeUndefined();
    expect(daemon.received).toEqual([]);
  });

  it('is not sent into a running turn either', async () => {
    await idle();
    const inboxId = waiting('/deploy');
    const real = port;
    port = 1;
    await inbox.drainInbox(id);
    port = real;
    await manager.send(id, 'the turn it would arrive in');
    await status('streaming');
    daemon.received = [];
    expect((await deliverMidTurn(waiting('a message'))).items).toBe(1);
    expect(daemon.received).toEqual([expect.stringMatching(/\na message$/)]);
    expect(asksUser(inboxId)).toBe(true);
  });

  it.each([
    ['the daemon never answered the start', () => Object.assign(new Error('timed out'), { code: 'DAEMON_REQUEST_TIMEOUT' }), 'unsettled'],
    ['the daemon refused the start', () => new Error('no such folder'), null],
  ])('waits for the user only when it may have arrived: %s', async (_why, error, state) => {
    const inboxId = waiting('/deploy');
    daemon.refusesStart = error();
    await inbox.drainInbox(id);
    daemon.refusesStart = null;
    inbox.takeReadyInboxItems(id);
    expect(row(inboxId)!.reservation_state).toBe(state);
  });

  it('counts as read when the log says a turn was given it', async () => {
    await idle();
    const inboxId = waiting('/deploy');
    await inbox.drainInbox(id);
    DatabaseProvider.getInstance().getDb().prepare('UPDATE session_inbox SET read_at = NULL WHERE id = ?').run(inboxId);
    await inbox.drainInbox(id);
    expect(daemon.received).toHaveLength(1);
    expect(row(inboxId)!.read_at).not.toBeNull();
  });

  it('is left with a Claude that outlived the server, until its file shows it was read', async () => {
    const inboxId = await sentMidTurn('/deploy');
    transcript(queued);
    await settleHeldDeliveries();
    await inbox.drainAllInboxes();
    daemon.emits({ type: 'result', subtype: 'success', session_id: 'claude-1' });
    await status('idle');
    await settleHeldDeliveries(id, { stillRunning: true });
    await inbox.drainInbox(id);
    expect(row(inboxId)).toMatchObject({ read_at: null, reservation_state: 'uncertain' });

    transcript(queued, taken, ran(inboxId));
    await settleHeldDeliveries(id, { stillRunning: true });
    expect(row(inboxId)!.read_at).not.toBeNull();
    expect(daemon.received).toEqual([]);
  });

  describe('once Claude has exited', () => {
    const unsaved = () => daemon.emits({ type: 'system', subtype: 'session_writes_lost', error_code: 'ENOSPC', lost: ['transcript'], session_id: 'claude-1' });
    it.each<[string, (inboxId: string) => object[], boolean, 'sent' | 'asks' | 'read', string]>([
      ['its file shows it still queued', () => [queued], false, 'sent', 'sent'],
      ['its file shows it ran', (inboxId) => [queued, taken, ran(inboxId)], false, 'read', 'read'],
      ['its file has no record of it', () => [], false, 'asks', 'sent'],
      ['its file shows something was taken', () => [queued, taken], false, 'asks', 'sent'],
      ['Claude said it could not save', () => [queued], true, 'asks', 'sent with a warning'],
    ])('%s', async (_what, records, failed, command, words) => {
      for (const [input, expected] of [['/deploy', command], ['please deploy', words]] as const) {
        const inboxId = await sentMidTurn(input);
        transcript(...records(inboxId));
        if (failed) unsaved();
        await claudeExits();
        const sent = daemon.received.map((content) => typeof content === 'string' ? content : JSON.stringify(content)).join();
        expect({
          asks: asksUser(inboxId) ? 'asks' : null,
          sent: sent.includes(input) ? (sent.includes('may have reached you already') ? 'sent with a warning' : 'sent') : null,
          read: !sent && row(inboxId)!.read_at ? 'read' : null,
        }).toEqual({ asks: null, sent: null, read: null, [expected.split(' ')[0]]: expected });
        daemon.exits();
        await status('idle');
      }
    });

    it('a message sent with it still goes', async () => {
      const both = waiting('/deploy');
      const words = await sentMidTurn('and a message');
      transcript();
      await claudeExits();
      expect(row(both)!.reservation_state).toBe('unsettled');
      expect(row(words)!.read_at).not.toBeNull();
      expect(daemon.received).toEqual([expect.stringMatching(/and a message$/)]);
      expect(daemon.received[0]).not.toContain('/deploy');
    });

    it('it was sent again while its file was being read', async () => {
      const inboxId = await sentMidTurn('/deploy');
      const [held] = inbox.heldInboxReservations(id);
      inbox.releaseInboxReservation(held.reserved_by!);
      inbox.reserveInboxItems([inboxId], 'another delivery');
      inbox.leaveCommandsToUser([held]);
      expect(row(inboxId)).toMatchObject({ reserved_by: 'another delivery', reservation_state: 'reserved' });
      expect(asksUser(inboxId)).toBe(false);
    });

    it('it never acknowledged it', async () => {
      await midTurn();
      daemon.acks = [];
      const inboxId = waiting('/deploy');
      const delivery = deliverMidTurn(inboxId);
      await vi.waitFor(() => expect(daemon.received).toHaveLength(1));
      transcript();
      daemon.exits();
      expect((await delivery).status).toBe('uncertain');
      daemon.received = [];
      await settleHeldDeliveries(id);
      await inbox.drainInbox(id);
      expect(asksUser(inboxId)).toBe(true);
      expect(daemon.received).toEqual([]);
    });
  });

  // Codex's history is written before the model is asked, so it settles a command like any other message.
  it.each([
    ['its history has the message', true, 'read'],
    ['its history does not', false, 'sent'],
  ])('is settled for Codex by its own history: %s', async (_what, has, outcome) => {
    const inboxId = await sentMidTurn('/deploy');
    const dir = join(home, '.codex', 'sessions', '2026');
    mkdirSync(dir, { recursive: true });
    const item = { type: 'UserMessage', client_id: has ? row(inboxId)!.reserved_by : 'another' };
    writeFileSync(join(dir, 'rollout-claude-1.jsonl'), JSON.stringify({ timestamp: new Date(Date.now() + 1000).toISOString(), type: 'event_msg', payload: { type: 'item_completed', item } }));

    daemon.exits();
    await status('idle');
    await settleHeldDeliveries(id);
    expect(row(inboxId)).toMatchObject(has ? { reserved_by: null } : { read_at: null, reservation_state: 'accepted' });
    await settleHeldDeliveries();
    await inbox.drainInbox(id);
    expect(row(inboxId)!.read_at).not.toBeNull();
    expect(asksUser(inboxId)).toBe(false);
    expect(daemon.received).toEqual(outcome === 'sent' ? [[text(NOTE), text('/deploy')]] : []);
  });
});
