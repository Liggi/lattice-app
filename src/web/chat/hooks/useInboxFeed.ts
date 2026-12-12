import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import type { InboxFeedResponse } from '@/types/inbox-feed';
import { useActivityStreamSubscription } from '../contexts/ActivityStreamContext';

export const inboxFeedQueryKey = ['inbox-feed'] as const;

const POLL_MS = 20_000;

/** Thrown when the server has no `/api/inbox` (an older server), so polling stops. */
class InboxUnavailableError extends Error {}

async function fetchInbox(): Promise<InboxFeedResponse> {
  const response = await fetch('/api/inbox');
  if (response.status === 404) throw new InboxUnavailableError('This server has no Inbox yet');
  if (!response.ok) {
    const parsed = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(parsed?.error ?? `HTTP ${response.status}`);
  }
  return await response.json() as InboxFeedResponse;
}

/**
 * The Inbox feed, shared by the page and the sidebar's count. Polls gently
 * and on window focus; a server without the route is asked once, not polled.
 */
export function useInboxFeed(): UseQueryResult<InboxFeedResponse> & { unavailable: boolean } {
  const query = useQuery({
    queryKey: inboxFeedQueryKey,
    queryFn: fetchInbox,
    refetchInterval: (q) => (q.state.error instanceof InboxUnavailableError ? false : POLL_MS),
    refetchOnWindowFocus: true,
    staleTime: 5_000,
    retry: (count, error) => !(error instanceof InboxUnavailableError) && count < 1,
  });
  return Object.assign(query, { unavailable: query.error instanceof InboxUnavailableError });
}

const isReading = (queryClient: QueryClient): boolean =>
  queryClient.getQueryState(inboxFeedQueryKey)?.fetchStatus === 'fetching';

/** Resolves once the feed's current read has landed (or failed). */
function readLanded(queryClient: QueryClient): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = queryClient.getQueryCache().subscribe(() => {
      if (isReading(queryClient)) return;
      unsubscribe();
      resolve();
    });
    if (!isReading(queryClient)) { unsubscribe(); resolve(); }
  });
}

/**
 * Reads the Inbox again when the server says what waits on the user changed
 * (`inbox-changed`: a question shown, answered, settled by a typed reply,
 * dismissed, withdrawn, held or taken back), so the sidebar's count and the
 * Inbox list agree with the chat at once. It refreshes the cached feed even
 * while nothing shows it, so a page opened straight after already has it.
 * Mounted once, for the whole app.
 *
 * A read already in flight when a change arrives may have been answered
 * before the change, so it is followed by one more read; changes that arrive
 * during a read share that one follow-up. Reads stay at most one per change.
 */
export function InboxChangeSync(): null {
  const queryClient = useQueryClient();
  const syncing = useRef(false);
  const changedSinceRead = useRef(false);
  useActivityStreamSubscription({ type: 'activity' }, (event) => {
    if ((event as { type?: string }).type !== 'inbox-changed') return;
    changedSinceRead.current = true;
    if (syncing.current) return;
    syncing.current = true;
    void (async () => {
      try {
        while (changedSinceRead.current) {
          // A read that began before this change can return the old count: let it land, then read again.
          if (isReading(queryClient)) { await readLanded(queryClient); continue; }
          changedSinceRead.current = false;
          await queryClient.invalidateQueries({ queryKey: inboxFeedQueryKey, refetchType: 'all' });
        }
      } finally {
        syncing.current = false;
      }
    })();
  });
  return null;
}

/** Refetches the feed now, after an action or a burst of session activity. */
export function useRefreshInbox(): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => { void queryClient.invalidateQueries({ queryKey: inboxFeedQueryKey }); }, [queryClient]);
}
