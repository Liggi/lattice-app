/**
 * `lattice session workers`: finished workers are left out of the text, which
 * has to say so and how to list them, and never out of `--all` or `--json`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerCardState } from '../../src/types/worker-events.js';

vi.mock('../../src/session-history/repository.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  conversationExists: () => true,
}));
const { runSessionCommand } = await import('../../src/cli/session-commands.js');

const worker = (id: string, since: number, over: Partial<WorkerCardState> = {}): WorkerCardState => ({
  worker: id, provider: 'claude', model: null, task: `task ${id}`, thread: null, startedAt: since, since,
  phase: 'reported', question: null, contextTokens: null, activity: null, reportReached: true,
  archived: true, settled: true, runtime: 'exited', ...over,
});

let workers: WorkerCardState[];
let stdout: string;
let stderr: string;

beforeEach(() => {
  workers = [
    worker('conv-old', 1),
    worker('conv-asking', 2, { settled: false, phase: 'asked', question: 'Which branch?' }),
    ...Array.from({ length: 8 }, (_, i) => worker(`conv-recent-${i}`, 10 + i)),
  ];
  stdout = '';
  stderr = '';
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ workers })));
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => { stdout += String(chunk); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => { stderr += String(chunk); return true; });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function run(...flags: string[]): Promise<void> {
  runSessionCommand(['workers', 'conv-front', ...flags]);
  await vi.waitFor(() => expect(stdout).not.toBe(''));
}

describe('session workers', () => {
  it('leaves out an older finished worker and says on stderr how to list it', async () => {
    await run();
    expect(stdout).not.toContain('conv-old');
    expect(stdout).toContain('conv-recent-0 · claude\n  task conv-recent-0\n  archived\n');
    expect(stderr).toContain('1 older finished worker is archived and not listed');
    expect(stderr).toContain('session workers conv-front --all');
  });

  it('says what an archived worker still needs', async () => {
    await run();
    expect(stdout).toContain('conv-asking · claude\n  task conv-asking\n  waiting on an answer · archived\n');
  });

  it('holds every worker with --all and with --json', async () => {
    await run('--all');
    expect(stdout).toContain('conv-old · claude\n  task conv-old\n  archived\n');
    expect(stderr).toBe('');
    stdout = '';
    await run('--json');
    expect((JSON.parse(stdout) as { workers: unknown[] }).workers).toEqual(workers);
    expect(stderr).toBe('');
  });

  it('leaves out nothing when the server does not say which workers are finished', async () => {
    workers = workers.map(({ settled: _settled, ...rest }) => rest);
    await run();
    expect(stdout).toContain('conv-old');
    expect(stderr).toBe('');
  });
});
