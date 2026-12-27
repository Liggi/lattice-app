/**
 * A pull request's (or a workflow run's commit's) checks read from GitHub
 * with `gh`, read-only, bucketed as `gh pr checks` buckets them, with how
 * long each check usually takes from recent successful runs of the same
 * workflow job. Used to show a job that waits on CI what it waits on
 * (`ci-wait-checks.ts`).
 */

import { execFile } from 'node:child_process';
import { parseJson } from '../../utils/json.js';
import type { JobPullCheck, JobPullCheckOutcome, JobPullRequest, JobPullReview } from '../../types/jobs.js';
import { run } from './project-shipping.js';

/**
 * `gh pr view` asks for a commit's first 100 checks and drops the page info,
 * so a pull request with this many may have more; its checks are then read
 * whole with `gh pr checks`, which pages through them.
 */
export const ROLLUP_PAGE = 100;

/** One entry of GitHub's status check rollup: a check run (`name`) or a commit status (`context`). */
export interface RollupEntry {
  __typename?: string;
  name?: string;
  context?: string;
  workflowName?: string;
  status?: string;
  conclusion?: string | null;
  state?: string;
  detailsUrl?: string;
  targetUrl?: string;
  startedAt?: string;
  completedAt?: string;
}

/** A `gh` failure in a few plain words: the HTTP status, a timeout, or signing in; never the GraphQL URL. */
export function readableError(raw: string): string {
  const status = /HTTP (\d{3})/.exec(raw)?.[1];
  if (status) return `GitHub answered ${status}`;
  if (/timed out/i.test(raw)) return 'GitHub took too long to answer';
  if (/auth|login|token/i.test(raw)) return 'gh is not signed in';
  if (/could not resolve host|network|ENOTFOUND|ECONNRESET/i.test(raw)) return 'GitHub could not be reached';
  return raw.replace(/\s*\(https?:\/\/[^)]*\)/g, '').slice(0, 120);
}

/** Buckets a check as `gh pr checks` does, so the two always agree. */
export function checkOutcome(entry: RollupEntry): JobPullCheckOutcome {
  if (entry.__typename === 'StatusContext' || (entry.context !== undefined && entry.name === undefined)) {
    switch ((entry.state ?? '').toUpperCase()) {
      case 'SUCCESS': return 'passed';
      case 'ERROR':
      case 'FAILURE': return 'failed';
      case 'EXPECTED': return 'queued';
      default: return 'running';
    }
  }
  const status = (entry.status ?? '').toUpperCase();
  if (status !== 'COMPLETED') return ['QUEUED', 'PENDING', 'WAITING', 'REQUESTED'].includes(status) ? 'queued' : 'running';
  switch ((entry.conclusion ?? '').toUpperCase()) {
    case 'SUCCESS': return 'passed';
    case 'SKIPPED':
    case 'NEUTRAL': return 'skipped';
    case 'CANCELLED': return 'cancelled';
    case 'FAILURE':
    case 'ERROR':
    case 'TIMED_OUT':
    case 'ACTION_REQUIRED':
    case 'STARTUP_FAILURE':
    case 'STALE': return 'failed';
    // A completed run with no conclusion GitHub names is not a pass.
    default: return 'running';
  }
}

/** A link to open in the browser: http(s) only, so a status's target can never run script. */
function safeUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function epoch(at: string | undefined): number | null {
  if (!at || at.startsWith('0001-')) return null;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
}

/** The latest run of each check, keyed by workflow and name as `gh pr checks` keys them; a rerun replaces its earlier run. */
export function latestChecks(rollup: RollupEntry[]): JobPullCheck[] {
  const byKey = new Map<string, JobPullCheck>();
  for (const entry of rollup) {
    const name = (entry.name ?? entry.context ?? '').trim();
    if (!name) continue;
    const check: JobPullCheck = {
      name,
      workflow: entry.workflowName?.trim() || null,
      outcome: checkOutcome(entry),
      url: safeUrl(entry.detailsUrl ?? entry.targetUrl),
      startedAt: epoch(entry.startedAt),
      completedAt: epoch(entry.completedAt),
    };
    const key = `${check.workflow ?? ''}\0${name}`;
    const seen = byKey.get(key);
    if (!seen || (check.startedAt ?? 0) >= (seen.startedAt ?? 0)) byKey.set(key, check);
  }
  return [...byKey.values()];
}

/** The latest run of each check from an already-shaped list, keyed as `latestChecks` keys them. */
function dedupe(checks: JobPullCheck[]): JobPullCheck[] {
  const byKey = new Map<string, JobPullCheck>();
  for (const check of checks) {
    const key = `${check.workflow ?? ''}\0${check.name}`;
    const seen = byKey.get(key);
    if (!seen || (check.startedAt ?? 0) >= (seen.startedAt ?? 0)) byKey.set(key, check);
  }
  return [...byKey.values()];
}

function reviewOf(decision: string | null): JobPullReview {
  switch (decision) {
    case 'APPROVED': return 'approved';
    case 'CHANGES_REQUESTED': return 'changes-requested';
    case 'REVIEW_REQUIRED': return 'review-required';
    default: return null;
  }
}


interface GhCheckRow { name: string; workflow?: string; state?: string; bucket: string; link?: string; startedAt?: string; completedAt?: string }

/** `gh pr checks` rows in the same shape; its buckets are the ones `checkOutcome` mirrors. */
export function fromPrChecks(rows: GhCheckRow[]): JobPullCheck[] {
  return rows.map((row) => ({
    name: row.name,
    workflow: row.workflow?.trim() || null,
    outcome: row.bucket === 'pass' ? 'passed' : row.bucket === 'fail' ? 'failed' : row.bucket === 'cancel' ? 'cancelled'
      : row.bucket === 'skipping' ? 'skipped' : /QUEUED|PENDING|WAITING|REQUESTED|EXPECTED/i.test(row.state ?? '') ? 'queued' : 'running',
    url: safeUrl(row.link),
    startedAt: epoch(row.startedAt),
    completedAt: epoch(row.completedAt),
  }));
}

/** `gh pr checks` exits 1 when a check failed and 8 while some are pending; its JSON is on stdout either way. */
function runChecks(slug: string, number: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('gh', ['pr', 'checks', String(number), '--repo', slug, '--json', 'name,workflow,state,bucket,link,startedAt,completedAt'],
      { timeout: 20_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (stdout.trim().startsWith('[')) resolve(stdout);
        else reject(new Error(error?.killed ? 'timed out' : String(stderr || error?.message || 'no output').split('\n')[0]));
      });
  });
}


const PULL_FIELDS = 'number,url,headRefName,headRefOid,isDraft,reviewDecision,statusCheckRollup';

export type PullRead = Omit<JobPullRequest, 'readAt' | 'readError' | 'headSeenAt'>;

/** The two `gh` reads `readPull` makes, apart so a test can play a push between them. */
export interface PullGh {
  view(repo: string, number: number, fields: string): Promise<string>;
  checks(repo: string, number: number): Promise<string>;
}
const pullGh: PullGh = {
  view: (repo, number, fields) => run('gh', ['pr', 'view', String(number), '--repo', repo, '--json', fields]),
  checks: (repo, number) => runChecks(repo, number),
};

/** One pull request's head commit and its checks, read whole even past the first page, and only as one commit. */
export async function readPull(repo: string, number: number, gh: PullGh = pullGh): Promise<PullRead> {
  const pull = parseJson(await gh.view(repo, number, PULL_FIELDS)) as {
    number: number; url: string; headRefName: string; headRefOid: string; isDraft: boolean; reviewDecision: string | null; statusCheckRollup: RollupEntry[] | null;
  };
  const rollup = pull.statusCheckRollup ?? [];
  let checks = latestChecks(rollup);
  let incomplete = false;
  if (rollup.length >= ROLLUP_PAGE) {
    // `gh pr checks` reads by number, not commit: the head is asked again afterwards, and a push in
    // between (or a failed read) keeps only the first hundred, shown but never as a pass.
    try {
      const all = fromPrChecks(parseJson(await gh.checks(repo, number)) as GhCheckRow[]);
      const head = (parseJson(await gh.view(repo, number, 'headRefOid')) as { headRefOid: string }).headRefOid;
      if (head === pull.headRefOid) checks = dedupe(all);
      else incomplete = true;
    } catch {
      incomplete = true;
    }
  }
  return {
    repo, number: pull.number, url: safeUrl(pull.url) ?? `https://github.com/${repo}/pull/${number}`, branch: pull.headRefName,
    headSha: pull.headRefOid, draft: pull.isDraft, review: reviewOf(pull.reviewDecision), checks, ...(incomplete ? { incomplete: true } : {}),
  };
}

/** A workflow run's commit and every check run on it: a wait on one run is a wait on that commit's checks. */
/**
 * A workflow run's own jobs, not every check on its commit: another workflow
 * on the same commit is not what the job waits on. Each job carries the run's
 * workflow name, which its usual time is looked up by. `gh` lists the latest
 * attempt's jobs, a page of 100 at a time.
 */
export async function readRun(repo: string, runId: number, gh: (args: string[]) => Promise<string> = (args) => run('gh', args)): Promise<PullRead> {
  const view = parseJson(await gh(['run', 'view', String(runId), '--repo', repo, '--json', 'headSha,headBranch,url,workflowName'])) as { headSha: string; headBranch: string; url: string; workflowName?: string };
  const lines = (await gh(['api', '--paginate', `repos/${repo}/actions/runs/${runId}/jobs?per_page=100`, '--jq', '.jobs[] | tojson']))
    .trim().split('\n').filter(Boolean);
  const jobs = lines.map((line) => parseJson(line)) as Array<{ name: string; status: string; conclusion: string | null; started_at?: string | null; completed_at?: string | null; html_url?: string }>;
  const rollup: RollupEntry[] = jobs.map((c) => ({
    __typename: 'CheckRun', name: c.name, workflowName: view.workflowName ?? '', status: c.status.toUpperCase(), conclusion: c.conclusion ? c.conclusion.toUpperCase() : null,
    startedAt: c.started_at ?? undefined, completedAt: c.completed_at ?? undefined, detailsUrl: c.html_url,
  }));
  return {
    repo, number: null, url: safeUrl(view.url) ?? `https://github.com/${repo}/actions/runs/${runId}`, branch: view.headBranch,
    headSha: view.headSha, draft: false, review: null, checks: latestChecks(rollup),
  };
}

/** Successful runs per workflow whose job durations make a check's usual time. */
const HISTORY_RUNS = 5;
/** Fewer samples than this give no estimate: one or two runs say little about the next. */
export const MIN_SAMPLES = 3;
/** Run lists are re-read hourly: usual durations move slowly, and each read costs REST calls. */
const HISTORY_FRESH_MS = 60 * 60_000;
const runsCache = new Map<string, { at: number; runs: Promise<Array<{ id: number; name: string }>> }>();
const jobsCache = new Map<number, Promise<Array<{ name: string; ms: number }>>>();

function recentRuns(repo: string): Promise<Array<{ id: number; name: string }>> {
  const hit = runsCache.get(repo);
  if (hit && Date.now() - hit.at < HISTORY_FRESH_MS) return hit.runs;
  const runs = run('gh', ['api', `repos/${repo}/actions/runs?status=success&per_page=50`, '--jq', '[.workflow_runs[] | {id, name}]'])
    .then((out) => parseJson(out) as Array<{ id: number; name: string }>);
  runsCache.set(repo, { at: Date.now(), runs });
  runs.catch(() => runsCache.delete(repo));
  return runs;
}

function runJobs(repo: string, id: number): Promise<Array<{ name: string; ms: number }>> {
  let jobs = jobsCache.get(id);
  if (!jobs) {
    jobs = run('gh', ['api', `repos/${repo}/actions/runs/${id}/jobs?per_page=100`, '--jq', '[.jobs[] | select(.conclusion == "success") | {name, started_at, completed_at}]'])
      .then((out) => (parseJson(out) as Array<{ name: string; started_at: string; completed_at: string }>)
        .map((job) => ({ name: job.name, ms: Date.parse(job.completed_at) - Date.parse(job.started_at) }))
        .filter((job) => Number.isFinite(job.ms) && job.ms > 0));
    jobsCache.set(id, jobs);
    jobs.catch(() => jobsCache.delete(id));
    if (jobsCache.size > 2000) jobsCache.delete(jobsCache.keys().next().value!);
  }
  return jobs;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Each unfinished check gains `typicalMs` and `typicalRuns` where its workflow's recent successful runs give enough samples. */
export async function withTypicalDurations(repo: string, checks: JobPullCheck[]): Promise<JobPullCheck[]> {
  const workflows = [...new Set(checks.filter((c) => c.workflow && (c.outcome === 'running' || c.outcome === 'queued')).map((c) => c.workflow!))];
  if (workflows.length === 0) return checks;
  const runs = await recentRuns(repo);
  const samples = new Map<string, number[]>();
  for (const workflow of workflows) {
    const ids = runs.filter((r) => r.name === workflow).slice(0, HISTORY_RUNS).map((r) => r.id);
    for (const jobs of await Promise.all(ids.map((id) => runJobs(repo, id).catch(() => [])))) {
      for (const job of jobs) {
        const key = `${workflow}\0${job.name}`;
        samples.set(key, [...(samples.get(key) ?? []), job.ms]);
      }
    }
  }
  return checks.map((check) => {
    const found = samples.get(`${check.workflow ?? ''}\0${check.name}`) ?? [];
    return found.length >= MIN_SAMPLES ? { ...check, typicalMs: Math.round(median(found)), typicalRuns: found.length } : check;
  });
}
