/**
 * Orientation for the Jobs feed: where each job's project stands, which open
 * thread the job serves, which local polling scripts only watch another job,
 * and which failures a later run has already taken over. Pure over the feed
 * plus two readers, so the rules are testable without a database.
 */

import fs from 'node:fs';
import { deriveTrack } from '@/types/project-track.js';
import { withoutThreadRefs, type ProjectOpenThread, type ProjectState } from '@/types/project-state.js';
import { threadOfWorkerAt } from '@/types/state-of-play.js';
import type { WorkerCardState } from '@/types/worker-events.js';
import type { JobProgressKind, JobProjectContext, JobRecord } from '@/types/jobs.js';
import type { JobProgress } from './job-progress.js';
import type { ProjectContext } from '@/types/project-context.js';
import { isActiveJobState } from '@/types/jobs.js';

/** What orientation reads per project coordinator. */
export interface ProjectSnapshot {
  title: string;
  state: ProjectState | null;
  workers: WorkerCardState[];
}

export type ProjectReader = (coordinatorId: string) => ProjectSnapshot | null;
/** The text of a script a local job runs, when it is a readable file. */
export type ScriptReader = (path: string) => string | null;

/** Scripts larger than this are not polling scripts; a 64 KB cap keeps one stray binary path from being read whole. */
const MAX_SCRIPT_BYTES = 64 * 1024;

export function readScriptFile(path: string): string | null {
  try {
    const stat = fs.statSync(path);
    if (!stat.isFile() || stat.size > MAX_SCRIPT_BYTES) return null;
    return fs.readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

export function progressKindOf(job: Pick<JobRecord, 'stages' | 'total' | 'done'>): JobProgressKind {
  if (job.stages && job.stages.length > 1) return 'stages';
  if ((job.total !== null && job.total > 0) || job.done > 0) return 'items';
  return 'uncounted';
}

/** The `Now:` part of a project story written as `Aim: … Learned: … Now: … Next: …`. */
export function storyNow(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = /(?:^|\n|\s)Now:\s*([\s\S]*?)(?=\n?\s*(?:Next|Aim|Learned):|$)/.exec(text);
  const now = match?.[1]?.replace(/\s+/g, ' ').trim();
  return now ? withoutThreadRefs(now).trim() : null;
}

const EMBEDDED_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const ALL_UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const TRAILING_HEX_ID = /(?:^|[-_])([0-9a-f]{8,})$/i;

const ACTIVITY_STEMS: Record<string, string> = {
  train: 'train', trains: 'train', trained: 'train', training: 'train', retrain: 'train', retraining: 'train', finetune: 'train', finetuning: 'train',
  label: 'label', labels: 'label', labeled: 'label', labelled: 'label', labeling: 'label', labelling: 'label', relabel: 'label', relabeled: 'label', relabelled: 'label', relabeling: 'label', relabelling: 'label', annotate: 'label', annotating: 'label',
  build: 'build', builds: 'build', building: 'build', rebuild: 'build', rebuilding: 'build',
  deploy: 'deploy', deploys: 'deploy', deployed: 'deploy', deploying: 'deploy', deployment: 'deploy', promote: 'deploy', promoting: 'deploy', promotion: 'deploy',
  scan: 'scan', scans: 'scan', scanned: 'scan', scanning: 'scan',
  score: 'score', scores: 'score', scored: 'score', scoring: 'score',
  eval: 'eval', evals: 'eval', evaluate: 'eval', evaluating: 'eval', evaluation: 'eval',
  count: 'count', counts: 'count', counted: 'count', counting: 'count',
  sync: 'sync', syncs: 'sync', syncing: 'sync', backfill: 'sync', backfilling: 'sync', ingest: 'sync', ingesting: 'sync', index: 'sync', indexing: 'sync',
};

const WATCHER_NAME_WORDS = new Set(['wait', 'waiter', 'waiting', 'poll', 'poller', 'polling', 'watch', 'watcher', 'watching']);

function identifierWords(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function activityStems(text: string): Set<string> {
  const stems = new Set<string>();
  for (const word of identifierWords(text)) {
    const stem = ACTIVITY_STEMS[word];
    if (stem) stems.add(stem);
  }
  return stems;
}

/**
 * Distinct resource ids carried in a remote job's external URL path (UUIDs,
 * or 8+ char hex ids containing a digit), so a local polling script that checks
 * a parent resource (such as a model or dataset) instead of the run's own id
 * can still be recognised as watching that run.
 */
export function remoteUrlIds(url: string | null | undefined): string[] {
  if (!url) return [];
  let pathname = url;
  try {
    pathname = new URL(url).pathname;
  } catch {
    pathname = url.split(/[?#]/, 1)[0];
  }
  const ids = new Set<string>();
  for (const match of pathname.matchAll(ALL_UUIDS)) {
    ids.add(match[0].toLowerCase());
  }
  for (const seg of pathname.split('/')) {
    if (!seg || EMBEDDED_UUID.test(seg)) continue;
    const tail = TRAILING_HEX_ID.exec(seg)?.[1];
    if (tail && /\d/.test(tail)) ids.add(tail.toLowerCase());
  }
  return [...ids];
}

function urlIdTokens(id: string): string[] {
  return EMBEDDED_UUID.test(id) ? [id, id.slice(0, 8)] : [id];
}

function hasHexToken(haystack: string, prefix: string): boolean {
  return new RegExp(`(?<![0-9a-f])${prefix}(?![0-9a-f])`, 'i').test(haystack);
}

function remoteActivityStems(remote: JobRecord): Set<string> {
  const parts = remote.id.split(':');
  const kind = parts.length >= 3 ? parts.slice(1, -1).join(' ') : '';
  const activeStage = remote.stages?.find((s) => s.status === 'active')?.name ?? '';
  return activityStems([kind, remote.stage ?? '', activeStage].filter(Boolean).join(' '));
}

/**
 * Positive signs that a script checks on something again and again: a loop
 * that sleeps, a timer, a `watch` command, or a script named for polling or
 * watching. Waiting by itself is not one.
 */
function monitorsRepeatedly(local: JobRecord, commandAndScripts: string): boolean {
  if (/\b(?:while|until|for)\b[\s\S]*\bsleep\b/i.test(commandAndScripts)) return true;
  if (/\b(?:time\.sleep|asyncio\.sleep|setinterval)\s*\(/i.test(commandAndScripts)) return true;
  if (local.command && /(?:^|\s)(?:--watch|watch)(?:\s|$)/i.test(local.command)) return true;
  for (const p of scriptPaths(local.command)) {
    const base = p.split('/').at(-1) ?? '';
    if (identifierWords(base).some((w) => WATCHER_NAME_WORDS.has(w))) return true;
  }
  return false;
}

function looksLikeRemoteWatcher(local: JobRecord, commandAndScripts: string): boolean {
  if (local.state === 'waiting') return true;
  const isCountCommand = !local.command && Boolean(local.provenance);
  if (!isCountCommand && progressKindOf(local) !== 'uncounted') return false;
  if (isCountCommand) return true;
  return monitorsRepeatedly(local, commandAndScripts);
}

function lifetimesOverlap(a: JobRecord, b: JobRecord): boolean {
  const aEnd = a.endedAt ?? Infinity;
  const bEnd = b.endedAt ?? Infinity;
  return aEnd >= b.startedAt && bEnd >= a.startedAt;
}

/**
 * The ids a remote job can be named by in a script or count command: its
 * provider-native id (the part after the last `:`), any UUID inside a prefixed
 * id like `nightly-backfill-<uuid>` or `historical-scan-<uuid>`, and the UUID's
 * first group, which is how people and agents usually abbreviate one. Short or
 * wordy ids are left out so a common word never links two jobs.
 */
export function remoteIdTokens(jobId: string): string[] {
  const native = jobId.slice(jobId.lastIndexOf(':') + 1);
  const tokens = new Set<string>();
  const uuid = EMBEDDED_UUID.exec(native)?.[0];
  if (uuid) {
    tokens.add(native.toLowerCase());
    tokens.add(uuid.toLowerCase());
    tokens.add(uuid.slice(0, 8).toLowerCase());
  } else if (/^[0-9a-f-]{8,}$/i.test(native)) {
    tokens.add(native.toLowerCase());
    const head = native.split('-')[0];
    if (head.length >= 8) tokens.add(head.toLowerCase());
  } else {
    const tail = TRAILING_HEX_ID.exec(native)?.[1];
    if (tail && /\d/.test(tail)) {
      tokens.add(native.toLowerCase());
      tokens.add(tail.toLowerCase());
    }
  }
  return [...tokens];
}

function scriptPaths(text: string | null | undefined): string[] {
  if (!text) return [];
  return text.split(/[\s"';`()]+/).filter((token) => token.startsWith('/') && /\.(sh|py|mjs|js|ts|bash)$/.test(token));
}

/**
 * The scripts a local job runs: those its command or provenance names, and
 * those they name in turn, one level down (a shell wrapper that runs the
 * Python script holding the run ids).
 */
function readTopScripts(local: JobRecord, readScript: ScriptReader): string[] {
  return [
    ...scriptPaths(local.command).map((p) => readScript(p) ?? ''),
    ...scriptPaths(local.provenance).map((p) => readScript(p) ?? ''),
  ].filter(Boolean);
}

function readLocalScripts(local: JobRecord, readScript: ScriptReader): string[] {
  const top = [...scriptPaths(local.command), ...scriptPaths(local.provenance)];
  const seen = new Set(top);
  const texts = top.map((p) => readScript(p) ?? '').filter(Boolean);
  const nested: string[] = [];
  for (const text of texts) {
    for (const p of scriptPaths(text)) {
      if (seen.has(p)) continue;
      seen.add(p);
      const body = readScript(p);
      if (body) nested.push(body);
    }
  }
  return [...texts, ...nested];
}

/** The ids a remote run can be named by: its own id and the resource ids in its link. */
function runIdTokens(remote: JobRecord): string[] {
  return [...new Set([...remoteIdTokens(remote.id), ...remoteUrlIds(remote.externalUrl).flatMap(urlIdTokens)])];
}

/**
 * Local scripts that watch several remote runs: in the same project, alive
 * while they run, and naming at least two of them, each by an id that belongs
 * to that run alone (its own id, or a resource id in its link no other run
 * shares), and showing it checks on them again and again (`monitorsRepeatedly`).
 * Each such script keeps its own row, carries the runs it names in `watches`
 * (those it names, not necessarily all it watches), and is not counted as
 * work. A shared parent id (one model behind several trainings) names none of
 * them alone, and waiting on two runs is not monitoring them: an export that
 * waits for two runs to finish stays work.
 */
function markMultiWatchers(
  jobs: JobRecord[],
  haystackOf: (local: JobRecord) => string,
  commandAndScriptsOf: (local: JobRecord) => string,
): { watchers: Set<string>; work: Set<string> } {
  const remotes = jobs.filter((job) => job.provider !== 'local');
  const work = new Set<string>();
  if (remotes.length < 2) return { watchers: new Set(), work };
  const tokens = remotes.map(runIdTokens);
  const specific = tokens.map((own, i) => own.filter((t) => !tokens.some((other, k) => k !== i && other.includes(t))));
  const marked = new Set<string>();
  for (const local of jobs) {
    if (local.provider !== 'local') continue;
    const haystack = haystackOf(local);
    const watched = remotes.filter((remote, i) => {
      if (remote.project && local.project?.id !== remote.project.id) return false;
      if (!lifetimesOverlap(local, remote)) return false;
      return specific[i].some((t) => (EMBEDDED_UUID.test(t) || t.length > 8 ? haystack.includes(t) : hasHexToken(haystack, t)));
    });
    if (watched.length < 2) continue;
    // Work with its own count or stages stays work even if it sleeps between batches.
    const monitoring = progressKindOf(local) === 'uncounted' && monitorsRepeatedly(local, commandAndScriptsOf(local));
    if (!monitoring) {
      // Names several runs but does not monitor them: work, never folded into one of them.
      work.add(local.id);
      continue;
    }
    local.watches = watched.map((remote) => remote.id);
    marked.add(local.id);
  }
  return { watchers: marked, work };
}

function watcherHaystack(local: JobRecord, scripts: string[]): string {
  return [
    local.command,
    local.provenance,
    local.stateReason,
    local.label,
    local.why,
    ...(local.logTail ?? []),
    ...scripts,
  ].filter(Boolean).join('\n').toLowerCase();
}

function sameOwner(a: JobRecord, b: JobRecord): boolean {
  if (a.project && b.project) return a.project.id === b.project.id;
  return Boolean(a.session && b.session && a.session === b.session);
}

const ANY_NUMBER = /\b\d+\b/g;
const NAMED_PID = /(?<=\bpid\s*[:=]\s*|--pid[=\s]|\bprocess\s+|\bkill\s+-0\s+|\bps\s+[^\n]*-p\s*)\d+\b/gi;

/**
 * The process ids a local job's text says it watches: those written as a
 * pid and, when it is waiting, any other number too. Read once per job and looked
 * up per pair. A pattern built and run for every pair of 574 jobs took 0.2 to
 * 0.3s a request and froze the server for seconds at a time (2026-12-24).
 */
function watchedPids(isWaiting: boolean, haystack: string): Set<string> {
  return new Set([...(haystack.match(NAMED_PID) ?? []), ...(isWaiting ? haystack.match(ANY_NUMBER) ?? [] : [])]);
}

/**
 * Drops local PID waiters from a session/project's `JobProgress[]` list
 * (`/api/conv/:id/jobs`, used by the composer strip and narrow panel) using
 * the same rule `foldWatchers` uses on the unified Jobs feed.
 */
export function omitLocalPidWatchers(jobs: JobProgress[], readScript: ScriptReader = readScriptFile): JobProgress[] {
  const folded = new Set<JobProgress>();
  const watched = new Map<JobProgress, Set<string>>();
  const watchedBy = (job: JobProgress): Set<string> => {
    let pids = watched.get(job);
    if (pids === undefined) {
      const sourceCmd = job.source?.kind === 'command' ? job.source.command : undefined;
      const text = [
        job.command,
        sourceCmd,
        job.waiting,
        job.label,
        job.why,
        ...(job.logTail ?? []),
        ...scriptPaths(job.command).map((p) => readScript(p) ?? ''),
        ...scriptPaths(sourceCmd).map((p) => readScript(p) ?? ''),
      ].filter(Boolean).join('\n').toLowerCase();
      pids = watchedPids(Boolean(job.waiting), text);
      watched.set(job, pids);
    }
    return pids;
  };
  const targets = jobs
    .filter((job) => typeof job.pid === 'number' && job.pid > 0)
    .sort((a, b) => a.startedAt - b.startedAt);
  for (const target of targets) {
    if (folded.has(target)) continue;
    const pid = String(target.pid);
    for (const local of jobs) {
      if (local === target || folded.has(local) || local.startedAt < target.startedAt) continue;
      if (!watchedBy(local).has(pid)) continue;
      folded.add(local);
    }
  }
  return jobs.filter((job) => !folded.has(job));
}

function toWatcher(local: JobRecord) {
  return {
    id: local.id,
    label: local.label,
    session: local.session ?? '',
    state: local.state,
    canStop: Boolean(local.canStop),
    startedAt: local.startedAt,
    endedAt: local.endedAt ?? null,
    command: local.command ?? null,
    ...(local.logTail ? { logTail: local.logTail } : {}),
  };
}

function attachWatchers(remote: JobRecord, matched: JobRecord[]): void {
  remote.watchers = [...(remote.watchers ?? []), ...matched.map(toWatcher)];
  // The worker that started the watcher is the one doing the work.
  const live = matched.find((w) => isActiveJobState(w.state)) ?? matched[0];
  if (!remote.project && live.project) remote.project = live.project;
  if (!remote.session && live.session) remote.session = live.session;
  if (!remote.worker && live.session && live.session !== remote.project?.id) remote.worker = live.session;
  if (!remote.why && live.why) remote.why = live.why;
}

/**
 * Folds local polling scripts, count commands, and PID waiters into the job
 * they watch. A local job watches a remote job when both belong to the same
 * project (or the remote job has not yet been linked to a project) and either:
 *   1. its command, provenance, waiting reason, label, why, output or script
 *      text names the remote job's own id; or
 *   2. it is a polling/waiting script whose lifetime overlaps the remote job,
 *      whose own label/command/script agrees with the remote job's kind of work
 *      (e.g. training vs labelling), and whose text names a resource id from
 *      the remote job's externalUrl — unambiguously picking one remote job.
 * A local job watches an earlier local job in the same session or project when
 * it waits on that job's PID (for example, after a restart cuts off a turn
 * while the original process keeps running). A shared dataset or project alone
 * never links two jobs.
 */
export function foldWatchers(jobs: JobRecord[], readScript: ScriptReader = readScriptFile): JobRecord[] {
  const services = jobs.filter((job) => job.service);
  if (services.length > 0) return [...foldWatchers(jobs.filter((job) => !job.service), readScript), ...services];
  const folded = new Set<string>();
  const scriptCache = new Map<string, string[]>();
  const haystacks = new Map<string, string>();
  const scriptsOf = (local: JobRecord): string[] => {
    let scripts = scriptCache.get(local.id);
    if (scripts === undefined) {
      scripts = readTopScripts(local, readScript);
      scriptCache.set(local.id, scripts);
    }
    return scripts;
  };
  const haystackOf = (local: JobRecord): string => {
    let text = haystacks.get(local.id);
    if (text === undefined) {
      text = watcherHaystack(local, scriptsOf(local));
      haystacks.set(local.id, text);
    }
    return text;
  };

  // Nested scripts count only here; the single-run passes below read top-level scripts as before.
  const nestedScripts = new Map<string, string[]>();
  const nestedOf = (local: JobRecord): string[] => {
    let scripts = nestedScripts.get(local.id);
    if (scripts === undefined) {
      scripts = readLocalScripts(local, readScript);
      nestedScripts.set(local.id, scripts);
    }
    return scripts;
  };
  // A script that names several runs either watches them all (kept as its own
  // row, not counted) or is work; either way it is not folded into one of them.
  const multi = markMultiWatchers(
    jobs,
    (local) => watcherHaystack(local, nestedOf(local)),
    (local) => [local.command, local.provenance, ...nestedOf(local)].filter(Boolean).join('\n'),
  );
  for (const id of [...multi.watchers, ...multi.work]) folded.add(id);

  for (const remote of jobs) {
    if (remote.provider === 'local') continue;
    const tokens = remoteIdTokens(remote.id);
    if (tokens.length === 0) continue;
    const matched: JobRecord[] = [];
    for (const local of jobs) {
      if (local.provider !== 'local' || folded.has(local.id)) continue;
      if (remote.project && local.project?.id !== remote.project.id) continue;
      const haystack = haystackOf(local);
      if (!tokens.some((token) => haystack.includes(token))) continue;
      folded.add(local.id);
      matched.push(local);
    }
    if (matched.length === 0) continue;
    attachWatchers(remote, matched);
  }

  // Pass 2: local polling scripts that watch a remote job via a parent resource
  // id in `externalUrl` (for example polling `datasets list <modelId>` for
  // `latestTraining` without naming the training run's own UUID).
  const remoteMeta = jobs
    .filter((job) => job.provider !== 'local')
    .map((remote) => ({
      remote,
      urlIds: remoteUrlIds(remote.externalUrl),
      stems: remoteActivityStems(remote),
    }))
    .filter((entry) => entry.urlIds.length > 0 && entry.stems.size > 0);

  if (remoteMeta.length > 0) {
    for (const local of jobs) {
      if (local.provider !== 'local' || folded.has(local.id)) continue;
      const scripts = scriptsOf(local);
      const commandAndScripts = [local.command, local.provenance, ...scripts].filter(Boolean).join('\n');
      if (!looksLikeRemoteWatcher(local, commandAndScripts)) continue;
      const localStems = activityStems([local.label, local.command, local.stateReason, ...scripts].filter(Boolean).join('\n'));
      if (localStems.size === 0) continue;
      const haystack = haystackOf(local);

      let candidates = remoteMeta.filter(({ remote, urlIds, stems }) => {
        if (remote.project && local.project?.id !== remote.project.id) return false;
        if (!lifetimesOverlap(local, remote)) return false;
        if (![...stems].some((stem) => localStems.has(stem))) return false;
        return urlIds.some((id) => urlIdTokens(id).some((tok) => haystack.includes(tok)));
      });
      if (candidates.length === 0) continue;

      if (candidates.length > 1 && isActiveJobState(local.state)) {
        const active = candidates.filter(({ remote }) => isActiveJobState(remote.state));
        if (active.length > 0) candidates = active;
      }
      if (candidates.length > 1) {
        const scored = candidates.map((entry) => {
          let hits = 0;
          for (const id of entry.urlIds) {
            if (urlIdTokens(id).some((tok) => haystack.includes(tok))) hits += 2;
            else if (EMBEDDED_UUID.test(id) && hasHexToken(haystack, id.slice(0, 4))) hits += 1;
          }
          return { entry, hits };
        });
        const best = Math.max(...scored.map((s) => s.hits));
        candidates = scored.filter((s) => s.hits === best).map((s) => s.entry);
      }
      if (candidates.length !== 1) continue;

      folded.add(local.id);
      attachWatchers(candidates[0].remote, [local]);
    }
  }

  const localTargets = jobs
    .filter((job) => job.provider === 'local' && !folded.has(job.id) && typeof job.pid === 'number' && job.pid > 0)
    .sort((a, b) => a.startedAt - b.startedAt);
  const watched = new Map<string, Set<string>>();
  const watchedBy = (local: JobRecord): Set<string> => {
    let pids = watched.get(local.id);
    if (pids === undefined) {
      pids = watchedPids(local.state === 'waiting', haystackOf(local));
      watched.set(local.id, pids);
    }
    return pids;
  };
  for (const target of localTargets) {
    if (folded.has(target.id)) continue;
    const pid = String(target.pid);
    const matched: JobRecord[] = [];
    for (const local of jobs) {
      if (local === target || local.provider !== 'local' || folded.has(local.id)) continue;
      if (local.startedAt < target.startedAt || !sameOwner(target, local)) continue;
      if (!watchedBy(local).has(pid)) continue;
      folded.add(local.id);
      matched.push(local);
    }
    if (matched.length === 0) continue;
    target.watchers = [...(target.watchers ?? []), ...matched.map(toWatcher)];
  }

  // Watchers of several runs stay listed; only single-target watchers fold away.
  return jobs.filter((job) => !folded.has(job.id) || Boolean(job.watches) || multi.work.has(job.id));
}

/**
 * Folds a failed local job into the later run in the same session that took
 * it over: the same command run again, or a job whose label extends the
 * failed one (`…, retry`), that started no earlier than a minute before the
 * failure ended and has since finished cleanly or is still running. The
 * failure leaves the feed and rides on the rerun as an earlier attempt, so
 * one piece of work is one row. A later run that also failed or was stopped
 * takes over nothing, so a failure stays in Needs attention until something
 * has actually replaced it.
 */
export function foldSuperseded(jobs: JobRecord[]): JobRecord[] {
  const RETRY_LEAD_MS = 60_000;
  const folded = new Set<JobRecord>();
  for (const failed of jobs) {
    if (failed.provider !== 'local' || failed.state !== 'failed' || !failed.session) continue;
    const ended = failed.endedAt ?? failed.updatedAt;
    const label = failed.label.trim().toLowerCase();
    const takeover = jobs
      .filter((other) => other !== failed && other.provider === 'local' && other.session === failed.session)
      .filter((other) => other.startedAt >= ended - RETRY_LEAD_MS && other.startedAt > failed.startedAt)
      .filter((other) => other.state === 'completed' || (isActiveJobState(other.state) && other.state !== 'stalled'))
      .filter((other) => (failed.command && other.command === failed.command)
        || other.label.trim().toLowerCase().startsWith(label))
      .sort((a, b) => a.startedAt - b.startedAt)[0];
    if (!takeover) continue;
    folded.add(failed);
    (takeover.earlierAttempts ??= []).push({
      id: failed.id,
      label: failed.label,
      done: failed.done,
      total: failed.total,
      reason: failed.exitCode === 124 ? 'Timed out' : failed.stateReason ?? null,
      startedAt: failed.startedAt,
      endedAt: failed.endedAt ?? null,
    });
  }
  return jobs.filter((job) => !folded.has(job));
}

/**
 * The thread a job was started for: the one its worker was on at the time,
 * open or closed since. Null when nothing says, as for the coordinator's own
 * jobs: what the worker or the project has turned to since is not what the job
 * is for (27 Dec 2026: a tide check still running after its worker went on to
 * the slipway was shown as slipway work).
 */
function threadFor(job: JobRecord, state: ProjectState, workers: WorkerCardState[]): ProjectOpenThread | null {
  const worker = job.worker ?? (job.session && job.session !== job.project?.id ? job.session : null);
  if (!worker) return null;
  const card = workers.find((w) => w.worker === worker);
  const seq = threadOfWorkerAt(card ?? { worker, thread: null, movedOn: false }, job.startedAt, state.open);
  return [...state.open, ...state.closed].find((thread) => thread.seq === seq) ?? null;
}

/** The thread's own statement of what it is for, as a reason a job runs. */
export function threadWhy(context: JobProjectContext | null | undefined, state: ProjectState | null): string | null {
  const seq = context?.thread?.seq;
  if (seq == null || !state) return null;
  const thread = [...state.open, ...state.closed].find((t) => t.seq === seq);
  return thread ? withoutThreadRefs(thread.text).trim() || null : null;
}

/**
 * Where a project stands for one item from it, as Jobs and Inbox both show it:
 * its Track, what it is for, its `Now:` line, and the open thread the item
 * serves (with that thread's own summary of what has happened so far).
 */
export function projectContextOf(
  id: string,
  title: string,
  state: ProjectState,
  workers: Array<Pick<WorkerCardState, 'worker' | 'thread' | 'movedOn' | 'archived'>>,
  thread: ProjectOpenThread | null,
): ProjectContext {
  return {
    id,
    title,
    track: deriveTrack(state, workers).map(({ seq, label, state: step }) => ({ seq, label, state: step })),
    thread: thread
      ? {
        seq: thread.seq,
        name: withoutThreadRefs(thread.name ?? thread.text).trim(),
        label: thread.label ? withoutThreadRefs(thread.label).trim() : null,
        nextAction: thread.nextAction ? withoutThreadRefs(thread.nextAction).trim() : null,
        summary: thread.summary ? withoutThreadRefs(thread.summary).trim() || null : null,
      }
      : null,
    now: storyNow(state.story?.text),
    outcome: state.outcome?.trim() || null,
  };
}

/** Attaches project context and progress kind to every job, reading each project once. */
export function attachProjectContext(jobs: JobRecord[], readProject: ProjectReader): Map<string, ProjectState | null> {
  const cache = new Map<string, ProjectSnapshot | null>();
  const states = new Map<string, ProjectState | null>();
  for (const job of jobs) {
    job.progressKind = progressKindOf(job);
    const projectId = job.project?.kind === 'session' ? null : job.project?.id;
    if (!projectId) continue;
    if (!cache.has(projectId)) {
      let snap: ProjectSnapshot | null = null;
      try {
        snap = readProject(projectId);
      } catch {
        snap = null;
      }
      cache.set(projectId, snap);
      states.set(projectId, snap?.state ?? null);
    }
    const snap = cache.get(projectId);
    if (!snap?.state) continue;
    job.projectContext = projectContextOf(projectId, snap.title, snap.state, snap.workers, threadFor(job, snap.state, snap.workers));
  }
  return states;
}
