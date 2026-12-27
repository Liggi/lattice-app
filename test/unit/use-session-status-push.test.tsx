// @vitest-environment happy-dom

/*
 * An open chat whose session is not in the sidebar's list (archived, or older
 * than the list reaches) has only its own status query. It ignored the
 * status-changed push, so on 24 Dec 2026 a hidden worker's composer went on
 * saying Working for 48s after its wait was recorded, and went on saying
 * waiting after the work had resumed.
 */

import * as React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';

let turnWait: string | null = null;
const getSessionsStatus = vi.fn((ids: string[], _options?: { fresh?: boolean }) => Promise.resolve({
  sessions: Object.fromEntries(ids.map((id) => [id, { status: 'ongoing', turnWait }])), serverTime: '',
}));
vi.mock('../../src/web/chat/services/api.js', () => ({ api: { getSessionsStatus } }));

let push: (event: unknown) => void = () => undefined;
vi.mock('../../src/web/chat/contexts/ActivityStreamContext.js', () => ({
  useActivityStreamSubscription: (_filter: unknown, handler: (event: unknown) => void) => { push = handler; },
  useActivityStream: () => ({ connectionState: { status: 'connected' }, isConnected: true }),
}));

const { useSessionStatus } = await import('../../src/web/chat/hooks/useSessionStatus.js');

function Harness(): React.JSX.Element {
  const { isOngoing, turnWait: wait } = useSessionStatus('conv-open');
  return <p>{!isOngoing ? 'loading' : wait ? `waiting on ${wait}` : 'working'}</p>;
}

it('shows a wait and the work resuming as each is pushed', async () => {
  const view = render(<QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>);
  await waitFor(() => expect(view.container.textContent).toBe('working'));

  turnWait = 'the benchmark';
  act(() => push({ type: 'session-status-changed', sessionId: 'conv-other' }));
  expect(getSessionsStatus).toHaveBeenCalledTimes(1);
  act(() => push({ type: 'session-status-changed', sessionId: 'conv-open' }));
  await waitFor(() => expect(view.container.textContent).toBe('waiting on the benchmark'));

  turnWait = null;
  act(() => push({ type: 'session-status-changed', sessionId: 'conv-open' }));
  await waitFor(() => expect(view.container.textContent).toBe('working'));
  // Not from the short response cache, which can predate the push.
  expect(getSessionsStatus.mock.calls.every(([, options]) => options?.fresh === true)).toBe(true);
});
