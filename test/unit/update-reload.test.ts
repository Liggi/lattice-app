// @vitest-environment happy-dom

/*
 * A page that comes back into view after a deploy reloads itself, which cuts
 * off the requests it has in flight. Those were logged as network
 * failures, and four of them as a stall: on 24 Dec 2026, 18 of 21 stall
 * reports came as the same conversation restarted.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const incidents = vi.fn();
const telemetry = vi.fn();
vi.mock('../../src/web/chat/services/browser-incidents.js', () => ({ sendBrowserIncident: incidents }));
vi.mock('../../src/web/chat/services/client-telemetry.js', () => ({ sendClientTelemetry: telemetry }));

const PATHS = ['/a', '/b', '/c', '/d'];
const lost = () => new TypeError('Load failed');
const incidentTypes = () => incidents.mock.calls.map(([record]) => (record as { type: string }).type);
const telemetryEvents = () => telemetry.mock.calls.map(([record]) => (record as { event: string }).event);
const recorded = (name: string) => telemetry.mock.calls.map(([record]) => record as { event: string; details: unknown }).filter(({ event }) => event === name).map(({ details }) => details);

let settle: Record<string, { reply: (response: Response) => void; lose: () => void }>;
let send: (path: string, timeout?: number, init?: RequestInit) => Promise<unknown>;
let reload: ReturnType<typeof vi.fn>;
let comeBack: () => Promise<void>;
/** As the update dialog does it, waiting for nothing. A page coming back into view waits for messages. */
let updateNow: () => void;
let pageListeners: AbortController;

beforeEach(async () => {
  vi.resetModules(); // The monitor lives as long as the page, and so do these listeners.
  vi.useFakeTimers({ now: new Date('2026-12-24T14:00:00Z') });
  incidents.mockReset();
  telemetry.mockReset();
  pageListeners = new AbortController();
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target) as typeof window.addEventListener;
    vi.spyOn(target, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => add(type, listener, { signal: pageListeners.signal }));
  }
  reload = vi.fn();
  vi.spyOn(window.location, 'reload').mockImplementation(reload);
  document.body.innerHTML = '<script type="text/plain" src="/assets/main-old.js"></script><textarea></textarea>';
  settle = {};
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url === '/'
    ? Promise.resolve(new Response('<script src="/assets/main-new.js"></script>'))
    : new Promise<Response>((reply, fail) => {
      settle[url] = { reply, lose: () => fail(lost()) };
      init?.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError')));
    })));
  const { ApiCore } = await import('../../src/web/chat/services/api/core.js');
  const { installStaleBuildReload, reloadForUpdate } = await import('../../src/web/stale-build-reload.js');
  const core = new (class extends ApiCore {
    send(path: string, timeout?: number, init?: RequestInit): Promise<unknown> { return this.apiCall(path, { ...init, timeout }); }
  })();
  send = (path, timeout, init) => core.send(path, timeout, init).catch((error: Error) => error.message);
  installStaleBuildReload();
  updateNow = reloadForUpdate;
  comeBack = async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0); };
});
afterEach(() => {
  pageListeners.abort();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const lose = (...paths: string[]) => { for (const path of paths) settle[path].lose(); return vi.advanceTimersByTimeAsync(0); };
const read = (path: string) => ({ method: 'GET', path, keepalive: false });
const failures = [...Array<string>(4).fill('api-request-failed'), 'suspected-tab-network-stall'];

it('records its own reload once, and the connections lost in it as no failure', async () => {
  const answers = Promise.all(PATHS.map((path) => send(path)));
  await comeBack();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(recorded('page-update-reload')).toEqual([{ likelyPlatform: 'unknown', inFlightCount: 4, inFlight: PATHS.map(read) }]);
  await lose(...PATHS);
  expect(await answers).toEqual(PATHS.map(() => 'Load failed'));
  expect(recorded('api-read-lost-in-reload')).toMatchObject(PATHS.map(read));
  expect(telemetryEvents()).toHaveLength(5);
  expect(incidentTypes()).toEqual([]);
});

it('tells a message whose connection was lost from one still waiting for its answer', async () => {
  const keepalive = { method: 'POST', body: '{}', keepalive: true };
  void send('/a');
  void send('/create', undefined, keepalive);
  void send('/resume', undefined, keepalive);
  updateNow();
  await lose('/create');
  expect(recorded('page-update-reload')).toMatchObject([{
    inFlightCount: 3,
    inFlight: [{ method: 'POST', path: '/create', keepalive: true }, { method: 'POST', path: '/resume', keepalive: true }, read('/a')],
  }]);
  expect(recorded('api-write-lost-in-reload')).toMatchObject([{ method: 'POST', path: '/create', keepalive: true }]);
  expect(recorded('api-read-lost-in-reload')).toEqual([]);
  expect(incidentTypes()).toEqual([]);
});

it('reports the failures after all when the page is still there, and later ones at once', async () => {
  PATHS.forEach((path) => void send(path));
  await comeBack();
  await lose(...PATHS);
  await vi.advanceTimersByTimeAsync(9_999);
  expect(incidentTypes()).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(recorded('page-update-reload-stayed')).toMatchObject([{ lostCount: 4 }]);
  expect(incidentTypes().sort()).toEqual(failures);
  expect(recorded('api-request-failed')).toHaveLength(4);
  expect(incidents.mock.calls.at(-1)?.[0]).toMatchObject({ details: { path: '/d', reportedLateMs: 10_000 } });

  void send('/later');
  await lose('/later');
  expect(incidentTypes().filter((type) => type === 'api-request-failed')).toHaveLength(5);
  expect(recorded('api-read-lost-in-reload')).toHaveLength(4);
});

it('still reports a failure from before the reload, and timeouts and error replies during it', async () => {
  void send('/earlier');
  await lose('/earlier');
  void send('/slow', 50);
  void send('/refused');
  await comeBack();
  settle['/refused'].reply(new Response('{"error":"no"}', { status: 500 }));
  await vi.advanceTimersByTimeAsync(50);
  expect(incidentTypes()).toEqual(['api-request-failed', 'api-request-error', 'api-request-timeout']);
  expect(recorded('api-read-lost-in-reload')).toEqual([]);
});

it('excuses nothing when the page is left any other way, or a draft holds the reload back', async () => {
  document.querySelector('textarea')!.value = 'half a thought';
  PATHS.forEach((path) => void send(path));
  await comeBack();
  expect(reload).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('beforeunload'));
  await lose(...PATHS);
  expect(incidentTypes().sort()).toEqual(failures);
  expect(recorded('page-update-reload')).toEqual([]);
});

it('says on every record only what kind of device it was', async () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 });
  void send('/a');
  void send('/b', undefined, { method: 'POST', body: '{}' });
  updateNow();
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 }); // As a closing test page in Chrome does.
  await lose('/a', '/b');
  await vi.advanceTimersByTimeAsync(10_000);
  const records = telemetry.mock.calls.map(([record]) => record as { component: string; details: object }).filter(({ component }) => component === 'PageUpdate');
  expect(records.map(({ details }) => details)).toMatchObject(Array(4).fill({ likelyPlatform: 'ios' }));
  expect(JSON.stringify(records)).not.toMatch(/Mozilla|iPhone|Mac/);
});
