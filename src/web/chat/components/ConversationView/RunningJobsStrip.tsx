import React, { type JSX, useEffect, useMemo, useState } from 'react';
import { useActivityStream, useActivityStreamSubscription } from '@/web/chat/contexts/ActivityStreamContext';
import { isInTrouble, JobSheetRow } from '@/web/chat/components/shared/JobSheets';
import { troubleFirst } from '@/web/chat/components/shared/job-summary';
import type { JobProgress } from '@/services/sessions/job-progress';
import { LeavingRow, useLeavingRows } from '@/web/chat/hooks/useLeavingRows';
import { JobsPill } from './JobsPill';

/**
 * The long jobs running for this conversation, one row each above the
 * composer: its sheets, its name and "6,003 of 15,799" (`JobSheets.tsx`). A
 * job alone also gives its rate and time left; one that waits or has stalled
 * says why under its name.
 * Every chat shows it, a project's coordinator (its own and its workers'
 * jobs) and a plain chat alike, on desktop and phone (2026-11-20, conv-vICpxQ8AAmaJ:
 * of Jason's status chases from 28 Oct to 20 Nov, most came while the
 * conversation sat idle with a job running, which the chat never showed; a
 * plain chat has no Running list at all, and on the phone it is behind a
 * button). Only running jobs: one that ended is reported by its agent.
 *
 * The strip stays in view for as long as a job runs. It comes in by itself
 * (`.motion-strip`), a job that ends while others run closes its line, and
 * when the last one finishes cleanly its sheets fill green for a moment
 * before the strip folds its height away, so the thread eases back down.
 *
 * Over the harbour or the Moon several jobs share one line (`JobsPill.tsx`),
 * so that their names don't cover the people.
 */
export function RunningJobsStrip({ conversationId, ...strip }: { conversationId: string } & StripProps): JSX.Element | null {
  const jobs = useConversationJobs(conversationId);
  return <JobsStrip conversationId={conversationId} jobs={jobs} {...strip} />;
}

interface StripProps {
  hideOnDesktop?: boolean;
  /** Whether it floats over a picture of the conversation rather than sitting under its messages. */
  overScene?: boolean;
  onOpenJob?: (jobId: string) => void;
}

/** The strip for a conversation's jobs as the server lists them, ended ones included. */
export function JobsStrip({ conversationId, jobs: all, hideOnDesktop = false, overScene = false, onOpenJob }: { conversationId: string; jobs: JobProgress[] } & StripProps): JSX.Element | null {
  const now = useNow(30_000);
  const running = useMemo(() => runningOf(all), [all]);
  const strip = useStripPhase(conversationId, running, all);
  // A shared line has no row to fold away: when all but one have ended, that one's name takes its place.
  const lines = useLeavingRows(null, running, jobKey, !overScene);
  if (strip.phase === 'gone') return null;
  const ended = strip.phase !== 'running';
  const shown = ended ? strip.last : running;
  const rows = ended
    ? strip.last.map((job) => <JobSheetRow key={jobKey(job)} job={job} now={now} place="chat" pace={false} quiet={strip.last.length > 1} testId="running-job" onOpen={onOpenJob} />)
    : lines.map((line) => (
      <LeavingRow key={line.id} leavingSince={line.leavingSince} gap={0}>
        <JobSheetRow job={line.item} now={now} place="chat" pace={running.length === 1} testId="running-job" onOpen={onOpenJob} />
      </LeavingRow>
    ));
  return (
    <div
      data-testid="running-jobs-strip"
      data-phase={strip.phase}
      data-leaving={strip.phase === 'leaving' ? '' : undefined}
      data-hide-desktop={hideOnDesktop ? '' : undefined}
      className="motion-strip w-full max-w-3xl px-4"
    >
      <div>
        {overScene && shown.length > 1
          ? <JobsPill jobs={shown} now={now} ended={ended}>{rows}</JobsPill>
          : <div className="mb-2 flex w-full flex-col">{rows}</div>}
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

/** Those running, for every view of a conversation, any that have stopped getting anywhere first. */
function runningOf(all: readonly JobProgress[]): JobProgress[] {
  const now = Date.now();
  return troubleFirst(all.filter(isRunning), (job) => isInTrouble(job, now));
}

/** How long a finished job's full sheets stay before the strip folds away. */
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
 * all finished cleanly, the strip holds on their full sheets and then folds; any
 * stopped or failed, it folds at once, because full sheets would claim a result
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

/**
 * Running jobs of this conversation and, for a coordinator, its workers (the
 * server's jobs route lists both). Refetched on any jobs-changed frame, since
 * this view does not know the coordinator's workers; the poll is a safety net.
 */
export function useLiveJobs(conversationId: string | undefined): JobProgress[] {
  const all = useConversationJobs(conversationId);
  return useMemo(() => runningOf(all), [all]);
}

/** Every job the server lists for this conversation, ended ones included. */
export function useConversationJobs(conversationId: string | undefined): JobProgress[] {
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

export function useNow(everyMs: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}
