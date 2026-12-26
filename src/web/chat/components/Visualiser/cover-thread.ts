import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Lays a picture of the conversation over its message list. The list stays
 * where it is underneath, out of reach, so going back to it is instant. The
 * usable area ends where the composer's dock, its next sibling, begins. A
 * scene can keep painting under that dock without putting a card there.
 * `onRoom` hears of every change to the room it has: watching
 * the picture itself instead would report the dock's change a frame late.
 */
export function useCoverThread(frame: RefObject<HTMLDivElement | null>, onRoom?: () => void): void {
  useLayoutEffect(() => {
    const root = frame.current;
    const dock = root?.nextElementSibling as HTMLElement | null | undefined;
    const column = root?.parentElement;
    if (!root || !dock || !column) return;
    const fit = (): void => {
      root.style.setProperty('--dock-height', `${dock.offsetHeight}px`);
      root.style.bottom = 'var(--dock-height)';
      onRoom?.();
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(dock);
    if (onRoom) observer.observe(column);
    return () => observer.disconnect();
  }, [frame, onRoom]);
  // An empty conversation has no list until its first message, so this looks again whenever it draws.
  const covered = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const list = frame.current?.parentElement?.querySelector<HTMLElement>('[data-testid="message-list"]') ?? null;
    if (list) list.inert = true;
    covered.current = list;
  });
  useLayoutEffect(() => () => { if (covered.current) covered.current.inert = false; }, []);
}
