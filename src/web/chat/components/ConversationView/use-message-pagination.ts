import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { MAX_CLIENT_EVENTS } from '@liggi/agent-ui-harness/client';
import type { ChatMessage, Turn } from '../../types';
import type { JumpResult, MessageTarget } from './message-jump';

/**
 * The list asks again as soon as a load ends with the reader still near the
 * top, so a failing server would be asked in a tight loop without a pause.
 */
const RETRY_AFTER_MS = 2000;

export function useMessagePagination(params: {
  conversationId?: string;
  combinedMessages: ChatMessage[];
  fetchHistory: (opts?: { limit?: number; untilSeq?: number }) => Promise<{ hasMore: boolean }>;
  releaseHistory?: () => boolean;
  /** Seq of the oldest loaded event. */
  firstEventSeq?: number | null;
  /** How many events are loaded, and whether the reader is at the newest. */
  loadedCount?: number;
  atLiveEnd?: boolean;
  initialMessageLimit: number;
}): {
  hasMoreMessages: boolean;
  setHasMoreMessages: Dispatch<SetStateAction<boolean>>;
  isLoadingMore: boolean;
  jumpToMessageId: string | null;
  setJumpToMessageId: Dispatch<SetStateAction<string | null>>;
  loadMoreMessages: () => Promise<void>;
  handleJumpToTurn: (turn: Turn) => Promise<void>;
  /** Loads history back to the target if needed, then scrolls to it and highlights it. */
  jumpToMessage: (target: MessageTarget) => Promise<JumpResult>;
  /** For the message list: the current jump was shown, or its target never rendered. */
  onJumpHandled: () => void;
  onJumpMissing: () => void;
  /** For the message list: the reader is back at the live end. */
  onFollowLive: () => void;
} {
  const { conversationId, fetchHistory, releaseHistory, firstEventSeq, loadedCount = 0, atLiveEnd = false, initialMessageLimit } = params;
  // Start with hasMore=true — the SSE initial replay only sends the current turn,
  // so there are almost always older events in storage.
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [jumpToMessageId, setJumpToMessageId] = useState<string | null>(null);
  // Synchronous mutex — `isLoadingMore` is React state and isn't committed
  // until the next render, so two observer callbacks can both pass the guard.
  const isLoadingMoreRef = useRef(false);
  // The caller waiting on the current jump. A newer jump settles an older one as missing.
  const pendingJumpRef = useRef<{ id: string; resolve: (result: JumpResult) => void } | null>(null);

  const settleJump = useCallback((result: JumpResult) => {
    const pending = pendingJumpRef.current;
    pendingJumpRef.current = null;
    setJumpToMessageId(null);
    pending?.resolve(result);
  }, []);
  const onJumpHandled = useCallback(() => settleJump('shown'), [settleJump]);
  const onJumpMissing = useCallback(() => settleJump('missing'), [settleJump]);

  const jumpToMessage = useCallback(async (target: MessageTarget): Promise<JumpResult> => {
    if (!conversationId) return 'missing';
    pendingJumpRef.current?.resolve('missing');
    pendingJumpRef.current = null;
    if (target.seq !== undefined) {
      isLoadingMoreRef.current = true;
      setIsLoadingMore(true);
      try {
        const result = await fetchHistory({ untilSeq: target.seq });
        setHasMoreMessages(result.hasMore);
      } catch (err) {
        console.error('Failed to load history for a message jump:', err);
      } finally {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
    return new Promise<JumpResult>((resolve) => {
      pendingJumpRef.current = { id: target.messageId, resolve };
      setJumpToMessageId(target.messageId);
    });
  }, [conversationId, fetchHistory]);

  // Back at the live end, the history the reader paged back to is let go, so a
  // busy chat left open does not grow without bound. Not while a load or a
  // jump is under way: that history is about to be read.
  const onFollowLive = useCallback(() => {
    if (isLoadingMoreRef.current || pendingJumpRef.current) return;
    if (releaseHistory?.()) setHasMoreMessages(true);
  }, [releaseHistory]);

  // A chat reads some history to fill the screen as it opens, and that too is
  // held past the cap. The reader is at the live end already, so nothing says
  // they came back to it, and a busy chat left open would keep every event.
  // What the screen needed stays; what has arrived since is held to the cap.
  const neededRef = useRef(0);
  const loadedCountRef = useRef(loadedCount);
  loadedCountRef.current = loadedCount;
  useEffect(() => { neededRef.current = 0; }, [conversationId]);
  useEffect(() => { if (!isLoadingMore) neededRef.current = loadedCountRef.current; }, [isLoadingMore]);
  useEffect(() => {
    if (!atLiveEnd || loadedCount <= neededRef.current + MAX_CLIENT_EVENTS) return;
    neededRef.current = 0;
    onFollowLive();
  }, [atLiveEnd, loadedCount, onFollowLive]);

  // Older events can leave the window without the reader asking: a reconnect
  // after the tab was hidden while a long reply streamed rebuilds it from the
  // newest events alone, and the cap trims the front as a live reply grows.
  // "No older history" was true of the window before, not of this one; left
  // standing, it showed the last lines of a reply on an empty screen with no
  // way to load the rest.
  const oldestSeenSeqRef = useRef<number | null>(null);
  useEffect(() => {
    if (firstEventSeq == null) return;
    const previous = oldestSeenSeqRef.current;
    oldestSeenSeqRef.current = firstEventSeq;
    if (previous !== null && firstEventSeq > previous && firstEventSeq > 1) setHasMoreMessages(true);
  }, [firstEventSeq]);

  // A conversation switch abandons a jump into the previous one.
  useEffect(() => () => {
    pendingJumpRef.current?.resolve('missing');
    pendingJumpRef.current = null;
  }, [conversationId]);

  const loadMoreMessages = useCallback(async () => {
    if (!conversationId || !hasMoreMessages || isLoadingMoreRef.current) return;

    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    try {
      const result = await fetchHistory({ limit: initialMessageLimit });
      setHasMoreMessages(result.hasMore);
    } catch (err) {
      console.error('Failed to load more messages:', err);
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    } finally {
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [conversationId, hasMoreMessages, fetchHistory, initialMessageLimit]);

  const handleJumpToTurn = useCallback(async (_turn: Turn): Promise<void> => {
    // TODO: Jump-to-turn needs a server-side turn lookup in the harness.
    // For now, just load more history pages until we have enough.
    if (!conversationId) return;

    setIsLoadingMore(true);
    try {
      let hasMore = true;
      let pagesLoaded = 0;
      const MAX_PAGES = 40;
      while (hasMore && pagesLoaded < MAX_PAGES) {
        const result = await fetchHistory({ limit: initialMessageLimit });
        hasMore = result.hasMore;
        pagesLoaded++;
      }
      setHasMoreMessages(hasMore);
    } catch (err) {
      console.error('Failed to load history for jump-to-turn:', err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [conversationId, fetchHistory, initialMessageLimit]);

  return {
    hasMoreMessages,
    setHasMoreMessages,
    isLoadingMore,
    jumpToMessageId,
    setJumpToMessageId,
    loadMoreMessages,
    handleJumpToTurn,
    jumpToMessage,
    onJumpHandled,
    onJumpMissing,
    onFollowLive,
  };
}
