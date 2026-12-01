// @vitest-environment happy-dom

/**
 * Jobs opens on Active with finished jobs out of the way, names every job's
 * owner, says in one line why each runs, and opens the worker that started a
 * project's job.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import type { JobRecord, JobsFeedResponse } from '../../src/types/jobs';
import { RunningShell, rowContext, type JobsTab } from '../../src/web/chat/components/Running/RunningPage';

const MIN = 60_000;
const now = Date.now();

function job(over: Partial<JobRecord> & Pick<JobRecord, 'id' | 'label' | 'state'>): JobRecord {
  return {
    provider: 'local',
    providerLabel: 'Local',
    done: 3,
    total: 10,
    startedAt: now - 20 * MIN,
    movedAt: now - MIN,
    updatedAt: now - MIN,
    ...over,
  };
}

const running = job({
  id: 'local:conv-w:Screens',
  label: 'Screens captured',
  state: 'working',
  session: 'conv-w',
  project: { id: 'conv-p', name: 'Lattice glow-up', kind: 'project' },
  why: 'Show the new Jobs page before review',
  canStop: true,
});
const finished = job({
  id: 'local:conv-s:Notes',
  label: 'Notes indexed',
  state: 'completed',
  session: 'conv-s',
  project: { id: 'conv-s', name: 'Local knowledge base for agents', kind: 'session' },
  done: 10,
  endedAt: now - 30 * MIN,
});

function feed(jobs: JobRecord[]): JobsFeedResponse {
  return { jobs, activeCount: jobs.filter((j) => j.state === 'working').length, stalledCount: 0, failedCount: 0, warnings: [], readAt: now };
}

function Harness({ jobs }: { jobs: JobRecord[] }) {
  const [tab, setTab] = useState<JobsTab>('active');
  return (
    <MemoryRouter>
      <RunningShell
        sidebarOpen={false}
        onToggleSidebar={() => undefined}
        feed={feed(jobs)}
        tab={tab}
        onSelectTab={setTab}
        providers={[{ id: 'local', label: 'Local' }]}
        providerFilter="all"
        onSelectProvider={() => undefined}
      />
    </MemoryRouter>
  );
}

afterEach(cleanup);

describe('Jobs page', () => {
  it('leads with Active and hides finished jobs behind one quiet link', () => {
    render(<Harness jobs={[running, finished]} />);
    const tabs = within(screen.getAllByRole('tablist', { name: 'Job status' })[0]).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Active', 'All', 'Finished']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    const list = screen.getByTestId('running-list');
    expect(list.textContent).toContain('Screens captured');
    expect(list.textContent).not.toContain('Notes indexed');

    fireEvent.click(screen.getByRole('button', { name: '1 finished in the last 24h' }));
    expect(screen.getByTestId('running-list').textContent).toContain('Notes indexed');
    expect(screen.getByTestId('running-list').textContent).not.toContain('Screens captured');
  });

  it('offers the finished jobs when nothing is running', () => {
    render(<Harness jobs={[finished]} />);
    expect(screen.getByText('Nothing running right now')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 finished' }));
    expect(screen.getByTestId('running-list').textContent).toContain('Notes indexed');
  });

  it('shows the owner and one line of why on the row, and opens the worker from the drawer', () => {
    render(<Harness jobs={[running]} />);
    const row = document.querySelector('[data-job-row="local:conv-w:Screens"]') as HTMLElement;
    expect(row.textContent).toContain('Lattice glow-up');
    expect(row.querySelector('svg.ssi')).toBeTruthy();
    expect(row.querySelectorAll('[data-job-context]')).toHaveLength(1);
    expect(row.querySelector('[data-job-context]')?.textContent).toBe('Show the new Jobs page before review');

    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    fireEvent.click(row);
    const drawer = screen.getByRole('complementary', { name: 'Job details' });
    expect(within(drawer).getByText('Show the new Jobs page before review')).toBeTruthy();
    expect(within(drawer).getByRole('button', { name: /Open project/ })).toBeTruthy();
    expect(within(drawer).getByRole('button', { name: /Open worker/ })).toBeTruthy();
  });

  it('never repeats the title or the active stage as the context line', () => {
    expect(rowContext({ ...running, why: 'Screens captured', message: null })).toBeNull();
    expect(rowContext({ ...running, why: null, stage: 'Scoring', message: 'Scoring' })).toBeNull();
    expect(rowContext({ ...running, why: null, message: 'Waiting for the browser to settle' })).toBe('Waiting for the browser to settle');
    expect(rowContext({ ...finished, why: null, message: 'Last note' })).toBeNull();
  });
});
