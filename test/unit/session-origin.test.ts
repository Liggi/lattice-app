/**
 * A session started from an item (`web.startSession`): the item's pointer
 * goes in the preamble, the user's own words stay the first message, and the
 * pointer comes back after a compaction.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { RawEvent } from '../../src/session-history/types.js';

let storedEvents = new Map<string, RawEvent[]>();
let nextSeq = 1000;
const started: Array<{ id: string; prompt: string }> = [];

vi.mock('../../src/harness/setup.js', () => ({
  getHarnessSessionManager: () => ({
    inspect: () => null,
    start: vi.fn(async (id: string, opts: { prompt: string }) => {
      started.push({ id, prompt: opts.prompt });
      return { runId: 'run-1', processId: 'p-1' };
    }),
  }),
}));
vi.mock('../../src/services/infrastructure/config-service.js', () => ({
  ConfigService: { getInstance: () => ({ getConfig: () => ({ server: { host: '127.0.0.1', port: 3999, defaultPermissionMode: 'bypassPermissions' } }) }) },
}));
vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import('./fake-event-reads.js')).fakeEventReads((conversationId) => storedEvents.get(conversationId) ?? []),
}));

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { createUnifiedConversationRoutes } = await import('../../src/routes/conversation/unified-conversation.routes.js');
const { buildCoordinatorRestore } = await import('../../src/services/sessions/context-compaction.js');
const { stripPreamble } = await import('../../src/types/worker-events.js');
const { parseSessionOrigin, withSessionOrigin, originFromPreamble } = await import('../../src/types/session-origin.js');
const { sessionOriginFrom, sessionOriginState } = await import('../../src/web/chat/components/NewSessionView/session-origin-state.js');

const ORIGIN = {
  source: 'Feed',
  label: 'Codex ships goal mode',
  context: 'You clicked Dig in on this Feed story. `lattice plugin feed show --id s-1` prints it with every source event.',
  href: '/p/feed',
};

let sessionInfo: InstanceType<typeof SessionInfoService>;

function app(): express.Express {
  const application = express();
  application.use(express.json());
  application.use('/api/conv', createUnifiedConversationRoutes({
    historyReader: {} as never,
    activeConversationRegistry: { get: () => undefined, register: () => {}, allocateRunVersion: () => 1 } as never,
    sessionInfoService: sessionInfo,
    permissionTracker: {} as never,
  }));
  application.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = (error as { statusCode?: number; status?: number }).statusCode ?? (error as { status?: number }).status ?? 500;
    res.status(status).json({ error: error instanceof Error ? error.message : String(error) });
  });
  return application;
}

function push(conversationId: string, type: string, data: unknown): void {
  nextSeq += 1;
  storedEvents.set(conversationId, [...(storedEvents.get(conversationId) ?? []),
    { conversationId, seq: nextSeq, runId: 'run-1', timestamp: nextSeq, type, data, meta: null } as RawEvent]);
}

beforeEach(async () => {
  storedEvents = new Map();
  started.length = 0;
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
  sessionInfo = new SessionInfoService(':memory:');
  await sessionInfo.initialize();
});
afterEach(() => {
  ConversationService.resetInstance();
  DatabaseProvider.resetInstance();
});

describe('parseSessionOrigin', () => {
  it('takes no origin, and refuses a partial one, a non-path href and a context that would end the preamble early', () => {
    expect(parseSessionOrigin(undefined)).toEqual({ ok: true, origin: null });
    expect(parseSessionOrigin({ source: 'Feed', label: 'x' }).ok).toBe(false);
    expect(parseSessionOrigin({ ...ORIGIN, href: 'https://example.com' }).ok).toBe(false);
    expect(parseSessionOrigin({ ...ORIGIN, context: 'one\n---\ntwo' }).ok).toBe(false);
    expect(parseSessionOrigin(ORIGIN)).toEqual({ ok: true, origin: ORIGIN });
  });

  it('puts the block inside the preamble, so stripping it leaves only the user\'s words, and reads it back', () => {
    const text = withSessionOrigin('This session runs in Lattice, ok.\n\n---\n', ORIGIN) + 'what changed?';
    expect(stripPreamble(text)).toBe('what changed?');
    expect(originFromPreamble(text)).toContain('feed show --id s-1');
    expect(originFromPreamble('This session runs in Lattice, ok.\n\n---\nhi')).toBeNull();
  });
});

describe('POST /api/conv/create with an origin', () => {
  it('keeps the typed message as the first message and puts the pointer in the preamble', async () => {
    const res = await request(app()).post('/api/conv/create')
      .send({ provider: 'codex', workingDirectory: '/tmp', message: 'is this real?', origin: { ...ORIGIN, title: 'Feed: goal mode' } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const prompt = started[0]!.prompt;
    expect(prompt).toContain('How this session started: the user opened it from Feed, on "Codex ships goal mode" (in the app at /p/feed).');
    expect(prompt).toContain('feed show --id s-1');
    expect(stripPreamble(prompt)).toBe('is this real?');
    expect(ConversationService.getInstance().getConversation(res.body.conversationId)?.initialPrompt).toBe('is this real?');
    expect((await sessionInfo.getSessionInfo(res.body.conversationId)).custom_name).toBe('Feed: goal mode');
  });

  it('sends with nothing typed as a first message that says what was opened', async () => {
    const res = await request(app()).post('/api/conv/create')
      .send({ provider: 'codex', workingDirectory: '/tmp', message: '', origin: ORIGIN });
    expect(res.status).toBe(200);
    expect(stripPreamble(started[0]!.prompt)).toBe('Opened from Feed: Codex ships goal mode');
  });

  it('puts it in a project\'s preamble too, and refuses a bad origin before anything starts', async () => {
    const project = await request(app()).post('/api/conv/create')
      .send({ provider: 'codex', workingDirectory: '/tmp', message: 'look', coordinator: true, origin: ORIGIN });
    expect(project.status).toBe(200);
    expect(started[0]!.prompt.startsWith('You are `front`:')).toBe(true);
    expect(started[0]!.prompt).toContain('How this session started:');
    expect(stripPreamble(started[0]!.prompt)).toBe('look');

    const bad = await request(app()).post('/api/conv/create')
      .send({ provider: 'codex', workingDirectory: '/tmp', message: 'x', origin: { source: 'Feed' } });
    expect(bad.status).toBe(400);
    expect(started).toHaveLength(1);
  });

  it('gives the pointer back after a compaction', async () => {
    const res = await request(app()).post('/api/conv/create')
      .send({ provider: 'codex', workingDirectory: '/tmp', message: 'go', origin: ORIGIN });
    const id = res.body.conversationId as string;
    push(id, 'input:sent', { text: started[0]!.prompt });
    push(id, 'turn:end', { compact: true, trigger: 'auto' });
    const restored = buildCoordinatorRestore(id);
    expect(restored).toContain('How this session started: the user opened it from Feed');
    expect(restored).toContain('feed show --id s-1');
    expect(restored.split('\n').filter((line) => line.trim() === '---')).toEqual([]);
  });
});

describe('the New screen\'s location state', () => {
  it('round-trips an origin and ignores anything else', () => {
    expect(sessionOriginFrom(sessionOriginState(ORIGIN))).toEqual(ORIGIN);
    expect(sessionOriginFrom(null)).toBeNull();
    expect(sessionOriginFrom({ sessionOrigin: { source: 'Feed' } })).toBeNull();
  });
});
