/**
 * Safe, runtime-grounded project progress signals shared by server
 * reconciliation (`project-reconciler.ts`) and UI status views
 * (`GET /api/sessions/status`).
 *
 * Pure module with no server dependencies so both backend and web client can
 * import the exact same contract.
 */

export type ProjectProgressPhase =
  | 'working'
  | 'waiting'
  | 'needs_you'
  | 'stalled'
  | 'paused'
  | 'finished'
  | 'idle';

export type ProjectResumeKind =
  | 'worker_report'
  | 'job_completion'
  | 'background_task'
  | 'scheduled_wakeup'
  | 'server_restart'
  | 'external_dependency'
  | 'inbox_delivery'
  | 'user_action'
  | 'reconciliation';

export interface ProjectWaitDetail {
  /** What the project is waiting on, in plain words. */
  what: string;
  /** The concrete mechanism that will resume the project when this resolves. */
  resumesBy: ProjectResumeKind;
  /** Plain description of what will wake the project. */
  mechanism: string;
  /**
   * True only when Lattice has verified an automatic wake mechanism is armed
   * or active (running worker, tracked job, background task, scheduled wakeup,
   * server restart wake, or queued inbox delivery). False for external/manual
   * waits where nothing automatic will wake the project.
   */
  automatic?: boolean;
  /** When this wait began (epoch ms), when known from runtime or project state. */
  since?: number;
  worker?: string;
  threadSeq?: number;
  jobLabel?: string;
}

export type ProjectStallKind =
  | 'runtime_mismatch'
  | 'unread_inbox_stuck'
  | 'uncertain_delivery'
  | 'retry_circuit_open'
  | 'job_stalled'
  | 'job_failed'
  | 'worker_exited_unreported'
  | 'unarmed_wait'
  | 'actionable_without_executor';

/**
 * Whether an automatic recovery wake is still coming for a stall:
 * - `pending`: reconciler will send a wake or has one queued awaiting delivery
 * - `sent`: a wake was already delivered for this assignment and nothing changed since
 * - `none`: requires human action or project is paused; no automatic wake will run
 */
export type ProjectStallWakeState = 'pending' | 'sent' | 'none';

export interface ProjectStallReason {
  kind: ProjectStallKind;
  summary: string;
  /** True only when server reconciliation will still wake the coordinator automatically (`wake === 'pending'`). */
  recoverable: boolean;
  /** Whether an automatic wake is still pending, was already delivered, or will not run. */
  wake?: ProjectStallWakeState;
  /** When the automatic wake was delivered (epoch ms), when `wake === 'sent'`. */
  sentAt?: number;
  /** When this stall began (epoch ms), when known from runtime or project state. */
  since?: number;
  worker?: string;
  threadSeq?: number;
  jobLabel?: string;
  /** For a failed job: whose it is. With `jobLabel`, that is the job's id. */
  session?: string;
  /** For a failed job: no agent has it in hand, so nothing will happen about it unless the user does something. */
  unattended?: true;
}

export interface ProjectActiveItem {
  kind: 'coordinator' | 'worker' | 'job';
  worker?: string;
  jobLabel?: string;
}

export type ProjectPausedBy = 'user' | 'parked';

export interface ProjectProgressSignal {
  /** Single coarse state for at-a-glance project status. */
  phase: ProjectProgressPhase;
  /** Short plain-language summary of where the project stands now. */
  summary: string;
  /** When the current phase began (epoch ms), when known from runtime or project state. */
  since?: number;
  /** Count of actively executing items (coordinator turn, active workers, active running jobs). */
  activeCount: number;
  /** One entry per item counted in `activeCount`, so the UI can name running work without re-deriving. */
  active?: ProjectActiveItem[];
  /** Concrete waits, each stating what will resume the project and whether it is automatic. */
  waits: ProjectWaitDetail[];
  /** Concrete stall causes; empty unless something expected to progress is not progressing. */
  stalls: ProjectStallReason[];
  /** Count of open items waiting on the user (decisions, Needs you threads, uncertain deliveries). */
  needsYouCount: number;
  /** Why `phase === 'paused'`: explicit manual stop/user pause (`user`) vs parked threads only (`parked`). */
  pausedBy?: ProjectPausedBy;
  /** True when unread work or a reconciliation check is already queued for automatic delivery. */
  recoveryPending: boolean;
}

/**
 * Inputs to the pure progress classifier, assembled from reconciled runtime
 * state, project record, live workers, tracked jobs and inbox state.
 */
export interface ProjectProgressInput {
  coordinatorActive: boolean;
  activeWorkers: number;
  activeJobs: number;
  active?: ProjectActiveItem[];
  waits: ProjectWaitDetail[];
  stalls: ProjectStallReason[];
  needsYouCount: number;
  parkedThreads: number;
  openUnparkedThreads: number;
  closedThreads: number;
  hasOutcome: boolean;
  manuallyPaused: boolean;
  recoveryPending: boolean;
  /** Phase-start hints (epoch ms), used to populate `since` without guessing client-side. */
  phaseSince?: {
    working?: number | null;
    needsYou?: number | null;
    paused?: number | null;
    finished?: number | null;
    idle?: number | null;
  };
}

function earliest(values: ReadonlyArray<number | null | undefined>): number | undefined {
  let min: number | undefined;
  for (const value of values) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    if (min === undefined || value < min) min = value;
  }
  return min;
}

function finiteOrUndefined(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function withSince(
  signal: Omit<ProjectProgressSignal, 'since'>,
  since: number | undefined,
): ProjectProgressSignal {
  return since !== undefined ? { ...signal, since } : signal;
}

/**
 * Pure classification from reconciled facts into the single UI-safe progress
 * signal. Precedence:
 *  1. Active execution (coordinator, worker or non-waiting job) -> `working`
 *  2. Explicit manual stop or user pause -> `paused`
 *  3. Unrecoverable stall when nothing waits on user -> `stalled`
 *  4. Open user call (`needsYouCount > 0`) -> `needs_you`
 *  5. Any concrete stall (`stalls.length > 0`) -> `stalled`
 *  6. Legitimate wait (`waits.length > 0`, including queued inbox delivery) -> `waiting`
 *  7. Deliberately parked threads -> `paused`
 *  8. Outcome set with all threads closed -> `finished`
 *  9. Normal quiet idle -> `idle`
 */
export function deriveProjectProgressSignal(input: ProjectProgressInput): ProjectProgressSignal {
  const activeItems = input.active;
  const activeCount = activeItems
    ? activeItems.length
    : (input.coordinatorActive ? 1 : 0) + input.activeWorkers + input.activeJobs;
  // Automatic waits sort ahead of external/manual waits so the primary summary
  // reflects an active resume mechanism when one exists.
  const orderedWaits = [...input.waits].sort((a, b) => Number(Boolean(b.automatic)) - Number(Boolean(a.automatic)));
  const unrecoverableStall = input.stalls.find((stall) => !stall.recoverable);

  if (activeCount > 0) {
    const parts: string[] = [];
    if (input.coordinatorActive) parts.push('coordinator active');
    if (input.activeWorkers > 0) parts.push(`${input.activeWorkers} worker${input.activeWorkers === 1 ? '' : 's'} running`);
    if (input.activeJobs > 0) parts.push(`${input.activeJobs} job${input.activeJobs === 1 ? '' : 's'} running`);
    return withSince(
      {
        phase: 'working',
        summary: parts.join(', '),
        activeCount,
        ...(activeItems ? { active: activeItems } : {}),
        waits: orderedWaits,
        stalls: input.stalls,
        needsYouCount: input.needsYouCount,
        recoveryPending: input.recoveryPending,
      },
      finiteOrUndefined(input.phaseSince?.working),
    );
  }

  if (input.manuallyPaused) {
    return withSince(
      {
        phase: 'paused',
        summary: 'Paused',
        pausedBy: 'user',
        activeCount: 0,
        ...(activeItems ? { active: [] } : {}),
        waits: orderedWaits,
        stalls: input.stalls,
        needsYouCount: input.needsYouCount,
        recoveryPending: false,
      },
      finiteOrUndefined(input.phaseSince?.paused),
    );
  }

  if (unrecoverableStall && input.needsYouCount === 0) {
    return withSince(
      {
        phase: 'stalled',
        summary: unrecoverableStall.summary,
        activeCount: 0,
        ...(activeItems ? { active: [] } : {}),
        waits: orderedWaits,
        stalls: input.stalls,
        needsYouCount: 0,
        recoveryPending: input.recoveryPending,
      },
      earliest(input.stalls.map((s) => s.since)),
    );
  }

  if (input.needsYouCount > 0) {
    return withSince(
      {
        phase: 'needs_you',
        summary: input.needsYouCount === 1 ? 'Waiting for your input' : `${input.needsYouCount} items waiting for your input`,
        activeCount: 0,
        ...(activeItems ? { active: [] } : {}),
        waits: orderedWaits,
        stalls: input.stalls,
        needsYouCount: input.needsYouCount,
        recoveryPending: input.recoveryPending,
      },
      finiteOrUndefined(input.phaseSince?.needsYou),
    );
  }

  if (input.stalls.length > 0) {
    return withSince(
      {
        phase: 'stalled',
        summary: input.stalls[0].summary,
        activeCount: 0,
        ...(activeItems ? { active: [] } : {}),
        waits: orderedWaits,
        stalls: input.stalls,
        needsYouCount: 0,
        recoveryPending: input.recoveryPending,
      },
      earliest(input.stalls.map((s) => s.since)),
    );
  }

  if (orderedWaits.length > 0) {
    const first = orderedWaits[0];
    return withSince(
      {
        phase: 'waiting',
        summary: `${first.what} (${first.mechanism})`,
        activeCount: 0,
        ...(activeItems ? { active: [] } : {}),
        waits: orderedWaits,
        stalls: [],
        needsYouCount: 0,
        recoveryPending: input.recoveryPending,
      },
      earliest(orderedWaits.map((w) => w.since)),
    );
  }

  if (input.parkedThreads > 0) {
    return withSince(
      {
        phase: 'paused',
        summary: `${input.parkedThreads} parked thread${input.parkedThreads === 1 ? '' : 's'}`,
        pausedBy: 'parked',
        activeCount: 0,
        ...(activeItems ? { active: [] } : {}),
        waits: [],
        stalls: [],
        needsYouCount: 0,
        recoveryPending: input.recoveryPending,
      },
      finiteOrUndefined(input.phaseSince?.paused),
    );
  }

  if (input.hasOutcome && input.openUnparkedThreads === 0 && input.closedThreads > 0) {
    return withSince(
      {
        phase: 'finished',
        summary: 'Agreed work finished',
        activeCount: 0,
        ...(activeItems ? { active: [] } : {}),
        waits: [],
        stalls: [],
        needsYouCount: 0,
        recoveryPending: input.recoveryPending,
      },
      finiteOrUndefined(input.phaseSince?.finished),
    );
  }

  return withSince(
    {
      phase: 'idle',
      summary: input.recoveryPending ? 'Queued update pending delivery' : 'Idle',
      activeCount: 0,
      ...(activeItems ? { active: [] } : {}),
      waits: [],
      stalls: [],
      needsYouCount: 0,
      recoveryPending: input.recoveryPending,
    },
    finiteOrUndefined(input.phaseSince?.idle),
  );
}
