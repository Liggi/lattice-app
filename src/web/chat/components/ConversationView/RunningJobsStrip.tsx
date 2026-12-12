import React, { type JSX, useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { cannotRead, hasStarted, isIndeterminateJob, isStalled, jobRate, quietSince } from '@/types/job-stall';
import { useActivityStream, useActivityStreamSubscription } from '@/web/chat/contexts/ActivityStreamContext';
import { SessionStateIcon } from '@/web/chat/components/shared/session-state-icon/SessionStateIcon';
import { JobProgressBar } from '@/web/chat/components/shared/JobProgressBar';
import type { JobProgress } from '@/services/sessions/job-progress';
import { encodeLocalJobId } from '@/types/jobs';
import { LeavingRow, useLeavingRows } from '@/web/chat/hooks/useLeavingRows';

/**
 * The long jobs running for this conversation, one line each above the
 * composer: "Conversations scored · 6,003 of 15,799 · done about 20:40".
 * Every chat shows it, a project's coordinator (its own and its workers'
 * jobs) and a plain chat alike, on desktop and phone (2026-11-20, conv-vICpxQ8AAmaJ:
 * of Jason's status chases from 28 Oct to 20 Nov, most came while the
 * conversation sat idle with a job running, which the chat never showed; a
 * plain chat has no Running list at all, and on the phone it is behind a
 * button). Only running jobs: one that ended is reported by its agent.
 *
 * The strip stays in view for as long as a job runs. It comes in by itself
 * (`.motion-strip`), a job that ends while others run closes its line, and
 * when the last one finishes cleanly its line settles on a tick for a moment
 * before the strip folds its height away, so the thread eases back down.
 */
export function RunningJobsStrip({ conversationId, hideOnDesktop = false, onOpenJob }: { conversationId: string; hideOnDesktop?: boolean; onOpenJob?: (jobId: string) => void }): JSX.Element | null {
  const jobs = useConversationJobs(conversationId);
  return <JobsStrip conversationId={conversationId} jobs={jobs} hideOnDesktop={hideOnDesktop} onOpenJob={onOpenJob} />;
}

/** The strip for a conversation's jobs as the server lists them, ended ones included. */
export function JobsStrip({ conversationId, jobs: all, hideOnDesktop = false, onOpenJob }: { conversationId: string; jobs: JobProgress[]; hideOnDesktop?: boolean; onOpenJob?: (jobId: string) => void }): JSX.Element | null {
  const running = useMemo(() => all.filter(isRunning), [all]);
  const now = useNow(30_000);
  const strip = useStripPhase(conversationId, running, all);
  const lines = useLeavingRows(null, running, jobKey);
  if (strip.phase === 'gone') return null;
  const ended = strip.phase !== 'running';
  return (
    <div
      data-testid="running-jobs-strip"
      data-phase={strip.phase}
      data-leaving={strip.phase === 'leaving' ? '' : undefined}
      className={`motion-strip w-full max-w-3xl px-4 ${hideOnDesktop ? 'md:hidden' : ''}`}
    >
      <div>
        <div className="mb-2 flex w-full flex-col gap-0.5 rounded-lg border border-line bg-surface/80 px-1.5 py-1">
          {ended
            ? strip.last.map((job) => <JobLine key={jobKey(job)} job={job} now={now} finished={Boolean(job.finishedAt)} onOpen={onOpenJob} />)
            : lines.map((line) => (
              <LeavingRow key={line.id} leavingSince={line.leavingSince} gap={2}>
                <JobLine job={line.item} now={now} onOpen={onOpenJob} />
              </LeavingRow>
            ))}
        </div>
      </div>
    </div>
  );
}

function jobKey(job: JobProgress): string {
  return `${job.session}:${job.label}`;
}

function isRunning(job: JobProgress): boolean {
  return !job.finishedAt && !job.stopped;
}

/** How long a finished job's tick stays before the strip folds away. */
const DONE_HOLD_MS = 1_700;
/** `.motion-strip[data-leaving]` folds for 340ms (styles/motion.css). */
const STRIP_FOLD_MS = 400;

type StripPhase =
  | { phase: 'gone' }
  | { phase: 'running' }
  /** The last jobs have ended: `done` shows them finished, `leaving` folds the strip. */
  | { phase: 'done' | 'leaving'; last: JobProgress[] };

/**
 * Where the strip is in its life. It is drawn while jobs run. When the last
 * one ends, the jobs it was showing are looked up as the server now has them:
 * all finished cleanly, the strip holds on their ticks and then folds; any
 * stopped or failed, it folds at once, because a tick would claim a result
 * nobody produced. A job that ended before this page was showing it never
 * brings the strip back.
 */
function useStripPhase(conversationId: string, running: JobProgress[], all: JobProgress[]): StripPhase {
  // The jobs the strip is showing or last showed, and how far their ending has got.
  const [shown, setShown] = useState<{ conversationId: string; keys: string[]; ending: 'done' | 'leaving' | null }>({ conversationId, keys: [], ending: null });
  const runningKeys = running.map(jobKey);
  // Worked out while rendering, so the strip is never drawn gone for a frame between running and ended.
  if (shown.conversationId !== conversationId) {
    setShown({ conversationId, keys: runningKeys, ending: null });
  } else if (runningKeys.length > 0) {
    if (shown.ending !== null || shown.keys.join('\n') !== runningKeys.join('\n')) setShown({ conversationId, keys: runningKeys, ending: null });
  } else if (shown.keys.length > 0 && shown.ending === null) {
    const ended = all.filter((job) => shown.keys.includes(jobKey(job)));
    const clean = ended.length > 0 && ended.every((job) => Boolean(job.finishedAt));
    setShown({ ...shown, ending: clean ? 'done' : 'leaving' });
  }

  const ending = shown.ending;
  useEffect(() => {
    if (ending === null) return;
    const timer = setTimeout(
      () => setShown((current) => (current.ending !== ending ? current : ending === 'done' ? { ...current, ending: 'leaving' } : { ...current, keys: [], ending: null })),
      ending === 'done' ? DONE_HOLD_MS : STRIP_FOLD_MS,
    );
    return () => clearTimeout(timer);
  }, [ending]);

  if (runningKeys.length > 0) return { phase: 'running' };
  if (shown.conversationId !== conversationId || ending === null) return { phase: 'gone' };
  return { phase: ending, last: all.filter((job) => shown.keys.includes(jobKey(job))) };
}

/** One job, which opens its detail in Jobs when tapped. */
function JobLine({ job, now, finished = false, onOpen }: { job: JobProgress; now: number; finished?: boolean; onOpen?: (jobId: string) => void }) {
  // A finished line says so with its tick and full bar alone.
  const status: Status = finished ? { kind: 'plain', text: null } : jobStatus(job, now);
  const stuck = status.kind === 'caution';
  const hasCount = shows(job);
  const statusLabel = status.text ? status.text.charAt(0).toUpperCase() + status.text.slice(1) : null;
  return (
    <Line onOpen={onOpen && (() => onOpen(encodeLocalJobId(job.session, job.label)))} finished={finished}>
      <div className="flex items-center gap-2 min-w-0">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center text-fg-3">
          {finished ? (
            <svg className="motion-check" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
              <path d="M4 9.5l3.2 3.2L14 5.8" stroke="rgb(var(--color-emerald-rgb))" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <SessionStateIcon state={stuck ? { kind: 'idle' } : { kind: 'working', level: 1 }} variant="session" size={18} />
          )}
        </span>
        <span title={job.label} className="min-w-0 flex-1 truncate text-fg">{job.label}</span>
        {hasCount && (
          <span className="shrink-0 whitespace-nowrap tabular-nums text-[12px] text-fg-2">
            {count(job.done)} of {count(job.total)}
          </span>
        )}
      </div>
      {(hasCount || statusLabel) && (
        // As tall as the status words whether or not there are any, so the line keeps its height when they come and go.
        <div className="flex min-h-4 items-center gap-3 pl-7">
          {hasCount && (finished
            ? <JobProgressBar done={job.total} total={job.total} state="completed" className="flex-1" />
            : <JobBar job={job} stuck={stuck} className="flex-1" />)}
          {status.kind === 'plain' && statusLabel && (
            <span className="shrink-0 whitespace-nowrap text-[12px] text-fg-3">{statusLabel}</span>
          )}
          {stuck && statusLabel && (
            <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[12px] font-medium text-amber-400">
              <AlertTriangle size={11} strokeWidth={2.25} className="shrink-0" aria-hidden />
              <span>{statusLabel}</span>
            </span>
          )}
        </div>
      )}
    </Line>
  );
}

/** The line's box: a button that opens the job when there is somewhere to open it. */
function Line({ onOpen, finished, children }: { onOpen?: () => void; finished: boolean; children: React.ReactNode }) {
  const className = 'flex w-full flex-col gap-1.5 rounded-md px-1.5 py-1 text-left text-[12.5px] leading-[1.35]';
  return onOpen ? (
    <button type="button" data-testid="running-job" data-finished={finished || undefined} onClick={onOpen} className={`${className} cursor-pointer transition-colors hover:bg-surface-2`}>
      {children}
    </button>
  ) : (
    <div data-testid="running-job" data-finished={finished || undefined} className={className}>{children}</div>
  );
}

export type Status = { kind: 'plain' | 'caution'; text: string | null };

/** What follows the count: when it will be done, that it has not started, or that it is stuck. */
export function jobStatus(job: JobProgress, now: number): Status {
  const error = cannotRead(job);
  if (error !== null) return { kind: 'caution', text: `can't read the count: ${error}` };
  if (isIndeterminateJob(job)) {
    return isStalled(job, now)
      ? { kind: 'caution', text: `no output for ${duration(now - quietSince(job))}` }
      : { kind: 'plain', text: `running, ${duration(now - job.startedAt)}${job.stage ? ` · ${job.stage}` : ''}` };
  }
  if (!hasStarted(job)) {
    return isStalled(job, now)
      ? { kind: 'caution', text: `no first item after ${duration(now - job.startedAt)}` }
      : { kind: 'plain', text: `starting, ${duration(now - job.startedAt)} so far` };
  }
  if (isStalled(job, now)) return { kind: 'caution', text: `no progress for ${duration(now - job.movedAt)}` };
  const rate = jobRate(job);
  if (rate <= 0) return { kind: 'plain', text: null };
  const left = (job.total - job.done) / rate - (now - job.movedAt);
  return { kind: 'plain', text: left < 60_000 ? 'done in under a minute' : `done about ${when(now + left, now)}` };
}

/**
 * Running jobs of this conversation and, for a coordinator, its workers (the
 * server's jobs route lists both). Refetched on any jobs-changed frame, since
 * this view does not know the coordinator's workers; the poll is a safety net.
 */
export function useLiveJobs(conversationId: string | undefined): JobProgress[] {
  const all = useConversationJobs(conversationId);
  return useMemo(() => all.filter(isRunning), [all]);
}

/** Every job the server lists for this conversation, ended ones included. */
function useConversationJobs(conversationId: string | undefined): JobProgress[] {
  const [changed, setChanged] = useState(0);
  useActivityStreamSubscription({ type: 'activity' }, (event) => {
    if ((event as { type?: string }).type === 'jobs-changed') setChanged((value) => value + 1);
  });
  const { isConnected, connectionState } = useActivityStream();
  const reconnected = connectionState.lastConnectedAt?.getTime() ?? 0;
  const [jobs, setJobs] = useState<JobProgress[]>([]);
  useEffect(() => {
    if (!conversationId) return;
    let alive = true;
    const url = `/api/conv/${encodeURIComponent(conversationId)}/jobs`;
    const load = () => void fetch(url)
      .then((r) => (r.ok ? r.json() as Promise<{ jobs: JobProgress[] }> : null))
      .then((body) => { if (alive && body) setJobs(body.jobs); }, () => {});
    load();
    const timer = setInterval(load, isConnected ? 120_000 : 15_000);
    return () => { alive = false; clearInterval(timer); };
  }, [conversationId, isConnected, changed, reconnected]);
  useEffect(() => setJobs([]), [conversationId]);
  return jobs;
}

/** How far through the job is, using the unified thin flat bar across Lattice. */
export function JobBar({ job, stuck, className = '' }: { job: JobProgress; stuck: boolean; className?: string }): JSX.Element {
  return (
    <JobProgressBar
      done={job.done}
      total={job.total > 0 ? job.total : null}
      state={stuck ? 'stalled' : 'working'}
      className={className}
    />
  );
}

/** Whether there is a count to show: the job has moved, or work was already done when it was started. */
export function shows(job: JobProgress): boolean {
  return job.total > 0 && (hasStarted(job) || job.done > 0);
}

/** Whole percent done, never 100 before the last item: "15%". */
export function percent(job: JobProgress): string {
  if (job.total <= 0) return '0%';
  return `${Math.min(99, Math.floor((job.done / job.total) * 100))}%`;
}

export function useNow(everyMs: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

function count(n: number): string {
  return n.toLocaleString('en-GB');
}

/** "20:40" today, "21 Nov 09:15" on a later day. */
function when(at: number, now: number): string {
  const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (new Date(at).toDateString() === new Date(now).toDateString()) return time;
  return `${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}

/** "4 min", with a non-breaking space so a wrapped line never splits it. */
function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 90) return `${minutes}\u00a0min`;
  return `${Math.round(minutes / 30) / 2} hours`;
}
