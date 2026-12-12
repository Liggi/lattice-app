/**
 * Counted progress as a line of text over a thin bar, the same geometry as
 * StageBar so a counted job and a staged job read alike in one list. The bar
 * is the one mark of how far; the text says the count in words.
 */

import type { JSX, ReactNode } from 'react';

export type CountTone = 'sky' | 'emerald' | 'amber' | 'rose' | 'muted';

const FILL: Record<CountTone, string> = {
  sky: 'bg-sky-400/80',
  emerald: 'bg-emerald-400/70',
  amber: 'bg-amber-400/80',
  rose: 'bg-rose-400/80',
  muted: 'bg-fg-3/60',
};

export function CountBar({ done, of, tone, size = 'row', children, aside, barOnly = false }: {
  done: number;
  of: number;
  tone: CountTone;
  size?: 'row' | 'detail';
  /** The count in words, above the bar on the left. */
  children?: ReactNode;
  /** Quiet facts on the right of the text line (rate, skipped). */
  aside?: ReactNode;
  /** The bar alone, 3px, for a list row whose count is already written beside it. */
  barOnly?: boolean;
}): JSX.Element {
  const big = size === 'detail';
  const pct = of > 0 ? Math.min(100, Math.max(0, (done / of) * 100)) : 0;
  if (barOnly) {
    return (
      <span role="progressbar" aria-valuemin={0} aria-valuemax={of} aria-valuenow={done} className="block h-[3px] w-full overflow-hidden rounded-full bg-white/[0.09]">
        <span className={`block h-full rounded-full ${FILL[tone]}`} style={{ width: `${pct}%` }} />
      </span>
    );
  }
  return (
    <div className={`flex w-full min-w-0 flex-col ${big ? 'gap-2' : 'gap-1.5'}`}>
      <span className={`flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 ${big ? 'text-[13.5px]' : 'text-[12px]'} leading-4 tabular-nums`}>
        <span className="min-w-0 break-words text-fg-2">{children}</span>
        {aside}
      </span>
      <span
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={of}
        aria-valuenow={done}
        className={`block w-full overflow-hidden rounded-full bg-white/[0.09] ${big ? 'h-[5px]' : 'h-[4px]'}`}
      >
        <span className={`block h-full rounded-full ${FILL[tone]}`} style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}
