/**
 * The fixed stages a job moves through, each a named segment: finished ones
 * emerald with a tick, the current one sky, later ones a quiet track. It says
 * which stage, never how far through it, because staged jobs report no count.
 */

import type { JSX } from 'react';
import { Check } from 'lucide-react';
import type { JobStageStep } from '@/types/jobs';

export function StageBar({ stages, failed = false, size = 'row', barOnly = false }: {
  stages: JobStageStep[];
  /** The job failed at its current stage: that segment turns rose. */
  failed?: boolean;
  size?: 'row' | 'detail';
  /** Segments only, 3px, for a list row: the named stages stay in the detail. */
  barOnly?: boolean;
}): JSX.Element {
  const big = size === 'detail';
  if (barOnly) {
    return (
      <ol
        className="grid w-full gap-1"
        style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}
        aria-label={`Stages: ${stages.map((s) => `${s.name} ${s.status}`).join(', ')}`}
      >
        {stages.map((step) => (
          <li
            key={step.name}
            aria-current={step.status === 'active' ? 'step' : undefined}
            className={`block h-[3px] rounded-full ${
              step.status === 'done' ? 'bg-emerald-400/70' : step.status === 'active' ? (failed ? 'bg-rose-400/80' : 'bg-sky-400/80') : 'bg-white/[0.09]'
            }`}
          />
        ))}
      </ol>
    );
  }
  return (
    <ol
      className={`grid w-full ${big ? 'gap-2' : 'gap-1.5'}`}
      style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}
      aria-label="Stages"
    >
      {stages.map((step) => {
        const current = step.status === 'active';
        const done = step.status === 'done';
        const bar = done ? 'bg-emerald-400/70' : current ? (failed ? 'bg-rose-400/80' : 'bg-sky-400/80') : 'bg-white/[0.09]';
        const text = done ? 'text-emerald-200/80' : current ? (failed ? 'text-rose-200' : 'text-sky-100') : 'text-fg-3';
        return (
          <li key={step.name} className="flex min-w-0 flex-col gap-1.5" aria-current={current ? 'step' : undefined}>
            <span className={`flex min-w-0 items-center gap-1 ${big ? 'text-[13px]' : 'text-[12px]'} leading-4 ${text} ${current ? 'font-medium' : ''}`}>
              {done && <Check size={big ? 13 : 11} strokeWidth={2.4} className="shrink-0 text-emerald-300" aria-hidden="true" />}
              <span className="min-w-0 break-words">{step.name}</span>
            </span>
            <span className={`block w-full rounded-full ${big ? 'h-[5px]' : 'h-[4px]'} ${bar}`} />
          </li>
        );
      })}
    </ol>
  );
}
