/**
 * Every job names its real owner the way the sidebar does (the user's name,
 * the project's, the mission, the purpose, the prompt) and says why it runs:
 * its own --why, else the task its worker was dispatched on, else its
 * session's purpose, never a line that repeats its title.
 */

import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { describe, expect, it, vi } from 'vitest';

const conversations: Record<string, { conversationId: string; pickedUpFrom?: string; coordinator?: boolean; initialPrompt?: string }> = {
  'conv-solo': { conversationId: 'conv-solo', initialPrompt: 'can we copy how the team knowledge base works to have our own local kn\nmore' },
  'conv-coord': { conversationId: 'conv-coord', coordinator: true, initialPrompt: 'run the glow-up' },
  'conv-worker': { conversationId: 'conv-worker', pickedUpFrom: 'conv-coord', initialPrompt: 'brief' },
  'conv-bare': { conversationId: 'conv-bare', initialPrompt: '\n  first real line  \nsecond' },
};
const info: Record<string, { custom_name?: string; project_name?: string }> = {
  'conv-coord': { project_name: 'Lattice glow-up' },
};
const insights: Record<string, { context?: { mission?: string }; purpose?: string }> = {
  'conv-solo': { context: { mission: 'Local knowledge base for agents' }, purpose: 'Index field notes so agents can cite them' },
  'conv-worker': { purpose: 'Worker purpose that should lose to its task' },
};
const given: Record<string, Array<{ at: number; task: string }>> = {
  'conv-worker': [{ at: 0, task: 'Audit the Jobs feed' }, { at: 1_700_000_000_000 - 10 * 60_000, task: 'Jobs page improvements' }],
};
let workerTaskReads = 0;

vi.mock('../../src/services/sessions/conversation-service', () => ({
  ConversationService: { getInstance: () => ({ getConversation: (id: string) => conversations[id] ?? null }) },
}));
vi.mock('../../src/services/sessions/session-info-service', () => ({
  SessionInfoService: {
    getInstance: () => ({
      getSessionInfoBatch: (ids: string[]) => new Map(ids.filter((id) => info[id]).map((id) => [id, info[id]])),
    }),
  },
}));
vi.mock('../../src/services/insights/insights-engine', () => ({
  InsightsEngine: {
    getInstance: () => ({
      getCachedInsightsForSessions: async (ids: string[]) => new Map(ids.filter((id) => insights[id]).map((id) => [id, insights[id]])),
    }),
  },
}));
vi.mock('../../src/services/sessions/sender-identity', () => ({
  dispatchedTaskLookup: () => {
    workerTaskReads += 1;
    return (id: string, at: number) => {
      const list = given[id];
      if (!list) return null;
      let task = list[0].task;
      for (const entry of list) if (entry.at <= at) task = entry.task;
      return task;
    };
  },
}));

const { collectJobsFeed, jobWhy } = await import('../../src/services/sessions/job-registry');
const { JobProgressStore } = await import('../../src/services/sessions/job-progress');
const { whyFromFlags } = await import('../../src/cli/job-command');

const MIN = 60_000;
const now = 1_700_000_000_000;

function storeWith(jobs: Array<{ session: string; label: string; why?: string; at?: number }>) {
  const store = new JobProgressStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'job-context-')), 'jobs.json'));
  for (const { at, ...job } of jobs) {
    store.start({ ...job, source: { kind: 'events' }, total: 0, managed: true }, 0, at ?? now - 5 * MIN);
  }
  return store;
}

describe('job owner and reason', () => {
  it('names owners like the sidebar and reads each lookup once per feed', async () => {
    const store = storeWith([
      { session: 'conv-solo', label: 'Notes indexed' },
      { session: 'conv-worker', label: 'Screens captured' },
      { session: 'conv-worker', label: 'Lint pass', why: '  Keep the branch\n green before review ' },
      { session: 'conv-worker', label: 'Feed audited', at: now - 60 * MIN },
      { session: 'conv-bare', label: 'Files copied' },
    ]);
    workerTaskReads = 0;
    const feed = await collectJobsFeed({ localJobs: store.all(now), providers: [], now });
    const byLabel = new Map(feed.jobs.map((job) => [job.label, job]));

    expect(byLabel.get('Notes indexed')?.project).toEqual({ id: 'conv-solo', name: 'Local knowledge base for agents', kind: 'session' });
    expect(byLabel.get('Notes indexed')?.why).toBe('Index field notes so agents can cite them');

    expect(byLabel.get('Screens captured')?.project).toEqual({ id: 'conv-coord', name: 'Lattice glow-up', kind: 'project' });
    expect(byLabel.get('Screens captured')?.session).toBe('conv-worker');
    expect(byLabel.get('Screens captured')?.why).toBe('Jobs page improvements');
    expect(byLabel.get('Lint pass')?.why).toBe('Keep the branch green before review');
    // A reused worker's earlier job keeps the task it ran under.
    expect(byLabel.get('Feed audited')?.why).toBe('Audit the Jobs feed');

    expect(byLabel.get('Files copied')?.project?.name).toBe('first real line');
    expect(byLabel.get('Files copied')?.why).toBeNull();

    expect(workerTaskReads).toBe(1);
  });

  it('drops a derived reason that only repeats the title or the project name', () => {
    expect(jobWhy(undefined, 'Jobs page improvements', 'Jobs page improvements')).toBeNull();
    expect(jobWhy(undefined, 'Lattice glow-up', 'Screens', 'Lattice glow-up')).toBeNull();
    expect(jobWhy(undefined, 'Score arm 2.', 'Score arm 2')).toBeNull();
    expect(jobWhy('Score arm 2', 'task', 'Score arm 2')).toBe('Score arm 2');
    expect(jobWhy(undefined, 'x'.repeat(300), 'Label')?.length).toBeLessThanOrEqual(200);
  });
});

describe('--why on lattice run and lattice job start', () => {
  it('takes --why or its alias --context, and refuses two different reasons', () => {
    expect(whyFromFlags({ '--why': ' Rerun after the fix ' })).toEqual({ why: 'Rerun after the fix' });
    expect(whyFromFlags({ '--context': 'Nightly check' })).toEqual({ why: 'Nightly check' });
    expect(whyFromFlags({ '--why': 'A', '--context': 'A' })).toEqual({ why: 'A' });
    expect(whyFromFlags({ '--why': 'A', '--context': 'B' }).error).toMatch(/once/);
    expect(whyFromFlags({})).toEqual({});
  });
});
