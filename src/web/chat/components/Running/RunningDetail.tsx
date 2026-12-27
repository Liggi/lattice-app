import { type JSX, type ReactNode, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  ArrowUpRight,
  Clock3,
  Cloud,
  Copy,
  Eye,
  History,
  type LucideIcon,
  Play,
  Server,
  Square,
  Timer,
  XCircle,
} from 'lucide-react';
import { isActiveJobState, type JobLifecycleState, type JobRecord } from '@/types/jobs';
import { ErrorBoundary } from '../ErrorBoundary';
import { CountBar, type CountTone } from '../shared/CountBar';
import { JobSheets } from '../shared/JobSheets';
import { isCheckCommand } from '../shared/browser-checks';
import { jobName, recordNote, wholeReason } from '../shared/job-summary';
import { ProjectPositionHeader } from '../shared/ProjectPositionHeader';
import { StageBar } from '../shared/StageBar';
import { TONE_TEXT, type StateTone } from '../shared/StateWord';
import { usePlugins } from '../../plugins/PluginsContext';
import { PullRequestChecks } from './PullRequestChecks';

export function JobStateMark({
  state,
  size = 14,
  showRunningMark = false,
}: {
  state: JobLifecycleState;
  size?: number;
  showRunningMark?: boolean;
}): JSX.Element | null {
  switch (state) {
    case 'working':
    case 'starting':
      return showRunningMark
        ? <Play size={Math.max(10, size - 2)} strokeWidth={2.2} className="shrink-0 text-sky-400/85" aria-hidden="true" />
        : null;
    case 'stalled':
      return <AlertTriangle size={size} strokeWidth={2.1} className="shrink-0 text-amber-400" aria-hidden="true" />;
    case 'waiting':
      return <Clock3 size={size} strokeWidth={2} className="shrink-0 text-amber-400" aria-hidden="true" />;
    case 'completed':
      return <Check size={size} strokeWidth={2.2} className="shrink-0 text-emerald-400/85" aria-hidden="true" />;
    case 'failed':
      return <XCircle size={size} strokeWidth={2} className="shrink-0 text-rose-400" aria-hidden="true" />;
    case 'cancelled':
      return <Square size={Math.max(11, size - 2)} strokeWidth={2} className="shrink-0 text-fg-3" aria-hidden="true" />;
  }
}

export function stateLabel(job: JobRecord): string {
  switch (job.state) {
    case 'starting': return 'Starting';
    case 'working': return 'Running';
    case 'waiting': return 'Waiting';
    case 'stalled': return 'Stalled';
    case 'completed': return 'Done';
    case 'failed': return 'Failed';
    case 'cancelled': return 'Stopped';
  }
}

export function formatCount(n: number): string {
  return n.toLocaleString('en-GB');
}

export function formatClock(at: number, now: number): string {
  const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (new Date(at).toDateString() === new Date(now).toDateString()) return time;
  return `${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}

export function formatDuration(ms: number): string {
  const mins = Math.round(Math.max(0, ms) / 60_000);
  if (mins < 1) return 'under 1 min';
  if (mins < 90) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`;
}

export function formatRate(ratePerMin: number, unit?: string): string {
  const u = unit && unit !== 'items' ? ` ${unit}` : '';
  return ratePerMin >= 1
    ? `${formatCount(Math.round(ratePerMin))}${u}/min`
    : `1 every ${formatDuration(60_000 / ratePerMin)}`;
}

export function formatZeroRate(unit?: string): string {
  const u = unit && unit !== 'items' ? ` ${unit}` : '';
  return `0${u}/min`;
}

export function jobCountLine(job: JobRecord): string | null {
  if (job.total !== null && job.total > 0) {
    const unit = job.unit && job.unit !== 'items' ? ` ${job.unit}` : '';
    return `${formatCount(job.done)} of ${formatCount(job.total)}${unit}`;
  }
  if (job.done > 0) {
    const unit = job.unit ? ` ${job.unit}` : '';
    return `${formatCount(job.done)}${unit}`;
  }
  return null;
}

function logLineTone(line: string): string {
  if (/\b(?:FAIL|FAILED|ERROR|FATAL|CRITICAL|Traceback|Exception|\w+Error|Forbidden|Access Denied)\b/.test(line)) {
    return 'text-rose-300/90';
  }
  if (/\b(?:WARN|WARNING)\b/.test(line)) {
    return 'text-amber-300/90';
  }
  return 'text-fg-2';
}


function scriptName(command: string | null | undefined): string | null {
  if (!command) return null;
  const script = command.split(/[\s"';]+/).find((tok) => /\.(py|ts|js|mjs|sh|bash)$/.test(tok));
  return script ? script.split('/').at(-1) ?? null : null;
}

/** A job's state as a coloured word: what the card leads with, beside its cube. */
export function jobStateWord(job: JobRecord): { tone: StateTone; word: string } {
  if (job.service && isActiveJobState(job.state)) return { tone: 'muted', word: 'Service' };
  switch (job.state) {
    case 'starting': return { tone: 'sky', word: 'Starting' };
    case 'working': return { tone: 'sky', word: (!job.stages?.length && recordNote(job)?.text) || 'Running' };
    case 'waiting': return { tone: 'muted', word: recordNote(job)!.text };
    case 'stalled': return { tone: 'amber', word: recordNote(job)!.text };
    case 'completed': return { tone: 'emerald', word: 'Done' };
    case 'failed': return { tone: 'rose', word: recordNote(job)!.text };
    case 'cancelled': return { tone: 'muted', word: 'Stopped' };
  }
}

/** The colour a count's bar takes for a job in this state. */
export function countTone(state: JobLifecycleState): CountTone {
  if (state === 'completed') return 'emerald';
  if (state === 'failed') return 'rose';
  if (state === 'cancelled' || state === 'waiting') return 'muted';
  if (state === 'stalled') return 'amber';
  return 'sky';
}

/** `118 of 128 snapshots`: the one way a count is written, in the list and the detail alike. */
export function countText(done: number, total: number | null, unit?: string): string {
  const u = unit && unit !== 'items' ? ` ${unit}` : '';
  return total && total > 0 ? `${formatCount(done)} of ${formatCount(total)}${u}` : `${formatCount(done)}${u}`;
}

/** An expected finish, marked as an estimate so it never reads as a start time. */
export function etaText(etaAt: number, now: number): string {
  return `Ends ~${formatClock(etaAt, now)}`;
}

/**
 * A job's name for display. A remote provider may append when and how it
 * started (`Garden planner … — Plan approved 4 Dec, started 09:53`); the start
 * already shows elsewhere, so that tail is dropped and the name kept whole.
 */
export function jobTitle(job: Pick<JobRecord, 'label' | 'provider'> & { title?: string | null }): string {
  if (job.title?.trim() || job.provider === 'local') return jobName(job);
  return unslug(job.label.replace(/\s+[—–]\s+[^—–]*\bstarted\s+\d{1,2}:\d{2}\s*$/i, '').trim() || job.label);
}

/** A remote run named by a bare slug (`nightly-accuracy-check`) reads as words: `Nightly accuracy check`. */
export function unslug(name: string): string {
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/.test(name)) return name;
  const words = name.replace(/[-_]+/g, ' ');
  return words[0].toUpperCase() + words.slice(1);
}

/**
 * What the job is doing, in the provider's words ("Scanning archived logs",
 * "Labelling a new dataset"), unless it only repeats the title or the stage
 * the row already names ("2 of 4 — Label").
 */
export function jobActivity(job: JobRecord): string | null {
  const stage = job.stage?.trim();
  if (!stage || stage === jobTitle(job)) return null;
  const kind = job.progressKind ?? (job.stages && job.stages.length > 1 ? 'stages' : job.total ? 'items' : 'uncounted');
  if (kind === 'stages') {
    const named = (job.stages ?? []).some((s) => {
      const name = s.name.trim().toLowerCase();
      const said = stage.toLowerCase();
      return said === name || said.endsWith(`— ${name}`) || said.endsWith(`- ${name}`);
    });
    if (named) return null;
  }
  return stage;
}

/** Drops a raw trailing id in parentheses (`… sweep (cmt-session-divider)`), which means nothing to a reader. */
export function withoutTrailingId(text: string): string {
  return text.replace(/\s*\((?:[a-z0-9]+-)+[a-z0-9]*\)?\s*$/, '').trim() || text;
}

/** How far the job got, drawn only in the shape its progress is honestly measured in; nothing for uncounted work. */
function progressBlock(job: JobRecord): JSX.Element | null {
  const active = isActiveJobState(job.state);
  const kind = job.progressKind ?? (job.stages && job.stages.length > 1 ? 'stages' : job.total ? 'items' : 'uncounted');

  if (kind === 'stages' && job.stages) {
    return <StageBar stages={job.stages} failed={job.state === 'failed'} size="detail" />;
  }
  if (kind !== 'items') return null;
  const total = job.total ?? 0;
  const aside = (
    <span className="flex flex-wrap items-baseline gap-x-3 text-[12.5px] text-fg-3">
      {job.skipped !== undefined && job.skipped > 0 && <span>{formatCount(job.skipped)} skipped</span>}
      {job.failedCount !== undefined && job.failedCount > 0 && <span className="text-rose-300">{formatCount(job.failedCount)} failed</span>}
      {active && job.ratePerMin && job.ratePerMin > 0 && <span>{formatRate(job.ratePerMin, job.unit)}</span>}
    </span>
  );
  if (total <= 0) {
    return (
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[13.5px] tabular-nums text-fg-2">
        <span>{countText(job.done, null, job.unit)}</span>
        {aside}
      </div>
    );
  }
  return (
    <CountBar done={job.done} of={total} tone={countTone(job.state)} size="detail" aside={aside}>
      {countText(job.done, total, job.unit)}
    </CountBar>
  );
}

/** One fact in the card's footer: a 13px icon centred on one line of 13px text. */
function FooterFact({ icon: Icon, tone = 'text-fg-3', testId, hint, children }: {
  icon: LucideIcon;
  tone?: string;
  testId?: string;
  hint?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] leading-5 tabular-nums text-fg-2" data-testid={testId} title={hint}>
      <Icon size={13} strokeWidth={1.9} className={`shrink-0 ${tone}`} aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

/**
 * The card's footer: when it started and should end (or ran from and to),
 * then what the agent has done or is doing about it. Fixed times, never a
 * ticking clock, and never something for the reader to do.
 */
function FooterFacts({ job, now, watchedBy = [], onOpen }: {
  job: JobRecord;
  now: number;
  watchedBy?: JobRecord[];
  onOpen?: (id: string) => void;
}): JSX.Element {
  const active = isActiveJobState(job.state);
  const facts: JSX.Element[] = [
    <FooterFact key="when" icon={Timer} testId="job-timing">
      {job.endedAt
        ? <>{formatClock(job.startedAt, now)} – {formatClock(job.endedAt, job.startedAt)}</>
        : <>Started {formatClock(job.startedAt, now)}</>}
    </FooterFact>,
  ];
  if (job.state === 'stalled' && job.done > 0) {
    facts.push(<FooterFact key="moved" icon={Clock3}>Last moved {formatClock(job.movedAt, now)}</FooterFact>);
  } else if (active && job.etaAt) {
    const hint = [job.etaGuess ? 'Usual finish for this kind of job' : null, job.provenance].filter(Boolean).join('\n') || undefined;
    facts.push(<FooterFact key="eta" icon={Clock3} hint={hint}>{etaText(job.etaAt, now)}</FooterFact>);
  }
  if ((job.state === 'stalled' || job.state === 'failed') && job.agentNotifiedAt) {
    facts.push(
      <FooterFact key="notified" icon={BellRing} tone={job.state === 'stalled' ? 'text-amber-300/90' : 'text-fg-3'} testId="job-agent-notified">
        Agent notified at {formatClock(job.agentNotifiedAt, now)}{job.state === 'stalled' ? ', checking why it stalled' : ''}
      </FooterFact>,
    );
  }
  const watchers = job.watchers ?? [];
  if (watchers.length > 0) {
    const scripts = watchers.map((w) => scriptName(w.command) ?? w.label).join(', ');
    facts.push(
      <FooterFact key="watching" icon={Eye} testId="job-watcher" hint={`Watched by ${scripts}`}>
        {watchers.some((w) => isActiveJobState(w.state)) ? 'Agent watching' : 'Agent watched it'}
      </FooterFact>,
    );
  }
  for (const watcher of watchedBy) {
    facts.push(
      <button
        key={`watched-by:${watcher.id}`}
        type="button"
        onClick={() => onOpen?.(watcher.id)}
        className="inline-flex min-w-0 items-center gap-1.5 text-left text-[13px] leading-5 text-fg-2 hover:text-fg cursor-pointer"
        data-testid="job-watched-by"
      >
        <Eye size={13} strokeWidth={1.9} className="shrink-0 text-fg-3" aria-hidden="true" />
        <span className="min-w-0 break-words underline decoration-line-2 underline-offset-[3px]">Watched by {jobTitle(watcher)}</span>
      </button>,
    );
  }
  for (const attempt of job.earlierAttempts ?? []) {
    const how = attempt.reason ? attempt.reason.toLowerCase() : 'failed';
    const at = attempt.total ? ` at ${countText(attempt.done, attempt.total)}` : '';
    const then = job.state === 'completed' ? ', so the agent retried and it finished' : active ? ', so the agent retried' : '';
    facts.push(
      <FooterFact key={attempt.id} icon={History} testId="job-earlier-attempts">
        Earlier attempt {how}{at}{attempt.endedAt ? ` (${formatClock(attempt.endedAt, now)})` : ''}{then}
      </FooterFact>,
    );
  }
  return <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-2">{facts}</div>;
}

export function InlineConfirm({ verb, question, onConfirm }: { verb: string; question: string; onConfirm: () => Promise<void> }): JSX.Element {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => { setConfirming(true); setError(null); }}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-line px-3 text-[13px] text-fg-2 hover:border-line-2 hover:bg-surface/60 hover:text-fg cursor-pointer"
      >
        <Square size={11} strokeWidth={2} aria-hidden="true" />
        {verb}
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]" data-testid="stop-confirm-inline">
      <span className="text-fg-2">{question}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          onConfirm().then(() => setConfirming(false), (err: unknown) => setError(err instanceof Error ? err.message : String(err))).finally(() => setBusy(false));
        }}
        className="flex h-8 items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-3 text-[13px] font-medium text-rose-300 hover:bg-rose-500/25 disabled:opacity-50 cursor-pointer"
      >
        {busy ? 'Stopping…' : verb}
      </button>
      <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="flex h-8 items-center rounded-md px-2.5 text-[13px] text-fg-3 hover:text-fg-2 cursor-pointer">
        Cancel
      </button>
      {error && <span className="w-full text-[12.5px] text-rose-400">{error}</span>}
    </div>
  );
}

interface RunningDetailProps {
  job: JobRecord;
  now: number;
  onStop?: (jobId: string) => Promise<void>;
  /** On a script watching several jobs: those jobs, drawn with the list's own rows. */
  watchedRows?: ReactNode;
  /** On a job: the scripts watching it along with other jobs. */
  watchedBy?: JobRecord[];
  /** Opens another job in Jobs. */
  onOpen?: (id: string) => void;
}

/** A plain heading over one block under the project: Command, Recent output, Why it failed. */
function BlockHeading({ children, action }: { children: ReactNode; action?: ReactNode }): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-2 pb-1.5">
      <h3 className="text-[12.5px] font-medium text-fg-3">{children}</h3>
      {action}
    </div>
  );
}

export function RunningDetail({ job, now, onStop, watchedRows, watchedBy, onOpen }: RunningDetailProps): JSX.Element {
  const { jobDetailViews } = usePlugins();
  const [copiedCmd, setCopiedCmd] = useState(false);

  const active = isActiveJobState(job.state);
  const PluginDetail = job.detailView ? jobDetailViews.get(`${job.detailView.pluginId}:${job.detailView.view}`) : undefined;
  const rawWhy = job.why?.trim() && job.why.trim() !== job.label.trim() ? withoutTrailingId(job.why.trim()) : null;
  // Which file and checkout a browser check is of goes with its command, not under its name.
  const checkRun = rawWhy !== null && isCheckCommand(rawWhy);
  const renamed = job.provider === 'local' && jobName(job) !== job.label;
  // A run no session started has no reason recorded; what it is doing is the next best description.
  const why = (rawWhy && !checkRun && rawWhy !== jobTitle(job) ? rawWhy : null) ?? (job.provider !== 'local' && !job.project && !job.session ? jobActivity(job) : null);
  const said = jobStateWord(job), stateWord = said.word === why ? { ...said, word: stateLabel(job) } : said;
  const workerId = job.worker
    ?? (job.session && job.project && job.session !== job.project.id && job.session.startsWith('conv-') ? job.session : null);
  const context = job.projectContext;
  const position = job.project
    ? {
      id: context?.id ?? job.project.id,
      title: context?.title ?? job.project.name,
      kind: job.project.kind,
      // With no phase known to be the job's, the bar would name whichever one the project is on now.
      track: context?.thread ? context.track : undefined,
      outcome: context?.outcome ?? null,
    }
    : null;
  const remote = job.provider !== 'local';
  const progress = progressBlock(job);
  const whole = wholeReason(job);

  const handleCopyCommand = () => {
    if (!job.command || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(job.command).then(() => {
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1_500);
    }).catch(() => undefined);
  };

  // Only what the card does not already say: a timed-out job's card says so; another exit code does not.
  const failure: Array<{ label: string; value: string }> = [];
  if (job.state === 'failed' && job.exitCode !== 124) {
    if (job.exitCode !== null && job.exitCode !== undefined) failure.push({ label: 'Exit code', value: String(job.exitCode) });
    if (job.stateReason && job.stateReason.toLowerCase() !== stateWord.word.toLowerCase() && !/^exited with code \d+$/i.test(job.stateReason)) failure.push({ label: 'Reason', value: job.stateReason });
  }

  const liveWatchers = onStop ? (job.watchers ?? []).filter((w) => isActiveJobState(w.state) && w.canStop) : [];
  const canStop = active && job.canStop && onStop;

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 px-4 pt-4 pb-12 md:px-8 md:pt-6" data-testid="running-detail">
      <section className="rounded-[12px] border border-line bg-surface/60 px-4 py-4 shadow-[0_10px_28px_-18px_rgba(0,0,0,0.8)] md:px-5 md:py-5" data-testid="job-card">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <span className={`inline-flex min-w-0 items-center gap-2.5 text-[13.5px] font-medium ${TONE_TEXT[stateWord.tone]}`} data-testid="job-card-state">
            {job.watches
              ? <span className="flex h-[26px] w-[26px] items-center justify-center"><Eye size={17} strokeWidth={1.8} className="text-fg-3" aria-hidden="true" /></span>
              : job.service
              ? <span className="flex h-[26px] w-[26px] items-center justify-center"><Server size={16} strokeWidth={1.8} className="text-fg-3" aria-hidden="true" /></span>
              : <span className="flex h-[26px] w-[30px] items-center justify-center"><JobSheets done={job.done} total={job.total} state={job.state} width={30} /></span>}
            <span className="min-w-0 break-words">{stateWord.word}</span>
          </span>
          {remote && (job.externalUrl
            ? (
              <a
                href={job.externalUrl}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none' }}
                className="inline-flex items-center gap-1.5 text-[13px] leading-none text-sky-200/85 hover:text-sky-100"
                data-testid="job-provider-link"
              >
                <Cloud size={13} strokeWidth={2} aria-hidden="true" />
                Open in {job.providerLabel}
                <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
              </a>
            )
            : (
              <span className="inline-flex items-center gap-1.5 text-[13px] leading-none text-sky-200/80">
                <Cloud size={13} strokeWidth={2} aria-hidden="true" />
                {job.providerLabel}
              </span>
            ))}
        </div>
        <h2 className="mt-2.5 text-[19px] font-medium leading-[26px] text-fg break-words">{jobTitle(job)}</h2>
        {why && <p className="mt-1.5 text-[13.5px] leading-[1.55] text-fg-2 break-words" data-job-why>{why}</p>}
        {job.service && job.message && (active || job.message === 'Service expired') && <p className="mt-1.5 text-[13px] text-fg-3">{job.message}</p>}
        {progress && <div className="mt-5">{progress}</div>}
        <div className="mt-5 flex flex-col gap-3 border-t border-line/60 pt-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-5" data-testid="job-card-footer">
          <FooterFacts job={job} now={now} watchedBy={watchedBy} onOpen={onOpen} />
          {(canStop || liveWatchers.length > 0) && (
            <div className="flex shrink-0 flex-wrap items-center gap-2" data-testid="job-stop-controls">
              {canStop && (job.watches
                ? <InlineConfirm verb="Stop watching" question={`Stop ${jobTitle(job)}? Its linked jobs keep running`} onConfirm={() => onStop(job.id)} />
                : job.service
                ? <InlineConfirm verb="Stop service" question="Stop this service?" onConfirm={() => onStop(job.id)} />
                : <InlineConfirm verb="Stop job" question="Stop this job?" onConfirm={() => onStop(job.id)} />)}
              {liveWatchers.map((w) => (
                <InlineConfirm
                  key={w.id}
                  verb="Stop watching"
                  question={job.provider === 'local'
                    ? `Stop ${scriptName(w.command) ?? 'watching'}? The job keeps running`
                    : `Stop ${scriptName(w.command) ?? 'the script'}? The ${job.providerLabel} job keeps running`}
                  onConfirm={() => onStop!(w.id)}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {job.pullRequest && <PullRequestChecks pull={job.pullRequest} now={now} frozen={Boolean(job.pullRequestFrozen) || !active} />}

      {watchedRows && <div data-testid="watched-jobs">{watchedRows}</div>}

      {position && (
        <ProjectPositionHeader
          project={position}
          workerId={workerId}
          highlightSeq={context?.thread?.seq}
        />
      )}

      {whole && (
        <div data-testid="job-whole-reason">
          <BlockHeading>{whole.heading}</BlockHeading>
          {whole.checks
            ? (
              <ul className="flex flex-col gap-1.5 text-[13px] leading-[1.5]">
                {whole.checks.map((check, at) => (
                  <li key={at} className="flex flex-wrap gap-x-3 text-fg-2">
                    <span>{check.name}</span>
                    <span className="text-fg-3 [overflow-wrap:anywhere]">{check.checkout}</span>
                  </li>
                ))}
              </ul>
            )
            : <p className="text-[13px] leading-[1.55] text-fg-2 [overflow-wrap:anywhere]">{whole.text}</p>}
        </div>
      )}

      {failure.length > 0 && (
        <div>
          <BlockHeading>Why it failed</BlockHeading>
          <dl className="flex flex-col gap-1.5 text-[13px]">
            {failure.map((fact) => (
              <div key={fact.label} className="grid grid-cols-[88px_minmax(0,1fr)] items-baseline gap-3">
                <dt className="text-fg-3">{fact.label}</dt>
                <dd className="min-w-0 break-words tabular-nums text-fg-2">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {(checkRun || renamed) && (
        <div data-testid="job-started-as">
          <BlockHeading>Started as</BlockHeading>
          {renamed && <p className="text-[13px] leading-[1.55] text-fg-2 [overflow-wrap:anywhere]">{job.label}</p>}
          {checkRun && <p className="text-[13px] leading-[1.55] text-fg-3 [overflow-wrap:anywhere]">{rawWhy}</p>}
        </div>
      )}

      {job.command && (
        <div>
          <BlockHeading
            action={(
              <button
                type="button"
                onClick={handleCopyCommand}
                aria-label={copiedCmd ? 'Copied' : 'Copy command'}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] text-fg-3 hover:bg-surface hover:text-fg-2 cursor-pointer"
              >
                {copiedCmd ? <Check size={11} className="text-emerald-400" aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                <span>{copiedCmd ? 'Copied' : 'Copy'}</span>
              </button>
            )}
          >
            Command
          </BlockHeading>
          <pre className="w-full whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[8px] border border-line/70 bg-bg/70 px-3.5 py-2 font-mono text-[12px] leading-[1.6] text-fg-2">
            <code>{job.command}</code>
          </pre>
        </div>
      )}

      {job.logTail && job.logTail.length > 0 && (
        <div>
          <BlockHeading>Recent output</BlockHeading>
          <div className="overflow-hidden rounded-[8px] border border-line/70 bg-bg/70">
            <pre
              data-testid="job-log-tail"
              className="m-0 max-h-[180px] overflow-y-auto px-3.5 py-2.5 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap break-words tk-scroll-fade"
            >
              {job.logTail.map((line, idx) => (
                <span key={idx} className={`block ${logLineTone(line)}`}>{line}</span>
              ))}
            </pre>
          </div>
        </div>
      )}

      {PluginDetail && job.detailView && (
        <div className="rounded-[12px] border border-line bg-surface/30 p-4 md:p-5">
          <ErrorBoundary name={`job detail ${job.detailView.pluginId}`} inline>
            <PluginDetail job={job} payload={job.detailView.payload} />
          </ErrorBoundary>
        </div>
      )}
    </div>
  );
}
