import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { LatticeJobProvider } from '@liggi/lattice-plugin-kit';
import { endedAt as endedAtOf, EXIT_UNKNOWN_REASON, JobProgressStore } from '../../src/services/sessions/job-progress';
import { JobWatch } from '../../src/services/sessions/job-watch';
import { tellSessionsOfEndedJobs } from '../../src/services/sessions/job-ended-notice';
import { unhandledFailures } from '../../src/services/sessions/job-stall-watch';
import { collectJobsFeed, decodeLocalJobId, encodeLocalJobId, mapLocalJob } from '../../src/services/sessions/job-registry';
import { readAppendedEvents, serviceFlagProblem } from '../../src/cli/run-command';
import { needsLook } from '../../src/types/job-stall';
import { filterJobs, formatJobDetail, formatJobsList, resolveJobMatch } from '../../src/cli/jobs-command';
import type { JobRecord, JobsFeedResponse } from '../../src/types/jobs';
import { isWork, jobLabelProblem, MAX_JOB_LABEL } from '../../src/types/jobs';

const MIN = 60_000;

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'unified-jobs-'));
}

describe('managed lattice run lifecycle', () => {
  it('completes cleanly on exit 0 even when skipped items leave done < total', () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    store.start({
      session: 'conv-a',
      label: 'Candidate pool filtered',
      source: { kind: 'events' },
      total: 45_000,
      managed: true,
      pid: process.pid,
    }, 0, 1_000);

    store.update('conv-a', 'Candidate pool filtered', {
      done: 44_771,
      skipped: 229,
      stage: 'Filtering',
    }, 61_000);

    const finished = store.finish('conv-a', 'Candidate pool filtered', {
      exitCode: 0,
      done: 44_771,
      skipped: 229,
    }, 121_000);

    expect(finished).not.toBeNull();
    expect(finished?.finishedAt).toBe(121_000);
    expect(finished?.stopped).toBeUndefined();
    expect(finished?.exitCode).toBe(0);
    expect(finished?.skipped).toBe(229);
  });

  it('marks non-zero exit as failed with exitCode and logTail', () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    store.start({
      session: 'conv-a',
      label: 'Nightly eval sweep',
      source: { kind: 'events' },
      total: 300,
      managed: true,
      pid: process.pid,
    }, 0, 1_000);

    const ended = store.finish('conv-a', 'Nightly eval sweep', {
      exitCode: 1,
      done: 89,
      logTail: ['Traceback:', 'KeyError: expected_valence'],
    }, 61_000);

    expect(ended?.finishedAt).toBeUndefined();
    expect(ended?.stopped).toBe('Exited with code 1');
    expect(ended?.exitCode).toBe(1);
    expect(ended?.logTail).toEqual(['Traceback:', 'KeyError: expected_valence']);
  });

  it('parses appended NDJSON progress events incrementally and ignores malformed lines', () => {
    const file = path.join(tmpDir(), 'events.jsonl');
    fs.writeFileSync(file, '{"done":10,"total":100,"stage":"Load"}\nnot json\n{"done":25,"skipped":2,"failed":1,"message":"ok"}\n');
    const first = readAppendedEvents(file, 0);
    expect(first.patch).toEqual({
      done: 25,
      total: 100,
      skipped: 2,
      failedCount: 1,
      stage: 'Load',
      message: 'ok',
    });

    // Partial line without trailing newline is held until complete.
    fs.appendFileSync(file, '{"done":40');
    const partial = readAppendedEvents(file, first.offset);
    expect(partial.patch).toBeNull();
    expect(partial.offset).toBe(first.offset);

    fs.appendFileSync(file, '}\n');
    const second = readAppendedEvents(file, partial.offset);
    expect(second.patch).toEqual({ done: 40 });
  });

  it('shows a job that only waits as Waiting, never stuck, until it says it is working', () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    const label = 'Wait for the sweep';
    store.start({ session: 'conv-a', label, source: { kind: 'events' }, total: 0, managed: true, pid: process.pid, waiting: 'the 05:41 sweep' }, 0, 0);
    const quietForHours = store.update('conv-a', label, {}, 0)!;
    const waiting = mapLocalJob(quietForHours, 5 * 60 * MIN, () => null);
    expect(waiting.state).toBe('waiting');
    expect(waiting.stateReason).toBe('the 05:41 sweep');

    const working = store.update('conv-a', label, { waiting: '', outputAt: 5 * 60 * MIN }, 5 * 60 * MIN)!;
    expect(working.waiting).toBeUndefined();
    expect(mapLocalJob(working, 5 * 60 * MIN + MIN, () => null).state).toBe('working');

    const file = path.join(tmpDir(), 'events.jsonl');
    fs.writeFileSync(file, '{"waiting":"Monday"}\n{"waiting":false}\n');
    expect(readAppendedEvents(file, 0).patch).toEqual({ waiting: '' });
  });
});

describe('unified JobRegistry feed', () => {
  it('combines local jobs with plugin providers and isolates provider failures as warnings', async () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    const now = 1_700_000_000_000;
    store.start({
      session: 'conv-eval',
      label: 'Arm 2 scored',
      source: { kind: 'events' },
      total: 575,
      managed: true,
      pid: process.pid,
      command: 'python3 score.py',
    }, 0, now - 10 * MIN);
    store.update('conv-eval', 'Arm 2 scored', { done: 120 }, now - 5 * MIN);
    store.update('conv-eval', 'Arm 2 scored', { done: 180, skipped: 4 }, now - 5_000);

    const ashProvider: LatticeJobProvider = {
      id: 'ci-runner',
      label: 'CI runner',
      list: async () => ({
        jobs: [{
          id: 'ci-runner:ds-1',
          provider: 'ci-runner',
          providerLabel: 'CI runner',
          label: 'Frustration detector v4',
          state: 'working',
          done: 1800,
          total: 2400,
          unit: 'examples',
          stage: 'Stage 3 of 4 — Labelling',
          startedAt: now - 20 * MIN,
          movedAt: now - 15_000,
          updatedAt: now - 5_000,
          canStop: false,
          externalUrl: 'https://ci.example.com/ds-1',
        }],
      }),
    };

    const brokenProvider: LatticeJobProvider = {
      id: 'broken',
      label: 'BrokenCloud',
      list: async () => {
        throw new Error('Not signed in');
      },
    };

    const feed = await collectJobsFeed({
      localJobs: store.all(now),
      providers: [ashProvider, brokenProvider],
      resolveProject: (id) => ({ id, name: 'Onboarding v3' }),
      now,
    });

    expect(feed.activeCount).toBe(2);
    expect(feed.stalledCount).toBe(0);
    expect(feed.jobs).toHaveLength(2);
    expect(feed.jobs.map((j) => j.provider).sort()).toEqual(['ci-runner', 'local']);
    expect(feed.warnings).toEqual([{ provider: 'broken', providerLabel: 'BrokenCloud', message: 'Not signed in' }]);

    const local = feed.jobs.find((j) => j.provider === 'local')!;
    expect(local.state).toBe('working');
    expect(local.done).toBe(180);
    expect(local.skipped).toBe(4);
    expect(local.canStop).toBe(true);
    expect(local.project).toEqual({ id: 'conv-eval', name: 'Onboarding v3' });
    expect(local.ratePerMin).toBeGreaterThan(10);
    expect(decodeLocalJobId(encodeLocalJobId('conv-eval', 'Arm 2 scored'))).toEqual({
      session: 'conv-eval',
      label: 'Arm 2 scored',
    });
  });

  it('leaves a dismissed failure out of the sidebar count but keeps its row', async () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    const now = 1_700_000_000_000;
    for (const label of ['Sweep A', 'Sweep B']) {
      store.start({ session: 'conv-a', label, source: { kind: 'events' }, total: 10, managed: true, pid: process.pid }, 0, now - 10 * MIN);
      store.finish('conv-a', label, { exitCode: 1, done: 2 }, now - 5 * MIN);
    }
    const feed = await collectJobsFeed({
      localJobs: store.all(now),
      providers: [],
      resolveProject: () => null,
      dismissedFailures: new Set([encodeLocalJobId('conv-a', 'Sweep A')]),
      now,
    });
    expect(feed.jobs.filter((j) => j.state === 'failed')).toHaveLength(2);
    expect(feed.failedCount).toBe(1);
    expect(feed.jobs.find((j) => j.label === 'Sweep A')?.dismissed).toBe(true);
  });

  it('lists a script watching several runs apart and leaves it out of the count, but counts other waiting work', async () => {
    const dir = tmpDir();
    const store = new JobProgressStore(path.join(dir, 'jobs.json'));
    const now = 1_700_000_000_000;
    const script = path.join(dir, 'wake.sh');
    fs.writeFileSync(script, 'until false; do check aaaa1111-4c1f-4485-9843-9f5fceaa262e bbbb2222-4c1f-4485-9843-9f5fceaa262e; sleep 120; done\n');
    store.start({ session: 'conv-w', label: 'Trainings (wake on change)', source: { kind: 'events' }, total: 0, managed: true, pid: process.pid, command: script, waiting: 'the next change' }, 0, now - 30 * MIN);
    store.start({ session: 'conv-w', label: 'Nightly export', source: { kind: 'events' }, total: 0, managed: true, pid: process.pid, command: 'python3 export.py', waiting: 'the 05:40 sweep' }, 0, now - 20 * MIN);
    const run = (key: string, label: string): LatticeJobRecord => ({
      id: `ml-runner:adapter_build:${key}-4c1f-4485-9843-9f5fceaa262e`, provider: 'ml-runner', providerLabel: 'ML runner', label,
      state: 'working', done: 0, total: null, stage: 'Training an adapter', session: 'conv-w',
      startedAt: now - 60 * MIN, movedAt: now - MIN, updatedAt: now, canStop: false,
    });
    const provider: LatticeJobProvider = { id: 'ml-runner', label: 'ML runner', list: async () => ({ jobs: [run('aaaa1111', 'Adapter A'), run('bbbb2222', 'Adapter B')] }) };

    const feed = await collectJobsFeed({ localJobs: store.all(now), providers: [provider], resolveProject: () => ({ id: 'conv-p', name: 'P' }), now });

    const watcher = feed.jobs.find((j) => j.label === 'Trainings (wake on change)')!;
    expect(watcher.watches).toHaveLength(2);
    expect(feed.jobs.find((j) => j.label === 'Nightly export')?.watches).toBeUndefined();
    // Two runs and the waiting export are work; the watcher keeps its row but is not counted.
    expect(feed.jobs).toHaveLength(4);
    expect(feed.activeCount).toBe(3);
  });

  it('keeps a service apart from the work: listed, stoppable, never stuck, never counted', async () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    const now = 1_700_000_000_000;
    store.start({ session: 'conv-s', label: 'Website preview', source: { kind: 'events' }, total: 0, managed: true, pid: process.pid, command: 'python3 -m http.server 4186', service: true, waiting: 'visits' }, 0, now - 6 * 60 * MIN);
    const raw = store.all(now)[0];
    expect(raw.waiting).toBeUndefined();
    expect(needsLook(raw, now)).toBe(false);

    const alone = await collectJobsFeed({ localJobs: store.all(now), providers: [], resolveProject: () => ({ id: 'conv-p', name: 'P' }), now });
    const service = alone.jobs[0];
    expect(service).toMatchObject({ service: true, state: 'working', stateReason: null, canStop: true });
    expect(isWork(service)).toBe(false);
    expect(alone.activeCount).toBe(0);
    expect(alone.stalledCount).toBe(0);

    store.start({ session: 'conv-s', label: 'Site build', source: { kind: 'events' }, total: 0, managed: true, pid: process.pid, command: 'pnpm build' }, 0, now - MIN);
    const withWork = await collectJobsFeed({ localJobs: store.all(now), providers: [], resolveProject: () => null, now });
    expect(withWork.activeCount).toBe(1);

    expect(() => store.start({ session: 'conv-s', label: 'Counted', source: { kind: 'events' }, total: 10, managed: true, service: true }, 0, now)).toThrow(/nothing to count/);
  });

  it('moves a running server to Services without restarting it, and refuses counted work', () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    const now = 1_700_000_000_000;
    store.start({ session: 'conv-s', label: 'Private preview', source: { kind: 'events' }, total: 0, managed: true, pid: process.pid, waiting: 'Private preview visits' }, 0, now - 60 * MIN);
    expect(mapLocalJob(store.all(now)[0], now, () => null).state).toBe('waiting');

    const moved = store.markService('conv-s', 'Private preview', now);
    expect(moved).toMatchObject({ service: true, pid: process.pid, startedAt: now - 60 * MIN });
    expect(moved.waiting).toBeUndefined();
    expect(endedAtOf(moved)).toBeUndefined();
    const later = store.update('conv-s', 'Private preview', { logTail: ['GET / 200'], outputAt: now + MIN }, now + MIN)!;
    expect(later.service).toBe(true);
    expect(mapLocalJob(later, now + MIN, () => null)).toMatchObject({ service: true, state: 'working' });

    store.start({ session: 'conv-s', label: 'Scored', source: { kind: 'events' }, total: 50, managed: true, pid: process.pid }, 0, now);
    expect(() => store.markService('conv-s', 'Scored', now)).toThrow(/can't be a service/);
    expect(() => store.markService('conv-s', 'Nothing', now)).toThrow(/No job/);
  });

  it('stops a service through the same Stop as any job', async () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    const watch = new JobWatch({ store, alive: () => true, liveWatch: false });
    await watch.start({ session: 'conv-s', label: 'Docs preview', managed: true, pid: 999998, pgid: 999998, service: true }, 1_000);
    const killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true);
    const stopped = watch.stopJob('conv-s', 'Docs preview', 'Stopped from Jobs', 5_000);
    expect(killSpy).toHaveBeenCalledWith(-999998, 'SIGTERM');
    killSpy.mockRestore();
    expect(mapLocalJob(stopped, 5_000, () => null)).toMatchObject({ state: 'cancelled', service: true, canStop: false });
  });

  it('sets a running job\'s title without moving its progress, and later updates keep it', () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    const now = 1_700_000_000_000;
    store.start({ session: 'conv-w', label: 'Trainings (wake on change)', source: { kind: 'events' }, total: 0, managed: true, pid: process.pid, command: 'x', waiting: 'the next change' }, 0, now - 30 * MIN);
    const before = store.all(now)[0];
    const titled = store.setTitle('conv-w', 'Trainings (wake on change)', '  Monitoring model training  ', now)!;
    expect(titled.title).toBe('Monitoring model training');
    expect(titled.reportedAt).toBe(before.reportedAt);
    expect(titled.movedAt).toBe(before.movedAt);
    expect(titled.done).toBe(before.done);
    const updated = store.update('conv-w', 'Trainings (wake on change)', { message: 'checked' }, now + MIN)!;
    expect(updated.title).toBe('Monitoring model training');
    const record = mapLocalJob(updated, now + MIN, () => null);
    expect(record.title).toBe('Monitoring model training');
    expect(record.id).toBe(encodeLocalJobId('conv-w', 'Trainings (wake on change)'));
    expect(store.setTitle('conv-w', 'Trainings (wake on change)', '', now + 2 * MIN)!.title).toBeUndefined();
  });

  it('stops a running local job cleanly via JobWatch.stopJob', async () => {
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    const watch = new JobWatch({ store, alive: () => true, liveWatch: false });
    await watch.start({
      session: 'conv-a',
      label: 'Batch export',
      managed: true,
      total: 100,
      pid: 999999,
    }, 1_000);
    const killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true);
    const stopped = watch.stopJob('conv-a', 'Batch export', 'Stopped from Running now', 5_000);
    expect(stopped.stopped).toBe('Stopped from Running now');
    expect(killSpy).toHaveBeenCalledWith(999999, 'SIGTERM');
    killSpy.mockRestore();
  });
});

describe('lattice jobs CLI helpers', () => {
  const now = 1_700_000_000_000;
  const sampleJobs: JobRecord[] = [
    {
      id: 'local:conv-a:Backfill%20embeddings',
      provider: 'local',
      providerLabel: 'Local',
      label: 'Backfill embeddings',
      state: 'working',
      session: 'conv-a',
      project: { id: 'conv-proj', name: 'Memory pipeline', kind: 'project' },
      done: 420,
      total: 1000,
      unit: 'users',
      skipped: 12,
      stage: '2 of 3 — Writing vectors',
      stages: [
        { name: 'Load', status: 'done' },
        { name: 'Writing vectors', status: 'active' },
        { name: 'Verify', status: 'pending' },
      ],
      startedAt: now - 10 * MIN,
      movedAt: now - 10_000,
      updatedAt: now - 5_000,
      ratePerMin: 42,
      etaAt: now + 14 * MIN,
      command: 'python3 backfill.py',
      pid: 12345,
      logTail: ['line 1', 'line 2'],
      canStop: true,
    },
    {
      id: 'ci-runner:run-8412',
      provider: 'ci-runner',
      providerLabel: 'CI runner',
      label: 'Honesty past run',
      state: 'failed',
      stateReason: 'Worker OOM',
      done: 89,
      total: 300,
      unit: 'people',
      startedAt: now - 90 * MIN,
      movedAt: now - 35 * MIN,
      updatedAt: now - 30 * MIN,
      endedAt: now - 30 * MIN,
      externalUrl: 'https://ci.example.com/run-8412',
      canStop: false,
    },
    {
      id: 'local:conv-b:Nightly%20export',
      provider: 'local',
      providerLabel: 'Local',
      label: 'Nightly export',
      state: 'completed',
      done: 500,
      total: 500,
      unit: 'files',
      startedAt: now - 5 * 60 * MIN,
      movedAt: now - 4 * 60 * MIN,
      updatedAt: now - 4 * 60 * MIN,
      endedAt: now - 4 * 60 * MIN,
      canStop: false,
    },
  ];

  it('filters default (active + recent failures), finished, source, and session cleanly', () => {
    expect(filterJobs(sampleJobs, { mode: 'default', now }).map((j) => j.id)).toEqual([
      'local:conv-a:Backfill%20embeddings',
      'ci-runner:run-8412',
    ]);
    expect(filterJobs(sampleJobs, { mode: 'active', now }).map((j) => j.id)).toEqual([
      'local:conv-a:Backfill%20embeddings',
    ]);
    expect(filterJobs(sampleJobs, { mode: 'finished', now }).map((j) => j.id)).toEqual([
      'ci-runner:run-8412',
      'local:conv-b:Nightly%20export',
    ]);
    expect(filterJobs(sampleJobs, { mode: 'all', source: 'ci-runner', now }).map((j) => j.id)).toEqual([
      'ci-runner:run-8412',
    ]);
    expect(filterJobs(sampleJobs, { mode: 'all', session: 'conv-proj', now }).map((j) => j.id)).toEqual([
      'local:conv-a:Backfill%20embeddings',
    ]);
  });

  it('resolves jobs by exact id, case-insensitive label, or unambiguous substring', () => {
    expect(resolveJobMatch(sampleJobs, 'ci-runner:run-8412').job?.label).toBe('Honesty past run');
    expect(resolveJobMatch(sampleJobs, 'backfill embeddings').job?.id).toBe('local:conv-a:Backfill%20embeddings');
    expect(resolveJobMatch(sampleJobs, 'run-8412').job?.id).toBe('ci-runner:run-8412');
    expect(resolveJobMatch(sampleJobs, 'missing').error).toContain('no job found');
  });

  it('formats scannable list and detail output with progress, stages, id, and log preview', () => {
    const feed: JobsFeedResponse = {
      jobs: sampleJobs,
      activeCount: 1,
      stalledCount: 0,
      failedCount: 1,
      warnings: [],
      readAt: now,
    };
    const listText = formatJobsList(feed, sampleJobs.slice(0, 2), 'default');
    expect(listText).toContain('RUNNING');
    expect(listText).toContain('Backfill embeddings');
    expect(listText).toContain('420/1,000 users (42%) (12 skipped)');
    expect(listText).toContain('id: local:conv-a:Backfill%20embeddings');
    expect(listText).toContain('1 more finished in the last 24h');

    const detailText = formatJobDetail(sampleJobs[0], now);
    expect(detailText).toContain('✓ Load  → Writing vectors  ○ Verify');
    expect(detailText).toContain('Command:    python3 backfill.py');
    expect(detailText).toContain('Recent output (last 2 of 2 captured lines):');
    expect(detailText).toContain('  line 2');
  });
});

describe('lattice run --service', () => {
  it('refuses the flags that count or wait, and names them', () => {
    expect(serviceFlagProblem({ '--session': 'conv-a' })).toBeNull();
    expect(serviceFlagProblem({ '--why': 'review' })).toBeNull();
    const problem = serviceFlagProblem({ '--total': '10', '--waiting': 'visits' });
    expect(problem).toContain('--total, --waiting');
  });
});

describe('a job its session left running', () => {
  function told() {
    const file = path.join(tmpDir(), 'jobs.json');
    const store = new JobProgressStore(file);
    const sent: { session: string; text: string; id: string }[] = [];
    const send = (session: string, text: string, id: string) => { sent.push({ session, text, id }); };
    const start = (label: string, background?: string) => store.start({ session: 'conv-a', label, source: { kind: 'events' }, total: 0, managed: true, ...(background && { background }) }, 0);
    return { file, store, sent, send, start };
  }

  it('is told of by a message, whichever way it ends, and no other job is', () => {
    const { store, sent, send, start } = told();
    tellSessionsOfEndedJobs(store, send);
    start('Passes', '/tmp/a.log');
    start('Fails', '/tmp/b.log');
    start('Is stopped', '/tmp/c.log');
    start('In the foreground');
    expect(sent).toEqual([]);
    store.finish('conv-a', 'Passes', { exitCode: 0, done: 80, total: 80 });
    store.finish('conv-a', 'Fails', { exitCode: 1, done: 80, total: 80, failedCount: 2, logTail: ['2 failed', '78 passed'] });
    store.stop('conv-a', 'Is stopped', 'Not needed');
    store.finish('conv-a', 'In the foreground', { exitCode: 1 });
    expect(sent.map(({ session, text }) => [session, text.split('\n')])).toEqual([
      ['conv-a', ['"Passes", which you started in the background, passed (exit code 0), 80 of 80 done.', 'Everything it printed: /tmp/a.log']],
      ['conv-a', ['"Fails", which you started in the background, ended: Exited with code 1, 80 of 80 done, 2 failed.', 'Its last lines:', '```', '2 failed', '78 passed', '```', 'Everything it printed: /tmp/b.log']],
      ['conv-a', ['"Is stopped", which you started in the background, ended: Not needed.', 'Everything it printed: /tmp/c.log']],
    ]);
    // Its coordinator is told only of the failure no message went out for.
    expect(unhandledFailures(store.all(), Date.now()).map((job) => job.label)).toEqual(['In the foreground']);
  });

  it('is told of when the server is back, if it ended while there was none', () => {
    const { file, store, sent, send, start } = told();
    start('Ended meanwhile', '/tmp/a.log');
    store.finish('conv-a', 'Ended meanwhile', { exitCode: 0 });
    tellSessionsOfEndedJobs(new JobProgressStore(file), send);
    expect(sent).toHaveLength(1);
  });
});

describe('job label length', () => {
  it('lets the CLI refuse the same labels the store refuses, before anything starts', () => {
    const fits = 'x'.repeat(MAX_JOB_LABEL);
    const tooLong = `${fits}y`;
    expect(jobLabelProblem(fits)).toBeNull();
    expect(jobLabelProblem(tooLong)).toContain('--why');
    const store = new JobProgressStore(path.join(tmpDir(), 'jobs.json'));
    expect(() => store.start({ session: 'conv-a', label: tooLong, source: { kind: 'events' }, total: 0, managed: true }, 0)).toThrow(/--why/);
  });
});
