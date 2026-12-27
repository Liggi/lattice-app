// @vitest-environment happy-dom

/*
 * What a stall report says about the app's activity stream. All 1,383 reports
 * logged by 24 Dec 2026 said nothing: the stream never told the monitor about
 * itself, so failing requests on a working connection looked the same as an
 * outage. Most of the recent ones were probably the page being reloaded.
 */

import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const incidents = vi.fn();
vi.mock('../../src/web/chat/services/browser-incidents.js', () => ({ sendBrowserIncident: incidents }));

class FakeEventSource {
  static readonly CLOSED = 2;
  static latest: FakeEventSource;
  readyState = 0;
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onerror?: () => void;
  constructor() { FakeEventSource.latest = this; }
  close(): void { this.readyState = 2; }
}
const stream = {
  open: () => { FakeEventSource.latest.readyState = 1; FakeEventSource.latest.onopen?.(); },
  send: () => FakeEventSource.latest.onmessage?.({ data: '{"type":"activity","sessionId":"conv-private"}' }),
  drop: () => { FakeEventSource.latest.readyState = 0; FakeEventSource.latest.onerror?.(); },
};
const wait = (ms: number) => vi.advanceTimersByTime(ms);

let failRequest: (path: string) => void;
const reports = () => incidents.mock.calls.map(([incident]) => (incident as { details: Record<string, unknown> }).details);

beforeEach(async () => {
  vi.resetModules(); // The monitor lives as long as the page.
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00Z') });
  vi.stubGlobal('EventSource', FakeEventSource);
  incidents.mockReset();
  const { getNetworkHealthMonitor } = await import('../../src/web/chat/services/network-health.js');
  const { ActivityStreamProvider } = await import('../../src/web/chat/contexts/ActivityStreamContext.js');
  failRequest = (path) => {
    const request = { method: 'GET', path, timeoutMs: 30_000 };
    const id = getNetworkHealthMonitor().beginApiRequest(request);
    getNetworkHealthMonitor().finishApiRequest(id, { ...request, status: 'failed', durationMs: 5, error: 'Load failed' });
  };
  render(<ActivityStreamProvider>{null}</ActivityStreamProvider>);
  wait(100);
  stream.open();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const failFour = (between: () => void = () => {}) => ['/a', '/b', '/c', '/d'].forEach((path) => { failRequest(path); between(); });

it('says updates were arriving while requests failed, and nothing about what they were', () => {
  wait(1_000);
  failFour(() => { wait(50); stream.send(); wait(50); });
  expect(reports()).toHaveLength(1);
  expect(reports()[0]).toMatchObject({ firstFailureAgeMs: 300, pageLeavingAgeMs: null });
  expect(reports()[0]?.streamHealth).toEqual([
    { kind: 'activity', status: 'receiving', connectedAgeMs: 1_300, lastEventAgeMs: 50, lostAgeMs: null, failedAttempts: 0 },
  ]);
});

it('does not take an open connection, or an update from before the failures, as proof it works', () => {
  stream.send();
  wait(20_000);
  failFour();
  expect(reports()[0]?.streamHealth).toMatchObject([{ status: 'unconfirmed', connectedAgeMs: 20_000, lastEventAgeMs: 20_000 }]);
});

it('says how long the stream has been gone, and how often it has failed to come back', () => {
  stream.send();
  wait(1_000);
  stream.drop();
  wait(3_000);
  stream.drop();
  failFour();
  expect(reports()[0]?.streamHealth).toMatchObject([
    { status: 'connecting', connectedAgeMs: null, lastEventAgeMs: 4_000, lostAgeMs: 3_000, failedAttempts: 1 },
  ]);
});

it('waits for an event on the new connection before saying a reopened stream is receiving', () => {
  const lastTwo = () => { failRequest('/c'); failRequest('/d'); };
  const reopen = () => { stream.drop(); wait(2_000); stream.open(); wait(500); };

  failRequest('/a');
  failRequest('/b');
  wait(100);
  stream.send(); // Since the failures began, but on the connection about to be lost.
  reopen();
  lastTwo();
  expect(reports()[0]?.streamHealth).toMatchObject([
    { status: 'unconfirmed', connectedAgeMs: 500, lastEventAgeMs: 2_500, lostAgeMs: 2_500, failedAttempts: 0 },
  ]);

  wait(61_000); // Past the minute in which a second report is held back.
  failRequest('/a');
  failRequest('/b');
  reopen();
  stream.send();
  wait(40);
  lastTwo();
  expect(reports()).toHaveLength(2);
  expect(reports()[1]?.streamHealth).toMatchObject([{ status: 'receiving', connectedAgeMs: 540, lastEventAgeMs: 40 }]);
});

it('says when the page was being left as the requests failed', () => {
  window.dispatchEvent(new Event('beforeunload'));
  wait(8);
  failFour();
  expect(reports()[0]).toMatchObject({ pageLeavingAgeMs: 8, firstFailureAgeMs: 0 });
});

it('reports nothing when only the stream is lost', () => {
  for (let i = 0; i < 6; i++) { stream.drop(); wait(3_000); }
  expect(incidents).not.toHaveBeenCalled();
});
