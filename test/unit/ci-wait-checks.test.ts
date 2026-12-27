import { describe, expect, it } from 'vitest';
import { checkOutcome, latestChecks, median, readPull, readRun, ROLLUP_PAGE, type PullGh, type PullRead, type RollupEntry } from '../../src/services/sessions/pull-checks';
import { CiWaitChecks, waitTargetOf, watchesOrPolls, type CiWaitReads } from '../../src/services/sessions/ci-wait-checks';
import { ciWaitSummary } from '../../src/types/ci-checks';
import type { JobPullCheck, JobPullRequest, JobRecord } from '../../src/types/jobs';

const T0 = Date.parse('2026-12-12T10:00:00Z');
const MIN = 60_000;

const check = (name: string, outcome: JobPullCheck['outcome'], over: Partial<JobPullCheck> = {}): JobPullCheck => ({
  name, workflow: 'CI', outcome, url: null, startedAt: T0, completedAt: outcome === 'running' || outcome === 'queued' ? null : T0 + 2 * MIN, ...over,
});
const pull = (checks: JobPullCheck[], over: Partial<JobPullRequest> = {}): JobPullRequest => ({
  repo: 'o/r', number: 7, url: 'https://github.com/o/r/pull/7', branch: 'b', headSha: 'sha1', headSeenAt: T0, draft: false, review: null,
  checks, readAt: T0 + 5 * MIN, readError: null, ...over,
});

describe('waitTargetOf', () => {
  it('finds the one pull request or run a wait command names', () => {
    expect(waitTargetOf('gh pr checks 418 --repo o/r --watch')).toMatchObject({ repo: 'o/r', pr: 418, run: null });
    expect(waitTargetOf('cd /src/app && gh pr checks 12 --watch --interval 30')).toMatchObject({ repo: null, pr: 12, dir: '/src/app' });
    expect(waitTargetOf('gh run watch 9911 --repo o/r --exit-status')).toMatchObject({ repo: 'o/r', pr: null, run: 9911 });
    expect(waitTargetOf('python3 poll.py\nURL = "https://github.com/o/r/pull/55"')).toMatchObject({ repo: 'o/r', pr: 55 });
  });

  it('matches nothing when the text is ambiguous or is not a wait on checks', () => {
    expect(waitTargetOf('gh pr checks "$PR" --watch')).toBeNull();
    expect(waitTargetOf('gh pr checks 1 --watch; gh pr checks 2 --watch')).toBeNull();
    expect(waitTargetOf('gh pr diff 7 --repo o/r')).toBeNull();
    expect(waitTargetOf('npm run build # PR #7')).toBeNull();
  });

  it('tells a wait from a one-off look', () => {
    expect(watchesOrPolls('gh pr checks 7 --repo o/r --watch')).toBe(true);
    expect(watchesOrPolls('while true; do gh pr checks 7; sleep 30; done')).toBe(true);
    expect(watchesOrPolls('import time\nwhile not done:\n    done = poll()\n    time.sleep(20)')).toBe(true);
    expect(watchesOrPolls('gh pr view 7 --repo o/r && npm run build')).toBe(false);
  });
});

describe('checks as gh pr checks buckets them', () => {
  it('buckets check runs and commit statuses, and keeps a rerun\'s latest run', () => {
    expect(checkOutcome({ __typename: 'CheckRun', name: 'a', status: 'COMPLETED', conclusion: 'TIMED_OUT' })).toBe('failed');
    expect(checkOutcome({ __typename: 'CheckRun', name: 'a', status: 'QUEUED', conclusion: null })).toBe('queued');
    expect(checkOutcome({ __typename: 'StatusContext', context: 'ci/x', state: 'ERROR' })).toBe('failed');
    const runs: RollupEntry[] = [
      { __typename: 'CheckRun', name: 'test', workflowName: 'CI', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: new Date(T0).toISOString() },
      { __typename: 'CheckRun', name: 'test', workflowName: 'CI', status: 'IN_PROGRESS', conclusion: null, startedAt: new Date(T0 + MIN).toISOString() },
    ];
    expect(latestChecks(runs).map((c) => c.outcome)).toEqual(['running']);
  });
});

describe('the wait summary', () => {
  it('ends the wait with the last of the parallel checks, and names a failure first', () => {
    const now = T0 + 3 * MIN;
    const mixed = pull([check('lint', 'passed'), check('unit', 'running', { typicalMs: 6 * MIN }), check('e2e', 'running', { typicalMs: 10 * MIN })]);
    expect(ciWaitSummary(mixed, now)).toMatchObject({ endsAt: T0 + 10 * MIN, holdup: { name: 'e2e' } });
    const failing = pull([check('lint', 'failed'), check('e2e', 'running', { typicalMs: 10 * MIN })]);
    expect(ciWaitSummary(failing, now).holdup?.name).toBe('lint');
  });

  it('gives no end with a queued check, a check without history, one past its usual time, or a stale read', () => {
    const now = T0 + 3 * MIN;
    expect(ciWaitSummary(pull([check('a', 'running', { typicalMs: 6 * MIN }), check('b', 'queued', { startedAt: null })]), now).endsAt).toBeNull();
    expect(ciWaitSummary(pull([check('a', 'running', { typicalMs: 6 * MIN }), check('b', 'running')]), now).endsAt).toBeNull();
    expect(ciWaitSummary(pull([check('a', 'running', { typicalMs: 2 * MIN })]), now).endsAt).toBeNull();
    expect(ciWaitSummary(pull([check('a', 'running', { typicalMs: 6 * MIN })], { readError: 'GitHub answered 502' }), now)).toMatchObject({ endsAt: null, stale: true });
    expect(ciWaitSummary(pull([check('a', 'running', { typicalMs: 6 * MIN })], { incomplete: true }), now)).toMatchObject({ endsAt: null, incomplete: true });
    expect(median([5, 1, 9, 3])).toBe(4);
  });
});

describe('readPull past the first page', () => {
  it('keeps only the first page, never as a pass, when a push lands between the list and the full read', async () => {
    const page = Array.from({ length: ROLLUP_PAGE }, (_, i) => ({ __typename: 'CheckRun', name: `shard ${i}`, workflowName: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS' }));
    let head = 'sha1';
    const gh: PullGh = {
      view: async (_repo, _n, fields) => JSON.stringify(fields === 'headRefOid'
        ? { headRefOid: head }
        : { number: 7, url: 'https://github.com/o/r/pull/7', headRefName: 'b', headRefOid: 'sha1', isDraft: false, reviewDecision: null, statusCheckRollup: page }),
      checks: async () => { head = 'sha2'; return JSON.stringify([...page.map((c) => ({ name: c.name, workflow: 'CI', bucket: 'pass' })), { name: 'shard 100', workflow: 'CI', bucket: 'pass' }]); },
    };
    const read = await readPull('o/r', 7, gh);
    expect(read).toMatchObject({ headSha: 'sha1', incomplete: true });
    expect(read.checks).toHaveLength(ROLLUP_PAGE);

    head = 'sha1';
    const failing: PullGh = { ...gh, checks: async () => JSON.stringify([...page.map((c) => ({ name: c.name, workflow: 'CI', bucket: 'pass' })), { name: 'shard 100', workflow: 'CI', bucket: 'fail' }]) };
    const whole = await readPull('o/r', 7, failing);
    expect(whole.incomplete).toBeUndefined();
    expect(whole.checks.filter((c) => c.outcome === 'failed').map((c) => c.name)).toEqual(['shard 100']);
  });
});

describe('readRun', () => {
  it('reads only the run\'s own jobs, with its workflow, not every check on the commit', async () => {
    const calls: string[][] = [];
    const gh = async (args: string[]) => {
      calls.push(args);
      if (args[0] === 'run') return JSON.stringify({ headSha: 'sha1', headBranch: 'b', url: 'https://github.com/o/r/actions/runs/55', workflowName: 'Deploy' });
      return [{ name: 'build', status: 'in_progress', conclusion: null, started_at: new Date(T0).toISOString(), html_url: 'https://github.com/o/r/actions/runs/55/job/1' }]
        .map((j) => JSON.stringify(j)).join('\n');
    };
    const read = await readRun('o/r', 55, gh);
    expect(calls[1]).toContain('repos/o/r/actions/runs/55/jobs?per_page=100');
    expect(calls.flat().join(' ')).not.toContain('check-runs');
    expect(read.checks).toEqual([expect.objectContaining({ name: 'build', workflow: 'Deploy', outcome: 'running' })]);
  });
});

describe('CiWaitChecks', () => {
  const job = (over: Partial<JobRecord> = {}): JobRecord => ({
    id: 'local:conv-w:CI', provider: 'local', providerLabel: 'Local', label: 'Wait for CI', state: 'waiting', session: 'conv-w',
    project: null, done: 0, total: null, startedAt: T0, movedAt: T0, updatedAt: T0, command: 'gh pr checks 7 --watch', ...over,
  });
  const reads = (head: () => string, fail: () => boolean = () => false): CiWaitReads & { calls: number } => {
    const r = {
      calls: 0,
      readPull: async (repo: string, n: number): Promise<PullRead> => {
        r.calls += 1;
        if (fail()) throw new Error('HTTP 502: Bad Gateway (https://api.github.com/graphql)');
        return { repo, number: n, url: `https://github.com/${repo}/pull/${n}`, branch: 'b', headSha: head(), draft: false, review: null, checks: [check(`build ${head()}`, 'running')] };
      },
      readRun: async () => { throw new Error('unused'); },
      typical: async (_repo: string, checks: JobPullCheck[]) => checks.map((c) => ({ ...c, typicalMs: 5 * MIN, typicalRuns: 5 })),
      slug: async (dir: string) => (dir === '/src/app' ? 'o/r' : null),
      readScript: () => null,
    };
    return r;
  };

  it('reads a waiting job\'s checks from the session\'s checkout, and leaves counted work alone', async () => {
    const r = reads(() => 'sha1');
    const watcher = new CiWaitChecks(r);
    const waiting = job();
    const counted = job({ id: 'local:conv-w:build', total: 50, done: 3, state: 'working' });
    watcher.attach([waiting, counted], () => '/src/app', T0);
    await watcher.settle();
    const again = [job(), { ...counted, pullRequest: undefined }];
    watcher.attach(again, () => '/src/app', T0 + 10_000);
    expect(again[0].pullRequest).toMatchObject({ repo: 'o/r', number: 7, headSha: 'sha1', checks: [{ typicalMs: 5 * MIN }] });
    expect(again[1].pullRequest).toBeUndefined();
    expect(r.calls).toBe(1);
  });

  it('freezes an ended job\'s checks, so a later push does not change them', async () => {
    let head = 'sha1';
    const watcher = new CiWaitChecks(reads(() => head));
    watcher.attach([job()], () => '/src/app', T0);
    await watcher.settle();
    head = 'sha2';
    const ended = job({ state: 'completed', endedAt: T0 + 2 * MIN });
    watcher.attach([ended], () => '/src/app', T0 + 3 * MIN);
    await watcher.settle();
    const later = job({ state: 'completed', endedAt: T0 + 2 * MIN });
    watcher.attach([later], () => '/src/app', T0 + 10 * MIN);
    expect(later).toMatchObject({ pullRequestFrozen: true, pullRequest: { headSha: 'sha1' } });
  });

  it('marks the last read as history when the next fails', async () => {
    let fail = false;
    const watcher = new CiWaitChecks(reads(() => 'sha1', () => fail));
    watcher.attach([job()], () => '/src/app', T0);
    await watcher.settle();
    fail = true;
    watcher.attach([job()], () => '/src/app', T0 + 2 * MIN);
    await watcher.settle();
    const shown = job();
    watcher.attach([shown], () => '/src/app', T0 + 2 * MIN + 1);
    expect(shown.pullRequest?.readError).toBe('GitHub answered 502');
    expect(ciWaitSummary(shown.pullRequest!, T0 + 2 * MIN + 1).stale).toBe(true);
  });

  it('keeps each run of a job apart: a late read after the end is dropped, and a new job under the same label inherits nothing', async () => {
    let release = () => {};
    const r = reads(() => 'sha1');
    const slow: CiWaitReads = { ...r, readPull: (repo, n) => new Promise((done) => { release = () => done(r.readPull(repo, n)); }) };
    const watcher = new CiWaitChecks(slow);
    watcher.attach([job()], () => '/src/app', T0);
    await new Promise((done) => setTimeout(done, 5));
    watcher.attach([job({ state: 'completed', endedAt: T0 + MIN })], () => '/src/app', T0 + MIN);
    release();
    await watcher.settle();
    const ended = job({ state: 'completed', endedAt: T0 + MIN });
    watcher.attach([ended], () => '/src/app', T0 + 2 * MIN);
    expect(ended.pullRequest).toBeUndefined();

    const again = new CiWaitChecks(reads(() => 'sha1'));
    again.attach([job()], () => '/src/app', T0);
    await again.settle();
    again.attach([job({ state: 'completed', endedAt: T0 + MIN })], () => '/src/app', T0 + MIN);
    const next = job({ startedAt: T0 + 5 * MIN, state: 'working', command: 'npm run build' });
    again.attach([next], () => '/src/app', T0 + 5 * MIN);
    await again.settle();
    expect(next.pullRequest).toBeUndefined();
    expect(next.pullRequestFrozen).toBeUndefined();
  });

  it('reads nothing for a one-off look at a pull request, or for a service', async () => {
    const r = reads(() => 'sha1');
    const watcher = new CiWaitChecks(r);
    watcher.attach([job({ state: 'working', command: 'gh pr view 7 && npm run build' })], () => '/src/app', T0);
    watcher.attach([job({ id: 'local:conv-w:preview', state: 'working', service: true })], () => '/src/app', T0);
    await watcher.settle();
    expect(r.calls).toBe(0);
  });

  it('says GitHub could not be read when the first read fails', async () => {
    const watcher = new CiWaitChecks(reads(() => 'sha1', () => true));
    watcher.attach([job()], () => '/src/app', T0);
    await watcher.settle();
    const shown = job();
    watcher.attach([shown], () => '/src/app', T0 + 1);
    expect(shown.pullRequest).toMatchObject({ unread: true, readError: 'GitHub answered 502', url: 'https://github.com/o/r/pull/7', checks: [] });
  });
});
