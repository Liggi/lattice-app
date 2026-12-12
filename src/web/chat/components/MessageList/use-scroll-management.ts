import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { AUTO_SCROLL_THRESHOLD_PX } from './message-list-constants';

interface MessageLike {
  id?: string;
  messageId?: string;
}

/** Fraction of the viewport, from its top, where the reader is taken to be reading. */
const READING_LINE = 0.33;

/** An element between `target` and `container` that would scroll up itself instead of the list. */
function innerScrollerTakesWheelUp(target: EventTarget | null, container: HTMLElement): boolean {
  for (let node = target instanceof Element ? target : null; node && node !== container; node = node.parentElement) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.scrollHeight <= node.clientHeight || node.scrollTop <= 0) continue;
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return true;
  }
  return false;
}

/**
 * The message row on the reading line, and where its top sits on screen.
 *
 * A row, not the element under the reading line: rows are keyed by message,
 * so React never reuses one for other content, while the paragraphs, list
 * items and code tokens inside a message are reused by position. Holding an
 * inner element meant that when the start of a message loaded in above the
 * reader, the element came back holding other words and the correction
 * scrolled the list by the whole page that loaded.
 *
 * The bottom-anchored list already keeps the reader still when anything above
 * them changes; only growth below them (live output, newer rows) moves them,
 * and that moves this row's top. So the top is what is held. The one change
 * that moves the top without moving the reader is history loading into the
 * start of this same message. That is known from the data (the oldest loaded
 * event changes), not guessed from the row's text, which repeats; for that
 * layout the row's bottom is held instead, which history never moves.
 */
interface ReadingAnchor {
  el: Element;
  top: number;
  bottom: number;
  scrollTop: number;
}

function pickReadingAnchor(container: HTMLElement): ReadingAnchor | null {
  const box = container.getBoundingClientRect();
  const y = box.top + box.height * READING_LINE;
  const x = box.left + box.width / 2;
  for (const hit of document.elementsFromPoint(x, y)) {
    if (hit === container || !container.contains(hit)) continue;
    let row: Element = hit;
    while (row.parentElement && row.parentElement !== container) row = row.parentElement;
    const rect = row.getBoundingClientRect();
    return { el: row, top: rect.top, bottom: rect.bottom, scrollTop: container.scrollTop };
  }
  return null;
}

/**
 * Follows the live end of a bottom-anchored (column-reverse) message list,
 * and holds the reader's place once they scroll away from it.
 *
 * Following stops the moment the reader moves up by their own input, however
 * little, so new output never pulls them back. While they read, the passage on
 * the reading line is kept still as the list grows or shrinks around it: the
 * browser's own scroll anchoring does this only some of the time in a reversed
 * column (it can pick a live, animating row as its anchor and then drop every
 * adjustment), so the drift is measured and corrected here after each layout.
 * Following resumes when the reader returns to the live end or uses Jump to
 * latest.
 */
export function useScrollManagement(params: {
  sessionId?: string;
  messages: MessageLike[];
  isStreaming?: boolean;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  /** Called when the reader scrolls back to the live end after being away from it. */
  onFollowLive?: () => void;
  /** Seq of the oldest loaded event: a change means history was added or dropped above the reader. */
  historyStart?: number | null;
}): {
  showJumpToLatest: boolean;
  unseenCount: number;
  handleJumpToLatest: () => void;
  /** False while the reader is away from the live end. */
  following: boolean;
} {
  const { sessionId, messages, isStreaming, scrollContainerRef, onFollowLive, historyStart } = params;
  const onFollowLiveRef = useRef(onFollowLive);
  onFollowLiveRef.current = onFollowLive;
  const hasMessages = messages.length > 0;
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [unseenCount, setUnseenCount] = useState(0);
  const [following, setFollowingState] = useState(true);

  const prevSessionIdRef = useRef(sessionId);
  const prevMessageCountRef = useRef(messages.length);
  const prevFirstMessageIdRef = useRef<string | undefined>(messages[0]?.messageId);
  const followingRef = useRef(true);
  const isStreamingRef = useRef(isStreaming);
  isStreamingRef.current = isStreaming;
  const draggingScrollbarRef = useRef(false);
  const anchorRef = useRef<ReadingAnchor | null>(null);
  const holdReadingPositionRef = useRef<((edge?: 'top' | 'bottom') => void) | null>(null);

  const prevHistoryStartRef = useRef(historyStart);
  useLayoutEffect(() => {
    // History added or dropped at the start may have grown the row being read
    // at its top, so in the commit that rendered it the row's bottom is held.
    // That still undoes any other shift in the same layout: the scroll
    // position can move by the whole page that landed while the reader is
    // still wheeling or flinging at the top of what was loaded.
    const historyChanged = historyStart !== prevHistoryStartRef.current;
    prevHistoryStartRef.current = historyStart;
    holdReadingPositionRef.current?.(historyChanged ? 'bottom' : 'top');
  });

  const setFollowing = useCallback((next: boolean) => {
    if (followingRef.current === next) return;
    followingRef.current = next;
    setFollowingState(next);
    if (next) {
      anchorRef.current = null;
      onFollowLiveRef.current?.();
      setShowJumpToLatest(false);
      setUnseenCount(0);
    } else if (isStreamingRef.current) {
      setShowJumpToLatest(true);
    }
  }, []);

  useEffect(() => {
    if (sessionId === prevSessionIdRef.current) {
      return;
    }

    prevSessionIdRef.current = sessionId;
    followingRef.current = true;
    setFollowingState(true);
    anchorRef.current = null;
    setShowJumpToLatest(false);
    setUnseenCount(0);

    requestAnimationFrame(() => {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    });
  }, [sessionId, scrollContainerRef]);

  // A new turn starting with the reader at the live end follows it.
  useEffect(() => {
    if (!isStreaming) return;
    const container = scrollContainerRef.current;
    if (container && Math.abs(container.scrollTop) <= AUTO_SCROLL_THRESHOLD_PX) setFollowing(true);
    else if (!followingRef.current) setShowJumpToLatest(true);
  }, [isStreaming, scrollContainerRef, setFollowing]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    // Moving up by the reader's own input ends following at once, even inside
    // the live-end zone, so the next piece of output cannot pull them back
    // while they are still moving.
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY >= 0 || innerScrollerTakesWheelUp(event.target, container)) return;
      setFollowing(false);
    };
    let touchY: number | null = null;
    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;
      if (y === undefined || touchY === null) return;
      if (y > touchY) setFollowing(false);
      touchY = y;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'PageUp' || event.key === 'ArrowUp' || event.key === 'Home' || (event.key === ' ' && event.shiftKey)) setFollowing(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      // Only the scrollbar, which sits outside the client area.
      if (event.target !== container || event.offsetX < container.clientWidth) return;
      draggingScrollbarRef.current = true;
    };
    const onPointerUp = () => {
      draggingScrollbarRef.current = false;
    };

    // column-reverse containers give negative scrollTop when scrolled up
    let lastScrollTop = container.scrollTop;
    let lastScrollHeight = container.scrollHeight;
    let correctedScrollTop: number | null = null;
    const onScroll = () => {
      const scrollTop = container.scrollTop;
      const movedDown = scrollTop > lastScrollTop;
      const moved = scrollTop - lastScrollTop;
      const grew = container.scrollHeight - lastScrollHeight;
      lastScrollTop = scrollTop;
      lastScrollHeight = container.scrollHeight;
      if (scrollTop === correctedScrollTop) return;
      correctedScrollTop = null;
      // A touch fling (or an animated wheel scroll) that is still running when
      // rows land above the reader carries on from its old distance to the
      // top, so its next step throws the reader by the whole height that
      // landed. The list measures from the bottom, so a step that kept the
      // distance to the top instead (moved by about the growth) is put back,
      // keeping only the fling's own movement.
      if (!followingRef.current && grew !== 0 && Math.abs(moved + grew) < Math.abs(grew) / 2) {
        container.scrollTop = scrollTop + grew;
        correctedScrollTop = lastScrollTop = container.scrollTop;
        return;
      }
      const inLiveZone = Math.abs(scrollTop) <= AUTO_SCROLL_THRESHOLD_PX;
      // Back down into the live-end zone, by the reader or Jump to latest.
      if (inLiveZone && movedDown) {
        setFollowing(true);
        return;
      }
      if (!inLiveZone) setFollowing(false);
      if (!followingRef.current) anchorRef.current = pickReadingAnchor(container);
    };

    // After each layout that changes a row's size or the set of rows, put the
    // passage on the reading line back where the reader left it. This runs
    // mid-wheel too: the anchor is re-read on every scroll the reader makes,
    // so only movement the output caused is undone. A scrollbar drag is left
    // alone, since the thumb is under the pointer.
    const holdReadingPosition = (edge: 'top' | 'bottom' = 'top') => {
      if (followingRef.current || draggingScrollbarRef.current) return;
      // A jump to a message is keeping its target aligned (use-jump-to-message); it owns the position until it lets go.
      if (container.dataset.aligningJump !== undefined) return;
      let anchor = anchorRef.current;
      // A row that left (a regrouped tool run) is taken again rather than corrected for.
      if (!anchor || !anchor.el.isConnected) {
        anchorRef.current = anchor = pickReadingAnchor(container);
        return;
      }
      const scrolled = anchor.scrollTop - container.scrollTop;
      const target = { top: anchor.top + scrolled, bottom: anchor.bottom + scrolled };
      const rect = anchor.el.getBoundingClientRect();
      const drift = rect[edge] - target[edge];
      const before = container.scrollTop;
      if (Math.abs(drift) >= 1) {
        container.scrollTop += drift;
        correctedScrollTop = container.scrollTop;
      }
      // The held edge keeps its target rather than being re-measured, so
      // sub-pixel remainders add up and get corrected. The other edge is taken
      // as it now is, since the row may have grown at that end.
      const shift = container.scrollTop - before;
      anchor.top = edge === 'top' ? target.top : rect.top - shift;
      anchor.bottom = edge === 'bottom' ? target.bottom : rect.bottom - shift;
      anchor.scrollTop = container.scrollTop;
    };
    holdReadingPositionRef.current = holdReadingPosition;
    const resizeObserver = new ResizeObserver(() => holdReadingPosition());
    for (const child of container.children) resizeObserver.observe(child);
    const mutationObserver = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => { if (node instanceof Element) resizeObserver.observe(node); });
        record.removedNodes.forEach((node) => { if (node instanceof Element) resizeObserver.unobserve(node); });
      }
      // A new row's first resize notice can come a frame after it is painted; correct now instead.
      holdReadingPosition();
    });
    mutationObserver.observe(container, { childList: true });

    container.addEventListener('wheel', onWheel, { passive: true });
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: true });
    container.addEventListener('keydown', onKeyDown);
    container.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      holdReadingPositionRef.current = null;
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('scroll', onScroll);
    };
    // The list is only mounted once there are messages to show.
  }, [scrollContainerRef, setFollowing, hasMessages]);

  useEffect(() => {
    const prevCount = prevMessageCountRef.current;
    const hasNewMessages = messages.length > prevCount;
    const newMessageDelta = messages.length - prevCount;
    const firstMessageId = messages[0]?.messageId;
    const firstMessageChanged = firstMessageId !== prevFirstMessageIdRef.current;

    prevMessageCountRef.current = messages.length;
    prevFirstMessageIdRef.current = firstMessageId;

    if (!hasNewMessages || firstMessageChanged) {
      return;
    }

    if (followingRef.current) {
      // Snap rather than animate: an animated scroll would still be running
      // when the reader's next wheel tick arrives, and would win against it.
      const container = scrollContainerRef.current;
      if (container && container.scrollTop !== 0) container.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }

    setUnseenCount(prev => prev + newMessageDelta);
    setShowJumpToLatest(true);
  }, [messages, scrollContainerRef]);

  // Hide jump button when streaming ends and user is at the bottom
  useEffect(() => {
    if (!isStreaming && followingRef.current) {
      setShowJumpToLatest(false);
    }
  }, [isStreaming]);

  const handleJumpToLatest = useCallback(() => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    setFollowing(true);
  }, [scrollContainerRef, setFollowing]);

  return {
    showJumpToLatest,
    unseenCount,
    handleJumpToLatest,
    following,
  };
}
