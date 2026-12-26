// @vitest-environment happy-dom

/*
 * A page that comes back into view after a deploy reloads itself. When it did
 * so with a message on its way, the server had the message but the page never
 * heard: the text came back into the composer as if it had not been sent, and
 * a new conversation was not opened.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../src/web/chat/services/browser-incidents.js', () => ({ sendBrowserIncident: vi.fn() }));
vi.mock('../../src/web/chat/services/client-telemetry.js', () => ({ sendClientTelemetry: vi.fn() }));

const post = { method: 'POST', body: '{}' };
let answers: Record<string, { reply: (response: Response) => void; lose: () => void }>;
let reload: ReturnType<typeof vi.fn>;
let pageListeners: AbortController;
const tick = () => new Promise((resolve) => setTimeout(resolve));
const comeBack = async () => { document.dispatchEvent(new Event('visibilitychange')); await tick(); };

beforeEach(async () => {
  vi.resetModules(); // What is being sent is counted for as long as the page lives.
  pageListeners = new AbortController();
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => add(type, listener, { signal: pageListeners.signal }));
  reload = vi.fn();
  vi.spyOn(window.location, 'reload').mockImplementation(reload);
  document.body.innerHTML = '<script type="text/plain" src="/assets/main-old.js"></script><textarea></textarea>';
  answers = {};
  vi.stubGlobal('fetch', (url: string) => (url === '/'
    ? Promise.resolve(new Response('<script src="/assets/main-new.js"></script>'))
    : new Promise<Response>((reply, fail) => { answers[url] = { reply, lose: () => fail(new TypeError('Load failed')) }; })));
  const { installStaleBuildReload } = await import('../../src/web/stale-build-reload.js');
  installStaleBuildReload();
});
afterEach(() => {
  pageListeners.abort();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('lets a message finish, then reloads the next time the page is shown', async () => {
  const sent = fetch('/api/harness/conv-1/send', post);
  await comeBack();
  answers['/api/harness/conv-1/send'].reply(new Response('{"ok":true}'));
  expect(await (await sent).json()).toEqual({ ok: true });
  await tick();
  expect(reload).not.toHaveBeenCalled();
  await comeBack();
  expect(reload).toHaveBeenCalledTimes(1);
});

it('waits for all of an answer, not just its start', async () => {
  void fetch('/api/conv/create', post);
  let body!: ReadableStreamDefaultController<Uint8Array>;
  answers['/api/conv/create'].reply(new Response(new ReadableStream<Uint8Array>({ start: (controller) => { body = controller; } })));
  await tick();
  await comeBack();
  expect(reload).not.toHaveBeenCalled();
  body.close();
  await tick();
  await comeBack();
  expect(reload).toHaveBeenCalledTimes(1);
});

it('still fails a send that fails, and does not wait on it afterwards', async () => {
  const lost = fetch('/api/conv/create', post);
  const refused = fetch('/api/inbox/dismiss', post);
  answers['/api/conv/create'].lose();
  answers['/api/inbox/dismiss'].reply(new Response('{"error":"no"}', { status: 500 }));
  await expect(lost).rejects.toThrow('Load failed');
  expect((await refused).status).toBe(500);
  await tick();
  await comeBack();
  expect(reload).toHaveBeenCalledTimes(1);
});

it('does not wait for reads, or for what the page writes for itself', async () => {
  void fetch('/api/conv');
  for (const path of ['notifications/viewing', 'conv/activity-check', 'conv/conv-1/workers/watch', 'system/telemetry/client', 'logs/incidents']) void fetch(`/api/${path}`, post);
  await comeBack();
  expect(reload).toHaveBeenCalledTimes(1);
});
