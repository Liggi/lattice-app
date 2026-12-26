/**
 * A queued message peels into the thread. The queue and the thread are two
 * lists: when the session takes a message the queue drops it and the thread
 * mounts it in the same commit, and with nothing joining the two it reads as
 * one message vanishing and another popping up elsewhere. Here the queued
 * bubble is measured just before it goes, and a copy of the thread's new
 * bubble springs from that place into its own (first, last, invert, play).
 *
 * What takes part is found by attribute: a queued row is
 * `data-pending-seq="<seq>"`, the thread's row for the same input is
 * `data-message-id="h-<seq>"`, the bubble inside either is `data-peel`, and
 * the view both live in is `data-peel-root`.
 */

import React, { type ReactNode, type RefObject } from 'react';
import { prefersReducedMotion } from '../../utils/view-transition';

/**
 * The spring --motion-spring (styles/motion.css) is fitted to, as [time, travel]
 * points. It is played as keyframes because the message can cross the whole
 * view, where the fitted curve would be seen to differ.
 */
const SPRING: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0.036, 0.0712], [0.071, 0.2369], [0.107, 0.4385], [0.143, 0.6354], [0.179, 0.8037], [0.214, 0.9322],
  [0.25, 1.0196], [0.286, 1.0704], [0.321, 1.0921], [0.357, 1.0933], [0.393, 1.0817], [0.429, 1.0639],
  [0.464, 1.0446], [0.5, 1.027], [0.536, 1.0126], [0.571, 1.0022], [0.607, 0.9956], [0.643, 0.9921],
  [0.679, 0.991], [0.714, 0.9915], [0.75, 0.993], [0.786, 0.9948], [0.821, 0.9966], [0.857, 0.9981],
  [0.893, 0.9993], [0.929, 1.0001], [0.964, 1.0006], [1, 1],
];

/** Where each taken message waited, and the view to carry it across. */
interface Taken {
  root: HTMLElement;
  places: Map<number, DOMRect>;
}

/** Whether any of `rect` shows inside `within`. */
function showsWithin(rect: DOMRect, within: DOMRect): boolean {
  return rect.bottom > within.top && rect.top < within.bottom && rect.height > 0;
}

function carry(root: HTMLElement, seq: number, first: DOMRect): boolean {
  const row = root.querySelector<HTMLElement>(`[data-message-id="h-${seq}"]`);
  const to = row?.querySelector<HTMLElement>('[data-peel]');
  if (!row || !to) return false;
  const last = to.getBoundingClientRect();
  // Scrolled up in the thread, the message lands out of sight: nothing to carry it to.
  const list = row.closest('[data-testid="message-list"]');
  if (list && !showsWithin(last, list.getBoundingClientRect())) return true;

  // A copy travels above the view, because the real bubble starts outside the
  // thread's scroll box and would be clipped by it on the way in.
  const frame = root.getBoundingClientRect();
  const ghost = to.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('data-peel');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    position: 'absolute',
    left: `${last.left - frame.left - root.clientLeft}px`,
    top: `${last.top - frame.top - root.clientTop}px`,
    width: `${last.width}px`,
    height: `${last.height}px`,
    maxWidth: 'none',
    margin: '0',
    zIndex: '30',
    pointerEvents: 'none',
    willChange: 'transform, opacity',
  });
  // The row was carried in, so it does not also slide in (styles/motion.css).
  row.setAttribute('data-peeled', '');
  to.style.visibility = 'hidden';
  root.appendChild(ghost);

  const travel = ghost.animate(
    SPRING.map(([offset, done]) => ({
      offset,
      transform: `translate(${(first.left - last.left) * (1 - done)}px, ${(first.top - last.top) * (1 - done)}px)`,
    })),
    { duration: 560 },
  );
  // Queued messages wait at 60%.
  ghost.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
  const land = () => {
    ghost.remove();
    to.style.visibility = '';
  };
  travel.finished.then(land, land);
  return true;
}

interface QueuePeelProps {
  /** The queued inputs' sequence numbers, in order. */
  seqs: readonly number[];
  /** Off while the session is still loading its history: messages placed then were not just taken. */
  active: boolean;
  /** The queue's own scroller; null while nothing is queued. */
  queue: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * Wraps the queue and draws nothing of its own. A class, because the queued
 * bubble has to be measured before the commit that removes it (which may
 * remove the whole queue), and `getSnapshotBeforeUpdate` is the one place
 * React offers for that.
 */
export class QueuePeel extends React.Component<QueuePeelProps> {
  getSnapshotBeforeUpdate(previous: QueuePeelProps): Taken | null {
    const queue = this.props.queue.current;
    const root = queue?.closest<HTMLElement>('[data-peel-root]');
    if (!queue || !root || !this.props.active || !previous.active) return null;
    if (prefersReducedMotion() || document.visibilityState !== 'visible') return null;
    const still = new Set(this.props.seqs);
    const within = queue.getBoundingClientRect();
    const places = new Map<number, DOMRect>();
    for (const seq of previous.seqs) {
      if (still.has(seq)) continue;
      const rect = queue.querySelector<HTMLElement>(`[data-pending-seq="${seq}"] [data-peel]`)?.getBoundingClientRect();
      // Scrolled out of the queue's own view, it has no visible place to leave from.
      if (rect && showsWithin(rect, within)) places.set(seq, rect);
    }
    return places.size > 0 ? { root, places } : null;
  }

  componentDidUpdate(_previous: QueuePeelProps, _state: unknown, taken: Taken | null): void {
    if (!taken) return;
    const { root, places } = taken;
    // The thread's row is in the same commit as the queue's removal; one more
    // frame covers a message list that is a render behind.
    const missed = [...places].filter(([seq, first]) => !carry(root, seq, first));
    if (missed.length > 0) requestAnimationFrame(() => missed.forEach(([seq, first]) => carry(root, seq, first)));
  }

  render(): ReactNode {
    return this.props.children;
  }
}
