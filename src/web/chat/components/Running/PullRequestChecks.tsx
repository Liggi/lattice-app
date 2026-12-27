/**
 * A pull request's checks in the Jobs detail: what is wrong first, each
 * check's state as an icon beside its name, and a link to its run. Under it,
 * the facts that tell checks apart from merging: the commit they ran on, the
 * branch, and the review, which never colours the checks.
 */

import { type JSX, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Check, ChevronDown, CircleDashed, GitBranch, GitPullRequest, Workflow, GitCommitHorizontal, LoaderCircle, Minus, Square, X } from 'lucide-react';
import type { JobPullCheck, JobPullCheckOutcome, JobPullRequest, JobPullReview } from '@/types/jobs';
import { ciWaitSummary, expectedEnd } from '@/types/ci-checks';
import { formatClock, formatDuration } from './RunningDetail';

const ORDER: Record<JobPullCheckOutcome, number> = { failed: 0, cancelled: 1, running: 2, queued: 3, passed: 4, skipped: 5 };

function OutcomeIcon({ outcome }: { outcome: JobPullCheckOutcome }): JSX.Element {
  const common = { size: 14, strokeWidth: 2.2, 'aria-hidden': true } as const;
  switch (outcome) {
    case 'passed': return <Check {...common} className="text-emerald-400/85" />;
    case 'failed': return <X {...common} className="text-rose-400" />;
    case 'cancelled': return <Square {...common} size={11} className="text-rose-300/80" />;
    case 'running': return <LoaderCircle {...common} className="animate-spin text-sky-400/85 motion-reduce:animate-none" />;
    case 'queued': return <CircleDashed {...common} className="text-fg-3" />;
    case 'skipped': return <Minus {...common} className="text-fg-3" />;
  }
}

const OUTCOME_WORD: Record<JobPullCheckOutcome, string> = {
  passed: 'Passed', failed: 'Failed', cancelled: 'Cancelled', running: 'Running', queued: 'Queued', skipped: 'Skipped',
};

/** How long the check ran, or has run so far, in whole minutes; nothing before it starts. */
function checkWhen(check: JobPullCheck, now: number): string {
  if (check.outcome === 'queued' || !check.startedAt) return check.outcome === 'queued' && check.typicalMs ? `usually ${formatDuration(check.typicalMs)}` : '';
  const end = check.completedAt && check.outcome !== 'running' ? check.completedAt : now;
  const took = formatDuration(end - check.startedAt);
  if (check.outcome !== 'running' || !check.typicalMs) return took;
  return expectedEnd(check, now) ? `${took} of ~${formatDuration(check.typicalMs)}` : `${took}, usually ${formatDuration(check.typicalMs)}`;
}

/** What the estimates rest on, for the hover on a time left. */
export function estimateBasis(pull: JobPullRequest): string {
  const runs = pull.checks.map((c) => c.typicalRuns ?? 0).filter((n) => n > 0);
  if (runs.length === 0) return 'No recent successful runs of these checks to estimate from';
  const low = Math.min(...runs);
  const high = Math.max(...runs);
  return `Median time of each running check over its last ${low === high ? low : `${low} to ${high}`} successful runs; checks run in parallel, so the wait ends with the last`;
}

/**
 * The workflow names worth showing: one that differs from the workflow most
 * checks share, or one that tells two checks of the same name apart.
 */
function workflowsToShow(checks: JobPullCheck[]): (check: JobPullCheck) => boolean {
  const counts = new Map<string, number>();
  for (const check of checks) if (check.workflow) counts.set(check.workflow, (counts.get(check.workflow) ?? 0) + 1);
  const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const names = new Map<string, number>();
  for (const check of checks) names.set(check.name, (names.get(check.name) ?? 0) + 1);
  return (check) => Boolean(check.workflow) && (check.workflow !== common || (names.get(check.name) ?? 0) > 1);
}

function reviewWord(review: JobPullReview): string {
  switch (review) {
    case 'approved': return 'Review approved';
    case 'changes-requested': return 'Changes requested';
    case 'review-required': return 'Review required';
    default: return 'No review required';
  }
}

function CheckRow({ check, now, showWorkflow }: { check: JobPullCheck; now: number; showWorkflow: boolean }): JSX.Element {
  const when = checkWhen(check, now);
  const failing = check.outcome === 'failed' || check.outcome === 'cancelled';
  const body = (
    <>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center" title={OUTCOME_WORD[check.outcome]}>
        <OutcomeIcon outcome={check.outcome} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block break-words text-[13px] leading-5 ${failing ? 'font-medium text-fg' : 'text-fg-2'}`}>{check.name}</span>
        {showWorkflow && <span className="block break-words text-[12px] leading-4 text-fg-3">{check.workflow}</span>}
      </span>
      <span className="shrink-0 text-[12px] leading-5 tabular-nums text-fg-3">{when}</span>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        {check.url && <ArrowUpRight size={13} strokeWidth={2} className="text-fg-3 group-hover:text-sky-200" aria-hidden="true" />}
      </span>
    </>
  );
  const row = 'flex min-w-0 items-start gap-3 px-3.5 py-2';
  return check.url ? (
    <a
      href={check.url}
      target="_blank"
      rel="noreferrer noopener"
      style={{ textDecoration: 'none' }}
      className={`group ${row} hover:bg-white/[0.035]`}
      data-testid="pull-check"
      data-outcome={check.outcome}
      aria-label={`${check.name}: ${OUTCOME_WORD[check.outcome]}, open run on GitHub`}
    >
      {body}
    </a>
  ) : (
    <div className={row} data-testid="pull-check" data-outcome={check.outcome}>{body}</div>
  );
}

/** A folded group of checks (passed, skipped) as one row that opens in place. */
function FoldedChecks({ outcome, checks, now, showWorkflow }: { outcome: 'passed' | 'skipped'; checks: JobPullCheck[]; now: number; showWorkflow: (check: JobPullCheck) => boolean }): JSX.Element | null {
  const [open, setOpen] = useState(false);
  if (checks.length === 0) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full min-w-0 items-center gap-3 px-3.5 py-2 text-left hover:bg-white/[0.035] cursor-pointer"
        data-testid={`pull-checks-${outcome}`}
      >
        <span className="flex h-5 w-4 shrink-0 items-center justify-center"><OutcomeIcon outcome={outcome} /></span>
        <span className="min-w-0 flex-1 text-[13px] leading-5 tabular-nums text-fg-2">{checks.length} {outcome}</span>
        <ChevronDown size={14} strokeWidth={2} className={`shrink-0 text-fg-3 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && checks.map((check) => <CheckRow key={`${check.workflow ?? ''}/${check.name}`} check={check} now={now} showWorkflow={showWorkflow(check)} />)}
    </>
  );
}

export function PullRequestChecks({ pull, now: clock, frozen = false }: { pull: JobPullRequest; now: number; frozen?: boolean }): JSX.Element {
  // An ended wait shows its last read as it was: running checks stop counting at that read.
  const now = frozen ? Math.min(clock, pull.readAt) : clock;
  if (pull.unread) return <UnreadChecks pull={pull} now={clock} frozen={frozen} />;
  const summary = ciWaitSummary(pull, now);
  const checks = [...pull.checks].sort((a, b) => ORDER[a.outcome] - ORDER[b.outcome] || a.name.localeCompare(b.name));
  // What needs a look is listed; passes fold away while anything else is there, skips always.
  const attention = checks.filter((check) => check.outcome !== 'passed' && check.outcome !== 'skipped');
  const passed = checks.filter((check) => check.outcome === 'passed');
  const skipped = checks.filter((check) => check.outcome === 'skipped');
  const listed = attention.length > 0 ? attention : passed;
  const showWorkflow = workflowsToShow(checks);
  return (
    <section data-testid="pull-request-checks">
      {pull.readError && (
        <p className="mb-3 flex items-start gap-2 text-[12.5px] leading-5 text-fg-2" data-testid="pull-read-error">
          <AlertTriangle size={14} strokeWidth={2} className="mt-[3px] shrink-0 text-amber-400" aria-hidden="true" />
          <span className="min-w-0 break-words">Not read since {formatClock(pull.readAt, clock)}: {pull.readError}</span>
        </p>
      )}
      <div className="flex items-baseline justify-between gap-3 pb-1.5">
        <h3 className="text-[13.5px] font-semibold text-fg">{frozen ? `Checks as last read, ${formatClock(pull.readAt, clock)}` : 'Checks'}</h3>
        {summary.failed.length > 0
          ? <span className="text-[13px] font-medium text-rose-300/90" data-testid="pull-failed">{summary.failed[0].name} failed{summary.failed.length > 1 ? `, ${summary.failed.length - 1} more` : ''}</span>
          : !frozen && summary.endsAt
            ? <span className="text-[13px] text-sky-200/90" title={estimateBasis(pull)} data-testid="pull-eta">Ends ~{formatClock(summary.endsAt, now)}</span>
            : null}
      </div>
      {checks.length > 0 && <div className="mb-3"><PullCheckProgress pull={pull} /></div>}
      {checks.length > 0 ? (
        <div className="divide-y divide-line/60 overflow-hidden rounded-[10px] border border-line bg-surface/40">
          {listed.map((check) => <CheckRow key={`${check.workflow ?? ''}/${check.name}`} check={check} now={now} showWorkflow={showWorkflow(check)} />)}
          {attention.length > 0 && <FoldedChecks outcome="passed" checks={passed} now={now} showWorkflow={showWorkflow} />}
          <FoldedChecks outcome="skipped" checks={skipped} now={now} showWorkflow={showWorkflow} />
        </div>
      ) : (
        <p className="text-[13px] text-fg-3">GitHub reports no checks on this commit yet</p>
      )}
      {pull.incomplete && (
        <p className="mt-2 text-[12.5px] text-fg-3" data-testid="pull-incomplete">GitHub sent only the first {pull.checks.length} checks; the rest are unknown, so there is no end time</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px] text-fg-3">
        <span className="inline-flex min-w-0 items-center gap-1.5" data-testid="pull-number">
          {pull.number !== null
            ? <GitPullRequest size={13} strokeWidth={1.9} className="shrink-0" aria-hidden="true" />
            : <Workflow size={13} strokeWidth={1.9} className="shrink-0" aria-hidden="true" />}
          <a href={pull.url} target="_blank" rel="noreferrer noopener" style={{ textDecoration: 'none' }} className="min-w-0 break-all text-fg-2 hover:text-sky-200">
            {pull.repo.split('/')[1] ?? pull.repo} {pull.number !== null ? `#${pull.number}` : 'workflow run'}
          </a>
          {pull.number !== null && <span className="text-fg-3">{reviewWord(pull.review)}{pull.draft ? ', draft' : ''}</span>}
        </span>
        <span className="inline-flex min-w-0 items-center gap-1.5" title={pull.headSha}>
          <GitCommitHorizontal size={13} strokeWidth={1.9} aria-hidden="true" />
          <span className="font-mono">{pull.headSha.slice(0, 7)}</span>
        </span>
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <GitBranch size={13} strokeWidth={1.9} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-all">{pull.branch}</span>
        </span>
        {!frozen && <span>Read from GitHub {formatClock(pull.readAt, clock)}</span>}
      </div>
    </section>
  );
}

/** A matched wait GitHub has never answered for: what it waits on, and why nothing is shown. */
function UnreadChecks({ pull, now, frozen }: { pull: JobPullRequest; now: number; frozen: boolean }): JSX.Element {
  return (
    <section data-testid="pull-request-checks">
      <h3 className="pb-1.5 text-[13.5px] font-semibold text-fg">Checks</h3>
      <p className="flex items-start gap-2 text-[12.5px] leading-5 text-fg-2" data-testid="pull-read-error">
        <AlertTriangle size={14} strokeWidth={2} className="mt-[3px] shrink-0 text-amber-400" aria-hidden="true" />
        <span className="min-w-0 break-words">
          {frozen ? 'GitHub was never read for this wait' : `GitHub could not be read at ${formatClock(pull.readAt, now)}`}: {pull.readError}
        </span>
      </p>
      <a href={pull.url} target="_blank" rel="noreferrer noopener" style={{ textDecoration: 'none' }} className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] text-fg-2 hover:text-sky-200" data-testid="pull-number">
        {pull.number !== null ? <GitPullRequest size={13} strokeWidth={1.9} aria-hidden="true" /> : <Workflow size={13} strokeWidth={1.9} aria-hidden="true" />}
        {pull.repo.split('/')[1] ?? pull.repo} {pull.number !== null ? `#${pull.number}` : 'workflow run'}
      </a>
    </section>
  );
}

/**
 * A pull request's checks as one bar: passed, failed and skipped each their
 * own share, what still runs left as track, so a part-failed run never reads
 * as all red or all green.
 */
export function PullCheckBar({ checks, size = 'row' }: { checks: JobPullCheck[]; size?: 'row' | 'detail' }): JSX.Element {
  const count = (outcomes: JobPullCheckOutcome[]) => checks.filter((check) => outcomes.includes(check.outcome)).length;
  const parts = [
    { key: 'failed', n: count(['failed', 'cancelled']), tone: 'bg-rose-400' },
    { key: 'passed', n: count(['passed']), tone: 'bg-emerald-400/60' },
    { key: 'skipped', n: count(['skipped']), tone: 'bg-fg-3/35' },
  ];
  const total = Math.max(1, checks.length);
  return (
    <span aria-hidden="true" className={`flex w-full overflow-hidden rounded-full bg-line-2 ${size === 'detail' ? 'h-[5px]' : 'h-[3px]'}`} data-testid="pull-check-bar">
      {parts.map((part) => part.n > 0 && <span key={part.key} className={`block h-full ${part.tone}`} style={{ width: `${(part.n / total) * 100}%` }} />)}
    </span>
  );
}

/** The detail's count: checks finished of all, the bar, and one icon and number per kind of result. */
export function PullCheckProgress({ pull }: { pull: JobPullRequest }): JSX.Element {
  const checks = pull.checks;
  const finished = checks.filter((check) => check.outcome !== 'running' && check.outcome !== 'queued').length;
  const tally: Array<[JobPullCheckOutcome, number]> = [
    ['failed', checks.filter((check) => check.outcome === 'failed' || check.outcome === 'cancelled').length],
    ['passed', checks.filter((check) => check.outcome === 'passed').length],
    ['skipped', checks.filter((check) => check.outcome === 'skipped').length],
  ];
  return (
    <div className="flex flex-col gap-2" data-testid="pull-check-progress">
      <div className="flex items-baseline justify-between gap-4 text-[13.5px] tabular-nums text-fg-2">
        <span className="sr-only">{finished} of {checks.length} checks finished</span>
        <span className="flex items-center gap-3 text-[12.5px]">
          {tally.filter(([, n]) => n > 0).map(([outcome, n]) => (
            <span key={outcome} className="inline-flex items-center gap-1" title={`${n} ${outcome}`}>
              <OutcomeIcon outcome={outcome} />
              {n}
            </span>
          ))}
        </span>
      </div>
      <PullCheckBar checks={checks} size="detail" />
    </div>
  );
}
