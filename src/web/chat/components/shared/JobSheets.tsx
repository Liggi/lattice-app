/**
 * A job drawn as a short row of upright sheets seen edge-on. A job of up to
 * seven items has one sheet per item; a larger one shares seven sheets, the
 * leading one inked part way. A job with no total draws three empty outlines
 * and fills none of them, since there is no share to show. The ink is the
 * state: cyan while it moves, amber stalled, grey waiting, rose failed, green
 * done. A stalled or failed job leaves a gap after its last sheet.
 *
 * Nothing moves by itself. The leading sheet drops into place only when the
 * count goes up while the row is on screen, so opening a conversation or an
 * unchanged poll plays nothing.
 */

import { type JSX, useId, useLayoutEffect, useRef } from 'react';
import { cannotRead, hasStarted, isIndeterminateJob, isStalled, jobRate, quietSince } from '@/types/job-stall';
import { encodeLocalJobId } from '@/types/jobs';
import type { JobProgress } from '@/services/sessions/job-progress';
import { CANNOT_READ, capital, doingWords, endWords, jobName, waitWords, type JobNote } from './job-summary';
import './job-sheets.css';

export type SheetState = 'starting' | 'working' | 'waiting' | 'stalled' | 'unreadable' | 'failed' | 'completed' | 'cancelled';

const SHEET = 'M0,0 9,4.6 9,18.3 0,13.7Z';
const MAX_SHEETS = 7;
/** When a sheet last dropped in: several counts arriving in one refresh settle one row, not all at once. */
let lastArrival = -Infinity;

export function JobSheets({ done, total, state, width = 38 }: { done: number; total: number | null; state: SheetState; width?: number }): JSX.Element {
  const counted = total !== null && total > 0;
  const sheets = counted ? Math.min(MAX_SHEETS, total) : 3;
  const share = counted ? Math.min(Math.max(done / total, 0), 1) : state === 'completed' ? 1 : 0;
  const amount = share * sheets;
  const last = Math.max(0, Math.ceil(amount) - 1);
  const broken = state === 'failed' || state === 'stalled';
  const held = state === 'waiting' || state === 'unreadable' || state === 'cancelled';
  const x = (i: number) => (counted ? 0 : 7) + (sheets === 1 ? 12 : Math.min(5, 24 / (sheets - 1)) * i);
  const clip = `sheet${useId().replace(/\W/g, '')}`;

  const holder = useRef<HTMLSpanElement | null>(null);
  const before = useRef(done);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = done;
    if (done <= was || (state !== 'working' && state !== 'completed')) return;
    const node = holder.current;
    if (!node || !node.getBoundingClientRect().height) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const at = performance.now();
    if (at - lastArrival < 450) return;
    const target = node.querySelector<SVGGElement>('[data-sheet-lead]');
    if (!target || typeof target.animate !== 'function') return;
    lastArrival = at;
    target.animate(
      [{ transform: 'translateY(-9px)', opacity: 0.58 }, { transform: 'translateY(0.5px)', opacity: 1, offset: 0.72 }, { transform: 'translateY(0px)', opacity: 1 }],
      { duration: 460, easing: 'cubic-bezier(.25,.7,.36,1)' },
    );
  }, [done, state]);

  return (
    <span ref={holder} className="job-sheets" data-job-sheets={state} aria-hidden="true">
      <svg viewBox="0 0 38 33" width={width} height={Math.round((width * 33) / 38)} fill="none" strokeLinejoin="round">
        {Array.from({ length: sheets }, (_, n) => sheets - 1 - n).map((i) => {
          const filled = Math.min(1, Math.max(amount - i, 0));
          const apart = i > last ? (broken ? 3.5 : held ? 2 : 0) : 0;
          return (
            <g key={i} transform={`translate(${x(i) + 1.6 + apart},${13.3 - x(i) * 0.45})`}>
              <g data-sheet-lead={i === last && filled > 0 ? '' : undefined}>
                <path d={SHEET} fill="var(--sheet-paper)" stroke={counted ? 'var(--sheet-wire)' : 'currentColor'} strokeWidth="1" opacity={counted ? 1 : 0.5} />
                {filled > 0 && (
                  <g>
                    <clipPath id={`${clip}${i}`}><path d={SHEET} /></clipPath>
                    <g clipPath={`url(#${clip}${i})`}>
                      <path d={SHEET} fill="currentColor" opacity={i === 0 ? 0.1 : 0.18} />
                      <path d="M0 0 9 4.6 9 21 0 21Z" transform={`translate(0,${13.7 * (1 - filled)})`} fill="currentColor" opacity={i === 0 ? 0.25 : 0.65} />
                    </g>
                    <path d={SHEET} stroke="currentColor" strokeWidth="1.15" opacity={i === last ? 1 : 0.8} />
                    {i === last && <path d="M0 0 9 4.6 9 18" stroke="var(--sheet-tip)" strokeWidth="1.05" />}
                  </g>
                )}
              </g>
            </g>
          );
        })}
      </svg>
    </span>
  );
}

/** A local job's state as its sheets show it. */
export function sheetStateOf(job: JobProgress, now: number): SheetState {
  if (job.stopped) return 'failed';
  if (job.finishedAt) return 'completed';
  if (job.waiting) return 'waiting';
  if (cannotRead(job) !== null) return 'unreadable';
  if (isStalled(job, now)) return 'stalled';
  if (isIndeterminateJob(job)) return 'working';
  return !hasStarted(job) && job.done === 0 ? 'starting' : 'working';
}

/** Whether it has stopped getting anywhere, or nobody can tell. */
export function isInTrouble(job: JobProgress, now: number): boolean {
  return ['stalled', 'unreadable'].includes(sheetStateOf(job, now));
}

/** Whether the job is doing work right now: not waiting, stalled, unreadable or ended. */
export function isMoving(job: JobProgress, now: number): boolean {
  const state = sheetStateOf(job, now);
  return state === 'working' || state === 'starting';
}

/**
 * The line under a job's name: what it waits for, why it stalled or stopped,
 * what an uncounted job is doing, how long a moving one has left. `pace` adds
 * its rate, which a list of several jobs leaves to Jobs.
 */
export function sheetNote(job: JobProgress, state: SheetState, now: number, pace: boolean): JobNote | null {
  switch (state) {
    case 'completed':
    case 'cancelled':
      return null;
    case 'failed':
      return { text: endWords(job), tone: 'failed' };
    case 'waiting':
      return { text: waitWords(job.waiting), tone: 'plain' };
    case 'unreadable':
      return { text: CANNOT_READ, tone: 'caution' };
    case 'stalled':
      if (isIndeterminateJob(job)) return { text: `No output for ${duration(now - quietSince(job))}`, tone: 'caution' };
      if (!hasStarted(job)) return { text: `No ${job.done > 0 ? 'new' : 'first'} item after ${duration(now - job.startedAt)}`, tone: 'caution' };
      return { text: `No progress for ${duration(now - job.movedAt)}`, tone: 'caution' };
    case 'starting':
      return { text: 'Starting', tone: 'plain' };
    case 'working': {
      if (isIndeterminateJob(job) || job.total <= 0) return { text: doingWords(job), tone: 'plain' };
      const rate = jobRate(job);
      if (rate <= 0) return null;
      const perMinute = rate * 60_000;
      const speed = perMinute >= 1 ? `${count(Math.round(perMinute))} a minute` : `One every ${duration(1 / rate)}`;
      const left = (job.total - job.done) / rate - (now - job.movedAt);
      const remaining = timeLeft(left);
      return { text: capital(pace ? `${speed}, ${remaining}` : remaining), tone: 'plain' };
    }
  }
}

const NOTE_TONE: Record<JobNote['tone'], string> = { plain: 'text-fg-2', caution: 'text-[var(--job-caution)]', failed: 'text-[var(--job-failed)]' };

const PLACE: Record<'chat' | 'panel' | 'worker', { row: string; width: number }> = {
  // Above the composer: a 44px tap target per job, the sheets on the thread's left edge.
  chat: { row: '-mx-1.5 min-h-11 w-[calc(100%+0.75rem)] gap-[11px] px-1.5 py-1.5', width: 38 },
  // The panel's own rows: the sheets in its 28px icon column.
  panel: { row: 'min-h-11 w-full gap-2.5 px-2 py-1', width: 28 },
  // Under a worker's row, inside its indent.
  worker: { row: '-mx-1.5 mt-0.5 min-h-10 gap-2 px-1.5 py-1.5', width: 26 },
};

/**
 * One job as a row: its sheets, its name over the whole width, since half of
 * them wrap on a phone, and under it how far it is and how it is getting on.
 * Tapping it opens the job in Jobs.
 */
export function JobSheetRow({ job, now, place, pace, quiet = false, testId, onOpen }: {
  job: JobProgress;
  now: number;
  place: 'chat' | 'panel' | 'worker';
  /** Say a moving job's rate and time left. */
  pace: boolean;
  /** Dim the name: a finished job among others still running. */
  quiet?: boolean;
  testId: string;
  onOpen?: (jobId: string) => void;
}): JSX.Element {
  const state = sheetStateOf(job, now);
  const note = sheetNote(job, state, now, pace);
  const look = PLACE[place];
  const body = (
    <>
      <span className="flex shrink-0 justify-center" style={{ width: place === 'panel' ? 28 : undefined }}>
        <JobSheets done={job.done} total={job.total > 0 ? job.total : null} state={state} width={look.width} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`text-pretty text-[13px] leading-[1.42] [overflow-wrap:anywhere] ${quiet ? 'text-fg-2' : 'text-fg'}`}>{jobName(job)}</span>
        {(job.total > 0 || note) && (
          <span className="flex flex-wrap items-baseline gap-x-2.5 text-[12.5px] leading-[1.4]">
            {job.total > 0 && (
              <span data-testid="job-count" className="shrink-0 whitespace-nowrap tabular-nums text-fg-2">
                <span className={quiet ? '' : 'text-fg'}>{count(job.done)}</span> of {count(job.total)}
              </span>
            )}
            {note && <span data-testid="job-note" data-tone={note.tone} className={`min-w-0 text-pretty [overflow-wrap:anywhere] ${NOTE_TONE[note.tone]}`}>{note.text}</span>}
          </span>
        )}
      </span>
    </>
  );
  const className = `flex items-center rounded-lg text-left ${look.row}`;
  return onOpen ? (
    <button type="button" data-testid={testId} data-job-state={state} onClick={() => onOpen(encodeLocalJobId(job.session, job.label))} className={`${className} cursor-pointer transition-colors hover:bg-surface-2`}>
      {body}
    </button>
  ) : (
    <div data-testid={testId} data-job-state={state} className={className}>{body}</div>
  );
}

function count(n: number): string {
  return n.toLocaleString('en-GB');
}

export function timeLeft(ms: number): string {
  return `${ms < 60_000 ? 'under a minute' : `about ${duration(ms)}`} left`;
}

/** "4 min", with a non-breaking space so a wrapped line never splits it. */
function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 90) return `${minutes}\u00a0min`;
  return `${Math.round(minutes / 30) / 2} hours`;
}
