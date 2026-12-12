/**
 * A state said in its colour with its icon: sky for running, amber for
 * waiting or stalled, emerald for done, rose for failed. Never a dot.
 * `head` puts the icon in a tinted disc, for the top of a card.
 */

import type { JSX, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export type StateTone = 'sky' | 'amber' | 'emerald' | 'rose' | 'muted';

export const TONE_TEXT: Record<StateTone, string> = {
  sky: 'text-sky-300',
  amber: 'text-amber-300',
  emerald: 'text-emerald-300',
  rose: 'text-rose-300',
  muted: 'text-fg-2',
};

const DISC: Record<StateTone, string> = {
  sky: 'bg-sky-400/15 text-sky-300',
  amber: 'bg-amber-400/15 text-amber-300',
  emerald: 'bg-emerald-400/15 text-emerald-300',
  rose: 'bg-rose-400/15 text-rose-300',
  muted: 'bg-fg-3/15 text-fg-2',
};

export function StateWord({ icon: Icon, tone, head = false, children, className = '' }: {
  icon: LucideIcon;
  tone: StateTone;
  head?: boolean;
  children: ReactNode;
  className?: string;
}): JSX.Element {
  if (head) {
    return (
      <span className={`inline-flex min-w-0 items-center gap-2 text-[13.5px] font-medium ${TONE_TEXT[tone]} ${className}`}>
        <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${DISC[tone]}`}>
          <Icon size={13} strokeWidth={2.1} aria-hidden="true" />
        </span>
        <span className="min-w-0 break-words">{children}</span>
      </span>
    );
  }
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 font-medium ${TONE_TEXT[tone]} ${className}`}>
      <Icon size={12} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
