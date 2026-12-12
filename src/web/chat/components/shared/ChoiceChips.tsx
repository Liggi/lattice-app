/**
 * A short set of choices drawn as chips with an 8px corner: the chosen one sits
 * on a quiet filled surface with its icon in its kind's tint; the others stay
 * plain text until hovered, so the choice reads before the options do.
 */

import type { JSX } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface ChoiceChip {
  id: string;
  label: string;
  icon?: LucideIcon;
  /** The tint the chip takes when chosen: the colour its kind has elsewhere on the page. */
  tone?: 'sky' | 'sand' | 'neutral';
}

const FILLED = 'border-transparent bg-white/[0.09] text-fg';
const CHOSEN = {
  sky: { chip: FILLED, icon: 'text-sky-300' },
  sand: { chip: FILLED, icon: 'text-amber-200/90' },
  neutral: { chip: FILLED, icon: 'text-fg-2' },
} as const;

export function ChoiceChips({ label, options, value, onChange }: {
  /** What the choice filters, for a screen reader ("Filter by source"). */
  label: string;
  options: ChoiceChip[];
  value: string;
  onChange: (id: string) => void;
}): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={label}>
      {options.map(({ id, label: text, icon: Icon, tone = 'neutral' }) => {
        const on = value === id;
        const chosen = CHOSEN[tone];
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(id)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-3 text-[13px] transition-colors cursor-pointer ${
              on
                ? chosen.chip
                : 'border-transparent text-fg-3 hover:bg-surface/60 hover:text-fg-2'
            }`}
          >
            {Icon && <Icon size={13} strokeWidth={2} className={on ? chosen.icon : 'text-fg-3'} aria-hidden="true" />}
            {text}
          </button>
        );
      })}
    </div>
  );
}
