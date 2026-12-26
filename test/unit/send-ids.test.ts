// @vitest-environment happy-dom

/*
 * The page's half of send-once.ts: an id on each send, and, when the connection
 * is lost, asking the server what came of the send before calling it failed.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installSendIds } from '../../src/web/sends-once.js';

let requests: Array<{ url: string; id: string | null }>;
let answer: (url: string, signal?: AbortSignal | null) => Promise<Response>;
const lost = () => Promise.reject(new TypeError('Load failed'));
const post = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"input":"hello"}' };

beforeEach(() => {
  requests = [];
  answer = () => Promise.resolve(new Response('{"ok":true}'));
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    requests.push({ url, id: new Headers(init?.headers).get('X-Lattice-Send-Id') });
    return answer(url, init?.signal);
  });
  installSendIds();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('gives every send its own id, the same words sent twice included, and nothing else one', async () => {
  const sends = ['/api/harness/conv-1/send', '/api/harness/conv-1/send', '/api/harness/conv-1/start', '/api/conv/create', '/api/conv/conv-1/resume'];
  for (const url of sends) await fetch(url, post);
  await fetch('/api/conv/activity-check', post);
  await fetch('/api/conv');
  expect(new Set(requests.slice(0, 5).map(({ id }) => id)).size).toBe(5);
  expect(requests.slice(0, 5).every(({ id }) => id)).toBe(true);
  expect(requests.slice(5).map(({ id }) => id)).toEqual([null, null]);
});

it('gets the answer the connection lost', async () => {
  answer = (url) => (url.startsWith('/api/sends/') ? Promise.resolve(new Response('{"conversationId":"conv-1"}')) : lost());
  expect(await (await fetch('/api/conv/create', post)).json()).toEqual({ conversationId: 'conv-1' });
  expect(requests.map(({ url }) => url)).toEqual(['/api/conv/create', `/api/sends/${requests[0].id}?path=%2Fapi%2Fconv%2Fcreate`]);
});

it('still fails a send the server never got, or that it cannot be asked about', async () => {
  answer = (url) => (url.startsWith('/api/sends/') ? Promise.resolve(new Response('{}', { status: 404 })) : lost());
  await expect(fetch('/api/conv/create', post)).rejects.toThrow('Load failed');
  answer = lost;
  await expect(fetch('/api/conv/create', post)).rejects.toThrow('Load failed');
});

it('stops asking when the sender does, or after a while for a send with no limit of its own', async () => {
  const never = (signal?: AbortSignal | null) => new Promise<Response>((_, fail) => { signal?.addEventListener('abort', () => fail(signal.reason)); });
  answer = (url, signal) => (url.startsWith('/api/sends/') ? never(signal) : lost());
  const sender = new AbortController();
  const timedOut = fetch('/api/conv/create', { ...post, signal: sender.signal });
  await vi.waitFor(() => expect(requests).toHaveLength(2));
  sender.abort();
  await expect(timedOut).rejects.toMatchObject({ name: 'AbortError' });

  const limit = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
  const message = fetch('/api/harness/conv-1/send', post);
  await vi.waitFor(() => expect(requests).toHaveLength(4));
  limit.abort();
  await expect(message).rejects.toThrow('Load failed');
});
