// @vitest-environment happy-dom

/*
 * What a finished API request is recorded as. An error reply used to be thrown
 * into the network-failure handler: it was counted a second time as `failed`,
 * and four of them on a healthy connection were reported as a tab stall. A
 * third of the network failures logged from 19 Sep to 24 Dec 2026 were replies.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const incidents = vi.fn();
const telemetry = vi.fn();
vi.mock('../../src/web/chat/services/browser-incidents.js', () => ({ sendBrowserIncident: incidents }));
vi.mock('../../src/web/chat/services/client-telemetry.js', () => ({ sendClientTelemetry: telemetry }));

const json = (status: number, body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
const text = (status: number, body: string) => () => Promise.resolve(new Response(body, { status }));
const dropped = () => Promise.reject(new TypeError('Load failed'));
const droppedInBody = () => Promise.resolve({ ok: true, status: 200, json: dropped } as unknown as Response);
const notFound = json(404, { error: 'Path not found: /x', code: 'PATH_NOT_FOUND' });

let get: (path: string, timeout?: number) => Promise<unknown>;
const names = (sent: typeof incidents, key: 'type' | 'event') => sent.mock.calls.map(([record]) => (record as Record<string, unknown>)[key]);

beforeEach(async () => {
  vi.resetModules(); // The stall detector remembers requests, and reports once a minute.
  incidents.mockReset();
  telemetry.mockReset();
  const { ApiCore } = await import('../../src/web/chat/services/api/core.js');
  const core = new (class extends ApiCore {
    get(path: string, timeout?: number): Promise<unknown> { return this.apiCall(path, { timeout }); }
  })();
  get = (path, timeout) => core.get(path, timeout);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each([
  ['an error reply', notFound, { name: 'ApiRequestError', message: 'Path not found: /x', status: 404, code: 'PATH_NOT_FOUND' }, 404],
  ['an error page that is not JSON', text(502, '<h1>Bad gateway</h1>'), { name: 'ApiRequestError', message: 'HTTP 502', status: 502 }, 502],
  ['a good reply that is not JSON', text(200, '<p>hello</p>'), { name: 'SyntaxError' }, 200],
])('records %s once, as an HTTP error, and hands the caller its error', async (_name, reply, error, status) => {
  vi.stubGlobal('fetch', reply);
  await expect(get('/a')).rejects.toMatchObject(error);
  expect(names(incidents, 'type')).toEqual(['api-request-error']);
  expect(names(telemetry, 'event')).toEqual(['api-request-error']);
  expect(incidents.mock.calls[0][0]).toMatchObject({ details: { status, path: '/a', method: 'GET' } });
});

it.each([['before a reply', dropped], ['while its body was arriving', droppedInBody]])(
  'records a connection lost %s as a network failure', async (_name, reply) => {
    vi.stubGlobal('fetch', reply);
    await expect(get('/a')).rejects.toThrow('Load failed');
    expect(names(incidents, 'type')).toEqual(['api-request-failed']);
    expect(names(telemetry, 'event')).toEqual(['api-request-failed']);
  });

it('reports a stall for lost connections and timeouts, never for error replies', async () => {
  const fail = async (reply: () => Promise<Response>, paths: string[]) => {
    vi.stubGlobal('fetch', reply);
    for (const path of paths) await get(path).catch(() => undefined);
  };
  await fail(notFound, ['/a', '/b', '/c', '/d', '/e']);
  await fail(dropped, ['/a', '/b', '/c']);
  expect(names(incidents, 'type')).not.toContain('suspected-tab-network-stall');
  await fail(dropped, ['/d']);
  const stall = incidents.mock.calls.map(([record]) => record as { type: string; details: { recentApiOutcomes: Array<{ status: string }> } })
    .filter((record) => record.type === 'suspected-tab-network-stall');
  expect(stall).toHaveLength(1);
  expect(stall[0].details.recentApiOutcomes.map((outcome) => outcome.status))
    .toEqual([...Array<string>(5).fill('http_error'), ...Array<string>(4).fill('failed')]);
});

/** A reply whose headers are in and whose body follows `after` ms later, or never. */
const slowBody = (status: number, body: string, after?: number) => (_url: string, { signal }: RequestInit) => Promise.resolve(new Response(new ReadableStream({
  start(controller) {
    signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
    controller.enqueue(new TextEncoder().encode(body.slice(0, 3)));
    if (after === undefined) return;
    setTimeout(() => { controller.enqueue(new TextEncoder().encode(body.slice(3))); controller.close(); }, after);
  },
}), { status }));

it.each([200, 500])('times out a %i reply whose body stalls, once', async (status) => {
  vi.stubGlobal('fetch', slowBody(status, '{"a":1}'));
  await expect(get('/a', 20)).rejects.toThrow('Request timeout after 20ms: /a');
  expect(names(incidents, 'type')).toEqual(['api-request-timeout']);
  expect(names(telemetry, 'event')).toEqual(['api-request-timeout']);
});

it('waits for a slower body that is within the limit, and leaves no timer behind', async () => {
  const abort = vi.spyOn(AbortController.prototype, 'abort');
  vi.stubGlobal('fetch', slowBody(200, '{"a":1}', 30));
  await expect(get('/a', 150)).resolves.toEqual({ a: 1 });
  vi.stubGlobal('fetch', slowBody(404, '{"error":"gone"}', 30));
  await expect(get('/a', 150)).rejects.toMatchObject({ name: 'ApiRequestError', message: 'gone', status: 404 });
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(abort).not.toHaveBeenCalled();
  expect(names(incidents, 'type')).toEqual(['api-request-error']);
});

it('still times a request out, and two of those are a stall', async () => {
  vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) => new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  }));
  await expect(get('/a', 5)).rejects.toThrow('Request timeout after 5ms: /a');
  await expect(get('/b', 5)).rejects.toThrow('Request timeout after 5ms: /b');
  expect(names(incidents, 'type')).toEqual(['api-request-timeout', 'suspected-tab-network-stall', 'api-request-timeout']);
});
