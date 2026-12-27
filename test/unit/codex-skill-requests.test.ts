/**
 * Which part of an input may ask Codex for a skill, followed from the inbox and
 * the routes to the process: what the user or another agent wrote, and not a
 * worker's report or a block the server put in front.
 */

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionManager } from '@liggi/agent-ui-harness/server';
import type { InboxSource } from '../../src/types/inbox.js';

let harnessManager: unknown = null;
let serverBlock = '';
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => harnessManager }));
vi.mock('../../src/services/infrastructure/config-service.js', () => ({
  ConfigService: { getInstance: () => ({ getConfig: () => ({ server: { host: '127.0.0.1', port: 3999, systemPrompt: '' } }) }) },
}));
vi.mock('../../src/harness/harness-custom-events.js', () => ({ appendCustomHarnessEvent: () => ({ seq: 1 }) }));
vi.mock('../../src/services/sessions/project-orientation.js', () => ({ buildProjectOrientation: () => serverBlock }));

const { createHarnessRoutes } = await import('../../src/harness/routes.js');
const { createUnifiedConversationRoutes } = await import('../../src/routes/conversation/unified-conversation.routes.js');
const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { composeInboxInput, drainInbox, enqueueInboxItem, unreadInboxItems } = await import('../../src/services/sessions/session-inbox.js');
const { latticeCli } = await import('../../src/services/sessions/pickup-prompts.js');

const INLINE = 'It read `$q` in the command as a name.';
let app: express.Express;
let conversationId: string;
/** What reached the process: its text and the skills asked for. */
let reached: Array<{ text: string; asked: unknown }>;
let sendError: Error | null;

beforeEach(async () => {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  const sessionInfoService = new SessionInfoService(':memory:');
  await sessionInfoService.initialize();
  ({ conversationId } = ConversationService.getInstance().createConversation({
    workingDirectory: '/tmp/work', provider: 'codex', providerSessionId: 'thread-1', model: 'gpt-6.3-astra',
  }));
  reached = [];
  sendError = null;
  serverBlock = '';
  const manager = {
    send: async (_id: string, text: string, extra?: Record<string, unknown>) => {
      if (sendError) throw sendError;
      reached.push({ text, asked: extra?.skillRequests });
    },
    start: async (_id: string, config: { prompt: string; extra?: Record<string, unknown> }) => {
      reached.push({ text: config.prompt, asked: config.extra?.skillRequests });
      return { runId: 'run-2', processId: 'process-2' };
    },
    getLog: () => null, countInStorage: () => 0, inspect: () => null, readFromStorage: () => [],
  } as unknown as SessionManager;
  harnessManager = manager;
  app = express();
  app.use(express.json());
  app.use('/api/harness', createHarnessRoutes(manager, {
    resolveResumeSessionId: () => 'thread-1', resolveProvider: () => 'codex', resolveWorkingDirectory: () => '/tmp/work',
  }));
  app.use('/api/conv', createUnifiedConversationRoutes({
    conversationService: ConversationService.getInstance(),
    activeConversationRegistry: { get: () => undefined, register: () => {}, allocateRunVersion: () => 1 } as never,
    sessionInfoService,
    permissionTracker: {} as never,
  }));
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const res = await request(app).post(new URL(url).pathname).send(JSON.parse(init.body));
    return new Response(res.text, { status: res.status });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

/** Queues the items and drains them as one input. */
async function deliver(...items: Array<{ source: InboxSource; text: string; sender?: string }>): Promise<unknown> {
  for (const item of items) enqueueInboxItem({ sessionId: conversationId, worker: 'conv-worker', ...item });
  const written = composeInboxInput(unreadInboxItems(conversationId), latticeCli());
  await drainInbox(conversationId);
  expect(reached.at(-1)?.text).toBe(written);
  return reached.at(-1)?.asked;
}

describe('a skill named in a delivered item', () => {
  it.each<[InboxSource, string?]>([
    ['worker-report'], ['worker-question'], ['worker-permission'], ['worker-stopped'], ['worker-failed'],
    ['coordination-review'], ['coordination-check'], ['reaction'], ['dismissal'], ['agent', 'the server'],
  ])('is not asked for by a %s item (sender: %s)', async (source, sender) => {
    expect(await deliver({ source, text: INLINE, sender })).toEqual([]);
  });

  it.each<[InboxSource, string?]>([['user'], ['agent', 'conv-front'], ['agent'], ['decision'], ['explain']])(
    'is asked for by a %s item (sender: %s)', async (source, sender) => {
      expect(await deliver({ source, text: 'Please use `$q`.', sender })).toEqual(['q']);
    });

  it('is asked for in a mixed batch by the item that may ask, whatever the others name or leave open', async () => {
    const report = { source: 'worker-report' as const, text: `${INLINE} So did $r.\n\`\`\`\nnever closed` };
    expect(await deliver(report, { source: 'user', text: 'Carry on.' })).toEqual([]);
    expect(await deliver(report, { source: 'user', text: 'Use $q on it.\n```\necho $s\n```' })).toEqual(['q']);
    expect(await deliver({ source: 'side-question', text: INLINE }, { source: 'agent', sender: 'conv-front', text: 'Use $t.' })).toEqual(['t']);
  });
});

describe('a skill named in a block the server puts in front', () => {
  it('is not asked for, on any route to the process, and one the message names is', async () => {
    serverBlock = `[From the server: ${INLINE}]\n[End of server note]\n`;
    const routes: Array<(message: string) => request.Test> = [
      (message) => request(app).post(`/api/harness/${conversationId}/send`).send({ input: message }),
      (message) => { sendError = new Error('Unknown session'); return request(app).post(`/api/harness/${conversationId}/send`).send({ input: message }); },
      (message) => request(app).post(`/api/conv/${conversationId}/resume`).send({ message }),
    ];
    for (const send of routes) {
      await send('Carry on.').expect(200);
      expect(reached.at(-1)).toEqual({ text: `${serverBlock}Carry on.`, asked: [] });
      await send('Use $q.').expect(200);
      expect(reached.at(-1)).toEqual({ text: `${serverBlock}Use $q.`, asked: ['q'] });
    }
  });
});
