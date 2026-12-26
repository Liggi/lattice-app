import { type RefObject, useEffect, useRef } from 'react';

/** Closes a popover on an outside press or Escape, without letting Escape reach whatever is behind it. */
export function useDismiss(open: boolean, close: () => void): RefObject<HTMLDivElement | null> {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent): void => { if (!root.current?.contains(event.target as Node)) close(); };
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open, close]);
  return root;
}
