import type { JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, NotebookPen, Pause, PenOff } from 'lucide-react';
import type { JournalUsage } from '@/types/journal';
import { parseJson } from '../../../../utils/json.js';
import { clockTime, Heading, usd } from './usage-parts';

/** The server reads one small table for it, and spending moves every few seconds while journals are being written. */
const POLL_MS = 30_000;

/** What the last reading said, and whether reading it again is failing. */
export interface JournalReading { data?: JournalUsage; failed: boolean; shown: boolean }

export function useJournalUsage(): JournalReading {
  const { data, isError } = useQuery({
    queryKey: ['journal-usage'],
    queryFn: async () => {
      const response = await fetch('/api/journal/usage');
      if (!response.ok) throw new Error(`journal usage ${response.status}`);
      return parseJson(await response.text()) as JournalUsage;
    },
    refetchInterval: POLL_MS,
    staleTime: POLL_MS,
  });
  // Somebody who has never turned journals on has nothing to see here.
  return { data, failed: isError, shown: data ? data.enabled || data.usd > 0 : isError };
}

const cents = (value: number): string => `$${value.toFixed(2)}`;
/** Whole dollars from ten up, rounded down so that the limit never looks reached before it is. */
const short = (value: number): string => (value >= 10 ? `$${Math.floor(value)}` : cents(value));
const resetTime = (it: JournalUsage): string => {
  const at = new Date(it.resetsAt);
  return at.getHours() === 0 && at.getMinutes() === 0 ? 'midnight' : clockTime(at);
};

/** Why journals aren't being written and until when, or no text while they are. */
function standing(it: JournalUsage): { text: string | null; held: boolean; why?: string } {
  if (!it.enabled) return { text: 'Journal writing is off', held: false };
  if (it.paused?.reason === 'limit') return { text: `Paused until ${resetTime(it)} to stay under ${usd(it.limitUsd)}`, held: true };
  if (it.paused) return { text: 'Paused, trying again every 5 minutes', held: true, why: it.paused.detail };
  return { text: null, held: false };
}

export function journalLabel({ data, failed }: JournalReading): string {
  if (!data) return "Journal spending couldn't be read";
  return [
    `Journal spending today ${cents(data.usd)} of ${usd(data.limitUsd)}`,
    data.estimatedUsd > 0 ? `${cents(data.estimatedUsd)} of it reserved with the cost unknown` : null,
    standing(data).text,
    failed ? 'not up to date' : null,
  ].filter(Boolean).join(', ');
}

/** The limit itself turns the money amber; a failed call is no sign of too much spent. */
const atLimit = (it: JournalUsage): boolean => it.enabled && it.paused?.reason === 'limit';
const fillOf = (it: JournalUsage): string => (atLimit(it) ? 'bg-amber-400' : it.enabled ? 'bg-fg-2' : 'bg-fg-3');

/** The day's limit, filled by what was measured and then, fainter, by what is reserved for calls whose cost isn't known. */
function SpentBar({ data, className }: { data: JournalUsage; className: string }): JSX.Element {
  const { usd: spent, estimatedUsd, limitUsd } = data, reserved = Math.min(spent, estimatedUsd), fill = fillOf(data);
  const width = (value: number) => ({ width: `${Math.min(100, (100 * value) / limitUsd)}%` });
  return (
    <span className={`flex w-full overflow-hidden rounded-full ${className}`} data-testid="journal-meter">
      <span className={fill} style={width(spent - reserved)} />
      <span className={`${fill} opacity-35`} style={width(reserved)} />
    </span>
  );
}

function Part({ label, value, swatch }: { label: string; value: number; swatch: string }): JSX.Element {
  return (
    <p className="flex items-center gap-2 text-fg-2">
      <span className={`size-2 shrink-0 rounded-[2px] ${swatch}`} aria-hidden />
      <span className="flex-1">{label}</span>
      <span className="tabular-nums">{cents(value)}</span>
    </p>
  );
}

/** Today's journal spending in dollars over its share of the daily limit: the figure sets it apart from the plans' bars. */
export function JournalMark({ usage: { data, failed }, tight = false }: { usage: JournalReading; tight?: boolean }): JSX.Element {
  if (!data) return <span className="inline-flex items-center gap-1.5 text-fg-3"><NotebookPen size={14} aria-hidden /><AlertTriangle size={11} aria-hidden /></span>;
  const { held } = standing(data), Icon = held ? Pause : data.enabled ? NotebookPen : PenOff;
  const figure = atLimit(data) ? 'text-amber-400' : data.enabled ? 'text-fg' : 'text-fg-3', quiet = atLimit(data) ? '' : 'text-fg-3';
  return (
    <span className="inline-flex items-center gap-1.5">
      {/* Beside a long title on a phone, only a pause is worth an icon's room. */}
      <Icon className={`size-3.5 ${held ? 'text-amber-400' : data.enabled ? 'text-fg-2' : 'text-fg-3'} ${!tight ? '' : held ? 'max-[429px]:-mr-1 max-[429px]:size-2.5' : 'max-[429px]:hidden'}`} aria-hidden />
      <span className={`flex flex-col gap-[3px] ${figure}`}>
        <span className="whitespace-nowrap text-[11px] leading-[13px] tabular-nums">
          <span className="@min-[760px]/header:hidden">{short(data.usd)}</span>
          <span className="hidden @min-[760px]/header:inline">{cents(data.usd)} <span className={quiet}>of {usd(data.limitUsd)}</span></span>
        </span>
        <SpentBar data={data} className="h-[3px] min-w-6 bg-line" />
      </span>
      {failed && <AlertTriangle size={11} className="text-fg-3" aria-hidden />}
    </span>
  );
}

/** The figure in full: what was spent, what of it is an estimate or missing, and what stops it and when. */
export function JournalSection({ usage: { data, failed } }: { usage: JournalReading }): JSX.Element {
  if (!data) return <div className="space-y-3 px-3.5 py-3.5"><Heading title="Journal spending today" /><p className="text-xs text-fg-2">Couldn't read it, trying again every 30 seconds</p></div>;
  const { text, held, why } = standing(data), { usd: spent, limitUsd, estimatedUsd, uncountedCalls, waiting } = data;
  const fill = fillOf(data);
  return (
    <div className="space-y-3 px-3.5 py-3.5" data-testid="journal-usage">
      <Heading title="Journal spending today" aside={atLimit(data) ? null : `Resets ${resetTime(data)}`} />
      {text && <p className={`text-xs leading-4 font-medium ${held ? 'text-amber-400' : 'text-fg'}`}>{text}</p>}
      {why && <p className="text-xs leading-4 text-fg-2">{why}</p>}
      <div
        className="grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs tabular-nums"
        role="progressbar" aria-label="Journal spending today" aria-valuemin={0} aria-valuemax={limitUsd}
        aria-valuenow={Math.min(spent, limitUsd)} aria-valuetext={`${cents(spent)} of ${usd(limitUsd)}`}
      >
        <span className={atLimit(data) ? 'text-amber-400' : 'text-fg'}>{cents(spent)}</span>
        <SpentBar data={data} className="h-1 bg-surface-2" />
        <span className="text-fg-3">{usd(limitUsd)} limit</span>
      </div>
      {estimatedUsd > 0 && (
        <div className="space-y-1.5 text-xs">
          <Part label="Measured" value={spent - estimatedUsd} swatch={fill} />
          <Part label="Reserved, cost unknown" value={estimatedUsd} swatch={`${fill} opacity-35`} />
          {uncountedCalls > 0 && <p className="-mt-1 pl-4 text-[11px] leading-4 text-fg-3">{uncountedCalls} {uncountedCalls === 1 ? 'call' : 'calls'} never reported a cost</p>}
        </div>
      )}
      {waiting != null && waiting > 0 && <p className="text-xs text-fg-2">{waiting.toLocaleString('en-US')} finished {waiting === 1 ? 'assignment' : 'assignments'} left to write up</p>}
      {failed && <p className="text-xs text-fg-2">Couldn't refresh since {clockTime(new Date(data.checkedAt))}</p>}
      <p className="text-[11px] leading-4 text-fg-3">Charged to the API key, separate from the plans</p>
    </div>
  );
}
