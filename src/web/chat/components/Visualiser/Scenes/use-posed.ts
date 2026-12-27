import { useEffect, useState } from 'react';
import type { Handwork } from '../Together/company';
import { LASTS } from '../Together/lasts';

/**
 * What people did that shows in their hands, for the painter. It plays each out
 * and moves on by itself. A picture that stays still can't, so there each one is
 * taken away again after as long as it would have taken.
 */
export function usePosed(done: Handwork[], still: boolean): Handwork[] {
  const [over, setOver] = useState(0);
  const last = done.reduce<Handwork | undefined>((a, b) => (a && a.at >= b.at ? a : b), undefined), at = last?.at ?? 0, lasts = last ? LASTS[last.kind] : 0;
  useEffect(() => {
    if (!still || at <= over) return undefined;
    const timer = window.setTimeout(() => setOver(at), lasts * 1000);
    return () => window.clearTimeout(timer);
  }, [still, at, over, lasts]);
  return still ? done.filter((each) => each.at > over) : done;
}
