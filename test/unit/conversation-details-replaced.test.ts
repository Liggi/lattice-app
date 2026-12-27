// @vitest-environment happy-dom

/*
 * A conversation whose reply stalls is asked for again after 15s. The first
 * request used to be left running: Chromium held the second up behind it, so
 * the conversation came in only after both had timed out (24 Dec 2026).
 */

import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const incidents = vi.fn();
const telemetry = vi.fn();
vi.mock('../../src/web/chat/services/browser-incidents.js', () => ({ sendBrowserIncident: incidents }));
vi.mock('../../src/web/chat/services/client-telemetry.js', () => ({ sendClientTelemetry: telemetry }));

const { loadConversationDetails } = await import('../../src/web/chat/services/conversation-details.js');
const { refetchSessionWatchdogQueries } = await import('../../src/web/chat/components/ConversationView/session-load-watchdog.js');
const { conversationKeys } = await import('../../src/web/chat/contexts/ConversationsContext.js');

interface Sent { signal: AbortSignal; cache?: RequestCache; answer: (messages: number) => void }
let sent: Sent[];
let client: QueryClient;
const query = (id: string) => ({ queryKey: conversationKeys.details(id), queryFn: () => loadConversationDetails(id, { limit: 10, timeout: 20_000 }), retry: false, staleTime: 30_000 });
const open = (id: string) => new QueryObserver(client, query(id)).subscribe(() => undefined);
const loaded = (id: string) => client.getQueryData<{ messages: unknown[] }>(conversationKeys.details(id))?.messages.length;

beforeEach(() => {
  sent = [];
  client = new QueryClient();
  vi.stubGlobal('fetch', (_url: string, { signal, cache }: RequestInit) => new Promise<Response>((resolve, reject) => {
    signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    sent.push({ signal: signal!, cache, answer: (n) => resolve(new Response(JSON.stringify({ messages: Array(n).fill({}) }))) });
  }));
});
afterEach(() => { client.clear(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('ends the request a retry replaces, keeps the retry clear of its cached part, and records no failure', async () => {
  const close = open('conv-a');
  const other = open('conv-b');
  const retried = refetchSessionWatchdogQueries({ queryClient: client, sessionId: 'conv-a' });
  await vi.waitFor(() => expect(sent).toHaveLength(3));
  expect(sent.map(({ signal }) => signal.aborted)).toEqual([true, false, false]);
  // Chromium can start the retry first, so ending the other is not enough.
  expect(sent.map(({ cache }) => cache)).toEqual([undefined, undefined, 'reload']);

  sent[2].answer(2);
  await retried;
  expect(loaded('conv-a')).toBe(2);
  expect(incidents).not.toHaveBeenCalled();
  expect(telemetry).not.toHaveBeenCalled();
  close();
  other();
});

it('leaves a load running when its page is left, and keeps the answer', async () => {
  open('conv-a')();
  expect(sent[0].signal.aborted).toBe(false);
  sent[0].answer(3);
  await vi.waitFor(() => expect(loaded('conv-a')).toBe(3));
});

it('lets the page and the prefetch share one request', async () => {
  const prefetched = client.prefetchQuery(query('conv-a'));
  const close = open('conv-a');
  close();
  open('conv-a');
  sent[0].answer(1);
  await prefetched;
  expect(sent).toHaveLength(1);
  expect(loaded('conv-a')).toBe(1);
});
