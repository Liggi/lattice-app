import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { watchScroll } from './scroll-trace';
import { anchorTo, anchorTop, pickReadingAnchor, wordsToKeep, type ReadingAnchor } from './reading-anchor';
import { leaveReading, sentenceAt } from '../../navigation/visits';
import { AUTO_SCROLL_THRESHOLD_PX } from './message-list-constants';

interface MessageLike {
  id?: string;
  messageId?: string;
}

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

function atEnd(container: HTMLElement) {
  return container.scrollHeight - container.clientHeight - container.scrollTop <= AUTO_SCROLL_THRESHOLD_PX;
}

/** How long a touched list must be still before its parked height is folded in. Momentum reports a position every frame, so this is about ten missed ones. */
const TOUCH_QUIET_MS = 180;

// While reading, appending output below the viewport requires no scroll
// writes. Only follow the end or compensate for changes above.
//
// A phone's scroller owns the position while a finger is down or a fling is
// running: it carries on from its own number and undoes any the page writes.
// So a list being scrolled by touch is corrected in layout instead. The height
// that arrived above is parked above the list's origin with a negative margin,
// which leaves the scroll position and the scrollable height as the phone knows
// them, and is folded into the scroll position once the list is still, or as
// soon as the finger lifts with the reader stopped at the top: there is no
// movement left to disturb, and waiting would keep them from what has loaded.
export function useScrollManagement(params: {
  sessionId?: string;
  messages: MessageLike[];
  listMounted: boolean;
  isStreaming?: boolean;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  /** Called when the reader scrolls back to the live end after being away from it. */
  onFollowLive?: () => void;
  /** Seq of the oldest loaded event: a change means history was added or dropped above the reader. */
  historyStart?: number | null;
  /** The time of the newest thing in a conversation whose place is only kept while nothing newer comes; undefined for one that always keeps it. */
  newest?: number;
  /** Something else is drawn over the list, so nobody is reading it. */
  covered?: boolean;
  /** Everything there was on opening is loaded. */
  settled?: boolean;
  /** Changes when the reader sends something, which goes to the latest from wherever they were. */
  sends?: number;
  /** A message is being gone to, which comes before the latest. */
  jumping?: boolean;
}): {
  showJumpToLatest: boolean;
  unseenCount: number;
  handleJumpToLatest: () => void;
  /** False while the reader is away from the live end. */
  following: boolean;
  /** Makes everything loaded reachable now, for a caller about to scroll to it. */
  unpark: () => void;
  /** Offers the way to the latest message to a reader brought back to an earlier one. */
  offerLatest: () => void;
} {
  const { sessionId, messages, isStreaming, scrollContainerRef, onFollowLive, historyStart, newest, covered = false, settled = true, sends = 0, jumping = false } = params;
  const onFollowLiveRef = useRef(onFollowLive);
  onFollowLiveRef.current = onFollowLive;
  const { listMounted } = params;
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [unseenCount, setUnseenCount] = useState(0);
  const [following, setFollowingState] = useState(true);

  const prevSessionIdRef = useRef(sessionId);
  const prevMessageCountRef = useRef(messages.length);
  const prevFirstMessageIdRef = useRef<string | undefined>(messages[0]?.messageId);
  const followingRef = useRef(true);
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const isStreamingRef = useRef(isStreaming);
  isStreamingRef.current = isStreaming;
  const draggingScrollbarRef = useRef(false);
  const traceRef = useRef<ReturnType<typeof watchScroll>>(undefined);
  const anchorRef = useRef<ReadingAnchor | null>(null);
  const holdReadingPositionRef = useRef<((edge?: 'top' | 'bottom') => void) | null>(null);

  const unparkRef = useRef<(() => void) | null>(null);

  /** The newest thing there when the list was last in sight, which is what its place is kept for. */
  const newestReadRef = useRef<number | undefined>(undefined);
  const wasSettledRef = useRef(false);

  const prevHistoryStartRef = useRef(historyStart);
  const loadedFromRef = useRef(historyStart);
  loadedFromRef.current = historyStart;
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

  useLayoutEffect(() => {
    if (sessionId === prevSessionIdRef.current) {
      return;
    }

    prevSessionIdRef.current = sessionId;
    followingRef.current = true;
    setFollowingState(true);
    anchorRef.current = null;
    setShowJumpToLatest(false);
    setUnseenCount(0);

    const list = scrollContainerRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [sessionId, scrollContainerRef]);

  // A new turn starting with the reader at the live end follows it.
  useEffect(() => {
    if (!isStreaming) return;
    const container = scrollContainerRef.current;
    if (container && atEnd(container)) setFollowing(true);
    else if (!followingRef.current) setShowJumpToLatest(true);
  }, [isStreaming, scrollContainerRef, setFollowing]);

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    const rows = container?.firstElementChild;
    if (!listMounted || !container || !(rows instanceof HTMLElement)) return;

    const trace = watchScroll(container, () => followingRef.current, () => !!isStreamingRef.current);
    traceRef.current = trace;

    // On open, only the tail of a reply may be loaded. Until it fills the
    // viewport, an upward gesture can request history but cannot scroll.
    // Keep the tail in place when that history arrives.
    const startReading = () => {
      if (!followingRef.current || container.scrollHeight <= container.clientHeight) return;
      // History can arrive between the input and the first scroll event.
      anchorRef.current = pickReadingAnchor(container);
      setFollowing(false);
    };
    const onWheel = (event: WheelEvent) => {
      byTouch = false;
      folded = undefined;
      if (event.deltaY >= 0 || innerScrollerTakesWheelUp(event.target, container)) return;
      trace?.record('wheel');
      startReading();
    };
    // Until a wheel says otherwise: a fling can be under way before this list hears of a finger.
    let byTouch = navigator.maxTouchPoints > 0;
    let touching = false;
    let parked = 0;
    let quiet: number | undefined;
    /** The last fold, until the phone's next report shows whether it was kept. */
    let folded: { from: number; to: number } | undefined;
    const park = (height: number) => {
      parked = height;
      rows.style.marginTop = height ? `${-height}px` : '';
    };
    const unpark = () => {
      window.clearTimeout(quiet);
      const height = Math.trunc(parked);
      if (!height) return;
      const from = container.scrollTop;
      park(parked - height);
      if (followingRef.current) {
        holdReadingPosition();
        return;
      }
      container.scrollTop = from + height;
      const to = container.scrollTop;
      folded = { from, to };
      correction = lastScrollTop = to;
      if (anchorRef.current) anchorRef.current.scrollTop += to - from;
      trace?.record('unpark', height);
    };
    // The caller scrolls next. That move is its own, not the phone's answer to the fold.
    unparkRef.current = () => {
      unpark();
      folded = undefined;
    };
    const unparkWhenQuiet = () => {
      window.clearTimeout(quiet);
      if (touching || !Math.trunc(parked)) return;
      if (parked > 0 && container.scrollTop <= 0) unpark();
      else quiet = window.setTimeout(unpark, TOUCH_QUIET_MS);
    };
    let touchY: number | null = null;
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length > 0) return;
      touching = false;
      unparkWhenQuiet();
    };
    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY ?? null;
      byTouch = touching = true;
      window.clearTimeout(quiet);
      // On the target itself: a row replaced under the finger no longer bubbles to the list.
      event.target?.addEventListener('touchend', onTouchEnd as EventListener, { once: true });
      event.target?.addEventListener('touchcancel', onTouchEnd as EventListener, { once: true });
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;
      if (y === undefined || touchY === null) return;
      if (y > touchY) {
        trace?.record('touch');
        startReading();
      }
      touchY = y;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      folded = undefined;
      if (event.key === 'PageUp' || event.key === 'ArrowUp' || event.key === 'Home' || (event.key === ' ' && event.shiftKey)) {
        trace?.record('key');
        startReading();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      // Only the scrollbar, which sits outside the client area.
      if (event.target !== container || event.offsetX < container.clientWidth) return;
      trace?.record('scrollbar');
      draggingScrollbarRef.current = true;
    };
    // Opening a row above the words being read must push those words down,
    // not the row the reader just pressed up.
    const onClick = (event: MouseEvent) => {
      if (followingRef.current || !(event.target instanceof Element)) return;
      const control = event.target.closest('button, summary, [role="button"], [aria-expanded]');
      const row = control?.closest('[data-message-id]');
      if (control && row && container.contains(row)) anchorRef.current = anchorTo(container, row, control);
    };
    const onPointerUp = () => {
      draggingScrollbarRef.current = false;
    };

    let lastScrollTop = container.scrollTop;
    /** The list's height when it was last at the live end. */
    let lastHeight = container.scrollHeight;
    /** How much of it showed then. */
    let lastRoom = container.clientHeight;
    /**
     * The list went up by `rise` out of sight, or with a change in the room it has, and not by the reader.
     * Growing takes it up by as much as it grows, which is at most what the window has besides.
     */
    const movedByLayout = (rise: number): boolean => container.dataset.aligningJump === undefined
      && (coveredRef.current || (container.clientHeight !== lastRoom && rise <= window.innerHeight - lastRoom));
    let correction: number | undefined;
    const onScroll = () => {
      trace?.record('scroll');
      if (folded && container.scrollTop !== folded.to) {
        // A finger that landed as the list was folded carries on from the old
        // position. Take that as the reader's, so the height is parked again.
        const { from, to } = folded;
        folded = undefined;
        if (Math.abs(container.scrollTop - from) < Math.abs(container.scrollTop - to)) {
          lastScrollTop = from;
          if (anchorRef.current) anchorRef.current.scrollTop -= to - from;
          trace?.record('undone', to - from);
        }
      }
      const moved = container.scrollTop - lastScrollTop;
      lastScrollTop = container.scrollTop;
      // A history adjustment can also land at the end. Only the reader's
      // own downward movement should turn following back on.
      const adjusted = correction === lastScrollTop;
      correction = undefined;
      if (adjusted) return;
      // Not being at the end is no sign of the reader leaving it: the list can
      // have grown since Lattice scrolled there. Only moving up is.
      if (atEnd(container) && moved > 0) setFollowing(true);
      else if (!atEnd(container) && moved < 0 && !(followingRef.current && movedByLayout(-moved))) setFollowing(false);
      // The page can have grown since the last frame without the resize
      // observer having run yet. Settle that against the old anchor first:
      // taking a new one now would accept the shifted page as the reader's place.
      holdReadingPosition();
      if (!followingRef.current) anchorRef.current = pickReadingAnchor(container);
      unparkWhenQuiet();
    };

    /** Moves the words back by `drift`, in whichever way the reader's input leaves standing. */
    const correct = (drift: number) => {
      trace?.record('adjust', drift);
      if (byTouch) {
        park(parked + drift);
        unparkWhenQuiet();
      } else {
        container.scrollTop += drift;
        correction = container.scrollTop;
      }
      trace?.record('adjusted');
    };

    const holdReadingPosition = (edge: 'top' | 'bottom' = 'top') => {
      if (edge === 'bottom') trace?.record('history');
      if (draggingScrollbarRef.current) return;
      // A jump to a message is keeping its target aligned (use-jump-to-message); it owns the position until it lets go.
      if (container.dataset.aligningJump !== undefined) return;
      if (followingRef.current) {
        if (!atEnd(container)) {
          // Layout can run after the browser moved the viewport but before
          // it dispatches scroll. Never overwrite that first upward move.
          if (container.scrollTop < lastScrollTop && !movedByLayout(lastScrollTop - container.scrollTop)) {
            trace?.record('reading');
            startReading();
            // Earlier messages came in the same layout, so the place just taken
            // is already shifted by them. Nothing below the reader changed.
            const grew = container.scrollHeight - lastHeight;
            if (edge === 'bottom' && grew > 0 && !followingRef.current) {
              correct(grew);
              anchorRef.current = pickReadingAnchor(container);
            }
            return;
          }
          container.scrollTop = container.scrollHeight;
          trace?.record('follow');
        }
        // Also when a shorter list pulled the position up with it.
        lastScrollTop = container.scrollTop;
        lastHeight = container.scrollHeight;
        lastRoom = container.clientHeight;
        return;
      }
      const anchor = anchorRef.current;
      // History can grow the row being read at its start, where repeated
      // paragraphs make its words ambiguous. Its bottom is certain.
      const now = !anchor?.row.isConnected ? null
        : edge === 'bottom' ? anchor.row.getBoundingClientRect().bottom : anchorTop(anchor);
      if (!anchor || now === null) {
        // Gone (a regrouped tool run, a finished block): taken again rather than corrected for.
        trace?.record('lost-row');
        anchorRef.current = pickReadingAnchor(container);
        return;
      }
      const scrolled = anchor.scrollTop - container.scrollTop;
      const viewport = container.getBoundingClientRect().top;
      const drift = now - viewport - (edge === 'bottom' ? anchor.rowBottom : anchor.top) - scrolled;
      if (Math.abs(drift) >= 1) correct(drift);
      if (edge === 'bottom') {
        anchorRef.current = pickReadingAnchor(container);
        return;
      }
      // Keep the target, not the rounded result, so corrections do not add up to a creep.
      anchor.top += scrolled;
      anchor.rowBottom = anchor.row.getBoundingClientRect().bottom - viewport;
      anchor.scrollTop = container.scrollTop;
    };
    holdReadingPositionRef.current = holdReadingPosition;
    const resizeObserver = new ResizeObserver(() => {
      trace?.record('resize');
      holdReadingPosition();
    });
    resizeObserver.observe(rows);
    resizeObserver.observe(container);
    holdReadingPosition();

    container.addEventListener('wheel', onWheel, { passive: true });
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: true });
    container.addEventListener('keydown', onKeyDown);
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('click', onClick, { capture: true });
    window.addEventListener('pointerup', onPointerUp);
    container.addEventListener('scroll', onScroll, { passive: true });
    // Leaving the conversation, or the page: kept for coming back, or forgotten at the live end, where it opens anyway.
    const savePlace = (): void => {
      if (sessionId) {
        const anchor = followingRef.current ? null : pickReadingAnchor(container);
        const message = anchor?.row.closest('[data-message-id]') ?? anchor?.row.querySelector('[data-message-id]');
        const messageId = message?.getAttribute('data-message-id');
        const kept = anchor && message ? wordsToKeep(container, anchor, message) : null;
        leaveReading(sessionId, message && messageId ? {
          messageId, loadedFrom: loadedFromRef.current ?? null, words: kept?.words ?? null,
          passage: kept ? sentenceAt(kept.node.data, kept.offset) : undefined,
          top: kept?.top ?? message.getBoundingClientRect().top - container.getBoundingClientRect().top,
          newest: newestReadRef.current,
        } : undefined);
      }
    };
    window.addEventListener('pagehide', savePlace);
    return () => {
      savePlace();
      window.removeEventListener('pagehide', savePlace);
      trace?.stop();
      traceRef.current = undefined;
      holdReadingPositionRef.current = null;
      unparkRef.current = null;
      window.clearTimeout(quiet);
      park(0);
      resizeObserver.disconnect();
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('click', onClick, { capture: true });
      window.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('scroll', onScroll);
    };
  }, [scrollContainerRef, setFollowing, listMounted, sessionId]);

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

    if (followingRef.current) return;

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
    const container = scrollContainerRef.current;
    traceRef.current?.record('jump');
    // A jump still holding its message in place lets go of it.
    if (container) delete container.dataset.aligningJump;
    if (container) container.scrollTop = container.scrollHeight;
    setFollowing(true);
    unparkRef.current?.();
  }, [scrollContainerRef, setFollowing]);

  // Uncovered again, it opens at the latest if there is anything new.
  const wasCoveredRef = useRef(covered);
  useLayoutEffect(() => {
    const opened = wasCoveredRef.current && !covered;
    wasCoveredRef.current = covered;
    const jumped = jumping || scrollContainerRef.current?.dataset.aligningJump === '';
    if (opened && !jumped && newest !== undefined && newest > (newestReadRef.current ?? 0)) handleJumpToLatest();
    if (!covered || !wasSettledRef.current) newestReadRef.current = newest;
    wasSettledRef.current ||= settled;
  }, [covered, newest, settled, jumping, scrollContainerRef, handleJumpToLatest]);

  const sentRef = useRef(sends);
  useLayoutEffect(() => {
    if (sentRef.current === sends) return;
    sentRef.current = sends;
    handleJumpToLatest();
  }, [sends, handleJumpToLatest]);
  const unpark = useCallback(() => unparkRef.current?.(), []);
  const offerLatest = useCallback(() => setShowJumpToLatest(true), []);

  return {
    showJumpToLatest,
    unseenCount,
    handleJumpToLatest,
    following,
    unpark,
    offerLatest,
  };
}
