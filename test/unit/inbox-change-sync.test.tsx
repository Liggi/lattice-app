// @vitest-environment happy-dom

/*
 * The sidebar's Inbox count and the Inbox list read one cached feed that
 * polls every 20s. Answering a question in chat now reads it again when the
 * server pushes `inbox-changed`, even while nothing on screen shows it, so a
 * phone that opens Inbox straight after already has the answer gone.
 */

import * as React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listeners: Array<(event: unknown) => void> = [];
vi.mock('../../src/web/chat/contexts/ActivityStreamContext.js', () => ({
  useActivityStreamSubscription: (_topic: unknown, callback: (event: unknown) => void) => {
    listeners.length = 0;
    listeners.push(callback);
  },
}));

const { InboxChangeSync, inboxFeedQueryKey, useInboxFeed } = await import('../../src/web/chat/hooks/useInboxFeed.js');

function Count(): JSX.Element {
  return <span>{useInboxFeed().data?.priorityCount ?? '-'}</span>;
}

const feed = (n: number) => ({ items: [], priorityCount: n, totalCount: n, generatedAt: n });
let served = 4;
const fetchMock = vi.fn(async () => new Response(JSON.stringify(feed(served)), { status: 200 }));
/** Holds the next /api/inbox response until resolved with the count the server had when it was asked. */
function deferredFeed(): { resolve: (n: number) => void } {
  let resolve!: (n: number) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>((done) => { resolve = (n) => done(new Response(JSON.stringify(feed(n)), { status: 200 })); }));
  return { resolve: (n) => resolve(n) };
}
const push = (type: string) => act(async () => { for (const listener of listeners) listener({ type, sessionId: 'conv-photos' }); });

describe('InboxChangeSync', () => {
  let client: QueryClient;

  beforeEach(async () => {
    served = 4;
    vi.stubGlobal('fetch', fetchMock);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><InboxChangeSync /></QueryClientProvider>);
    // The sidebar read the feed, then closed: the cache holds 4 and nothing on screen observes it.
    const sidebar = render(<QueryClientProvider client={client}><Count /></QueryClientProvider>);
    await waitFor(() => expect(sidebar.container.textContent).toBe('4'));
    sidebar.unmount();
    fetchMock.mockClear();
    served = 3;
  });

  it('reads the Inbox again when a question changes, even with no one watching the feed', async () => {
    await push('inbox-changed');
    await waitFor(() => expect(client.getQueryData(inboxFeedQueryKey)).toMatchObject({ priorityCount: 3 }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toEqual(['/api/inbox']);
  });

  it('shares one follow-up read among changes that arrive during a read', async () => {
    // Three changes close together, as when one question is answered and another is shown.
    await act(async () => { for (let i = 0; i < 3; i++) for (const listener of listeners) listener({ type: 'inbox-changed' }); });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(client.getQueryData(inboxFeedQueryKey)).toMatchObject({ priorityCount: 3 });
  });

  it('reads again when a change arrives while an older read is still on its way', async () => {
    // The sidebar starts a read and the server answers it with 4; the user answers in chat before it lands.
    const slow = deferredFeed();
    const sidebar = render(<QueryClientProvider client={client}><Count /></QueryClientProvider>);
    await act(async () => { void client.refetchQueries({ queryKey: inboxFeedQueryKey }); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await push('inbox-changed');
    await act(async () => slow.resolve(4));
    await waitFor(() => expect(sidebar.container.textContent).toBe('3'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    sidebar.unmount();
  });

  it('reads again after a first read with no cached count, with the sidebar closed', async () => {
    client.clear();
    const slow = deferredFeed();
    await act(async () => { void client.prefetchQuery({ queryKey: inboxFeedQueryKey, queryFn: async () => (await (await fetch('/api/inbox')).json()) as unknown }); });
    await push('inbox-changed');
    await push('inbox-changed');
    await act(async () => slow.resolve(4));
    await waitFor(() => expect(client.getQueryData(inboxFeedQueryKey)).toMatchObject({ priorityCount: 3 }));
    // The old read, then one follow-up for both changes.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ignores other activity, such as a session status change or a turn going idle', async () => {
    await push('session-status-changed');
    await push('session-idle');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
