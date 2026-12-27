import { describe, expect, it } from 'vitest';
import { attachProjectContext, foldSuperseded, foldWatchers, omitLocalPidWatchers, progressKindOf, remoteIdTokens, remoteUrlIds, storyNow } from '../../src/services/sessions/job-orientation';
import type { JobProgress } from '../../src/services/sessions/job-progress';
import type { JobRecord } from '../../src/types/jobs';
import { foldProjectState } from '../../src/types/project-state';
import { foldWorkerStates, type WorkerCardState } from '../../src/types/worker-events';

const base = (over: Partial<JobRecord>): JobRecord => ({
  id: 'local:s:x', provider: 'local', providerLabel: 'Local', label: 'x', state: 'working',
  session: 'conv-w', project: { id: 'conv-p', name: 'P', kind: 'project' }, done: 0, total: null,
  startedAt: 1_000, movedAt: 1_000, updatedAt: 1_000, ...over,
});

describe('foldSuperseded', () => {
  it('folds a failure into the later clean run of the same command that took it over', () => {
    const failed = base({ id: 'a', label: 'Judged', state: 'failed', command: 'judge.py', startedAt: 0, endedAt: 600_000, exitCode: 124, done: 118, total: 128 });
    const retry = base({ id: 'b', label: 'Judged, retry', state: 'completed', command: 'judge.py', startedAt: 600_000 });
    const out = foldSuperseded([failed, retry]);
    expect(out.map((j) => j.id)).toEqual(['b']);
    expect(retry.earlierAttempts).toEqual([expect.objectContaining({ id: 'a', reason: 'Timed out', done: 118, total: 128 })]);
  });

  it('keeps a failure whose rerun also failed, or that ran in another session', () => {
    const failed = base({ id: 'a', state: 'failed', command: 'judge.py', startedAt: 0, endedAt: 600_000 });
    const failedAgain = base({ id: 'b', state: 'failed', command: 'judge.py', startedAt: 600_000 });
    const elsewhere = base({ id: 'c', state: 'completed', command: 'judge.py', session: 'conv-other', startedAt: 600_000 });
    const out = foldSuperseded([failed, failedAgain, elsewhere]);
    expect(out).toHaveLength(3);
    expect(failedAgain.earlierAttempts).toBeUndefined();
    expect(elsewhere.earlierAttempts).toBeUndefined();
  });
});

describe('remoteIdTokens', () => {
  it('extracts tokens from bare UUIDs, prefixed UUIDs, and prefixed hex ids', () => {
    expect(remoteIdTokens('runbox:training:0e000001-0000-4000-8000-000000000001'))
      .toEqual(['0e000001-0000-4000-8000-000000000001', '0e000001']);
    expect(remoteIdTokens('runbox:backfill:nightly-backfill-0e000002-0000-4000-8000-000000000002'))
      .toEqual([
        'nightly-backfill-0e000002-0000-4000-8000-000000000002',
        '0e000002-0000-4000-8000-000000000002',
        '0e000002',
      ]);
    expect(remoteIdTokens('runbox:scan:historical-scan-0e000004'))
      .toEqual(['historical-scan-0e000004', '0e000004']);
  });

  it('ignores short or wordy ids so common words never link two jobs', () => {
    expect(remoteIdTokens('ci:job:deploy-prod')).toEqual([]);
    expect(remoteIdTokens('ci:job:deploy-deafened')).toEqual([]);
    expect(remoteIdTokens('ci:job:run-123')).toEqual([]);
  });
});

describe('remoteUrlIds', () => {
  it('extracts resource UUIDs and trailing hex ids from externalUrl paths', () => {
    expect(remoteUrlIds('https://ml.example.com/models/0a000001-0000-4000-8000-0000000000a1/datasets/0b000001-0000-4000-8000-0000000000b1'))
      .toEqual(['0a000001-0000-4000-8000-0000000000a1', '0b000001-0000-4000-8000-0000000000b1']);
    expect(remoteUrlIds('https://ci.example.com/runs/historical-scan-0e000004?tab=logs'))
      .toEqual(['0e000004']);
    expect(remoteUrlIds('https://ci.example.com/projects/123/deploy-prod'))
      .toEqual([]);
  });
});

describe('foldWatchers', () => {
  const remote = base({ id: 'runbox:training:0e000001-0000-4000-8000-000000000001', provider: 'runbox', session: 'conv-p' });

  it('folds a local script whose script text names the remote job', () => {
    const target = { ...remote };
    const poller = base({ id: 'local:w:poll', command: '/tmp/poll_train.sh' });
    const out = foldWatchers([target, poller], () => 'runbox jobs status 0d00 | grep 0e000001');
    expect(out.map((j) => j.id)).toEqual([target.id]);
    expect(target.watchers?.[0].id).toBe('local:w:poll');
    expect(target.worker).toBe('conv-w');
  });

  it('folds a local count command into a prefixed remote run id via its provenance', () => {
    const scan = base({
      id: 'runbox:backfill:nightly-backfill-0e000002-0000-4000-8000-000000000002',
      provider: 'runbox',
      providerLabel: 'Runbox',
      session: 'conv-p',
      total: 15_799,
    });
    const counter = base({
      id: 'local:conv-w:People%20scored',
      label: 'People scored',
      state: 'starting',
      command: null,
      provenance: 'The number `runbox-scan-count nightly-backfill-0e000002-0000-4000-8000-000000000002` prints (run in /tmp)',
      total: 15_800,
    });
    const out = foldWatchers([counter, scan]);
    expect(out.map((j) => j.id)).toEqual([scan.id]);
    expect(scan.watchers?.[0].id).toBe(counter.id);
    expect(scan.worker).toBe('conv-w');
  });

  it('links an unlinked remote job to the project of a watcher that names its id', () => {
    const scan = base({
      id: 'runbox:scan:historical-scan-0e000003-0000-4000-8000-000000000003',
      provider: 'runbox',
      session: null,
      project: null,
    });
    const counter = base({
      id: 'local:conv-w:Scan',
      command: null,
      provenance: 'The number `/tmp/count_scan.sh` prints (run in /tmp)',
    });
    const out = foldWatchers([scan, counter], (p) => (p === '/tmp/count_scan.sh' ? 'runbox scan status 0e000003' : null));
    expect(out.map((j) => j.id)).toEqual([scan.id]);
    expect(scan.project).toEqual({ id: 'conv-p', name: 'P', kind: 'project' });
    expect(scan.worker).toBe('conv-w');
  });

  it('leaves a script in the same project that does not name the job', () => {
    const other = base({ id: 'local:w:label', command: '/tmp/poll_ds.sh' });
    const out = foldWatchers([{ ...remote }, other], () => 'runbox jobs status 0d000007');
    expect(out).toHaveLength(2);
  });

  it('folds a local PID waiter into the earlier local job it waits on in the same session', () => {
    const session = { id: 'conv-s', name: 'Design panels', kind: 'session' as const };
    const work = base({
      id: 'local:conv-s:Fable%20mocking',
      label: 'Fable mocking',
      session: 'conv-s',
      project: session,
      pid: 97389,
      startedAt: 1_000,
    });
    const waiter = base({
      id: 'local:conv-s:Waiting%20for%20Fable',
      label: 'Waiting for Fable',
      state: 'waiting',
      stateReason: 'Fable process 97389',
      session: 'conv-s',
      project: session,
      command: 'python3 -c "pid = 97389"',
      pid: 11476,
      canStop: true,
      startedAt: 2_000,
    });
    const out = foldWatchers([waiter, work]);
    expect(out.map((j) => j.id)).toEqual([work.id]);
    expect(work.watchers).toEqual([expect.objectContaining({ id: waiter.id, state: 'waiting', canStop: true })]);
  });

  it('folds a non-waiting local poll script that explicitly checks an earlier local job PID, but ignores bare numbers or other sessions', () => {
    const session = { id: 'conv-s', name: 'Session', kind: 'session' as const };
    const work = base({
      id: 'local:conv-s:Build',
      session: 'conv-s',
      project: session,
      pid: 4455,
      startedAt: 1_000,
    });
    const explicitPoll = base({
      id: 'local:conv-s:Poll',
      session: 'conv-s',
      project: session,
      command: 'while kill -0 4455; do sleep 5; done',
      startedAt: 2_000,
    });
    const prCheck = base({
      id: 'local:conv-s:PR',
      session: 'conv-s',
      project: session,
      command: 'gh pr checks 4455 --watch',
      startedAt: 2_000,
    });
    const otherSession = base({
      id: 'local:conv-other:Wait',
      state: 'waiting',
      stateReason: 'process 4455',
      session: 'conv-other',
      project: { id: 'conv-other', name: 'Other', kind: 'session' },
      startedAt: 2_000,
    });
    const out = foldWatchers([work, explicitPoll, prCheck, otherSession]);
    expect(out.map((j) => j.id)).toEqual([work.id, prCheck.id, otherSession.id]);
    expect(work.watchers?.map((w) => w.id)).toEqual([explicitPoll.id]);
  });

  it('folds a local polling script that watches a remote job via its externalUrl resource id and matching activity', () => {
    const train = base({
      id: 'ml-runner:training:3eab71af-4c1f-4485-9843-9f5fceaa262e',
      provider: 'ml-runner',
      providerLabel: 'ML Runner',
      session: 'conv-p',
      stage: 'Training an adapter',
      stages: [
        { name: 'Write', status: 'done' },
        { name: 'Queue', status: 'done' },
        { name: 'Train', status: 'active' },
      ],
      startedAt: 10_000,
      externalUrl: 'https://ml.example.com/models/0a000001-0000-4000-8000-0000000000a1/datasets/0b000001-0000-4000-8000-0000000000b1',
    });
    const waiter = base({
      id: 'local:conv-w:v2%20adapter%20training',
      label: 'v2 adapter training',
      why: 'retrain model on harvested errors',
      session: 'conv-w',
      command: '/tmp/wait_train.sh',
      startedAt: 12_000,
    });
    const script = [
      '#!/bin/zsh',
      'while true; do',
      '  cli datasets list 0a000001-0000-4000-8000-0000000000a1 --json | python3 -c "ds.get(\'latestTraining\')"',
      '  sleep 90',
      'done',
    ].join('\n');
    const out = foldWatchers([waiter, train], (p) => (p === '/tmp/wait_train.sh' ? script : null));
    expect(out.map((j) => j.id)).toEqual([train.id]);
    expect(train.watchers?.map((w) => w.id)).toEqual([waiter.id]);
    expect(train.worker).toBe('conv-w');
    expect(train.why).toBe('retrain model on harvested errors');
  });

  it('does not fold an earlier or different-activity poller, or non-polling work, on the same externalUrl resource', () => {
    const train = base({
      id: 'ml-runner:training:3eab71af-4c1f-4485-9843-9f5fceaa262e',
      provider: 'ml-runner',
      session: 'conv-p',
      stage: 'Training an adapter',
      startedAt: 10_000,
      externalUrl: 'https://ml.example.com/models/0a000001-0000-4000-8000-0000000000a1/datasets/0b000001-0000-4000-8000-0000000000b1',
    });
    const earlierLabel = base({
      id: 'local:conv-w:Harvested%20labelled',
      label: 'Harvested examples labelled',
      why: 'Harvest errors, train v2, and score held-out',
      state: 'completed',
      command: '/tmp/wait_ds.sh',
      startedAt: 1_000,
      endedAt: 9_000,
    });
    const concurrentLabel = base({
      id: 'local:conv-w:Labelling%20now',
      label: 'Labelling examples',
      why: 'Harvest errors, train v2, and score held-out',
      state: 'working',
      command: '/tmp/poll_ds.sh',
      startedAt: 11_000,
    });
    const localExport = base({
      id: 'local:conv-w:Export%20training%20data',
      label: 'Export training data',
      state: 'working',
      command: 'python3 /tmp/export_data.py 0a000001-0000-4000-8000-0000000000a1',
      startedAt: 11_000,
    });
    const scripts: Record<string, string> = {
      '/tmp/wait_ds.sh': 'while true; do cli datasets status 0b000001-0000-4000-8000-0000000000b1; sleep 60; done',
      '/tmp/poll_ds.sh': 'while true; do cli datasets status 0b000001-0000-4000-8000-0000000000b1; sleep 60; done',
      '/tmp/export_data.py': 'import sys; print("exporting training rows for", sys.argv[1])',
    };
    const out = foldWatchers([train, earlierLabel, concurrentLabel, localExport], (p) => scripts[p] ?? null);
    expect(out.map((j) => j.id)).toEqual([train.id, earlierLabel.id, concurrentLabel.id, localExport.id]);
    expect(train.watchers).toBeUndefined();
  });

  it('disambiguates two concurrent trainings on one model via dataset prefix, and refuses ambiguous matches', () => {
    const trainA = base({
      id: 'ml-runner:training:aaaa1111-4c1f-4485-9843-9f5fceaa262e',
      provider: 'ml-runner',
      session: 'conv-p',
      stage: 'Training an adapter',
      startedAt: 10_000,
      externalUrl: 'https://ml.example.com/models/0a000001-0000-4000-8000-0000000000a1/datasets/0b000001-0000-4000-8000-0000000000b1',
    });
    const trainB = base({
      id: 'ml-runner:training:bbbb2222-4c1f-4485-9843-9f5fceaa262e',
      provider: 'ml-runner',
      session: 'conv-p',
      stage: 'Training an adapter',
      startedAt: 10_500,
      externalUrl: 'https://ml.example.com/models/0a000001-0000-4000-8000-0000000000a1/datasets/99cc88dd-0000-4000-8000-0000000000b1',
    });
    const specific = base({
      id: 'local:conv-w:specific',
      label: 'v2 adapter training',
      command: '/tmp/wait_specific.sh',
      startedAt: 11_000,
    });
    const ambiguous = base({
      id: 'local:conv-w:ambiguous',
      label: 'v2 adapter training (any)',
      command: '/tmp/wait_any.sh',
      startedAt: 11_000,
    });
    const scripts: Record<string, string> = {
      '/tmp/wait_specific.sh': "while true; do cli datasets list 0a000001-0000-4000-8000-0000000000a1 | grep '0b00'; sleep 90; done",
      '/tmp/wait_any.sh': 'while true; do cli datasets list 0a000001-0000-4000-8000-0000000000a1; sleep 90; done',
    };
    const out = foldWatchers([trainA, trainB, specific, ambiguous], (p) => scripts[p] ?? null);
    expect(out.map((j) => j.id)).toEqual([trainA.id, trainB.id, ambiguous.id]);
    expect(trainA.watchers?.map((w) => w.id)).toEqual([specific.id]);
    expect(trainB.watchers).toBeUndefined();
  });
});

describe('foldWatchers: a script watching several runs', () => {
  const run = (id: string, url: string, startedAt = 10_000) => base({
    id, provider: 'ml-runner', providerLabel: 'ML runner', session: 'conv-p', stage: 'Training an adapter', startedAt, externalUrl: url,
  });

  it('keeps a script that names several runs, each by its own id, as one watcher of them all', () => {
    const a = run('ml-runner:adapter_build:aaaa1111-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/11111111-0000-4000-8000-000000000001/datasets/d1d1d1d1-0000-4000-8000-000000000001');
    const b = run('ml-runner:adapter_build:bbbb2222-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/22222222-0000-4000-8000-000000000002/datasets/d2d2d2d2-0000-4000-8000-000000000002');
    const c = run('ml-runner:dataset:cccc3333-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/33333333-0000-4000-8000-000000000003/datasets/cccc3333-4c1f-4485-9843-9f5fceaa262e');
    const watcher = base({ id: 'local:conv-w:Trainings (wake on change)', state: 'waiting', stateReason: 'the next change', command: '/tmp/wake.sh', startedAt: 11_000 });
    // The wrapper only runs the script that names the runs.
    const scripts: Record<string, string> = {
      '/tmp/wake.sh': 'exec python3 /tmp/wake.py',
      '/tmp/wake.py': "TARGETS = ['d1d1d1d1-0000-4000-8000-000000000001', '22222222-0000-4000-8000-000000000002', 'cccc3333']\nwhile True:\n    check(TARGETS)\n    time.sleep(120)",
    };
    const out = foldWatchers([a, b, c, watcher], (p) => scripts[p] ?? null);
    expect(out.map((j) => j.id)).toEqual([a.id, b.id, c.id, watcher.id]);
    expect(watcher.watches).toEqual([a.id, b.id, c.id]);
    for (const r of [a, b, c]) expect(r.watchers).toBeUndefined();
  });

  it('leaves a waiting job that names no run, or only one, as before', () => {
    const a = run('ml-runner:adapter_build:aaaa1111-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/11111111-0000-4000-8000-000000000001');
    const b = run('ml-runner:adapter_build:bbbb2222-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/22222222-0000-4000-8000-000000000002');
    const unrelated = base({ id: 'local:conv-w:Export', state: 'waiting', stateReason: 'the 05:40 sweep', command: 'python3 export.py', startedAt: 11_000 });
    const single = base({ id: 'local:conv-w:One', state: 'waiting', stateReason: 'one build', command: '/tmp/one.sh', startedAt: 11_000 });
    const out = foldWatchers([a, b, unrelated, single], (p) => (p === '/tmp/one.sh' ? 'check aaaa1111-4c1f-4485-9843-9f5fceaa262e' : null));
    expect(unrelated.watches).toBeUndefined();
    expect(single.watches).toBeUndefined();
    expect(out.map((j) => j.id)).toContain(unrelated.id);
    // Naming one run still folds into that run.
    expect(a.watchers?.map((w) => w.id)).toEqual([single.id]);
  });

  it('counts an export that waits for two runs as work, with no sign it checks on them repeatedly', () => {
    const a = run('ml-runner:adapter_build:aaaa1111-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/11111111-0000-4000-8000-000000000001');
    const b = run('ml-runner:adapter_build:bbbb2222-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/22222222-0000-4000-8000-000000000002');
    const exporter = base({ id: 'local:conv-w:Export both', state: 'waiting', stateReason: 'both adapters to finish', command: '/tmp/export_both.py', startedAt: 11_000 });
    const out = foldWatchers([a, b, exporter], () => 'for model in ["11111111-0000-4000-8000-000000000001", "22222222-0000-4000-8000-000000000002"]:\n    export(model)');
    expect(exporter.watches).toBeUndefined();
    expect(out.map((j) => j.id)).toContain(exporter.id);
  });

  it('keeps an export naming two runs by their own ids as work, directly or through its wrapper, folded into neither', () => {
    const ids = ['aaaa1111-4c1f-4485-9843-9f5fceaa262e', 'bbbb2222-4c1f-4485-9843-9f5fceaa262e'];
    for (const viaWrapper of [false, true]) {
      const a = run(`ml-runner:adapter_build:${ids[0]}`, 'https://ml.example.com/models/11111111-0000-4000-8000-000000000001');
      const b = run(`ml-runner:adapter_build:${ids[1]}`, 'https://ml.example.com/models/22222222-0000-4000-8000-000000000002');
      const exporter = base({ id: 'local:conv-w:Export both', state: 'waiting', command: viaWrapper ? '/tmp/export.sh' : '/tmp/export.py', startedAt: 11_000 });
      const scripts: Record<string, string> = {
        '/tmp/export.sh': 'exec python3 /tmp/export.py',
        '/tmp/export.py': `for run in ${JSON.stringify(ids)}:\n    export(run)`,
      };
      const out = foldWatchers([a, b, exporter], (p) => scripts[p] ?? null);
      expect(out.map((j) => j.id)).toContain(exporter.id);
      expect(exporter.watches).toBeUndefined();
      expect(a.watchers).toBeUndefined();
      expect(b.watchers).toBeUndefined();
    }
  });

  it('keeps a counted batch job that sleeps between batches as work', () => {
    const a = run('ml-runner:adapter_build:aaaa1111-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/11111111-0000-4000-8000-000000000001');
    const b = run('ml-runner:adapter_build:bbbb2222-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/22222222-0000-4000-8000-000000000002');
    const batch = base({ id: 'local:conv-w:Score batches', state: 'working', done: 40, total: 200, command: '/tmp/score.py', startedAt: 11_000 });
    const out = foldWatchers([a, b, batch], () => 'for run in ["aaaa1111-4c1f-4485-9843-9f5fceaa262e", "bbbb2222-4c1f-4485-9843-9f5fceaa262e"]:\n    score(run)\n    time.sleep(30)');
    expect(out.map((j) => j.id)).toContain(batch.id);
    expect(batch.watches).toBeUndefined();
    expect(a.watchers).toBeUndefined();
  });

  it('does not read nested scripts for a single-run match', () => {
    const a = run('ml-runner:adapter_build:aaaa1111-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/11111111-0000-4000-8000-000000000001');
    const poller = base({ id: 'local:conv-w:Poll', state: 'waiting', command: '/tmp/poll.sh', startedAt: 11_000 });
    const scripts: Record<string, string> = { '/tmp/poll.sh': 'exec python3 /tmp/poll.py', '/tmp/poll.py': 'check aaaa1111-4c1f-4485-9843-9f5fceaa262e' };
    const out = foldWatchers([a, poller], (p) => scripts[p] ?? null);
    expect(out.map((j) => j.id)).toContain(poller.id);
    expect(a.watchers).toBeUndefined();
  });

  it('ignores runs in another project', () => {
    const a = run('ml-runner:adapter_build:aaaa1111-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/11111111-0000-4000-8000-000000000001');
    const elsewhere = { ...run('ml-runner:adapter_build:bbbb2222-4c1f-4485-9843-9f5fceaa262e', 'https://ml.example.com/models/22222222-0000-4000-8000-000000000002'), project: { id: 'conv-q', name: 'Q', kind: 'project' as const } };
    const watcher = base({ id: 'local:conv-w:Both', state: 'waiting', command: '/tmp/poll_both.sh', startedAt: 11_000 });
    foldWatchers([a, elsewhere, watcher], () => '11111111-0000-4000-8000-000000000001 22222222-0000-4000-8000-000000000002');
    expect(watcher.watches).toBeUndefined();
  });
});

describe('omitLocalPidWatchers', () => {
  it('omits local PID waiters from a conversation jobs list while keeping independent work', () => {
    const work: JobProgress = {
      session: 'conv-s', label: 'Fable mocking', done: 0, total: 0,
      startedAt: 1_000, movedAt: 1_000, reportedAt: 1_000, samples: [], pid: 97389,
    };
    const waiter: JobProgress = {
      session: 'conv-s', label: 'Waiting for Fable', done: 0, total: 0,
      waiting: 'Fable process 97389', command: 'python3 -c "pid = 97389"',
      startedAt: 2_000, movedAt: 2_000, reportedAt: 2_000, samples: [], pid: 11476,
    };
    const unrelated: JobProgress = {
      session: 'conv-s', label: 'Other check', done: 0, total: 0,
      command: 'echo 97389', startedAt: 2_000, movedAt: 2_000, reportedAt: 2_000, samples: [], pid: 11477,
    };
    expect(omitLocalPidWatchers([waiter, work, unrelated]).map((j) => j.label)).toEqual(['Fable mocking', 'Other check']);
  });
});

describe('progress kind and story', () => {
  it('reads stages, counts and timers apart', () => {
    expect(progressKindOf({ stages: [{ name: 'A', status: 'done' }, { name: 'B', status: 'active' }], total: 100, done: 37 })).toBe('stages');
    expect(progressKindOf({ total: 128, done: 118 })).toBe('items');
    expect(progressKindOf({ total: null, done: 0 })).toBe('uncounted');
  });

  it('takes the Now part of a story', () => {
    expect(storyNow('Aim: a.\nLearned: b.\nNow: Training is queued.\nNext: compare.')).toBe('Training is queued.');
  });
});

describe('the thread a job is shown under', () => {
  const note = (seq: number, data: object) => ({ seq, type: 'project:noted', timestamp: seq, data: { by: 'coordinator', ...data } });
  const state = foldProjectState([
    note(1, { kind: 'open', name: 'Tide tables', text: 'Check the tides' }),
    note(2, { kind: 'open', name: 'Slipway access', text: 'Check the slipway' }),
    note(3, { kind: 'priority', ref: 2, text: 'The slipway first' }),
  ]);
  const worker = (...moves: object[]) => foldWorkerStates([
    { type: 'worker:started', timestamp: 100, data: { worker: 'conv-w', provider: 'claude', task: 'Check the tides', thread: 1 } },
    ...moves.map((data) => ({ type: 'worker:reassigned', timestamp: 500, data: { worker: 'conv-w', task: 'Something else', previousTask: 'Check the tides', ...data } })),
  ]) as WorkerCardState[];
  const shownUnder = (job: Partial<JobRecord>, workers = worker({ thread: 2 }), project = state): string | undefined => {
    const record = base({ startedAt: 200, ...job });
    attachProjectContext([record], () => ({ title: 'Map', state: project, workers }));
    return record.projectContext?.thread?.name;
  };

  it('is the one its worker was on when it started, whatever it has moved on to', () => {
    expect(shownUnder({}, worker())).toBe('Tide tables');
    expect(shownUnder({})).toBe('Tide tables');
    expect(shownUnder({ startedAt: 600 })).toBe('Slipway access');
    expect(shownUnder({}, undefined, { ...state, open: state.open.slice(1), closed: [state.open[0]] })).toBe('Tide tables');
  });

  it('is left out when nothing says, and never filled in with what is going on now', () => {
    expect(shownUnder({ startedAt: 600 }, worker({}))).toBeUndefined();
    expect(shownUnder({}, worker({ thread: 2 }).map(({ earlier: _, ...card }) => card as WorkerCardState))).toBeUndefined();
    expect(shownUnder({ session: 'conv-p' })).toBeUndefined();
  });
});
