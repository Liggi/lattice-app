/**
 * The checks a local job waits on, attached to that job's own row in Jobs.
 *
 * A job waits on CI when it counts nothing of its own, shows it waits (it was
 * started as a wait, or its text watches or polls: `--watch`, `gh run watch`,
 * a loop that sleeps), and its command, or a script the command names (read,
 * never run), asks GitHub about exactly one pull request or workflow run: `gh pr checks|view <n>`, a
 * `github.com/<owner>/<repo>/pull/<n>` link, `gh api repos/<owner>/<repo>/pulls/<n>`,
 * or `gh run watch|view <id>`. The repo is the one the text names
 * (`--repo`, `-R`, the link), else the checkout a `cd <dir> &&` moves to,
 * else the session's working directory. Anything ambiguous (two numbers, a
 * shell variable) matches nothing.
 *
 * While the job runs its checks are read in the background at most once a
 * minute, four at a time; the feed never waits on GitHub. Everything is kept
 * per run of a job (its id and start), since a later job may reuse the same
 * session and label. When the job ends its checks are frozen as last read, so
 * a later push never rewrites what it waited on. Read-only.
 */

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { parseJson } from '../../utils/json.js';
import { isActiveJobState, type JobPullRequest, type JobRecord } from '../../types/jobs.js';
import { githubSlug } from './project-shipping.js';
import { readableError, readPull, readRun, withTypicalDurations, type PullRead } from './pull-checks.js';

export interface WaitTarget {
  repo: string | null;
  pr: number | null;
  run: number | null;
  /** The directory a `cd <dir> &&` in the command moves to, for a target that names no repo. */
  dir: string | null;
}

const REPO = /^[\w.-]+\/[\w.-]+$/;

/** The one pull request or workflow run `text` waits on, or null when it names none or more than one. */
export function waitTargetOf(text: string): WaitTarget | null {
  const found: Array<{ repo: string | null; pr: number | null; run: number | null }> = [];
  for (const m of text.matchAll(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g)) found.push({ repo: m[1], pr: Number(m[2]), run: null });
  for (const m of text.matchAll(/\brepos\/([\w.-]+\/[\w.-]+)\/pulls\/(\d+)/g)) found.push({ repo: m[1], pr: Number(m[2]), run: null });
  for (const m of text.matchAll(/\bgh\s+(pr|run)\s+(checks|view|watch)\b([^\n;|&]*)/g)) {
    if (m[1] === 'pr' && m[2] === 'watch') continue;
    if (m[1] === 'run' && m[2] === 'checks') continue;
    const args = m[3];
    const repo = /(?:--repo|-R)[ =]([\w.-]+\/[\w.-]+)/.exec(args)?.[1] ?? null;
    // Flags that take a value (`--interval 30`, `--json name`) go first, so their values are not read as numbers.
    const bare = args.replace(/(?:--repo|-R|--interval|-i|--json|--jq|-q|--template|-t|--job|-j|--attempt)[ =]\S+/g, '').replace(/--?[\w-]+(?:=\S+)?/g, '');
    const numbers = [...bare.matchAll(/(?:^|\s)#?(\d+)(?=\s|$)/g)].map((x) => Number(x[1]));
    if (numbers.length !== 1) continue;
    found.push(m[1] === 'pr' ? { repo, pr: numbers[0], run: null } : { repo, pr: null, run: numbers[0] });
  }
  const keys = new Set(found.map((f) => `${f.pr ?? ''}:${f.run ?? ''}`));
  if (keys.size !== 1) return null;
  const repos = new Set(found.map((f) => f.repo).filter((r): r is string => Boolean(r && REPO.test(r))));
  if (repos.size > 1) return null;
  const dir = /(?:^|[;&|]\s*)cd\s+("?)(\/[^"\s;&|]+)\1\s*&&/.exec(text)?.[2] ?? null;
  return { repo: [...repos][0] ?? null, pr: found[0].pr, run: found[0].run, dir };
}

/**
 * Whether the text waits rather than looks once: `gh pr checks --watch`,
 * `gh run watch`, or a loop that sleeps between reads. A one-off
 * `gh pr view` before a build is not a wait.
 */
export function watchesOrPolls(text: string): boolean {
  if (/--watch\b|\bgh\s+run\s+watch\b/.test(text)) return true;
  const loops = /\b(?:while|until|for)\b/.test(text);
  const sleeps = /\bsleep\s+\d|\btime\.sleep\s*\(|\bawait\s+sleep\s*\(|\bsetTimeout\s*\(|\bsetInterval\s*\(/.test(text);
  return loops && sleeps;
}

/** Script files a command names, read one level down as Jobs reads them for watchers; never run. */
function commandText(command: string, readScript: (file: string) => string | null): string {
  const scripts = command.split(/[\s"';`()]+/).filter((t) => t.startsWith('/') && /\.(sh|py|mjs|js|ts|bash)$/.test(t));
  return [command, ...scripts.map((file) => readScript(file) ?? '')].join('\n');
}

export function readScriptFile(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8').slice(0, 64 * 1024);
  } catch {
    return null;
  }
}

/** Whether a job is a wait at all: local, not a service, counting nothing of its own. */
export function isWaitJob(job: JobRecord): boolean {
  return job.provider === 'local' && !job.service && !job.total && !(job.stages && job.stages.length > 1);
}

interface Entry {
  /** Null for a job that ended before anything was read. */
  target: { repo: string; pr: number | null; run: number | null } | null;
  pull: JobPullRequest | null;
  frozen: boolean;
  /** When the job ended, for a frozen entry. */
  endedAt?: number | null;
}

export interface CiWaitReads {
  readPull(repo: string, pr: number): Promise<PullRead>;
  readRun(repo: string, run: number): Promise<PullRead>;
  typical(repo: string, checks: JobPullRequest['checks']): Promise<JobPullRequest['checks']>;
  slug(dir: string): Promise<string | null>;
  readScript(file: string): string | null;
}

export const ghWaitReads: CiWaitReads = { readPull, readRun, typical: withTypicalDurations, slug: githubSlug, readScript: readScriptFile };

/** Reads at once across all waiting jobs, so `gh` is not flooded. */
const CONCURRENCY = 4;
/** A waiting job's checks are re-read this often: the project panel's own cadence for GitHub reads. */
const REFRESH_MS = 60_000;
/** Ended jobs leave the feed after a day; their frozen checks go with them. */
const KEEP_MS = 24 * 60 * 60_000;

/** One run of a job: a later job may reuse the session and label, and so the id. */
function instanceOf(job: JobRecord): string {
  return `${job.id}@${job.startedAt}`;
}

export class CiWaitChecks {
  readonly changes = new EventEmitter();
  private entries = new Map<string, Entry>();
  private targetText = new Map<string, string>();
  private inFlight = new Set<string>();
  private lastStart = new Map<string, number>();
  private queue: Array<() => Promise<void>> = [];
  private running = 0;

  constructor(private readonly reads: CiWaitReads = ghWaitReads, private readonly file: string | null = null) {
    if (!file) return;
    try {
      for (const [id, entry] of Object.entries(parseJson(fs.readFileSync(file, 'utf8')) as Record<string, Entry>)) this.entries.set(id, entry);
    } catch {
      // No saved checks yet.
    }
  }

  /**
   * Puts each wait job's checks on its record, as last read, and starts a
   * read for those due. `cwdOf` names a session's working directory.
   */
  attach(jobs: JobRecord[], cwdOf: (session: string) => string | null, now = Date.now()): void {
    for (const job of jobs) {
      if (!isWaitJob(job)) continue;
      const key = instanceOf(job);
      const entry = this.entries.get(key);
      if (entry?.frozen) {
        if (entry.pull) Object.assign(job, { pullRequest: entry.pull, pullRequestFrozen: true });
        continue;
      }
      if (!isActiveJobState(job.state)) {
        // Ended: keep the checks as last read; nothing is read after, and a read still running is dropped.
        if (entry || this.inFlight.has(key)) {
          this.entries.set(key, { target: entry?.target ?? null, pull: entry?.pull ?? null, frozen: true, endedAt: job.endedAt ?? now });
          this.save();
        }
        this.release(key);
        if (entry?.pull) Object.assign(job, { pullRequest: entry.pull, pullRequestFrozen: true });
        continue;
      }
      if (entry?.pull) job.pullRequest = entry.pull;
      if (!this.inFlight.has(key) && now - (this.lastStart.get(key) ?? 0) >= REFRESH_MS) {
        this.lastStart.set(key, now);
        this.inFlight.add(key);
        this.enqueue(() => this.read(key, job, cwdOf).finally(() => this.inFlight.delete(key)));
      }
    }
    for (const [key, entry] of this.entries) if (entry.frozen && now - (entry.endedAt ?? now) > KEEP_MS) this.entries.delete(key);
  }

  /** Drops what was kept to read an ended job: its command and script text, and its read clock. */
  private release(key: string): void {
    this.targetText.delete(key);
    this.lastStart.delete(key);
  }

  /** Waits for every read started so far; for tests and the preview. */
  async settle(): Promise<void> {
    while (this.running > 0 || this.queue.length > 0) await new Promise((r) => setTimeout(r, 5));
  }

  private enqueue(work: () => Promise<void>): void {
    this.queue.push(work);
    this.pump();
  }

  private pump(): void {
    while (this.running < CONCURRENCY && this.queue.length > 0) {
      const work = this.queue.shift()!;
      this.running += 1;
      void work().catch(() => {}).finally(() => { this.running -= 1; this.pump(); });
    }
  }

  private async target(key: string, job: JobRecord, cwdOf: (session: string) => string | null): Promise<Entry['target']> {
    let text = this.targetText.get(key);
    if (text === undefined) {
      text = commandText(job.command ?? '', (file) => this.reads.readScript(file));
      // Kept only while the job runs; `release` drops it when the job ends.
      this.targetText.set(key, text);
    }
    if (job.state !== 'waiting' && !watchesOrPolls(text)) return null;
    const found = waitTargetOf(text);
    if (!found) return null;
    const dir = found.dir ?? (job.session ? cwdOf(job.session) : null);
    const repo = found.repo ?? (dir ? await this.reads.slug(dir) : null);
    return repo ? { repo, pr: found.pr, run: found.run } : null;
  }

  private async read(key: string, job: JobRecord, cwdOf: (session: string) => string | null): Promise<void> {
    const target = await this.target(key, job, cwdOf);
    if (!target) return;
    const before = this.entries.get(key);
    const readAt = Date.now();
    let pull: JobPullRequest;
    try {
      const read = target.pr !== null ? await this.reads.readPull(target.repo, target.pr) : await this.reads.readRun(target.repo, target.run!);
      const checks = await this.reads.typical(target.repo, read.checks).catch(() => read.checks);
      const sameHead = before?.pull?.headSha === read.headSha;
      pull = { ...read, checks, readAt, readError: null, headSeenAt: sameHead ? before!.pull!.headSeenAt : readAt };
    } catch (error) {
      const readError = readableError(error instanceof Error ? error.message : String(error));
      // The last good read stays, marked: it is history now, never a current result.
      // With none, the wait still says GitHub could not be read rather than showing nothing.
      pull = before?.pull && !before.pull.unread ? { ...before.pull, readError } : unreadPull(target, readAt, readError);
    }
    // A job that ended while this read ran keeps what it had when it ended.
    if (this.entries.get(key)?.frozen) return;
    this.entries.set(key, { target, pull, frozen: false });
    this.save();
    if (JSON.stringify(before?.pull ?? null) !== JSON.stringify(pull)) this.changes.emit('changed', job.session);
  }

  private save(): void {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const temp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(Object.fromEntries(this.entries)));
      fs.renameSync(temp, this.file);
    } catch {
      // The checks are a convenience; a failed save loses only the frozen history.
    }
  }
}

/** A matched wait GitHub has not answered for yet: what it waits on, and why it could not be read. */
function unreadPull(target: NonNullable<Entry['target']>, readAt: number, readError: string): JobPullRequest {
  const url = target.pr !== null ? `https://github.com/${target.repo}/pull/${target.pr}` : `https://github.com/${target.repo}/actions/runs/${target.run}`;
  return { repo: target.repo, number: target.pr, url, branch: '', headSha: '', headSeenAt: readAt, draft: false, review: null, checks: [], readAt, readError, unread: true };
}
