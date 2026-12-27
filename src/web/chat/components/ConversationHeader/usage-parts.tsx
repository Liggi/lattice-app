import type { JSX } from 'react';

export function usd(value: number): string {
  if (value === 0) return '$0';
  return value >= 10 ? `$${Math.round(value).toLocaleString('en-US')}` : `$${value.toFixed(2)}`;
}

/** A time within the next few hours, "9:40pm", for 5-hour limits. */
export function clockTime(date: Date): string {
  const hour = date.getHours();
  const minutes = date.getMinutes();
  return `${hour % 12 || 12}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}${hour < 12 ? 'am' : 'pm'}`;
}

const BAR_FILL: Record<string, string> = { 'text-amber-400': 'bg-amber-400', 'text-rose-300': 'bg-rose-400' };

/**
 * A limit's bar, with a mark at how much of its window has gone when that is
 * known: a bar past its mark is using the limit faster than the window passes.
 */
export function QuietBar({ percent, color, elapsed, windowName }: { percent: number; color?: string; elapsed?: number | null; windowName?: string }): JSX.Element {
  const title = elapsed != null && windowName ? `${Math.round(elapsed)}% of the ${windowName} gone` : undefined;
  return (
    <div className="relative h-1 w-full rounded-full bg-surface-2" title={title} data-elapsed={elapsed != null ? Math.round(elapsed) : undefined}>
      <div className={`h-full rounded-full ${(color && BAR_FILL[color]) || 'bg-fg-3'}`} style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
      {elapsed != null && <div className="absolute -top-0.5 -bottom-0.5 w-px bg-fg-2" style={{ left: `calc(${Math.min(100, Math.max(0, elapsed))}% - 0.5px)` }} data-testid="pace-mark" />}
    </div>
  );
}

export function Heading({ title, aside }: { title: string; aside?: string | null }): JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[13px] font-medium text-fg">{title}</span>
      {aside && <span className="text-[11px] text-fg-3">{aside}</span>}
    </div>
  );
}
