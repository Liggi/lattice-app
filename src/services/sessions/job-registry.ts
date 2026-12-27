/**
 * Unified Job Registry: combines core Lattice-managed/watched jobs (`job-watch.ts`)
 * with every registered plugin job provider
 * into one consistent `JobsFeedResponse` for `/api/jobs` and `Running now`.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { LatticeJobProvider, LatticeJobRecord } from '@liggi/lattice-plugin-kit';
import { configDirNow } from '@/utils/constants.js';
import { parseJson } from '@/utils/json.js';
import { createLogger } from '@/services/infrastructure/logger.js';
import { pluginJobProviders } from '@/services/plugins/plugin-registry.js';
import { cannotRead, hasStarted, isIndeterminateJob, isStalled, jobRate, quietSince, READ_ERROR_LEAD } from '@/types/job-stall.js';
import { decodeLocalJobId, encodeLocalJobId, isActiveJobState, isWork, type JobLifecycleState, type JobProjectRef, type JobProviderWarning, type JobRecord, type JobsFeedResponse } from '@/types/jobs.js';
import { InsightsEngine } from '@/services/insights/insights-engine.js';
import { ConversationService } from './conversation-service.js';
import { describeSource } from './job-count.js';
import { endedAt, oneLineWhy, type JobProgress } from './job-progress.js';
import { jobNoticeAt } from './job-stall-watch.js';
import { jobWatch } from './job-watch.js';
import { dispatchedTaskLookup, type WorkerTaskAt } from './sender-identity.js';
import { SessionInfoService } from './session-info-service.js';
import { attachProjectContext, foldSuperseded, foldWatchers, threadWhy, type ProjectReader } from './job-orientation.js';
import { readProjectState } from './project-state.js';
import { readWorkerStates } from './worker-events.js';
import type { CiWaitChecks } from './ci-wait-checks.js';
import { ciWaitChecks } from './ci-wait-watch.js';
import type { WorkerCardState } from '@/types/worker-events.js';
import { sessionTitle, UNNAMED_SESSION } from '@/types/session-title.js';
import { sessionTopic } from './session-topic.js';

export { decodeLocalJobId, encodeLocalJobId };

const logger = createLogger('JobRegistry');

/** Show ended jobs in Running now's Recent list for 24 hours. */
const RECENT_WINDOW_MS = 24 * 60 * 60_000;

const MAX_DISMISSED = 200;

function dismissedFile(): string {
  return path.join(configDirNow(), 'jobs-dismissed-failures.json');
}

/** Failed jobs the reader dismissed on Jobs, kept on the server so every device agrees. */
export function readDismissedFailures(): Set<string> {
  try {
    const ids = parseJson(fs.readFileSync(dismissedFile(), 'utf8'));
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function dismissFailure(jobId: string): void {
  const ids = [...readDismissedFailures().add(jobId)].slice(-MAX_DISMISSED);
  fs.writeFileSync(dismissedFile(), JSON.stringify(ids));
}

export type ProjectResolver = (sessionId: string) => JobProjectRef | null;
/** Why a session's job started at `startedAt` runs when the job does not say: the task its worker was dispatched on then. */
export type WhyResolver = (sessionId: string, startedAt: number) => string | null;
/** A session's own purpose: the last fallback, after the job's thread. */
export type PurposeResolver = (sessionId: string) => string | null;

function comparable(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** True when `text` says nothing `other` does not already say on the same row. */
function repeats(text: string, other: string | null | undefined): boolean {
  if (!other) return false;
  const a = comparable(text);
  const b = comparable(other);
  return a.length === 0 || a === b || (b.length > 0 && (b.startsWith(a) || a.startsWith(b)));
}

/** The job's reason: its own `--why`, else the session's, unless that only repeats the title or project name. */
export function jobWhy(own: string | null | undefined, fallback: string | null | undefined, label: string, projectName?: string | null): string | null {
  const given = oneLineWhy(own);
  if (given) return given;
  const derived = oneLineWhy(fallback);
  if (!derived || repeats(derived, label) || repeats(derived, projectName)) return null;
  return derived;
}

/** What naming a feed's owners reads, per session id: one batch read each. */
export interface JobOwnerData {
  conversations: ReadonlyMap<string, { pickedUpFrom?: string | null; coordinator?: boolean; initialPrompt?: string | null } | null | undefined>;
  info: ReadonlyMap<string, { custom_name?: string | null; project_name?: string | null }>;
  insights: ReadonlyMap<string, { context?: { mission?: string | null } | null; purpose?: string | null }>;
  /** The task a worker was on at a moment. */
  taskAt: WorkerTaskAt;
}

/**
 * Names each job's owner the way the sidebar names it (`conversationTitle`):
 * the user's name, the project's, the mission, the purpose, the first line of
 * the prompt unless it is a bare link. A worker's job belongs to the project that dispatched it.
 */
export function resolversFrom(data: JobOwnerData): { resolveProject: ProjectResolver; resolveWhy: WhyResolver; resolvePurpose: PurposeResolver; title: (id: string) => string } {
  const { conversations: convs, info, insights, taskAt } = data;
  const ownerOf = (id: string): string => {
    const parent = convs.get(id)?.pickedUpFrom;
    return parent && convs.get(parent) ? parent : id;
  };
  const readableTitle = (id: string): string | null => {
    const row = info.get(id);
    const read = insights.get(id);
    return sessionTitle({
      customName: row?.custom_name,
      projectName: row?.project_name,
      mission: read?.context?.mission,
      purpose: read?.purpose,
      initialPrompt: convs.get(id)?.initialPrompt,
      topic: sessionTopic(id, convs.get(id)?.initialPrompt),
    });
  };
  const title = (id: string): string => readableTitle(id) ?? UNNAMED_SESSION;
  return {
    resolveProject: (sessionId) => {
      const ownerId = ownerOf(sessionId);
      if (!convs.get(ownerId)) return null;
      const name = readableTitle(ownerId);
      const kind: 'project' | 'session' = convs.get(ownerId)?.coordinator ? 'project' : 'session';
      return { id: ownerId, name: name ?? UNNAMED_SESSION, kind, ...(name ? {} : { untitled: true }) };
    },
    resolveWhy: (sessionId, startedAt) => (convs.get(sessionId)?.pickedUpFrom ? taskAt(sessionId, startedAt) : null),
    resolvePurpose: (sessionId) => {
      const purpose = insights.get(sessionId)?.purpose?.trim();
      return purpose && !repeats(purpose, title(sessionId)) ? purpose : null;
    },
    title,
  };
}

async function defaultResolvers(sessionIds: readonly string[]): Promise<ReturnType<typeof resolversFrom> & { readProject: ProjectReader }> {
  const convService = ConversationService.getInstance();
  const conversations = new Map<string, ReturnType<typeof convService.getConversation> | null>();
  const load = (id: string) => {
    if (conversations.has(id)) return;
    try {
      conversations.set(id, convService.getConversation(id));
    } catch {
      conversations.set(id, null);
    }
  };
  const ids = [...new Set(sessionIds)];
  for (const id of ids) {
    load(id);
    const parent = conversations.get(id)?.pickedUpFrom;
    if (parent) load(parent);
  }
  const named = [...conversations.keys()];
  const info = SessionInfoService.getInstance().getSessionInfoBatch(named, { includeIdentityImage: false });
  const insights = await InsightsEngine.getInstance().getCachedInsightsForSessions(named).catch(() => new Map());
  let taskAt: WorkerTaskAt = () => null;
  if (ids.some((id) => conversations.get(id)?.pickedUpFrom)) {
    try {
      taskAt = dispatchedTaskLookup();
    } catch (error) {
      logger.warn('Could not read dispatched worker tasks', { error: error instanceof Error ? error.message : String(error) });
    }
  }
  const resolvers = resolversFrom({ conversations, info, insights, taskAt });
  const readProject: ProjectReader = (coordinatorId) => {
    if (!conversations.get(coordinatorId)?.coordinator) return null;
    const states = readWorkerStates(coordinatorId);
    const archived = SessionInfoService.getInstance().getSessionInfoBatch(states.map((w) => w.worker), { includeIdentityImage: false });
    const workers = states.map((w) => ({ ...w, archived: Boolean(archived.get(w.worker)?.archived) })) as unknown as WorkerCardState[];
    return { title: resolvers.title(coordinatorId), state: readProjectState(coordinatorId), workers };
  };
  return { ...resolvers, readProject };
}

function durationShort(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 90) return `${minutes} min`;
  return `${Math.round(minutes / 30) / 2} hr`;
}

export function mapLocalJob(job: JobProgress, now: number, resolveProject: ProjectResolver, resolveWhy: WhyResolver = () => null): JobRecord {
  const ended = endedAt(job);
  const ratePerMs = jobRate(job);
  const ratePerMin = ratePerMs > 0 ? ratePerMs * 60_000 : null;
  let state: JobLifecycleState;
  let stateReason: string | null = null;
  let etaAt: number | null = null;

  if (job.finishedAt !== undefined) {
    state = 'completed';
    if (job.skipped && job.skipped > 0) {
      stateReason = `${job.skipped.toLocaleString('en-GB')} skipped`;
    }
  } else if (job.stopped !== undefined) {
    if (job.exitCode !== undefined && job.exitCode !== 0) {
      state = 'failed';
      stateReason = job.stopped;
    } else if (job.abandoned) {
      state = 'cancelled';
      stateReason = job.stopped;
    } else {
      state = 'cancelled';
      stateReason = job.stopped;
    }
  } else {
    const readErr = cannotRead(job);
    if (job.service) {
      state = 'working';
    } else if (readErr !== null) {
      state = 'stalled';
      stateReason = `${READ_ERROR_LEAD}${readErr}`;
    } else if (job.waiting) {
      state = 'waiting';
      stateReason = job.waiting;
    } else if (isIndeterminateJob(job)) {
      if (isStalled(job, now)) {
        state = 'stalled';
        stateReason = `No output for ${durationShort(now - quietSince(job))}`;
      } else {
        state = 'working';
      }
    } else if (!hasStarted(job) && job.done === 0) {
      if (isStalled(job, now)) {
        state = 'stalled';
        stateReason = `No first item after ${durationShort(now - job.startedAt)}`;
      } else {
        state = 'starting';
        stateReason = null;
      }
    } else if (isStalled(job, now)) {
      state = 'stalled';
      stateReason = `No progress for ${durationShort(now - job.movedAt)}`;
    } else {
      state = 'working';
      if (ratePerMs > 0 && job.total > 0 && job.done < job.total) {
        const remainingMs = Math.max(0, (job.total - job.done) / ratePerMs - (now - job.movedAt));
        etaAt = Math.round(now + remainingMs);
      }
    }
  }

  const provenance = job.source
    ? formatProvenance(describeSource(job.source), job.totalFrom, job.command)
    : 'Legacy hand-reported count';

  const project = resolveProject(job.session);
  return {
    id: encodeLocalJobId(job.session, job.label),
    provider: 'local',
    providerLabel: 'Local',
    label: job.label,
    ...(job.title ? { title: job.title } : {}),
    state,
    stateReason,
    session: job.session,
    project,
    done: job.done,
    total: job.total > 0 ? job.total : null,
    unit: job.unit ?? 'items',
    ...(job.skipped !== undefined ? { skipped: job.skipped } : {}),
    ...(job.failedCount !== undefined ? { failedCount: job.failedCount } : {}),
    stage: job.stage ?? null,
    message: job.message ?? null,
    why: jobWhy(job.why, resolveWhy(job.session, job.startedAt), job.label, project?.name),
    startedAt: job.startedAt,
    movedAt: job.movedAt,
    updatedAt: job.reportedAt,
    endedAt: ended ?? null,
    ratePerMin: ratePerMin !== null ? Number(ratePerMin.toFixed(2)) : null,
    etaAt,
    etaGuess: false,
    provenance,
    command: job.command ?? null,
    pid: job.pid ?? null,
    exitCode: job.exitCode ?? null,
    ...(job.logTail && job.logTail.length > 0 ? { logTail: job.logTail } : {}),
    canStop: ended === undefined && Boolean(job.managed || job.pid),
    externalUrl: null,
    detailView: null,
    ...(job.service ? { service: true } : {}),
  };
}

function formatProvenance(source: string, totalFrom?: string, command?: string): string {
  if (source.startsWith('events')) {
    if (command) {
      const tokens = command.trim().split(/\s+/);
      const script = tokens.find((tok) => /\.(py|ts|js|mjs|sh)$/.test(tok));
      const base = script ? script.split('/').at(-1) : null;
      if (base) return `Self-reported by ${base}`;
    }
    return 'Self-reported by command';
  }
  const cap = source.charAt(0).toUpperCase() + source.slice(1);
  return totalFrom ? `${cap}; total from ${totalFrom}` : cap;
}

function stateSortRank(state: JobLifecycleState): number {
  switch (state) {
    case 'stalled': return 0;
    case 'working': return 1;
    case 'starting': return 2;
    case 'waiting': return 3;
    case 'failed': return 4;
    case 'cancelled': return 5;
    case 'completed': return 6;
  }
}

export interface CollectJobsDeps {
  localJobs?: JobProgress[];
  providers?: LatticeJobProvider[];
  resolveProject?: ProjectResolver;
  resolveWhy?: WhyResolver;
  resolvePurpose?: PurposeResolver;
  readProject?: ProjectReader;
  now?: number;
  dismissedFailures?: Set<string>;
  /** When a coordinator was told this run stalled or failed (`job-stall-watch.ts`). */
  noticeAt?: (session: string, label: string, since: number) => number | null;
  /**
   * A job a link asked for by id (`/running?job=`): listed even when it ended
   * more than a day ago, as long as the store still keeps it (a week), so a
   * link to a finished job opens that job.
   */
  keepId?: string | null;
  /** Puts the CI checks a waiting job waits on onto its record (`ci-wait-checks.ts`); none when a test passes its own local jobs. */
  ciChecks?: Pick<CiWaitChecks, 'attach'> | null;
  /** A session's working directory, where a `gh` command with no `--repo` ran. */
  cwdOf?: (session: string) => string | null;
}

export async function collectJobsFeed(deps: CollectJobsDeps = {}): Promise<JobsFeedResponse> {
  const now = deps.now ?? Date.now();
  const localRaw = (deps.localJobs ?? jobWatch().store.all(now)).filter((job) => {
    const ended = endedAt(job);
    return ended === undefined || now - ended <= RECENT_WINDOW_MS
      || (deps.keepId != null && encodeLocalJobId(job.session, job.label) === deps.keepId);
  });

  const providers = deps.providers ?? pluginJobProviders();
  const warnings: JobProviderWarning[] = [];
  const snapshots: Array<{ provider: LatticeJobProvider; jobs: LatticeJobRecord[] }> = [];

  await Promise.all(providers.map(async (provider) => {
    try {
      const snapshot = await provider.list();
      snapshots.push({ provider, jobs: snapshot.jobs });
      if (snapshot.warning) {
        warnings.push({ provider: provider.id, providerLabel: provider.label, message: snapshot.warning });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.warn('Job provider failed to list jobs', { provider: provider.id, error: msg });
      warnings.push({ provider: provider.id, providerLabel: provider.label, message: msg });
    }
  }));

  const sessions = [
    ...localRaw.map((job) => job.session),
    ...snapshots.flatMap(({ jobs }) => jobs.flatMap((job) => (job.session ? [job.session] : []))),
  ];
  const defaults = deps.resolveProject ? null : await defaultResolvers(sessions);
  const resolveProject = deps.resolveProject ?? defaults?.resolveProject ?? (() => null);
  const resolveWhy = deps.resolveWhy ?? defaults?.resolveWhy ?? (() => null);
  const resolvePurpose = deps.resolvePurpose ?? defaults?.resolvePurpose ?? (() => null);
  const readProject = deps.readProject ?? defaults?.readProject ?? (() => null);
  const localRecords = localRaw.map((job) => mapLocalJob(job, now, resolveProject, resolveWhy));
  const ciChecks = deps.ciChecks !== undefined ? deps.ciChecks : (deps.localJobs ? null : ciWaitChecks());
  if (ciChecks) {
    const cwdOf = deps.cwdOf ?? ((session: string) => {
      try {
        return ConversationService.getInstance().getConversation(session)?.workingDirectory ?? null;
      } catch {
        return null;
      }
    });
    try {
      ciChecks.attach(localRecords, cwdOf, now);
    } catch (error) {
      logger.warn('Could not attach CI checks to waiting jobs', { error: error instanceof Error ? error.message : String(error) });
    }
  }
  const noticeAt = deps.noticeAt ?? (deps.localJobs ? () => null : jobNoticeAt);
  localRecords.forEach((record, i) => {
    if (record.state !== 'stalled' && record.state !== 'failed') return;
    try {
      record.agentNotifiedAt = noticeAt(localRaw[i].session, localRaw[i].label, localRaw[i].startedAt);
    } catch (error) {
      logger.warn('Reading when a job was reported failed', { label: localRaw[i].label, error: error instanceof Error ? error.message : String(error) });
    }
  });
  const providerRecords = snapshots.flatMap(({ provider, jobs }) => jobs.map((job) => normalizeProviderJob(job, provider, resolveProject, resolveWhy)));

  const all = [...localRecords, ...providerRecords];
  const unfolded = foldWatchers(foldSuperseded(all));
  const projectStates = attachProjectContext(unfolded, readProject);
  // A job that gives no reason and whose worker was dispatched on none runs
  // for its thread; the session's purpose is the last resort, since it is
  // written once and goes stale while the project moves on.
  for (const job of unfolded) {
    if (job.why) continue;
    const fromThread = threadWhy(job.projectContext, job.projectContext ? projectStates.get(job.projectContext.id) ?? null : null);
    job.why = jobWhy(null, fromThread ?? (job.session ? resolvePurpose(job.session) : null), job.label, job.project?.name);
  }

  const jobs = unfolded.sort((a, b) => {
    const rankDiff = stateSortRank(a.state) - stateSortRank(b.state);
    if (rankDiff !== 0) return rankDiff;
    const aTime = isActiveJobState(a.state) ? a.startedAt : (a.endedAt ?? a.updatedAt);
    const bTime = isActiveJobState(b.state) ? b.startedAt : (b.endedAt ?? b.updatedAt);
    return bTime - aTime;
  });

  // Work only: a script watching several runs, or a service, keeps its row but is not counted.
  const active = jobs.filter((job) => isActiveJobState(job.state) && isWork(job));
  const stalledCount = active.filter((job) => job.state === 'stalled').length;
  // The sidebar's red count: recent failures nobody has dismissed on Jobs.
  const dismissed = deps.dismissedFailures ?? readDismissedFailures();
  for (const job of jobs) if (job.state === 'failed' && dismissed.has(job.id)) job.dismissed = true;
  const failedCount = jobs.filter((job) => job.state === 'failed' && !job.dismissed
    && job.endedAt != null && now - job.endedAt <= RECENT_WINDOW_MS).length;

  return {
    jobs,
    activeCount: active.length,
    stalledCount,
    failedCount,
    warnings,
    readAt: now,
  };
}

function normalizeProviderJob(job: LatticeJobRecord, provider: LatticeJobProvider, resolveProject: ProjectResolver, resolveWhy: WhyResolver): JobRecord {
  const project = job.project ?? (job.session ? resolveProject(job.session) : null);
  return {
    ...job,
    provider: job.provider || provider.id,
    providerLabel: job.providerLabel || provider.label,
    project,
    why: jobWhy(job.why, job.session ? resolveWhy(job.session, job.startedAt) : null, job.label, project?.name),
  };
}

export async function stopUnifiedJob(jobId: string, why = 'Stopped from Running now'): Promise<{ ok: true }> {
  const local = decodeLocalJobId(jobId);
  if (local) {
    jobWatch().stopJob(local.session, local.label, why);
    return { ok: true };
  }
  const providers = pluginJobProviders();
  for (const provider of providers) {
    if (jobId.startsWith(`${provider.id}:`) && provider.stop) {
      await provider.stop(jobId);
      return { ok: true };
    }
  }
  throw new Error('This job does not support stopping from Lattice.');
}
