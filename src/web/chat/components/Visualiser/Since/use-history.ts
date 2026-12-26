import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { api } from '../../../services/api';
import { createFragmentJoiner } from '../../../utils/join-fragments';
import { historyOf, type History } from './history';

export interface ProjectHistory extends History {
  /** Back to the user's last message, or to the start when they have not written one. */
  loaded: boolean;
  /** The newest event it has, which can be a moment behind the live ones. */
  upTo: number;
  /** Reads the stretch before; null at the start of the project. */
  earlier: (() => void) | null;
  reading: boolean;
  /** Why there is nothing to read, with a way to try again. */
  retry: (() => void) | null;
}

/** The project's conversation as far back as it has been asked for, joined to what arrives while the page is open. */
export function useProjectHistory(conversationId: string, live: readonly SessionEvent[], ready: boolean): ProjectHistory {
  const { data, hasNextPage, isFetching, isError, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey: ['message-stretches', conversationId],
    queryFn: ({ pageParam }) => api.getMessageStretch(conversationId, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: ({ before }) => before ?? undefined,
    // The live events carry on from it, and a gap between the two is looked for below.
    staleTime: Infinity,
  });
  const pages = data?.pages;
  const upTo = pages?.[0]?.upTo ?? null;
  // The page keeps only its newest events, so after a while away they can start later than this ends.
  const gap = ready && upTo !== null && live.length > 0 && live[0].seq > upTo + 1;
  useEffect(() => { if (gap && !isFetching && !isError) void refetch(); }, [gap, isFetching, isError, refetch]);

  // A reply arrives a few words at a time, and reading or typing comes first.
  const recent = useDeferredValue(live);
  const [joinFragments] = useState(createFragmentJoiner);
  const history = useMemo(() => {
    if (!pages) return historyOf([]);
    const kept = [...pages].reverse().flatMap(({ events }) => events), after = pages[0].upTo;
    return historyOf(joinFragments([...kept, ...recent.filter(({ seq }) => seq > after)]));
  }, [pages, recent, joinFragments]);

  const complete = history.entries.some(({ typed }) => typed) || (pages !== undefined && !hasNextPage);
  useEffect(() => { if (pages && !complete && !isFetching && !isError) void fetchNextPage(); }, [pages, complete, isFetching, isError, fetchNextPage]);

  return {
    ...history,
    loaded: complete && !gap,
    upTo: Math.max(upTo ?? 0, recent.at(-1)?.seq ?? 0),
    earlier: hasNextPage ? () => { if (!isFetching) void fetchNextPage(); } : null,
    reading: isFetching,
    retry: isError ? () => { void (pages ? fetchNextPage() : refetch()); } : null,
  };
}
