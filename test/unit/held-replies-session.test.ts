/**
 * An ordinary session (not a project) can put a question card in Inbox with
 * `lattice ask`. Answering, dismissing and undoing it from Inbox go through
 * the held-reply route, which used to refuse any conversation that was not a
 * coordinator ("Not a coordinator thread"). Only a reply about a project
 * thread needs a coordinator.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { Router } from 'express';
import request from 'supertest';
import { foldDecisions } from '../../src/types/decisions.js';
import { REPLY_HOLD_MS } from '../../src/types/held-replies.js';
import { onInboxChanged } from '../../src/services/sessions/session-status-changes.js';

const log: Array<{ session: string; type: string; data: unknown; seq: number; timestamp: number }> = [];
const eventsOf = (session: string, types?: readonly string[]) =>
  log.filter((event) => event.session === session && (!types || types.includes(event.type)));

vi.mock('../../src/session-history/repository.js', async (original) => ({
  ...(await original<object>()),
  getEvents: (session: string, opts: { types?: string[] } = {}) => eventsOf(session, opts.types),
}));
vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({}) }));
vi.mock('../../src/harness/harness-custom-events.js', () => ({
  appendCustomHarnessEvent: (_manager: unknown, session: string, type: string, data: unknown) => {
    log.push({ session, type, data, seq: log.length + 1, timestamp: Date.now() });
    return true;
  },
}));
vi.mock('../../src/services/sessions/open-decision.js', async (original) => ({
  ...(await original<object>()),
  decisionsIn: (session: string) => foldDecisions(eventsOf(session)),
}));
const delivered = vi.hoisted(() => ({ answerDecision: vi.fn(async () => ({ delivered: 'answer' as const })), dismissDecision: vi.fn(async () => {}) }));
vi.mock('../../src/services/sessions/decisions.js', () => ({
  answerDecision: delivered.answerDecision,
  dismissDecision: delivered.dismissDecision,
  followMissedNotes: async () => {},
}));

const { registerUnifiedConversationQueryRoutes } = await import('../../src/routes/conversation/unified-conversation.query-routes.js');

const SESSION = 'conv-session';
const PROJECT = 'conv-project';

function appWith(conversations: Record<string, { coordinator?: boolean }>): express.Express {
  const router = Router();
  registerUnifiedConversationQueryRoutes(router, {
    conversationService: { getConversation: (id: string) => (conversations[id] ? { conversationId: id, ...conversations[id] } : null) },
  } as never);
  const app = express();
  app.use(express.json());
  app.use('/api/conv', router);
  return app;
}

const fromPage = (req: request.Test) => req.set('sec-fetch-site', 'same-origin');

describe('a question card on an ordinary session, answered from Inbox', () => {
  let app: express.Express;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    log.length = 0;
    delivered.answerDecision.mockClear();
    delivered.dismissDecision.mockClear();
    log.push({
      session: SESSION, type: 'decision:asked', seq: 1, timestamp: Date.now(),
      data: { id: 'card', question: 'Ship it?', options: [{ label: 'Yes' }, { label: 'No' }] },
    });
    app = appWith({ [SESSION]: {}, [PROJECT]: { coordinator: true } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds the answer, then hands it to the session', async () => {
    const response = await fromPage(request(app).post(`/api/conv/${SESSION}/project/replies`))
      .send({ target: { kind: 'answer', decision: 'card' }, text: 'Yes' });
    expect(response.status).toBe(200);
    expect(delivered.answerDecision).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(REPLY_HOLD_MS);
    expect(delivered.answerDecision).toHaveBeenCalledWith(SESSION, 'card', 'Yes');
    expect(eventsOf(SESSION, ['reply:sent'])).toHaveLength(1);
  });

  it('takes the answer back with Undo, so it never goes', async () => {
    const held = await fromPage(request(app).post(`/api/conv/${SESSION}/project/replies`))
      .send({ target: { kind: 'answer', decision: 'card' }, text: 'Yes' });
    const undo = await fromPage(request(app).post(`/api/conv/${SESSION}/project/replies/${held.body.id}/undo`));
    expect(undo.status).toBe(200);

    await vi.advanceTimersByTimeAsync(REPLY_HOLD_MS);
    expect(delivered.answerDecision).not.toHaveBeenCalled();
    expect(eventsOf(SESSION, ['reply:undone'])).toHaveLength(1);
  });

  it('tells the Inbox when an answer is held and when it is taken back', async () => {
    const pushes: string[] = [];
    const off = onInboxChanged((id) => pushes.push(id));
    const held = await fromPage(request(app).post(`/api/conv/${SESSION}/project/replies`))
      .send({ target: { kind: 'answer', decision: 'card' }, text: 'Yes' });
    expect(pushes).toEqual([SESSION]);
    await fromPage(request(app).post(`/api/conv/${SESSION}/project/replies/${held.body.id}/undo`));
    off();
    expect(pushes).toEqual([SESSION, SESSION]);
  });

  it('dismisses the card', async () => {
    const response = await fromPage(request(app).post(`/api/conv/${SESSION}/project/replies`))
      .send({ target: { kind: 'dismiss', decision: 'card' }, text: '' });
    expect(response.status).toBe(200);

    await vi.advanceTimersByTimeAsync(REPLY_HOLD_MS);
    expect(delivered.dismissDecision).toHaveBeenCalledWith(SESSION, 'card');
  });

  it('still refuses a reply about a project thread, which only a project has', async () => {
    const response = await fromPage(request(app).post(`/api/conv/${SESSION}/project/replies`))
      .send({ target: { kind: 'thread', thread: 3 }, text: 'Carry on' });
    expect(response.status).toBe(404);
    expect(response.body.error).toBe('Not a coordinator thread');
    expect(eventsOf(SESSION, ['reply:held'])).toHaveLength(0);
  });

  it('answers 404 for a conversation that does not exist', async () => {
    const reply = await fromPage(request(app).post('/api/conv/conv-missing/project/replies'))
      .send({ target: { kind: 'answer', decision: 'card' }, text: 'Yes' });
    expect(reply.status).toBe(404);
    expect(reply.body.error).toBe('Conversation not found');
    const undo = await fromPage(request(app).post('/api/conv/conv-missing/project/replies/some-id/undo'));
    expect(undo.status).toBe(404);
  });
});
