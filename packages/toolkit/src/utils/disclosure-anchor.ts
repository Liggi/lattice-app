/** How long `.tk-reveal` takes to open or close (styles/motion.css). */
export const REVEAL_MS = 220;

const holds = new WeakMap<HTMLElement, () => void>();

/** The nearest ancestor that scrolls bottom-up (`flex-direction: column-reverse`). */
function bottomAnchoredScroller(from: HTMLElement): HTMLElement | null {
  for (let node = from.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && style.flexDirection === 'column-reverse') return node;
  }
  return null;
}

/**
 * Keeps `head` where it is on screen while something under it opens or closes.
 * Call it in the click handler, before the state change.
 *
 * A bottom-anchored thread grows upward, so a body opening under a row pushes
 * that row away from the pointer. For as long as the body animates, each frame
 * moves the scroller by exactly as far as the row drifted. A top-anchored
 * scroller needs none of this and is left alone.
 *
 * A scroller following live output says so with `data-follows-live="<px>"`:
 * within that distance of its end it is left alone, because holding the row
 * would scroll the newest output out of view and stop the follow.
 */
export function holdDisclosureAnchor(head: HTMLElement, durationMs: number = REVEAL_MS): void {
  if (typeof window === 'undefined') return;
  const scroller = bottomAnchoredScroller(head);
  if (!scroller) return;
  holds.get(scroller)?.();

  const liveEdge = scroller.dataset.followsLive;
  if (liveEdge !== undefined && Math.abs(scroller.scrollTop) <= Number(liveEdge)) return;

  const before = head.getBoundingClientRect().top;
  const until = performance.now() + durationMs + 120;
  let frame = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    scroller.removeEventListener('wheel', stop);
    scroller.removeEventListener('touchmove', stop);
    holds.delete(scroller);
  };
  const hold = () => {
    if (stopped) return;
    if (!head.isConnected) { stop(); return; }
    const drift = head.getBoundingClientRect().top - before;
    if (drift !== 0) scroller.scrollTop += drift;
    if (performance.now() < until) frame = requestAnimationFrame(hold);
    else stop();
  };
  // The reader scrolling takes over at once.
  scroller.addEventListener('wheel', stop, { passive: true });
  scroller.addEventListener('touchmove', stop, { passive: true });
  holds.set(scroller, stop);
  frame = requestAnimationFrame(hold);
}
