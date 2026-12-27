import { type RefObject, useEffect, useRef } from 'react';

/** What a press outside itself closes, or a selection that one clears. That is all such a press is for. */
const OPEN = '[aria-haspopup][aria-expanded="true"], .jobs-pill [aria-expanded="true"], [data-side-chat], [data-reply-choices], [data-testid="annotation-note-input"]';
const somethingOpen = (): boolean => {
  const words = window.getSelection();
  return document.querySelector(OPEN) !== null || (words !== null && !words.isCollapsed && words.anchorNode?.parentElement?.closest('.talk') != null);
};
/** Further than a mouse moves in a click, as in the image viewer. The browser tells a finger's tap from a swipe itself. */
const DRAGGED = 6;

export interface Press {
  /** Whoever it began on. Somebody coming in fast can be out from under it by the time it ends. */
  spot: HTMLElement | null;
  /** Something else was open for it to close. */
  spent: boolean;
  dragged: (event: { clientX: number; clientY: number }) => boolean;
}

/** The last press, when it began on `view` itself and not on anything over it: one that only ends there is not about the picture. */
export function usePress(view: RefObject<HTMLElement | null>): RefObject<Press | null> {
  const press = useRef<Press | null>(null);
  useEffect(() => {
    const down = ({ target, clientX, clientY, pointerType }: PointerEvent): void => {
      press.current = target instanceof Element && view.current?.contains(target) ? {
        spot: target.closest<HTMLElement>('.scene-spot'),
        spent: somethingOpen(),
        dragged: (end) => pointerType === 'mouse' && Math.hypot(end.clientX - clientX, end.clientY - clientY) > DRAGGED,
      } : null;
    };
    // Before anything open hears of it and is gone.
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [view]);
  return press;
}
