import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { countContentBlocks } from './block-budget';
import { BLOCK_BUDGET_STEP } from './message-list-constants';
import type { ChatMessage } from '../../types';
import type { LeftAt } from '../../navigation/visits';

/** Space above a target too tall to centre, so its first line is not under the view's top edge. */
const TALL_TARGET_MARGIN_PX = 24;

/** How long the target stays highlighted, and held in place while its images load. */
const JUMP_SETTLE_MS = 2000;

/** How long a jump waits for its target to render before calling it missing. */
const MISSING_GRACE_MS = 1500;

interface ReversedMessageItemLike {
  message: ChatMessage;
}

/** Where the words the reader left at are now, or the top of their message when they are gone. */
function wordsTop(target: Element, words: string | null): number {
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  for (let node = words && walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const at = node.data.indexOf(words!);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    return range.getBoundingClientRect().top;
  }
  return target.getBoundingClientRect().top;
}

export function useJumpToMessage<T extends ReversedMessageItemLike>(params: {
  jumpToMessageId: string | null;
  reversedItems: T[];
  visibleCount: number;
  setBlockBudget: Dispatch<SetStateAction<number>>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  onJumpHandled?: () => void;
  /** Called when the target never appears among the rendered messages. */
  onJumpMissing?: () => void;
  blockBudgetStep?: number;
  /** Makes rows still held above the list's origin scrollable before the target is placed. */
  unpark: () => void;
  /** The place the reader left, when the jump is bringing them back to it: put exactly there, with no highlight. */
  returnTo?: LeftAt | null;
  onReturned?: () => void;
}): void {
  const {
    jumpToMessageId,
    reversedItems,
    visibleCount,
    setBlockBudget,
    scrollContainerRef,
    onJumpHandled,
    onJumpMissing,
    blockBudgetStep = BLOCK_BUDGET_STEP,
    unpark,
    returnTo,
    onReturned,
  } = params;
  // When the target was first looked for and not found: the messages built from
  // freshly loaded history can land a render or two after the jump is asked for.
  const missingSince = useRef<{ id: string; at: number } | null>(null);
  // Stops holding the last jump's target in place: called when the reader
  // takes the scroll, a newer jump lands, or the list goes away.
  const releaseSettle = useRef<(() => void) | null>(null);
  useEffect(() => () => releaseSettle.current?.(), []);

  useEffect(() => {
    if (!jumpToMessageId) return;

    const targetIndex = reversedItems.findIndex(
      (item) => (item.message.messageId || item.message.id) === jumpToMessageId
    );
    if (targetIndex < 0) {
      if (missingSince.current?.id !== jumpToMessageId) missingSince.current = { id: jumpToMessageId, at: Date.now() };
      const wait = MISSING_GRACE_MS - (Date.now() - missingSince.current.at);
      if (wait <= 0) { missingSince.current = null; onJumpMissing?.(); return; }
      const timer = setTimeout(() => { missingSince.current = null; onJumpMissing?.(); }, wait);
      return () => clearTimeout(timer);
    }
    missingSince.current = null;

    if (targetIndex >= visibleCount) {
      let blocks = 0;
      for (let i = 0; i <= targetIndex; i += 1) {
        blocks += countContentBlocks(reversedItems[i].message);
      }
      setBlockBudget(blocks + blockBudgetStep);
      return;
    }

    const raf = requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      const escapedId = jumpToMessageId
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
      const target = container.querySelector(`[data-message-id="${escapedId}"]`) as HTMLElement | null;
      if (!target) return;

      // Centred, unless it is taller than the view: then its top sits just
      // below the top edge, so the reader starts it at its beginning.
      const back = returnTo?.messageId === jumpToMessageId ? returnTo : null;
      const align = (behavior: ScrollBehavior) => {
        const containerRect = container.getBoundingClientRect();
        if (back) {
          container.scrollTop += wordsTop(target, back.words) - containerRect.top - back.top;
          return;
        }
        const targetRect = target.getBoundingClientRect();
        const scrollOffset = targetRect.height > containerRect.height - 2 * TALL_TARGET_MARGIN_PX
          ? targetRect.top - containerRect.top - TALL_TARGET_MARGIN_PX
          : targetRect.top + targetRect.height / 2 - (containerRect.top + containerRect.height / 2);
        // A far target lands at once: smooth-scrolling 80,000px of history took
        // about two seconds to arrive. A near one still glides, so the reader sees where it is.
        container.scrollTo({
          top: container.scrollTop + scrollOffset,
          behavior: behavior === 'smooth' && Math.abs(scrollOffset) > container.clientHeight * 2 ? 'auto' : behavior,
        });
      };
      releaseSettle.current?.();
      unpark();
      align('smooth');
      // Images in the target load after it is placed and grow it, and what is
      // running can come in below the list and shorten it; keep the target in
      // place while they settle, for as long as the highlight shows, unless
      // the reader scrolls or a newer jump takes over.
      if (typeof ResizeObserver !== 'undefined') {
        let first = true; // The observer reports the sizes as they are at once; only a change after that moves it.
        const settle = new ResizeObserver(() => { if (first) first = false; else if (container.dataset.aligningJump !== undefined) align('auto'); });
        settle.observe(target);
        settle.observe(container);
        const intents = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
        // Marks the list while the jump holds its target, so the reading-line
        // anchor in use-scroll-management stands aside instead of correcting it.
        container.dataset.aligningJump = back ? 'back' : '';
        const release = () => {
          delete container.dataset.aligningJump;
          settle.disconnect();
          clearTimeout(timer);
          for (const type of intents) container.removeEventListener(type, release);
          if (releaseSettle.current === release) releaseSettle.current = null;
        };
        // Rows that are still sliding in are measured a few pixels off, so the place is set again once they are still.
        const moving = back ? container.getAnimations({ subtree: true }).filter((each) => each.effect?.getComputedTiming().iterations !== Infinity) : [];
        if (moving.length) void Promise.allSettled(moving.map((each) => each.finished)).then(() => { if (releaseSettle.current === release && container.dataset.aligningJump !== undefined) align('auto'); });
        const timer = setTimeout(release, JUMP_SETTLE_MS);
        for (const type of intents) container.addEventListener(type, release, { passive: true });
        releaseSettle.current = release;
      }

      if (back) onReturned?.();
      else {
        target.classList.add('jump-highlight');
        setTimeout(() => target.classList.remove('jump-highlight'), JUMP_SETTLE_MS);
      }

      onJumpHandled?.();
    });

    return () => cancelAnimationFrame(raf);
  }, [
    jumpToMessageId,
    reversedItems,
    visibleCount,
    setBlockBudget,
    scrollContainerRef,
    onJumpHandled,
    onJumpMissing,
    blockBudgetStep,
    unpark,
    returnTo,
    onReturned,
  ]);
}
