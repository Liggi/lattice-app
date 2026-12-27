/**
 * Jobs: how every long-running job across Lattice is going (local `lattice
 * run` / `lattice job` work and plugin job providers). Nothing here asks the
 * reader to act: a stall or failure is its agent's to deal with, and what
 * needs the reader goes to Inbox. A list on the left (what runs now, then
 * what finished recently) and the selected job, with where its project
 * stands, on the right. On phone a row opens its job full width.
 */

import { OpenerIcon } from '../Notifications/NotificationsProvider';
import { type JSX, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Cloud, Eye, Layers, PanelLeft, Server, SquareTerminal } from 'lucide-react';
import { isActiveJobState, isService, isWork, type JobRecord, type JobsFeedResponse } from '@/types/jobs';
import { useJobsFeed } from '../../hooks/useJobsFeed';
import { ChoiceChips, type ChoiceChip } from '../shared/ChoiceChips';
import { JobSheets } from '../shared/JobSheets';
import { recordNote, rowReason, troubleFirst } from '../shared/job-summary';
import { ProjectMark } from '../shared/ProjectMark';
import { StageBar } from '../shared/StageBar';
import { BackTo, SearchButton } from '../../navigation/WayAround';
import { LatticeLogo } from '../shared/LatticeLogo';
import '../shared/stepped-list.css';
import { useNow } from '../ConversationView/RunningJobsStrip';
import { JOB_PARAM, JOBS_PLACE_KEY, readJobsPlace, resolveLinkedJob, SOURCE_PARAM, TAB_PARAM, writeJobsPlace } from './job-links';
import { PullCheckBar, estimateBasis } from './PullRequestChecks';
import { ciWaitSummary } from '@/types/ci-checks';
import { countText, etaText, formatClock, formatDuration, jobActivity, jobTitle, InlineConfirm, RunningDetail } from './RunningDetail';

export type JobsTab = 'now' | 'services' | 'finished';

/** Now leads: what runs, with what just finished under it. Finished lists only the ended ones. */
const JOB_TABS: ReadonlyArray<{ id: JobsTab; label: string }> = [
  { id: 'now', label: 'Now' },
  { id: 'services', label: 'Services' },
  { id: 'finished', label: 'Finished' },
];

function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

/** A fixed moment in the fewest characters: `09:52` today, else `4 Dec`. The detail has the full time. */
function shortClock(at: number, now: number): string {
  const d = new Date(at);
  if (d.toDateString() === new Date(now).toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** `wrap`: text that may be long (a check's name) wraps onto more lines instead of running off a phone row. */
type RowFact = { text: string; tone: string; hint?: string; wrap?: boolean };
/** When a job started or last moved: on a phone its name needs the room more, and its page has the time. */
const PAST = 'text-fg-3 max-md:hidden';

/** Top right of a row, always a time: when it should end, else a fixed start or end; never a ticking duration. */
function rowWhen(job: JobRecord, now: number): RowFact {
  if (job.pullRequest && isActiveJobState(job.state)) {
    const endsAt = ciWaitSummary(job.pullRequest, now).endsAt;
    if (endsAt) return { text: `Ends ~${shortClock(endsAt, now)}`, tone: 'text-sky-200/90', hint: estimateBasis(job.pullRequest) };
  }
  if (job.state === 'stalled') {
    if (job.done > 0) return { text: `Moved ${shortClock(job.movedAt, now)}`, tone: PAST, hint: `Last moved ${formatClock(job.movedAt, now)}` };
    return { text: `Started ${shortClock(job.startedAt, now)}`, tone: PAST, hint: `Started ${formatClock(job.startedAt, now)}` };
  }
  if (isActiveJobState(job.state)) {
    if (job.etaAt && job.state === 'working') return { text: `Ends ~${shortClock(job.etaAt, now)}`, tone: 'text-sky-200/90', hint: etaText(job.etaAt, now) };
    return { text: `Started ${shortClock(job.startedAt, now)}`, tone: PAST, hint: `Started ${formatClock(job.startedAt, now)}` };
  }
  const end = job.endedAt ?? job.updatedAt;
  return { text: shortClock(end, now), tone: 'text-fg-3', hint: `Ended ${formatClock(end, now)}` };
}

function progressKind(job: JobRecord): 'stages' | 'items' | 'uncounted' {
  return job.progressKind ?? (job.stages && job.stages.length > 1 ? 'stages' : job.total ? 'items' : 'uncounted');
}

/**
 * Beside the count: what the job is on, what it waits for, why it stalled or
 * how it ended. Blank for a plain run and for Done, which the sheets say.
 */
function rowStatus(job: JobRecord, now: number): RowFact {
  if (job.pullRequest && isActiveJobState(job.state)) {
    const fact = checksStatus(job, now);
    if (fact) return fact;
  }
  const note = recordNote(job);
  if (!note) return { text: '', tone: '' };
  const tone = note.tone === 'failed' ? 'text-[var(--job-failed)]' : note.tone === 'caution' ? 'text-[var(--job-caution)]' : progressKind(job) === 'stages' && job.state === 'working' ? 'text-sky-300/90' : 'text-fg-2';
  return { text: note.text, tone, wrap: true };
}

/**
 * A waiting job's row, from the checks it waits on: a failed check by name
 * as soon as it fails; else the check holding the wait up, with its time
 * left where its recent runs give one, or how long it has run.
 */
function checksStatus(job: JobRecord, now: number): RowFact | null {
  const pull = job.pullRequest!;
  const summary = ciWaitSummary(pull, now);
  if (pull.unread) return { text: 'Checks could not be read', tone: 'font-medium text-amber-300', hint: pull.readError ?? undefined };
  if (summary.stale) return { text: `Checks not read since ${shortClock(pull.readAt, now)}`, tone: 'font-medium text-amber-300', hint: pull.readError ?? undefined };
  const check = summary.holdup;
  if (!check) return null;
  if (summary.failed.length > 0) {
    const more = summary.failed.length - 1;
    return { text: `${check.name} failed${more ? `, ${more} more` : ''}`, tone: 'font-medium text-rose-300/90', wrap: true };
  }
  // Only part of the checks were read: say so rather than name one of them as the holdup.
  if (summary.incomplete) return { text: `Only ${pull.checks.length} checks read`, tone: 'font-medium text-amber-300', hint: 'GitHub sent only the first page of checks; the rest are unknown' };
  if (check.outcome === 'queued') return { text: `${check.name} queued`, tone: 'text-fg-3', wrap: true };
  // The end time on the right is the one coloured mark; without one, how long the check has run.
  if (summary.endsAt || !check.startedAt) return { text: check.name, tone: 'text-fg-3', hint: estimateBasis(pull), wrap: true };
  return { text: `${check.name}, ${formatDuration(now - check.startedAt)} so far`, tone: 'text-fg-3', hint: estimateBasis(pull), wrap: true };
}

function Fact({ fact, testId }: { fact: RowFact; testId: string }): JSX.Element | null {
  if (!fact.text) return null;
  return (
    <span className={`${fact.wrap ? 'min-w-0 [overflow-wrap:anywhere]' : 'inline-flex shrink-0 items-center whitespace-nowrap'} tabular-nums ${fact.tone}`} title={fact.hint} data-testid={testId}>
      {fact.text}
    </span>
  );
}

/** A 3px bar under a running row for stages or CI checks; a counted job's sheets and count already say how far it is. Stage names stay in the detail. */
function rowBar(job: JobRecord): JSX.Element | null {
  if (!isActiveJobState(job.state)) return null;
  const kind = progressKind(job);
  if (job.pullRequest && kind === 'uncounted') {
    // A partial read would draw a bar for only the checks read, so it draws none.
    const pull = job.pullRequest;
    return pull.checks.length > 0 && !pull.incomplete && !pull.unread ? <PullCheckBar checks={pull.checks} /> : null;
  }
  if (kind === 'stages' && job.stages) return <StageBar stages={job.stages} barOnly />;
  return null;
}

/**
 * What the row's second line names. `none` inside a project's own section,
 * whose header names it; `session` under Sessions, where each
 * session's name tells them apart; `activity` under a provider's own section
 * (a run no session started), whose header names the provider; `project` where rows from many projects
 * mix (Recently finished, the Finished tab), with the project's small mark
 * beside its name.
 */
type RowOwner = 'none' | 'session' | 'activity' | 'project';

function OwnerLine({ job }: { job: JobRecord }): JSX.Element {
  if (!job.project) return <span className="min-w-0 break-words text-fg-3">{job.providerLabel}</span>;
  return (
    <span className="flex min-w-0 items-start gap-1.5 text-fg-2/80">
      <span className="mt-[1px]"><ProjectMark seed={job.project.id} kind={job.project.kind} size={14} bare /></span>
      <span className="min-w-0 break-words">{job.project.name}</span>
    </span>
  );
}

/**
 * One row: the job as sheets (`JobSheets.tsx`), the title with when on the
 * right, then the owner, then how far it is and how it is getting on, then a
 * hairline bar only for stages or CI checks. A row
 * with nothing for its second line is one line, centred on its sheets.
 */
function JobRow({ job, now, selected, owner, onSelect }: {
  job: JobRecord;
  now: number;
  selected: boolean;
  owner: RowOwner;
  onSelect: () => void;
}): JSX.Element {
  const quiet = !isActiveJobState(job.state);
  const title = jobTitle(job);
  const bar = rowBar(job);
  const status = rowStatus(job, now);
  const activity = quiet ? null : rowReason(jobActivity(job));
  // A session nothing has named yet gives a reader nothing to go by.
  const ownerEl = owner === 'project'
    ? <OwnerLine job={job} />
    : owner === 'session' && !job.project?.untitled
      ? <span className="min-w-0 break-words text-fg-3">{job.project?.name ?? job.providerLabel}</span>
      : null;
  const facts = [
    // A counted job says how far it is in numbers beside its sheets, while it runs.
    !quiet && progressKind(job) === 'items' && job.total
      && <span key="count" className="shrink-0 whitespace-nowrap tabular-nums text-fg" data-testid="job-row-count">{countText(job.done, job.total)}</span>,
    status.text && status.text !== activity && <Fact key="status" fact={status} testId="job-row-status" />,
    activity && <span key="activity" className="min-w-0 break-words text-fg-2" data-testid="job-row-activity">{activity}</span>,
  ].filter(Boolean);
  const single = !ownerEl && facts.length === 0 && !bar;
  return (
    <button
      type="button"
      data-job-row={job.id}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
      className={`stepped-row stepped-pad flex w-full min-w-0 gap-3 px-3.5 text-left transition-colors cursor-pointer ${single ? 'items-center py-2.5' : 'items-start py-3'} ${
        selected ? '' : 'hover:bg-white/[0.035]'
      }`}
    >
      {job.service
        ? <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center"><Server size={17} strokeWidth={1.8} className="text-fg-3" aria-hidden="true" /></span>
        : <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center"><JobSheets done={job.done} total={job.total} state={job.state} width={35} /></span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline justify-between gap-3">
          <span className={`min-w-0 break-words text-[13.5px] font-medium leading-[19px] ${quiet ? 'text-fg-2' : 'text-fg'}`}>{title}</span>
          <span className="text-[12px] leading-[19px]"><Fact fact={rowWhen(job, now)} testId="job-row-when" /></span>
        </span>
        {(ownerEl || facts.length > 0) && (
          <span className={`mt-[3px] flex min-w-0 text-[12.5px] leading-[17px] ${quiet ? 'items-baseline justify-between gap-3' : 'flex-col gap-[3px]'}`}>
            {ownerEl}
            {facts.length > 0 && <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">{facts}</span>}
          </span>
        )}
        {bar && <span className="mt-2 block w-full">{bar}</span>}
      </span>
    </button>
  );
}

/**
 * A script watching several jobs: an eye instead of a cube, since it is not
 * work of its own, and how many jobs it watches on its second line.
 */
function WatcherRow({ watcher, now, selected, onSelect }: {
  watcher: JobRecord;
  now: number;
  selected: boolean;
  onSelect: () => void;
}): JSX.Element {
  const count = watcher.watches?.length ?? 0;
  return (
    <button
      type="button"
      data-job-row={watcher.id}
      data-watcher-row
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
      className={`stepped-row stepped-pad flex w-full min-w-0 items-start gap-3 px-3.5 py-3 text-left transition-colors cursor-pointer ${selected ? '' : 'hover:bg-white/[0.035]'}`}
    >
      <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center">
        <Eye size={18} strokeWidth={1.8} className="text-fg-3" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline justify-between gap-3">
          <span className="min-w-0 break-words text-[13.5px] font-medium leading-[19px] text-fg-2">{jobTitle(watcher)}</span>
          <span className="text-[12px] leading-[19px]"><Fact fact={rowWhen(watcher, now)} testId="job-row-when" /></span>
        </span>
        <span className="mt-[2px] text-[12px] leading-[16px] text-fg-3">{count} linked {count === 1 ? 'job' : 'jobs'}</span>
      </span>
    </button>
  );
}

function ServiceRow({ job, now, selected, onSelect, onStop }: {
  job: JobRecord;
  now: number;
  selected: boolean;
  onSelect: () => void;
  onStop?: (id: string) => Promise<void>;
}): JSX.Element {
  return (
    <div className={`flex flex-wrap items-center gap-x-3 px-3.5 ${selected ? 'bg-white/[0.055]' : 'hover:bg-white/[0.035]'}`}>
      <button
        type="button"
        data-job-row={job.id}
        data-service-row
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        className="flex min-w-0 flex-[1_1_200px] flex-col gap-1 py-3 text-left cursor-pointer"
      >
        <span className="w-full break-words text-[13.5px] font-medium leading-[19px] text-fg">{jobTitle(job)}</span>
        <span className="flex w-full flex-wrap items-baseline justify-between gap-x-2 text-[12px] leading-[16px] text-fg-3">
          <OwnerLine job={job} />
          <span className="max-w-full break-words">{job.message || rowWhen(job, now).text}</span>
        </span>
      </button>
      {job.canStop && onStop && (
        <div className="ml-auto py-2">
          <InlineConfirm verb="Stop" question="Stop this service?" onConfirm={() => onStop(job.id)} />
        </div>
      )}
    </div>
  );
}

/** A group's heading: louder than its rows, its project's mark leading when it has one, a hairline to the edge. */
function GroupHeading({ heading, project, sectionKey }: { heading: string; project?: { id: string; kind?: 'project' | 'session' }; sectionKey?: string }): JSX.Element {
  return (
    <div className="flex items-start gap-2.5 px-1 pb-2.5" data-section={sectionKey}>
      {project && <ProjectMark seed={project.id} kind={project.kind} size={20} />}
      <h2 className="min-w-0 break-words text-[13.5px] font-semibold leading-5 text-fg">{heading}</h2>
      <span aria-hidden="true" className="mt-[10px] h-px min-w-6 flex-1 bg-line" />
    </div>
  );
}

interface JobGroupSection {
  key: string;
  heading: string;
  items: JobRecord[];
  owner: RowOwner;
  /** A project's own section: its mark leads the heading. */
  project?: { id: string; kind?: 'project' | 'session' };
  /** More ended jobs than Now shows: the rest are on Finished. */
  more?: boolean;
  /** Scripts watching several jobs, listed apart from the work and not counted. */
  watchers?: boolean;
  services?: boolean;
}

/** Now is about what runs: the last few endings under it, the rest one tap away on Finished. */
const RECENT_ON_NOW = 3;

/** Whether a tab lists the job: Now lists what runs and the last few endings, Finished every ending. */
export function tabLists(jobs: readonly JobRecord[], job: JobRecord, tab: JobsTab): boolean {
  if (tab === 'finished') return !isActiveJobState(job.state);
  if (tab === 'services') return isService(job) && isActiveJobState(job.state);
  if (isService(job)) return false;
  if (isActiveJobState(job.state)) return true;
  return jobs
    .filter((other) => !isService(other) && !isActiveJobState(other.state))
    .sort((x, y) => (y.endedAt ?? y.updatedAt) - (x.endedAt ?? x.updatedAt))
    .slice(0, RECENT_ON_NOW)
    .some((other) => other.id === job.id);
}

const stalledFirst = (jobs: readonly JobRecord[]): JobRecord[] => troubleFirst(jobs, (job) => job.state === 'stalled');

const ownProject = (job: JobRecord) => (job.project && job.project.kind !== 'session' ? job.project : null);

/** A provider's run that no Lattice session or project started, such as a scan begun in Runbox itself. */
const unlinkedRemote = (job: JobRecord) => job.provider !== 'local' && !job.project && !job.session;

const SOURCE_LOOK: Record<string, Pick<ChoiceChip, 'icon' | 'tone'>> = {
  all: { icon: Layers, tone: 'neutral' },
  local: { icon: SquareTerminal, tone: 'sand' },
};

function SourceFilter({ providers, providerFilter, onSelectProvider }: {
  providers: Array<{ id: string; label: string }>;
  providerFilter: string;
  onSelectProvider: (id: string) => void;
}): JSX.Element {
  const options: ChoiceChip[] = [{ id: 'all', label: 'All' }, ...providers].map((p) => ({
    ...p,
    ...(SOURCE_LOOK[p.id] ?? { icon: Cloud, tone: 'sky' as const }),
  }));
  return <ChoiceChips label="Filter by source" options={options} value={providerFilter} onChange={onSelectProvider} />;
}

export function RunningHeader({
  sidebarOpen,
  onToggleSidebar,
  providers,
  providerFilter,
  onSelectProvider,
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  tab?: JobsTab;
  onSelectTab?: (tab: JobsTab) => void;
  providers: Array<{ id: string; label: string }>;
  providerFilter: string;
  onSelectProvider: (id: string) => void;
}): JSX.Element {
  return (
    <div className="@container/header flex h-[52px] flex-shrink-0 items-center gap-1 border-b border-line bg-bg px-4 sm:gap-2.5">
      {!sidebarOpen && (
        <>
          <button type="button" onClick={onToggleSidebar} aria-label="Open sessions sidebar" className="flex h-10 w-10 items-center justify-center ui-icon-btn touch-manipulation sm:hidden">
            <OpenerIcon><PanelLeft size={20} /></OpenerIcon>
          </button>
          <button type="button" onClick={onToggleSidebar} aria-label="Open sessions sidebar" className="hidden p-1.5 ui-icon-btn sm:block">
            <OpenerIcon><PanelLeft size={18} /></OpenerIcon>
          </button>
          <span className="hidden items-center gap-2 @min-[1040px]/header:flex" aria-label="Lattice">
            <LatticeLogo size={24} interactive={true} colorScheme="gradient" />
            <span className="wordmark text-[15px] text-white">lattice</span>
          </span>
          <SearchButton />
        </>
      )}
      <h1 className="text-[15px] text-fg">Jobs</h1>
      {providers.length > 1 && (
        <div className="ml-auto hidden md:block">
          <SourceFilter providers={providers} providerFilter={providerFilter} onSelectProvider={onSelectProvider} />
        </div>
      )}
      <BackTo />
    </div>
  );
}

/** Jobs: the header, a list of jobs on the left and the selected job on the right, as Inbox lays out. Phone opens a job full width. */
export function RunningShell({
  sidebarOpen,
  onToggleSidebar,
  feed,
  tab,
  onSelectTab,
  providers,
  providerFilter,
  onSelectProvider,
  onStop,
  initialSelectedId,
  selectedId: controlledSelectedId,
  onSelect,
  openId: controlledOpenId,
  onOpenJob,
  onCloseJob,
  notice = null,
  initialScrollTop = 0,
  onScrollTop,
  testId = 'running-page',
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  feed: JobsFeedResponse | null;
  tab: JobsTab;
  onSelectTab: (tab: JobsTab) => void;
  providers: Array<{ id: string; label: string }>;
  providerFilter: string;
  onSelectProvider: (id: string) => void;
  onStop?: (jobId: string) => Promise<void>;
  initialSelectedId?: string | null;
  /** The selected job, when the page owns it (Jobs keeps it in its saved place and in links). */
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Phone: the job open full width, when the page owns it (a `?job=` link). */
  openId?: string | null;
  onOpenJob?: (id: string) => void;
  onCloseJob?: () => void;
  /** One quiet line over the list, such as a linked job that is no longer listed. */
  notice?: string | null;
  initialScrollTop?: number;
  onScrollTop?: (top: number) => void;
  emptyFallback?: string;
  testId?: string;
}): JSX.Element {
  const now = useNow(30_000);
  const [ownSelectedId, setOwnSelectedId] = useState<string | null>(initialSelectedId ?? null);
  const selectedId = controlledSelectedId !== undefined ? controlledSelectedId : ownSelectedId;
  const setSelectedId = useCallback((id: string) => {
    if (onSelect) onSelect(id);
    else setOwnSelectedId(id);
  }, [onSelect]);
  // Phone: the job opened full width over the list.
  const [ownOpenId, setOwnOpenId] = useState<string | null>(null);
  const openId = controlledOpenId !== undefined ? controlledOpenId : ownOpenId;
  const listRef = useRef<HTMLDivElement | null>(null);
  // Where the list was scrolled, kept while a phone shows one job over it (a hidden list reads as 0).
  const scrollTop = useRef(initialScrollTop);

  const filtered = useMemo(
    () => (feed ? (providerFilter === 'all' ? feed.jobs : feed.jobs.filter((job) => job.provider === providerFilter)) : []),
    [feed, providerFilter],
  );

  const sections = useMemo<JobGroupSection[]>(() => {
    // Stalled stays in Running: amber on its row, its agent already told.
    const live = filtered
      .filter((job) => isActiveJobState(job.state))
      .sort((a, b) => b.startedAt - a.startedAt);
    const running = live.filter(isWork);
    const watching = live.filter((job) => !isWork(job) && !isService(job));
    const services = live.filter(isService);
    const finished = filtered
      .filter((job) => !isActiveJobState(job.state))
      .sort((a, b) => (b.endedAt ?? b.updatedAt) - (a.endedAt ?? a.updatedAt));

    const out: JobGroupSection[] = [];
    if (tab === 'services') {
      if (services.length > 0) out.push({ key: 'services', heading: 'Services', owner: 'project', items: services, services: true });
      return out;
    }
    if (tab === 'now') {
      // Projects with work running, the most recently started first; their sections hold running work only.
      const byProject = new Map<string, JobRecord[]>();
      for (const job of running) {
        const p = ownProject(job);
        if (p) byProject.set(p.id, [...(byProject.get(p.id) ?? []), job]);
      }
      for (const [id, active] of byProject) {
        const p = ownProject(active[0])!;
        out.push({ key: `project:${id}`, heading: p.name, project: { id, kind: p.kind }, owner: 'none', items: stalledFirst(active) });
      }
      const sessions = running.filter((job) => !ownProject(job) && !unlinkedRemote(job));
      if (sessions.length > 0) out.push({ key: 'sessions', heading: 'Sessions', owner: 'session', items: stalledFirst(sessions) });
      // Runs no session started (a scan begun in Runbox itself) sit under their provider, not Sessions.
      const byProvider = new Map<string, JobRecord[]>();
      for (const job of running) {
        if (unlinkedRemote(job)) byProvider.set(job.provider, [...(byProvider.get(job.provider) ?? []), job]);
      }
      for (const [provider, unlinked] of byProvider) {
        out.push({ key: `provider:${provider}`, heading: unlinked[0].providerLabel, owner: 'activity', items: unlinked });
      }
      // Scripts watching several runs: findable, but apart from the work they watch.
      if (watching.length > 0) out.push({ key: 'watching', heading: 'Watching', owner: 'activity', items: watching, watchers: true });
      // Every ending sits together at the bottom, each row naming its project, so no header above reads as part-finished.
      const recentWork = finished.filter((job) => !isService(job));
      const recent = recentWork.slice(0, RECENT_ON_NOW);
      if (recent.length > 0) out.push({ key: 'recent', heading: 'Recently finished', owner: 'project', items: recent, more: recentWork.length > recent.length });
      return out;
    }
    const today = new Date(now).toDateString();
    const yesterday = new Date(now - 24 * 60 * 60_000).toDateString();
    for (const job of finished) {
      const d = new Date(job.endedAt ?? job.updatedAt);
      const label = d.toDateString() === today ? 'Today' : d.toDateString() === yesterday ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      const last = out.at(-1);
      if (last?.key === `day:${label}`) last.items.push(job);
      else out.push({ key: `day:${label}`, heading: label, owner: 'project', items: [job] });
    }
    return out;
  }, [filtered, tab, now]);

  const flatRows = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  // The selected job stays selected while it moves out of the tab (a running job that ends); one
  // no longer listed at all falls to the first row, unless a link asked for it, which says so instead.
  const current = flatRows.find((job) => job.id === selectedId)
    ?? (selectedId ? filtered.find((job) => job.id === selectedId) : undefined)
    ?? (notice ? null : flatRows[0] ?? null);
  const openFromDetail = useCallback((id: string) => {
    if (!isDesktop()) {
      if (onOpenJob) return onOpenJob(id);
      setOwnOpenId(id);
    }
    setSelectedId(id);
  }, [onOpenJob, setSelectedId]);
  const detailLinks = (job: JobRecord) => {
    const all = feed?.jobs ?? [];
    const watched = job.watches ? all.filter((j) => job.watches!.includes(j.id)) : [];
    return {
      watchedRows: watched.length > 0 ? (
        <section>
          <GroupHeading heading="Linked jobs" />
          <div className="stepped-panel divide-y divide-line/60 overflow-hidden rounded-[12px] border border-line bg-surface/50">
            {watched.map((j) => (
              <JobRow key={j.id} job={j} now={now} selected={false} owner="none" onSelect={() => openFromDetail(j.id)} />
            ))}
          </div>
        </section>
      ) : undefined,
      watchedBy: all.filter((w) => w.watches?.includes(job.id) && isActiveJobState(w.state)),
      onOpen: openFromDetail,
    };
  };
  const opened = openId ? flatRows.find((job) => job.id === openId) ?? filtered.find((job) => job.id === openId) ?? null : null;

  // The list's place comes back once there are rows to scroll, and again when a phone closes a job.
  // A step of history with a place of its own (Back from a job a phone opened) brings that place.
  const listShown = Boolean(feed) && !opened;
  const adopted = useRef(initialScrollTop);
  useLayoutEffect(() => {
    if (adopted.current !== initialScrollTop) {
      adopted.current = initialScrollTop;
      scrollTop.current = initialScrollTop;
    }
    if (listShown && listRef.current) listRef.current.scrollTop = scrollTop.current;
  }, [listShown, initialScrollTop]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target) || !isDesktop()) return;
      if (!flatRows.length) return;
      const at = Math.max(0, flatRows.findIndex((item) => item.id === current?.id));
      if (event.key === 'j' || event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedId(flatRows[Math.min(flatRows.length - 1, at + 1)].id);
      } else if (event.key === 'k' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedId(flatRows[Math.max(0, at - 1)].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flatRows, current, setSelectedId]);

  // Only when the selection changes, so a refresh of the feed does not pull the list back to it, and
  // only beside the list: a phone shows the job over the list, which keeps its own place.
  const currentId = current?.id;
  useEffect(() => {
    if (currentId && isDesktop()) listRef.current?.querySelector(`[data-job-row="${CSS.escape(currentId)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [currentId]);

  const tabClass = (on: boolean): string =>
    `relative flex items-center py-2.5 text-[13px] transition-colors cursor-pointer ${
      on ? 'font-medium text-fg after:absolute after:inset-x-0 after:-bottom-px after:h-[1.5px] after:bg-fg/80' : 'text-fg-3 hover:text-fg-2'
    }`;

  return (
    <div className={`relative flex h-full min-w-0 flex-1 flex-col overflow-hidden ${sidebarOpen ? 'hidden md:flex' : ''}`} data-testid={testId}>
      <div className={opened ? 'hidden md:block' : ''}>
      <RunningHeader
        sidebarOpen={sidebarOpen}
        onToggleSidebar={onToggleSidebar}
        providers={providers}
        providerFilter={providerFilter}
        onSelectProvider={onSelectProvider}
      />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1">
        <div className={`${opened ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col md:w-[410px] md:border-r md:border-line lg:w-[440px]`}>
          <div className="flex items-center gap-5 border-b border-line/60 px-[18px] md:px-[22px]" role="tablist" aria-label="Job status">
            {JOB_TABS.map(({ id, label }) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onSelectTab(id)} className={tabClass(tab === id)}>
                {label}
              </button>
            ))}
          </div>
          {providers.length > 1 && (
            <div className="border-b border-line/60 px-3 py-2 md:hidden">
              <SourceFilter providers={providers} providerFilter={providerFilter} onSelectProvider={onSelectProvider} />
            </div>
          )}
          <div
            ref={listRef}
            onScroll={(event) => {
              scrollTop.current = event.currentTarget.scrollTop;
              onScrollTop?.(scrollTop.current);
            }}
            className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 md:px-4"
            data-testid="running-list"
          >
            {notice && (
              <div className="px-3 pt-3 text-[13px] text-fg-3" role="status" data-testid="running-notice">{notice}</div>
            )}
            {feed?.warnings.map((w) => (
              <div key={w.provider} className="flex items-start gap-2 px-3 pt-3 text-[12.5px] text-fg-3">
                <AlertTriangle size={14} strokeWidth={2} className="mt-0.5 shrink-0 text-amber-400" aria-hidden="true" />
                <span className="min-w-0 break-words">{w.providerLabel}: {w.message}</span>
              </div>
            ))}
            {feed && sections.length === 0 && (
              <div className="px-3 py-4 text-[13.5px] text-fg-3">
                {tab === 'services' ? 'No services running' : tab === 'now' ? 'Nothing running or finished in the last 24 hours' : 'No finished jobs in the last 24 hours'}
              </div>
            )}
            {sections.map((section) => (
              <section key={section.key} className="pt-5">
                {!section.services && <GroupHeading heading={section.heading} project={section.project} sectionKey={section.key} />}
                <div className="stepped-panel divide-y divide-line/60 overflow-hidden rounded-[12px] border border-line bg-surface/50">
                  {section.items.map((job) => section.services ? (
                    <ServiceRow
                      onStop={onStop}
                      key={job.id}
                      job={job}
                      now={now}
                      selected={job.id === current?.id}
                      onSelect={() => {
                        if (!isDesktop() && onOpenJob) return onOpenJob(job.id);
                        if (!isDesktop()) setOwnOpenId(job.id);
                        setSelectedId(job.id);
                      }}
                    />
                  ) : section.watchers ? (
                    <WatcherRow
                      key={job.id}
                      watcher={job}
                      now={now}
                      selected={job.id === current?.id}
                      onSelect={() => {
                        if (!isDesktop() && onOpenJob) return onOpenJob(job.id);
                        if (!isDesktop()) setOwnOpenId(job.id);
                        setSelectedId(job.id);
                      }}
                    />
                  ) : (
                    <JobRow
                      key={job.id}
                      job={job}
                      now={now}
                      selected={job.id === current?.id}
                      owner={section.owner}
                      onSelect={() => {
                        // A page that opens jobs itself selects the job as it opens it.
                        if (!isDesktop() && onOpenJob) return onOpenJob(job.id);
                        if (!isDesktop()) setOwnOpenId(job.id);
                        setSelectedId(job.id);
                      }}
                    />
                  ))}
                </div>
                {section.more && (
                  <button
                    type="button"
                    onClick={() => onSelectTab('finished')}
                    className="mt-2.5 px-1 text-[12.5px] text-fg-3 hover:text-accent cursor-pointer"
                  >
                    See all finished
                  </button>
                )}
              </section>
            ))}
          </div>
        </div>
        {opened && (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto md:hidden" data-testid="running-phone-detail">
            <button
              type="button"
              onClick={() => (onCloseJob ? onCloseJob() : setOwnOpenId(null))}
              className="flex h-11 shrink-0 items-center gap-1.5 self-start px-4 text-[13.5px] text-fg-2 hover:text-fg cursor-pointer"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Jobs
            </button>
            <RunningDetail
              key={opened.id}
              job={opened}
              now={now}
              onStop={onStop}
              {...detailLinks(opened)}
            />
          </div>
        )}
        <aside className="hidden min-w-0 flex-1 overflow-y-auto bg-bg-2/60 md:flex" aria-label="Job details">
          {current && (
            <RunningDetail
              key={current.id}
              job={current}
              now={now}
              onStop={onStop}
              {...detailLinks(current)}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

export function RunningPage({
  sidebarOpen,
  onToggleSidebar,
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}): JSX.Element {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  // Jobs keeps its place in the address, replaced as it changes (as Inbox does): the job, the tab
  // when it is Finished, and the source when it is not All.
  const jobParam = searchParams.get(JOB_PARAM);
  const requestedTab = searchParams.get(TAB_PARAM);
  const tab: JobsTab = requestedTab === 'finished' || requestedTab === 'services' ? requestedTab : 'now';
  const providerFilter = searchParams.get(SOURCE_PARAM) ?? 'all';
  // A job a link asked for stays listed after the feed's day while Jobs is open.
  const [keepId, setKeepId] = useState<string | null>(jobParam);
  const [missing, setMissing] = useState(false);
  // The link last checked against the feed; one Jobs writes itself is already in view.
  const [checked, setChecked] = useState<string | null>(null);
  const { data, isLoading, error, refresh } = useJobsFeed({ active: true, keepId: keepId ?? jobParam });

  const go = useCallback((next: { job?: string | null; tab?: JobsTab; source?: string }, opts: { push?: boolean; state?: unknown } = {}) => {
    const params = new URLSearchParams(location.search);
    const set = (key: string, value: string | null) => (value ? params.set(key, value) : params.delete(key));
    if (next.job !== undefined) set(JOB_PARAM, next.job);
    if (next.tab !== undefined) set(TAB_PARAM, next.tab === 'now' ? null : next.tab);
    if (next.source !== undefined) set(SOURCE_PARAM, next.source === 'all' ? null : next.source);
    const search = params.toString();
    void navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: !opts.push, state: opts.state });
  }, [location.pathname, location.search, navigate]);

  // A bare /running (the sidebar) comes back to where Jobs was left.
  useEffect(() => {
    if (location.search) return;
    const saved = readJobsPlace();
    if (!saved) return;
    const open = saved.open && !isDesktop();
    if (!isDesktop() && !open) {
      if (saved.tab !== 'now' || saved.source !== 'all') go({ tab: saved.tab, source: saved.source });
      return;
    }
    if (saved.selectedId) setChecked(saved.selectedId);
    go({ job: saved.selectedId, tab: saved.tab, source: saved.source });
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A link names a job: show it under the tab and source that list it (a phone opens it), the job
  // it was folded into for an earlier attempt, or, when it is no longer listed, nothing and a line saying so.
  useEffect(() => {
    if (!jobParam || !data || checked === jobParam) return;
    setChecked(jobParam);
    const job = resolveLinkedJob(data.jobs, jobParam);
    if (!job) {
      setMissing(true);
      go({ job: null });
      return;
    }
    setMissing(false);
    setKeepId(jobParam);
    const nextTab = tabLists(data.jobs, job, tab) ? tab
      : !isActiveJobState(job.state) ? 'finished' : isService(job) ? 'services' : 'now';
    const nextSource = providerFilter === 'all' || providerFilter === job.provider ? providerFilter : 'all';
    if (job.id !== jobParam || nextTab !== tab || nextSource !== providerFilter) {
      setChecked(job.id);
      go({ job: job.id, tab: nextTab, source: nextSource });
    }
  }, [jobParam, data, tab, providerFilter, go, checked]);

  // On a phone the job in the address is open full width over the list.
  const openId = jobParam && !isDesktop() && checked === jobParam ? jobParam : null;

  // The list's scroll belongs to this step of history, so Back returns to the same rows. Keyed on the
  // router's history index, which an in-place update of the address keeps (its location key does not).
  const historyIdx = (typeof window !== 'undefined' ? (window.history.state as { idx?: number } | null)?.idx : undefined);
  const scrollKey = `${JOBS_PLACE_KEY}:scroll:${historyIdx ?? location.key}`;
  const initialScrollTop = useMemo(() => Number(sessionStorage.getItem(scrollKey)) || (location.search ? 0 : readJobsPlace()?.scrollTop ?? 0), [scrollKey, location.search]);
  const scrollTop = useRef(initialScrollTop);
  const save = useCallback((top?: number) => {
    if (top !== undefined) {
      scrollTop.current = top;
      try { sessionStorage.setItem(scrollKey, String(Math.round(top))); } catch { /* the place is a convenience */ }
    }
    writeJobsPlace({ tab, source: providerFilter, selectedId: jobParam, open: Boolean(openId), scrollTop: scrollTop.current });
  }, [tab, providerFilter, jobParam, openId, scrollKey]);
  useEffect(() => save(), [save]);

  const select = useCallback((id: string) => {
    setMissing(false);
    setChecked(id);
    // A phone opens a row as a step of its own, so Back returns to the list.
    if (isDesktop()) go({ job: id });
    else go({ job: id }, { push: true, state: { jobsList: true } });
  }, [go]);
  const selectTab = useCallback((next: JobsTab) => {
    setMissing(false);
    go({ tab: next, job: null });
  }, [go]);
  const closeJob = useCallback(() => {
    if ((location.state as { jobsList?: boolean } | null)?.jobsList) void navigate(-1);
    else go({ job: null });
  }, [location.state, navigate, go]);

  const providers = useMemo(() => {
    const map = new Map<string, string>();
    for (const job of data?.jobs ?? []) {
      if (!map.has(job.provider)) map.set(job.provider, job.providerLabel);
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [data]);

  const handleStop = useCallback(async (jobId: string) => {
    const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ why: 'Stopped from Jobs' }),
    });
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
    refresh();
  }, [refresh]);

  if (!data) {
    return (
      <div
        className={`flex h-full min-w-0 flex-1 flex-col overflow-hidden ${sidebarOpen ? 'hidden md:flex' : ''}`}
        data-testid="running-page"
      >
        <RunningHeader
          sidebarOpen={sidebarOpen}
          onToggleSidebar={onToggleSidebar}
          providers={providers}
          providerFilter={providerFilter}
          onSelectProvider={(id) => go({ source: id })}
        />
        <div className="mx-auto w-full max-w-[960px] px-4 pt-6 text-[13.5px] text-fg-3 sm:px-8">
          {isLoading ? '' : error ? `Could not load jobs: ${error instanceof Error ? error.message : String(error)}` : 'No active or recent jobs'}
        </div>
      </div>
    );
  }

  return (
    <RunningShell
      sidebarOpen={sidebarOpen}
      onToggleSidebar={onToggleSidebar}
      feed={data}
      tab={tab}
      onSelectTab={selectTab}
      providers={providers}
      providerFilter={providerFilter}
      onSelectProvider={(id) => { setMissing(false); go({ source: id }); }}
      onStop={handleStop}
      selectedId={jobParam}
      onSelect={select}
      openId={openId}
      onOpenJob={select}
      onCloseJob={closeJob}
      notice={missing ? 'That job is no longer listed' : null}
      initialScrollTop={initialScrollTop}
      onScrollTop={save}
      testId="running-page"
    />
  );
}
