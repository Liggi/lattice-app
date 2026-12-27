/**
 * Unified job contract shared across core Lattice (local `lattice run` / `lattice job`
 * watchers), plugin job providers, the `/api/jobs` route, and
 * the `Running now` UI.
 *
 * Lifecycle states align with MCP Tasks (`working`, `waiting`, `completed`,
 * `failed`, `cancelled`) plus Lattice's explicit `starting` and `stalled` states
 * so every surface tells the truth without inventing ad-hoc status strings.
 */

import type { ProjectContext, ProjectRef, ProjectTrackStep } from './project-context.js';

/** A job label is one line in a narrow panel; the server refuses longer ones. */
export const MAX_JOB_LABEL = 80;

/** Why a label can't be used, or null when it fits. Checked before a job starts so the CLI fails fast. */
export function jobLabelProblem(label: string): string | null {
  if (label.length <= MAX_JOB_LABEL) return null;
  return `the label is ${label.length} characters; keep it to ${MAX_JOB_LABEL} (it is one line in a narrow panel). Put the longer explanation in --why.`;
}

export type JobLifecycleState =
  | 'starting'
  | 'working'
  | 'waiting'
  | 'stalled'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** The project or session that owns a job (`project-context.ts`). */
export type JobProjectRef = ProjectRef;

export interface JobDetailViewRef {
  pluginId: string;
  view: string;
  payload?: unknown;
}

export interface JobStageStep {
  name: string;
  status: 'done' | 'active' | 'pending';
}

/** One step of the owning project's Track, as the Project panel draws it. */
export type JobTrackStep = ProjectTrackStep;

/** Where the job's project stands, so Jobs orients without opening the project. */
export type JobProjectContext = ProjectContext;

/**
 * How progress is measured: real items counted (`items`), named stages with
 * no item count (`stages`), or nothing counted at all (`uncounted`, a timer
 * or a polling script). The UI draws a count only for `items`.
 */
export type JobProgressKind = 'items' | 'stages' | 'uncounted';

/** A local polling script folded into the job it watches. */
export interface JobWatcher {
  id: string;
  label: string;
  /** The session that started the script. */
  session: string;
  state: JobLifecycleState;
  canStop: boolean;
  startedAt: number;
  endedAt?: number | null;
  command?: string | null;
  logTail?: string[];
}

/** A failed run a later run of the same work took over, kept on the later run. */
export interface JobEarlierAttempt {
  id: string;
  label: string;
  done: number;
  total: number | null;
  /** Why it failed, in a word or two ("Timed out"), when known. */
  reason: string | null;
  startedAt: number;
  endedAt?: number | null;
}

/**
 * One check on a pull request's head commit, bucketed as `gh pr checks`
 * buckets it: a check run's conclusion, or a commit status's state.
 */
export type JobPullCheckOutcome = 'passed' | 'failed' | 'cancelled' | 'skipped' | 'running' | 'queued';

export interface JobPullCheck {
  name: string;
  /** The Actions workflow it belongs to, when it is a check run from one. */
  workflow?: string | null;
  outcome: JobPullCheckOutcome;
  /** The run's page on GitHub (an https github.com link or the status's own target). */
  url?: string | null;
  startedAt?: number | null;
  completedAt?: number | null;
  /** How long this check usually takes: the median of `typicalRuns` recent successful runs of it. */
  typicalMs?: number | null;
  typicalRuns?: number;
}

/** Whether the pull request's review lets it merge; kept apart from its checks. */
export type JobPullReview = 'approved' | 'changes-requested' | 'review-required' | null;

/** The pull request (or workflow run's commit) a job waits on, read from GitHub for its current head commit. */
export interface JobPullRequest {
  /** `owner/name`. */
  repo: string;
  /** Null when the job waits on a workflow run rather than a pull request. */
  number: number | null;
  url: string;
  branch: string;
  /** The head commit the checks belong to. */
  headSha: string;
  /** When Lattice first saw this head commit: the push, to within one read. */
  headSeenAt: number;
  draft: boolean;
  review: JobPullReview;
  /** The latest run of each check on the head commit. */
  checks: JobPullCheck[];
  /** When GitHub last answered for this pull request. */
  readAt: number;
  /** Why the latest read failed, when the checks shown are from an earlier one. */
  readError?: string | null;
  /** Only the first page of checks could be read; such a read is never a pass, and gives no end time. */
  incomplete?: boolean;
  /** GitHub has never answered for this wait: `readError` says why, and there are no checks, commit or branch yet. */
  unread?: boolean;
}

export interface JobRecord {
  /** Globally unique job id across providers, e.g. `local:<session>:<label>` or `ci-runner:<id>`. */
  id: string;
  /** Provider id: `'local'` for Lattice-watched/managed jobs, or a plugin id such as `'ci-runner'`. */
  provider: string;
  /** Plain-English provider label shown in filters and provenance (`Local`, `CI runner`). */
  providerLabel: string;
  /** Plain-English title of what the job is doing; for a local job, also its identity. */
  label: string;
  /** A title shown in place of the label, set on a running local job; the label stays its identity. */
  title?: string | null;
  state: JobLifecycleState;
  /** Short plain-English reason when stalled, failed, cancelled, or waiting. */
  stateReason?: string | null;
  /** Owning Lattice conversation id, when started from or linked to one. */
  session?: string | null;
  /** Owning Lattice project or session name, when known. */
  project?: JobProjectRef | null;
  /** Count of completed items (0 while starting). */
  done: number;
  /** Total expected items, or null when indeterminate / stage-only. */
  total: number | null;
  /** Plain unit name (`items`, `people`, `examples`, `files`, `lines`, etc.). */
  unit?: string;
  /** Items cleanly skipped or filtered out (so `done < total` on exit 0 still reads as completed). */
  skipped?: number;
  /** Per-item errors encountered while running. */
  failedCount?: number;
  /** A failed job the reader dismissed (older clients); Jobs no longer asks for it. */
  dismissed?: boolean;
  /** Current stage subtitle when multi-stage (e.g. `2 of 3 — Writing vectors`). */
  stage?: string | null;
  /** Optional ordered list of stages so the detail pane shows where you are and what comes next. */
  stages?: JobStageStep[];
  /** Latest status note from the job or provider: what it is doing now. */
  message?: string | null;
  /**
   * Why the job is running, in one plain line: as given with `--why`, else the
   * task its worker was dispatched on, else its session's purpose.
   */
  why?: string | null;
  /** Unix ms when the job started. */
  startedAt: number;
  /** Unix ms when progress last moved. */
  movedAt: number;
  /** Unix ms when the job was last read or updated. */
  updatedAt: number;
  /** Unix ms when the job reached a terminal state; null/undefined while active. */
  endedAt?: number | null;
  /** Measured items per minute (null until pace is known). */
  ratePerMin?: number | null;
  /** Estimated completion time (Unix ms), or null when unknown. */
  etaAt?: number | null;
  /** True when `etaAt` is a typical-duration guess rather than measured from live pace. */
  etaGuess?: boolean;
  /** Plain-English description of how progress is measured. */
  provenance?: string | null;
  /** Command launched by `lattice run`, when applicable. */
  command?: string | null;
  /** OS process id for local jobs, when known. */
  pid?: number | null;
  /** Exact process exit code when ended by `lattice run`. */
  exitCode?: number | null;
  /** Last ~40 lines of stdout/stderr captured by `lattice run`. */
  logTail?: string[];
  /** True when Lattice can stop this job from the UI. */
  canStop?: boolean;
  /** External link (e.g. the provider's run page), when applicable. */
  externalUrl?: string | null;
  /** Optional plugin-provided detail panel rendered inside Running now's detail pane. */
  detailView?: JobDetailViewRef | null;
  /** How progress is measured; drives whether a count and bar are honest to draw. */
  progressKind?: JobProgressKind;
  /** Where the owning project stands; absent for standalone sessions without project state. */
  projectContext?: JobProjectContext | null;
  /** The worker session doing this work, when it is not the project's own session. */
  worker?: string | null;
  /** Local scripts polling this job, folded in instead of listed as their own rows. */
  watchers?: JobWatcher[];
  /**
   * On a local script that watches several jobs (it names each by an id of
   * that job alone): the ids of the jobs it watches. It keeps its own row, is
   * listed apart from the work, and is not counted in `activeCount`.
   */
  watches?: string[];
  service?: boolean;
  /** Failed runs this run took over; they are folded in here instead of listed as their own rows. */
  earlierAttempts?: JobEarlierAttempt[];
  /** The CI checks a local job waits on, when its command names one pull request or workflow run (`ci-wait-checks.ts`). */
  pullRequest?: JobPullRequest | null;
  /** When those checks were frozen: the job ended, so later commits do not change what it waited on. */
  pullRequestFrozen?: boolean;
  /** When the server last told the project's coordinator that this run stalled or failed; absent when it has not. */
  agentNotifiedAt?: number | null;
}

export interface JobProviderWarning {
  provider: string;
  providerLabel: string;
  message: string;
}

export interface JobsFeedResponse {
  jobs: JobRecord[];
  /** Running work: active jobs, not counting scripts that only watch other jobs (`watches`) or services (`service`). */
  activeCount: number;
  stalledCount: number;
  failedCount: number;
  warnings: JobProviderWarning[];
  readAt: number;
}

export function isService(job: Pick<JobRecord, 'service'>): boolean {
  return job.service === true;
}

/** Whether a job is work of its own: not a script watching several other jobs, and not a service. */
export function isWork(job: Pick<JobRecord, 'watches' | 'service'>): boolean {
  return !isService(job) && (!job.watches || job.watches.length === 0);
}

export function isActiveJobState(state: JobLifecycleState): boolean {
  return state === 'starting' || state === 'working' || state === 'waiting' || state === 'stalled';
}

/** A local job's id: `local:<session>:<label>`, each part URI-encoded. */
export function encodeLocalJobId(session: string, label: string): string {
  return `local:${encodeURIComponent(session)}:${encodeURIComponent(label)}`;
}

export function decodeLocalJobId(id: string): { session: string; label: string } | null {
  if (!id.startsWith('local:')) return null;
  const rest = id.slice('local:'.length);
  const sep = rest.indexOf(':');
  if (sep < 0) return null;
  try {
    return {
      session: decodeURIComponent(rest.slice(0, sep)),
      label: decodeURIComponent(rest.slice(sep + 1)),
    };
  } catch {
    return null;
  }
}
