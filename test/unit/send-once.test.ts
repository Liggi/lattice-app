/*
 * When a connection drops after a send has gone out, Chromium sends the same
 * POST again by itself: one press of Enter made two sessions, or gave the agent
 * the message twice. The page's id on each send tells a repeat from a second send.
 */

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asyncHandler, errorHandler } from '../../src/middleware/error-handler.js';
import { createSendOnce } from '../../src/middleware/send-once.js';

let app: express.Express;
let made: string[];
let hold: Promise<void> | null;

beforeEach(() => {
  made = [];
  hold = null;
  app = express();
  app.use(express.json(), createSendOnce());
  app.post('/api/conv/create', asyncHandler(async (req, res) => {
    const { message } = req.body as { message: string };
    made.push(message);
    await hold;
    if (message === 'refuse') { res.status(409).json({ error: 'no' }); return; }
    if (message === 'break') throw new Error('synthetic');
    res.json({ conversationId: `conv-${made.length}` });
  }));
  app.post(['/api/harness/:sessionId/send', '/api/inbox/dismiss'], (req, res) => {
    made.push(req.path);
    res.json({ path: req.path });
  });
  app.use(errorHandler);
});
afterEach(() => { vi.useRealTimers(); });

const create = (message: string, id?: string) => {
  const post = request(app).post('/api/conv/create').send({ message });
  return id ? post.set('X-Lattice-Send-Id', id) : post;
};

it('gives a repeated send the first answer, including one still being worked on', async () => {
  let finish!: () => void;
  hold = new Promise((resolve) => { finish = resolve; });
  const sends = [create('hello', 'a'), create('hello', 'a'), create('hello', 'a')].map((send) => send.then((answer) => answer.body as unknown));
  await vi.waitFor(() => expect(made).toHaveLength(1));
  finish();
  expect(await Promise.all(sends)).toEqual(Array(3).fill({ conversationId: 'conv-1' }));
  expect((await create('hello', 'a')).body).toEqual({ conversationId: 'conv-1' });
  expect(made).toEqual(['hello']);
});

it('acts on every send made on purpose, and on every one with no id', async () => {
  await create('hello', 'a');
  await create('hello', 'b');
  await create('hello');
  await create('hello');
  expect(made).toHaveLength(4);
});

it('repeats a refusal or an error as it was', async () => {
  for (const [message, status] of [['refuse', 409], ['break', 500]] as const) {
    const first = await create(message, message);
    const again = await create(message, message);
    expect([first.status, again.status]).toEqual([status, status]);
    expect(again.body).toEqual(first.body);
  }
  expect(made).toEqual(['refuse', 'break']);
});

it('tells a page that lost the answer what it was, and says nothing of a send it never got', async () => {
  await create('hello', 'a');
  expect((await request(app).get('/api/sends/a?path=/api/conv/create')).body).toEqual({ conversationId: 'conv-1' });
  expect((await request(app).get('/api/sends/b?path=/api/conv/create')).status).toBe(404);
  expect(made).toEqual(['hello']);
});

it('keeps an id to the send it was put on, and does not hold answers for other requests', async () => {
  const post = (path: string) => request(app).post(path).set('X-Lattice-Send-Id', 'a').send({ message: 'hello' });
  for (const path of ['/api/conv/create', '/api/harness/conv-1/send', '/api/harness/conv-2/send', '/api/inbox/dismiss', '/api/inbox/dismiss']) await post(path);
  expect(made).toEqual(['hello', '/api/harness/conv-1/send', '/api/harness/conv-2/send', '/api/inbox/dismiss', '/api/inbox/dismiss']);
  expect((await request(app).get('/api/sends/a?path=/api/harness/conv-2/send')).body).toEqual({ path: '/api/harness/conv-2/send' });
  for (const query of ['?path=/api/inbox/dismiss', '?path=/api/harness/conv-3/send', '']) {
    expect((await request(app).get(`/api/sends/a${query}`)).status).toBe(404);
  }
});

it('lets go of an answer ten minutes after giving it', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  await create('hello', 'a');
  vi.advanceTimersByTime(10 * 60_000 - 1);
  expect((await request(app).get('/api/sends/a?path=/api/conv/create')).status).toBe(200);
  vi.advanceTimersByTime(1);
  expect((await request(app).get('/api/sends/a?path=/api/conv/create')).status).toBe(404);
});
