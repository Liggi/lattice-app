import { useCallback, useRef } from 'react';
import { keepPreviousData, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { JobsFeedResponse } from '@/types/jobs';
import { useActivityStreamSubscription } from '../contexts/ActivityStreamContext';

export const JOBS_FEED_QUERY_KEY = ['jobs-feed'] as const;

const ACTIVITY_DEBOUNCE_MS = 1_500;

async function fetchJobsFeed(keepId: string | null): Promise<JobsFeedResponse> {
  const res = await fetch(keepId ? `/api/jobs?job=${encodeURIComponent(keepId)}` : '/api/jobs');
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<JobsFeedResponse>;
}

/**
 * Live unified jobs feed across local Lattice jobs and plugin providers.
 * Refetches immediately on `jobs-changed` SSE events, plus a gentle poll for
 * remote plugin providers.
 */
export type UseJobsFeedResult = UseQueryResult<JobsFeedResponse> & { refresh: () => void };

/** `keepId`: a job a link asked for, listed even after the feed's 24 hours (`/running?job=`). */
export function useJobsFeed(opts: { active?: boolean; keepId?: string | null } = {}): UseJobsFeedResult {
  const active = opts.active ?? false;
  const keepId = opts.keepId ?? null;
  const queryClient = useQueryClient();
  const lastRefresh = useRef(0);

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: JOBS_FEED_QUERY_KEY });
  }, [queryClient]);

  useActivityStreamSubscription({ type: 'activity' }, (event) => {
    if ((event as { type?: string }).type !== 'jobs-changed') return;
    const now = Date.now();
    if (now - lastRefresh.current < ACTIVITY_DEBOUNCE_MS) return;
    lastRefresh.current = now;
    refresh();
  });

  const query = useQuery<JobsFeedResponse>({
    queryKey: keepId ? [...JOBS_FEED_QUERY_KEY, keepId] : JOBS_FEED_QUERY_KEY,
    queryFn: () => fetchJobsFeed(keepId),
    placeholderData: keepPreviousData,
    refetchInterval: active ? 15_000 : 60_000,
    staleTime: 5_000,
    retry: 1,
  });

  return { ...query, refresh };
}

/**
 * The jobs feed as the sidebar last read it, for a page that shows its total
 * beside the sidebar. It asks for nothing itself: a second `useJobsFeed` would
 * read the feed twice for every change.
 */
export function useJobsFeedSnapshot(): UseJobsFeedResult {
  const queryClient = useQueryClient();
  const query = useQuery<JobsFeedResponse>({ queryKey: JOBS_FEED_QUERY_KEY, queryFn: () => fetchJobsFeed(null), enabled: false });
  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: JOBS_FEED_QUERY_KEY });
  }, [queryClient]);
  return { ...query, refresh };
}
