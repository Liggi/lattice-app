// @vitest-environment happy-dom

/**
 * A job opens its own detail in Jobs: from the project panel
 * (a worker's job under its row, the worker still a tap away), from the chat's
 * job strip, and by a direct link, which finds a finished job past the feed's
 * day, the job an earlier attempt was folded into, and says so rather than
 * opening another job when the job is gone. Jobs keeps its place in the
 * address and comes back to it from the sidebar.
 */

import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { JobRecord, JobsFeedResponse } from '../../src/types/jobs';
import type { JobProgress } from '../../src/services/sessions/job-progress';
import type { WorkerCardState } from '../../src/types/worker-events';

let served: JobRecord[] = [];
const asked: Array<string | null> = [];
vi.mock('../../src/web/chat/navigation/useWayBack', () => ({ useVisited: () => [] }));
vi.mock('../../src/web/chat/hooks/useJobsFeed', () => ({
  useJobsFeed: (opts: { keepId?: string | null }) => {
    asked.push(opts.keepId ?? null);
    const data: JobsFeedResponse = { jobs: served, activeCount: 0, stalledCount: 0, failedCount: 0, warnings: [], readAt: Date.now() };
    return { data, isLoading: false, error: null, refresh: () => undefined };
  },
}));
let frame: ((event: unknown) => void) | null = null;
vi.mock('../../src/web/chat/contexts/ActivityStreamContext.js', () => ({
  useActivityStreamSubscription: (_topic: unknown, callback: (event: unknown) => void) => { frame = callback; },
  useActivityStream: () => ({ isConnected: true, connectionState: { lastConnectedAt: null } }),
}));
vi.mock('../../src/web/chat/contexts/PluginsContext', () => ({ usePlugins: () => ({ jobDetailViews: new Map() }) }));

const { RunningPage } = await import('../../src/web/chat/components/Running/RunningPage');
const { NarrowPanel } = await import('../../src/web/chat/components/InsightsPanel/NarrowPanel');
const { WorkerRow } = await import('../../src/web/chat/components/InsightsPanel/WorkersSection');
const { JobsStrip } = await import('../../src/web/chat/components/ConversationView/RunningJobsStrip');
const { TooltipProvider } = await import('../../src/web/chat/components/ui/tooltip');
const { collectJobsFeed } = await import('../../src/services/sessions/job-registry');
const { JobProgressStore } = await import('../../src/services/sessions/job-progress');
const { encodeLocalJobId } = await import('../../src/types/jobs');

const MIN = 60_000;
const now = Date.now();

function job(over: Partial<JobRecord> & Pick<JobRecord, 'id' | 'label' | 'state'>): JobRecord {
  return { provider: 'local', providerLabel: 'Local', done: 3, total: 10, startedAt: now - 20 * MIN, movedAt: now - MIN, updatedAt: now - MIN, ...over };
}
const running = job({ id: 'local:conv-w:Screens', label: 'Screens captured', state: 'working', session: 'conv-w' });
const ended = [1, 2, 3, 4].map((n) => job({ id: `local:conv-w:End${n}`, label: `Ended job ${n}`, state: 'completed', endedAt: now - n * MIN }));
const retried = job({
  id: 'local:conv-w:Sweep', label: 'Sweep', state: 'completed', endedAt: now - 2 * MIN,
  earlierAttempts: [{ id: 'local:conv-w:Sweep%20try', label: 'Sweep try', done: 1, total: 10, reason: 'Timed out', startedAt: now - 30 * MIN }],
});

function setDesktop(desktop: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width') ? desktop : false, addEventListener() {}, removeEventListener() {} }));
  window.matchMedia = globalThis.matchMedia as typeof window.matchMedia;
}

let where = '';
function Where() {
  const location = useLocation();
  where = location.pathname + location.search;
  return null;
}

function openJobs(url: string) {
  return render(
    <MemoryRouter initialEntries={['/c/conv-p', url]} initialIndex={1}>
      <Routes>
        <Route path="/running" element={<RunningPage sidebarOpen={false} onToggleSidebar={() => undefined} />} />
        <Route path="*" element={<div>chat</div>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

const selected = () => document.querySelector('[data-job-row][aria-current="true"]')?.getAttribute('data-job-row') ?? null;
const tab = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;

beforeEach(() => {
  setDesktop(true);
  sessionStorage.clear();
  asked.length = 0;
  served = [running, ...ended, retried];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('A link into Jobs', () => {
  it('opens a linked preview on Services and remembers the tab', async () => {
    served = [{ ...running, service: true }];
    openJobs(`/running?job=${encodeURIComponent(running.id)}`);
    await waitFor(() => expect(tab()).toBe('Services'));
    expect(selected()).toBe(running.id);
    expect(where).toContain('tab=services');
  });

  it('opens a finished job under Finished when Now no longer lists it, and keeps it listed past the day', async () => {
    openJobs(`/running?job=${encodeURIComponent('local:conv-w:End4')}`);
    await waitFor(() => expect(selected()).toBe('local:conv-w:End4'));
    expect(tab()).toBe('Finished');
    expect(within(screen.getByTestId('running-detail')).getByText('Ended job 4')).toBeTruthy();
    expect(where).toBe(`/running?job=${encodeURIComponent('local:conv-w:End4')}&tab=finished`);
    expect(asked).toContain('local:conv-w:End4');
  });

  it('opens the job an earlier failed attempt was folded into', async () => {
    openJobs(`/running?job=${encodeURIComponent('local:conv-w:Sweep%20try')}`);
    await waitFor(() => expect(selected()).toBe('local:conv-w:Sweep'));
  });

  it('selects nothing and says so when the job is no longer listed', async () => {
    openJobs(`/running?job=${encodeURIComponent('local:conv-w:Gone')}`);
    expect((await screen.findByTestId('running-notice')).textContent).toBe('That job is no longer listed');
    expect(selected()).toBeNull();
    expect(screen.queryByTestId('running-detail')).toBeNull();
  });

  it('keeps the selection in the address and comes back to it from a bare /running', async () => {
    const first = openJobs('/running');
    await waitFor(() => expect(selected()).toBe('local:conv-w:Screens'));
    fireEvent.click(screen.getByRole('tab', { name: 'Finished' }));
    fireEvent.click(document.querySelector('[data-job-row="local:conv-w:End3"]')!);
    expect(where).toBe(`/running?tab=finished&job=${encodeURIComponent('local:conv-w:End3')}`);
    first.unmount();
    openJobs('/running');
    await waitFor(() => expect(selected()).toBe('local:conv-w:End3'));
    expect(tab()).toBe('Finished');
  });

  it('on a phone opens the linked job full width, and a row tapped from the list is a step Back undoes', async () => {
    setDesktop(false);
    openJobs(`/running?job=${encodeURIComponent('local:conv-w:Screens')}`);
    const phone = await screen.findByTestId('running-phone-detail');
    expect(within(phone).getByText('Screens captured')).toBeTruthy();
    // Arrived by a link: the list button clears the job in place.
    fireEvent.click(within(phone).getByRole('button', { name: 'Jobs' }));
    await waitFor(() => expect(screen.queryByTestId('running-phone-detail')).toBeNull());
    expect(where).toBe('/running');
    fireEvent.click(document.querySelector('[data-job-row="local:conv-w:End1"]')!);
    const reopened = await screen.findByTestId('running-phone-detail');
    fireEvent.click(within(reopened).getByRole('button', { name: 'Jobs' }));
    await waitFor(() => expect(where).toBe('/running'));
  });
});

describe('A job in the project panel and the chat', () => {
  const progress = (session: string, label: string): JobProgress => ({
    session, label, source: { kind: 'files', glob: '/x/*' }, startDone: 0, reportedAt: now,
    done: 3, total: 10, startedAt: now - 5 * MIN, movedAt: now - MIN, samples: [{ at: now - 5 * MIN, done: 0 }, { at: now - MIN, done: 3 }],
  });
  const worker: WorkerCardState = {
    worker: 'conv-w', provider: 'claude', model: null, task: 'Build the test server', thread: null, startedAt: now - 10 * MIN, phase: 'working', question: null, since: 0,
    waitingOn: null, contextTokens: null, archived: false, reportReached: false, runtime: 'running', activity: null,
  };

  it('opens a worker\'s job in Jobs and the worker from its task', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).endsWith('/jobs')
      ? new Response(JSON.stringify({ jobs: [progress('conv-w', 'Test server up'), progress('conv-p', 'Own sweep')] }), { status: 200 })
      : new Response('', { status: 404 }))));
    const onOpenJob = vi.fn();
    const onOpenWorker = vi.fn();
    render(
      <TooltipProvider>
        <NarrowPanel
          coordinatorId="conv-p"
          attention={[]}
          workers={[worker]}
          coordinatorRunning={false}
          onOpenWorker={onOpenWorker}
          onOpenJob={onOpenJob}
          renderWorker={(w, jobs) => <WorkerRow key={w.worker} worker={w} jobs={jobs} coordinatorRunning={false} onOpen={onOpenWorker} pointed={false} pointing={false} />}
        />
      </TooltipProvider>,
    );
    const card = await screen.findByTestId('worker-card');
    await waitFor(() => expect(within(card).getAllByTestId('panel-job')).toHaveLength(1));
    fireEvent.click(within(card).getByTestId('panel-job'));
    expect(onOpenJob).toHaveBeenCalledWith(encodeLocalJobId('conv-w', 'Test server up'));
    expect(onOpenWorker).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByText('Build the test server'));
    expect(onOpenWorker).toHaveBeenCalledWith('conv-w');
    const own = screen.getAllByTestId('panel-job').find((row) => row.textContent?.includes('Own sweep'))!;
    fireEvent.click(own);
    expect(onOpenJob).toHaveBeenLastCalledWith(encodeLocalJobId('conv-p', 'Own sweep'));
    expect(frame).not.toBeNull();
  });

  it('opens a job from the strip above the composer', () => {
    const onOpenJob = vi.fn();
    render(<JobsStrip conversationId="conv-p" jobs={[progress('conv-p', 'Own sweep')]} onOpenJob={onOpenJob} />);
    fireEvent.click(screen.getByTestId('running-job'));
    expect(onOpenJob).toHaveBeenCalledWith(encodeLocalJobId('conv-p', 'Own sweep'));
  });

  it('folds several jobs into one line over a scene, and opens any of them from its list', () => {
    const onOpenJob = vi.fn();
    const jobs = [progress('conv-p', 'Own sweep'), progress('conv-w', 'Test server up')];
    const { rerender } = render(<JobsStrip conversationId="conv-p" jobs={jobs} overScene onOpenJob={onOpenJob} />);
    expect(screen.queryAllByTestId('running-job')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '2 jobs: Own sweep, Test server up' }));
    fireEvent.click(screen.getAllByTestId('running-job')[1]);
    expect(onOpenJob).toHaveBeenCalledWith(encodeLocalJobId('conv-w', 'Test server up'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryAllByTestId('running-job')).toHaveLength(0);
    // One left over keeps its name in view, and the chat keeps a row for each.
    rerender(<JobsStrip conversationId="conv-p" jobs={jobs.slice(0, 1)} overScene onOpenJob={onOpenJob} />);
    expect(screen.getByTestId('running-job').textContent).toContain('Own sweep');
    rerender(<JobsStrip conversationId="conv-p" jobs={jobs} onOpenJob={onOpenJob} />);
    expect(screen.getAllByTestId('running-job')).toHaveLength(2);
  });
});

describe('The feed for a link', () => {
  it('lists a job a link asks for after the feed\'s day, and no other old job', async () => {
    const store = new JobProgressStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'job-links-')), 'jobs.json'));
    const at = 1_700_000_000_000;
    for (const label of ['Old A', 'Old B']) {
      store.start({ session: 'conv-a', label, source: { kind: 'events' }, total: 10, managed: true, pid: process.pid }, 0, at - 3 * 24 * 60 * MIN);
      store.finish('conv-a', label, { exitCode: 0, done: 10 }, at - 3 * 24 * 60 * MIN + MIN);
    }
    const read = (keepId: string | null) => collectJobsFeed({ localJobs: store.all(at), providers: [], resolveProject: () => null, now: at, keepId });
    expect((await read(null)).jobs).toHaveLength(0);
    expect((await read(encodeLocalJobId('conv-a', 'Old A'))).jobs.map((j) => j.label)).toEqual(['Old A']);
  });
});
