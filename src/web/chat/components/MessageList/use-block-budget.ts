import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { sliceByBlockBudget } from './block-budget';
import { AUTO_SCROLL_THRESHOLD_PX, BLOCK_BUDGET_BASE, BLOCK_BUDGET_STEP } from './message-list-constants';
import type { ChatMessage } from '../../types';
import type { HydrationPhase } from '@liggi/agent-ui-harness/client';

/** Screens of earlier rows kept ready above the reader. */
const LOOKAHEAD_SCREENS = 2;

/** Group rows get a new message object on every render, so rows are matched by id. */
const rowKey = (message: ChatMessage | undefined) => message?.messageId || message?.id;

interface ReversedItemLike {
  message: ChatMessage;
}

export function useBlockBudget<T extends ReversedItemLike>(params: {
  listMounted: boolean;
  sessionId?: string;
  reversedItems: T[];
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore?: () => void;
  topSentinelRef: RefObject<HTMLDivElement | null>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  /** Hydration phase from the harness. The load-more sentinel is kept
   *  disarmed while the session is still hydrating so short last turns
   *  don't trigger a cascade of backfill pagination with staggered entry
   *  animations. See useMessageAnimation for the companion policy. */
  hydrationPhase: HydrationPhase;
  initialBudget?: number;
  budgetStep?: number;
  /** While the reader is away from the live end, rows already shown are not
   *  dropped from the top as the live reply adds blocks. Dropping them shrank
   *  the list under the reader with every block, and once they were near the
   *  top the load-more sentinel put them all back: the scrollbar crept and
   *  jumped for as long as the reply streamed. */
  keepShownRows?: boolean;
}): {
  blockBudget: number;
  setBlockBudget: Dispatch<SetStateAction<number>>;
  visibleCount: number;
  visibleReversedItems: T[];
  truncatedOlderCount: number;
  hasInternalMore: boolean;
} {
  const {
    listMounted,
    sessionId,
    reversedItems,
    hasMore,
    isLoadingMore,
    onLoadMore,
    topSentinelRef,
    scrollContainerRef,
    hydrationPhase,
    initialBudget = BLOCK_BUDGET_BASE,
    budgetStep = BLOCK_BUDGET_STEP,
    keepShownRows = false,
  } = params;

  const [blockBudget, setBlockBudget] = useState(initialBudget);

  useEffect(() => {
    setBlockBudget(initialBudget);
  }, [sessionId, initialBudget]);

  // Track whether the user has genuinely scrolled since this session loaded.
  // Without this gate, short last turns leave the top sentinel naturally
  // within the IntersectionObserver's root margin, triggering immediate
  // backward pagination — the "pop-in" bug. We only want the observer to
  // fire in response to user intent, not accidents of viewport geometry.
  const [hasUserScrolled, setHasUserScrolled] = useState(false);
  useEffect(() => {
    setHasUserScrolled(false);
  }, [sessionId]);

  // The empty state replaces the scroller. Its ref object survives, but
  // listeners on the previous element do not follow it to the new one.
  useEffect(() => {
    if (!listMounted) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    if (hasUserScrolled) return;

    const onScroll = () => {
      // The first user scroll can be coalesced with the initial jump to
      // the end. Only the resulting distance from the end is reliable.
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - AUTO_SCROLL_THRESHOLD_PX) return;
      setHasUserScrolled(true);
    };

    // A container that does not overflow never fires `scroll`, so a short
    // last turn would leave older history unreachable. Wheeling up, or
    // pressing a key that means "up", is the same intent expressed on a
    // view with nothing to scroll.
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) setHasUserScrolled(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'PageUp' || event.key === 'Home' || event.key === 'ArrowUp') setHasUserScrolled(true);
    };

    // Touch devices have no wheel and no keyboard, so a short last turn left
    // older history permanently unreachable on a phone. Dragging the finger
    // down is how the same intent is expressed there; the threshold keeps a
    // tap's jitter from counting as a drag.
    let touchStartY: number | null = null;
    const onTouchStart = (event: TouchEvent) => {
      touchStartY = event.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;
      if (y === undefined || touchStartY === null) return;
      if (y - touchStartY > 8) setHasUserScrolled(true);
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    container.addEventListener('wheel', onWheel, { passive: true });
    container.addEventListener('keydown', onKeyDown);
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
    };
  }, [listMounted, scrollContainerRef, hasUserScrolled]);

  // The oldest row on screen after the last render.
  const oldestShownRef = useRef<string | undefined>(undefined);
  const visibleCount = useMemo(() => {
    const count = sliceByBlockBudget(reversedItems, blockBudget);
    const oldestShown = oldestShownRef.current;
    if (!keepShownRows || !oldestShown) return count;
    const shownAt = reversedItems.findIndex((item) => rowKey(item.message) === oldestShown);
    return Math.max(count, shownAt + 1);
  }, [reversedItems, blockBudget, keepShownRows]);
  useEffect(() => {
    oldestShownRef.current = rowKey(reversedItems[visibleCount - 1]?.message);
  }, [reversedItems, visibleCount]);
  const visibleReversedItems = useMemo(
    () => reversedItems.slice(0, visibleCount),
    [reversedItems, visibleCount]
  );
  const truncatedOlderCount = useMemo(
    () => Math.max(0, reversedItems.length - visibleCount),
    [reversedItems.length, visibleCount]
  );
  const hasInternalMore = hasMore || truncatedOlderCount > 0;

  const hasLocallyTruncatedItems = visibleCount < reversedItems.length;
  const showOlder = useCallback(() => {
    if (hasLocallyTruncatedItems) setBlockBudget((prev) => prev + budgetStep);
    else onLoadMore?.();
  }, [hasLocallyTruncatedItems, budgetStep, onLoadMore]);

  // Before the first swipe, load the same two screens above the reader that
  // the lookahead below keeps there. One swipe on a phone crosses more than
  // half a screen, and stopped at the top waiting for a load.
  useEffect(() => {
    if (!listMounted || hasUserScrolled || !hasInternalMore || isLoadingMore || hydrationPhase === 'hydrating') return;
    const frame = requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      if (container && container.clientWidth > 0 && container.scrollHeight < (1 + LOOKAHEAD_SCREENS) * container.clientHeight) showOlder();
    });
    return () => cancelAnimationFrame(frame);
  }, [listMounted, hasUserScrolled, hasInternalMore, isLoadingMore, hydrationPhase, visibleCount, scrollContainerRef, showOlder, blockBudget]);

  useEffect(() => {
    if (!listMounted || !topSentinelRef.current || isLoadingMore) return;
    if (!hasInternalMore) return;
    // Don't arm the observer until the session is caught up AND the user
    // has expressed intent to see older content by actually scrolling.
    // Otherwise a short last turn would paginate backward on its own.
    if (hydrationPhase === 'hydrating') return;
    if (!hasUserScrolled) return;

    // Start the round trip while the reader still has two screens to
    // read. Filling a short view above does not opt into this lookahead.
    const root = scrollContainerRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) showOlder();
      },
      {
        root,
        rootMargin: `${LOOKAHEAD_SCREENS * (root?.clientHeight ?? 0)}px 0px 0px 0px`,
        threshold: 0,
      }
    );

    observer.observe(topSentinelRef.current);
    return () => observer.disconnect();
  }, [
    listMounted,
    showOlder,
    blockBudget,
    visibleCount,
    reversedItems.length,
    hasInternalMore,
    isLoadingMore,
    scrollContainerRef,
    topSentinelRef,
    hydrationPhase,
    hasUserScrolled,
  ]);

  return {
    blockBudget,
    setBlockBudget,
    visibleCount,
    visibleReversedItems,
    truncatedOlderCount,
    hasInternalMore,
  };
}
