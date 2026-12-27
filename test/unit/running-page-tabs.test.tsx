// @vitest-environment happy-dom

/**
 * Jobs opens on Now, with what runs and what just finished together, names
 * every job's owner, says in one line why each uncounted job runs, opens the
 * worker that started a project's job from the detail pane, and never asks
 * the reader to act on a failure.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import type { JobRecord, JobsFeedResponse } from '../../src/types/jobs';
import { RunningShell, type JobsTab } from '../../src/web/chat/components/Running/RunningPage';
import { jobTitle, unslug } from '../../src/web/chat/components/Running/RunningDetail';

vi.mock('../../src/web/chat/navigation/useWayBack', () => ({ useVisited: () => [] }));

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
  const [tab, setTab] = useState<JobsTab>('now');
  return (
    <MemoryRouter>
      <RunningShell
        sidebarOpen={false}
        onToggleSidebar={() => undefined}
        feed={feed(jobs)}
        onStop={async () => undefined}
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
  it('leads with Now: each project with work running, then Recently finished, on one screen', () => {
    render(<Harness jobs={[running, finished]} />);
    const tabs = within(screen.getAllByRole('tablist', { name: 'Job status' })[0]).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Now', 'Services', 'Finished']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    const headings = [...screen.getByTestId('running-list').querySelectorAll('h2')].map((h) => h.textContent);
    expect(headings).toEqual(['Lattice glow-up', 'Recently finished']);
    expect(screen.getByTestId('running-list').textContent).toContain('Notes indexed');

    fireEvent.click(screen.getByRole('tab', { name: 'Finished' }));
    expect(screen.getByTestId('running-list').textContent).toContain('Notes indexed');
    expect(screen.getByTestId('running-list').textContent).not.toContain('Screens captured');
  });

  it('shows three recent endings on Now and links to the rest on Finished', () => {
    const ended = [1, 2, 3, 4].map((n) => job({ id: `local:conv-w:End${n}`, label: `Ended job ${n}`, state: 'completed', endedAt: now - n * MIN }));
    render(<Harness jobs={[running, ...ended]} />);
    const list = screen.getByTestId('running-list');
    const recent = [...list.querySelectorAll('section')][1];
    expect(recent.querySelectorAll('[data-job-row]')).toHaveLength(3);
    fireEvent.click(within(recent).getByRole('button', { name: 'See all finished' }));
    expect(screen.getByTestId('running-list').querySelectorAll('[data-job-row]')).toHaveLength(4);
  });

  it('keeps a stalled job in Running and a failure in Recently finished, with no way to dismiss either', () => {
    const stalled = job({ id: 'local:conv-w:Stuck', label: 'Stuck count', state: 'stalled', agentNotifiedAt: now - 5 * MIN });
    const failed = job({ id: 'local:conv-w:Broke', label: 'Broke early', state: 'failed', exitCode: 124, endedAt: now - 10 * MIN, agentNotifiedAt: now - 9 * MIN });
    render(<Harness jobs={[running, stalled, failed]} />);
    const list = screen.getByTestId('running-list');
    expect(list.textContent).not.toContain('Needs attention');
    const section = (key: string) => list.querySelector(`[data-section="${key}"]`)?.parentElement as HTMLElement;
    expect(section('sessions').textContent).toContain('Stuck count');
    expect(list.querySelector('[data-testid="section-count"]')).toBeNull();
    expect(section('recent').textContent).toContain('Broke early');
    const stuckRow = list.querySelector('[data-job-row="local:conv-w:Stuck"]') as HTMLElement;
    expect(within(stuckRow).getByTestId('job-row-status').textContent).toBe('Stalled');
    expect(stuckRow.querySelector('[data-job-sheets]')?.getAttribute('data-job-sheets')).toBe('stalled');
    expect(within(stuckRow).getByTestId('job-row-when').textContent).toMatch(/^(Moved|Started) (\d{2}:\d{2}|\d{1,2} [A-Z][a-z]{2})$/);
    const brokeRow = list.querySelector('[data-job-row="local:conv-w:Broke"]') as HTMLElement;
    expect(within(brokeRow).getByTestId('job-row-status').textContent).toBe('Timed out');
    expect(brokeRow.querySelector('[data-job-sheets]')?.getAttribute('data-job-sheets')).toBe('failed');

    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    fireEvent.click(list.querySelector('[data-job-row="local:conv-w:Broke"]') as HTMLElement);
    const drawer = screen.getByRole('complementary', { name: 'Job details' });
    expect(within(drawer).getByText('Timed out')).toBeTruthy();
    expect(within(drawer).getByTestId('job-agent-notified').textContent).toMatch(/^Agent notified at/);
    expect(within(drawer).queryByRole('button', { name: /Dismiss/ })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: 'Details' })).toBeNull();
  });

  it('lets the sheets say a plain run and the header name its project, with why in the detail pane and the worker opened from there', () => {
    render(<Harness jobs={[{ ...running, done: 0, total: null }]} />);
    const row = document.querySelector('[data-job-row="local:conv-w:Screens"]') as HTMLElement;
    expect(row.textContent).toBe('Screens captured' + row.querySelector('[data-testid="job-row-when"]')?.textContent);
    expect(row.querySelector('[data-job-sheets]')?.getAttribute('data-job-sheets')).toBe('working');
    expect(within(row).queryByTestId('job-row-status')).toBeNull();
    expect(row.textContent).not.toContain('Show the new Jobs page before review');

    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    fireEvent.click(row);
    const drawer = screen.getByRole('complementary', { name: 'Job details' });
    expect(within(drawer).getByText('Show the new Jobs page before review')).toBeTruthy();
    expect(within(drawer).queryByText(/Counting items/)).toBeNull();
    expect(within(drawer).getByRole('button', { name: /Open project/ })).toBeTruthy();
    expect(within(drawer).getByRole('button', { name: /Open worker/ })).toBeTruthy();
    expect(within(drawer).getByTestId('project-position').querySelector('h3')?.textContent).toBe('Project');
  });

  it('groups Now by project: running first in each, sessions together, every ending in Recently finished', () => {
    const p = (id: string, name: string) => ({ id, name, kind: 'project' as const });
    const jobs = [
      job({ id: 'a1', label: 'Alpha older run', state: 'working', startedAt: now - 50 * MIN, project: p('pa', 'Alpha') }),
      job({ id: 'b1', label: 'Beta newest run', state: 'working', startedAt: now - 5 * MIN, project: p('pb', 'Beta') }),
      job({ id: 'b2', label: 'Beta stuck', state: 'stalled', startedAt: now - 40 * MIN, project: p('pb', 'Beta') }),
      job({ id: 'b3', label: 'Beta ended', state: 'completed', endedAt: now - 2 * MIN, project: p('pb', 'Beta') }),
      job({ id: 's1', label: 'Session run', state: 'working', project: { id: 'conv-s', name: 'A lone session', kind: 'session' } }),
      job({ id: 'g1', label: 'Gamma ended', state: 'completed', endedAt: now - 3 * MIN, project: p('pg', 'Gamma') }),
    ];
    render(<Harness jobs={jobs} />);
    const list = screen.getByTestId('running-list');
    expect([...list.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Beta', 'Alpha', 'Sessions', 'Recently finished']);
    const section = (key: string) => list.querySelector(`[data-section="${key}"]`)?.parentElement as HTMLElement;
    const beta = section('project:pb');
    expect(beta.querySelector('[data-testid="section-count"]')).toBeNull();
    expect([...beta.querySelectorAll('[data-job-row]')].map((r) => r.getAttribute('data-job-row'))).toEqual(['b2', 'b1']);
    expect(beta.querySelector('[data-job-row="b1"] [data-project-mark]')).toBeNull();
    expect(beta.querySelector('[data-job-row="b1"]')?.textContent).toBe('Beta newest run' + beta.querySelector('[data-job-row="b1"] [data-testid="job-row-when"]')?.textContent + '3 of 10');
    expect(section('sessions').textContent).toContain('A lone session');
    const recent = section('recent');
    expect([...recent.querySelectorAll('[data-job-row]')].map((r) => r.getAttribute('data-job-row'))).toEqual(['b3', 'g1']);
    expect(recent.querySelector('[data-job-row="b3"]')?.textContent).toContain('Beta');
    expect(recent.querySelector('[data-job-row="b3"] [data-project-mark]')).toBeTruthy();
    expect(recent.querySelector('[data-job-row="g1"] [data-project-mark]')).toBeTruthy();
  });

  it('names no unnamed session, and leaves a program\'s own text to the job\'s page', () => {
    const waiting = job({
      id: 'w1',
      label: 'Accuracy checks on lost-context and contradicts-self monitors',
      state: 'waiting',
      done: 0,
      total: 2,
      stage: 'p_ash_lost_prior_context=reading; n_ash_contradicts_self=scanning',
      stateReason: 'p_ash_lost_prior_context=reading; n_ash_contradicts_self=scanning',
      project: { id: 'conv-u', name: 'New session', kind: 'session', untitled: true },
    });
    const named = job({ id: 'n1', label: 'Named run', state: 'working', stage: 'Reading', project: { id: 'conv-n', name: 'A lone session', kind: 'session' } });
    render(<Harness jobs={[waiting, named]} />);
    const row = screen.getByTestId('running-list').querySelector('[data-job-row="w1"]') as HTMLElement;
    expect(row.textContent).not.toContain('p_ash');
    expect(row.querySelector('[data-testid="job-row-status"]')?.textContent).toBe('Waiting');
    expect(row.textContent).not.toContain('New session');
    const other = screen.getByTestId('running-list').querySelector('[data-job-row="n1"]') as HTMLElement;
    expect(other.textContent).toContain('A lone session');
    expect(other.querySelector('[data-testid="job-row-activity"]')?.textContent).toBe('Reading');
  });

  it('lists a service only on the Services tab', () => {
    const p = { id: 'pw', name: 'Public website', kind: 'project' as const };
    const preview = job({ id: 'svc', message: 'Expires 21 Dec, 08:30 GMT', label: 'Website preview', state: 'working', done: 0, total: null, service: true, canStop: true, project: p, command: 'python3 -m http.server 4186' });
    const build = job({ id: 'b1', label: 'Site build', state: 'working', project: p });
    render(<Harness jobs={[preview, build, finished]} />);
    const list = screen.getByTestId('running-list');
    expect([...list.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Public website', 'Recently finished']);
    const section = (key: string) => list.querySelector(`[data-section="${key}"]`)?.parentElement as HTMLElement;
    expect([...section('project:pw').querySelectorAll('[data-job-row]')].map((r) => r.getAttribute('data-job-row'))).toEqual(['b1']);
    expect(list.querySelector('[data-service-row]')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Services' }));
    expect(list.querySelectorAll('[data-job-row]')).toHaveLength(1);
    const row = list.querySelector('[data-job-row="svc"]') as HTMLElement;
    expect(row.hasAttribute('data-service-row')).toBe(true);
    expect(row.textContent).toContain('Expires 21 Dec');
    fireEvent.click(within(list).getByRole('button', { name: 'Stop' }));
    expect(within(list).getByText('Stop this service?')).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: 'Cancel' }));
    expect(row.textContent).toContain('Public website');
    expect(row.textContent).not.toMatch(/Running|Waiting|Stalled/);
    fireEvent.click(row);
    const detail = screen.getAllByTestId('running-detail').at(-1)!;
    expect(within(detail).getByTestId('job-card-state').textContent).toBe('Service');
  });

  it('keeps the server mark on a stopped service in Finished and its detail', () => {
    const stopped = job({ id: 'svc-done', label: 'Docs preview', state: 'cancelled', done: 0, total: null, service: true, endedAt: now - MIN, project: { id: 'pw', name: 'Public website', kind: 'project' } });
    render(<Harness jobs={[stopped]} />);
    expect(screen.getByTestId('running-list').querySelector('[data-job-row]')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Services' }));
    expect(screen.getByText('No services running')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Finished' }));
    const row = screen.getByTestId('running-list').querySelector('[data-job-row="svc-done"]') as HTMLElement;
    expect(row.querySelector('.lucide-server')).toBeTruthy();
    expect(row.textContent).toContain('Stopped');
    fireEvent.click(row);
    const detail = screen.getAllByTestId('running-detail').at(-1)!;
    expect(within(detail).getByTestId('job-card-state').textContent).toBe('Stopped');
    expect(within(detail).getByTestId('job-card-state').querySelector('.lucide-server')).toBeTruthy();
  });

  it('reads calmly with nothing running: only Recently finished', () => {
    render(<Harness jobs={[finished]} />);
    expect([...screen.getByTestId('running-list').querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Recently finished']);
  });

  it('lists Finished by day with each row naming its project beside its mark', () => {
    const ended = job({ id: 'e1', label: 'Ended today', state: 'completed', endedAt: now - MIN, project: { id: 'pz', name: 'Zeta', kind: 'project' } });
    render(<Harness jobs={[running, ended]} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Finished' }));
    const list = screen.getByTestId('running-list');
    expect(list.querySelector('h2')?.textContent).toBe('Today');
    const row = list.querySelector('[data-job-row="e1"]') as HTMLElement;
    expect(row.textContent).toContain('Zeta');
    expect(row.querySelector('[data-project-mark]')).toBeTruthy();
  });

  it('puts a run no session started under its provider, named in words, with what it is doing on its row and in its detail', () => {
    const scan = job({
      id: 'runbox:scan:historical-scan-0e000004',
      provider: 'runbox',
      providerLabel: 'Runbox',
      label: 'nightly-accuracy-check — Started 21:53',
      state: 'working',
      done: 48,
      total: 475,
      unit: 'parts',
      stage: 'Scanning archived logs',
      progressKind: 'items',
      session: null,
      project: null,
      externalUrl: 'https://runbox.example/scans/historical-scan-0e000004',
    });
    const sessionRun = job({ id: 's1', label: 'Session run', state: 'working', session: 'conv-s', project: { id: 'conv-s', name: 'A lone session', kind: 'session' } });
    render(<Harness jobs={[running, sessionRun, scan]} />);
    const list = screen.getByTestId('running-list');
    expect([...list.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Lattice glow-up', 'Sessions', 'Runbox']);
    const section = (key: string) => list.querySelector(`[data-section="${key}"]`)?.parentElement as HTMLElement;
    expect(section('sessions').textContent).not.toContain('accuracy check');
    const row = section('provider:runbox').querySelector('[data-job-row]') as HTMLElement;
    expect(row.textContent).toContain('Nightly accuracy check');
    expect(row.textContent).not.toContain('nightly-accuracy-check');
    expect(within(row).getByTestId('job-row-activity').textContent).toBe('Scanning archived logs');
    expect(row.textContent).not.toContain('Runbox');
    expect(within(row).getByTestId('job-row-count').textContent).toContain('48');

    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    fireEvent.click(row);
    const drawer = screen.getByRole('complementary', { name: 'Job details' });
    expect(within(drawer).getByRole('heading', { level: 2 }).textContent).toBe('Nightly accuracy check');
    expect(drawer.querySelector('[data-job-why]')?.textContent).toBe('Scanning archived logs');
    expect(within(drawer).getByTestId('job-provider-link').textContent).toContain('Open in Runbox');
  });

  it('tells a dataset from a scan of the same model, at its start and while running, under a project and under Runbox', () => {
    const ab = { provider: 'runbox', providerLabel: 'Runbox' } as const;
    const datasetAt = (stage: string, active: number) => job({
      ...ab, id: 'runbox:dataset:0e000005', label: 'Ranking drift check — Started 16:04', state: 'working', done: 0, total: null,
      stage, stages: ['Scan', 'Pilot', 'Label', 'Write'].map((name, i) => ({ name, status: i < active ? 'done' as const : i === active ? 'active' as const : 'pending' as const })),
    });
    const scan = job({
      ...ab, id: 'runbox:scan:historical-scan-0e000006', label: 'Ranking drift check — Started 16:04', state: 'working', done: 0, total: 1,
      unit: 'parts', stage: 'Scanning archived logs', progressKind: 'items',
    });
    const owners = [
      { session: null, project: null, section: 'provider:runbox' },
      { session: 'conv-p', project: { id: 'conv-p', name: 'Search ranking v2', kind: 'project' as const }, section: 'project:conv-p' },
    ];
    for (const owner of owners) {
      for (const [stage, active, says] of [
        ['Finding conversations for a new dataset', -1, 'Finding conversations for a new dataset'],
        ['Labelling a new dataset', 2, 'Labelling a new dataset'],
      ] as const) {
        const { session, project } = owner;
        render(<Harness jobs={[{ ...datasetAt(stage, active), session, project }, { ...scan, session, project }]} />);
        const section = screen.getByTestId('running-list').querySelector(`[data-section="${owner.section}"]`)?.parentElement as HTMLElement;
        const row = (id: string) => section.querySelector(`[data-job-row="${id}"]`) as HTMLElement;
        expect(within(row('runbox:dataset:0e000005')).getByTestId('job-row-activity').textContent).toBe(says);
        expect(within(row('runbox:scan:historical-scan-0e000006')).getByTestId('job-row-activity').textContent).toBe('Scanning archived logs');
        cleanup();
      }
    }
  });

  it('leaves out a stage text that only repeats the stage the row names', () => {
    const staged = job({
      id: 'local:conv-w:Build', label: 'Build', state: 'working', session: 'conv-w', total: null, stage: '2 of 3 — Label',
      project: { id: 'conv-p', name: 'Lattice glow-up', kind: 'project' },
      stages: [{ name: 'Scan', status: 'done' }, { name: 'Label', status: 'active' }, { name: 'Write', status: 'pending' }],
    });
    render(<Harness jobs={[staged]} />);
    const row = screen.getByTestId('running-list').querySelector('[data-job-row="local:conv-w:Build"]') as HTMLElement;
    expect(row.querySelector('[data-testid="job-row-activity"]')).toBeNull();
    expect(within(row).getByTestId('job-row-status').textContent).toBe('Label');
  });

  it('turns only a bare slug from a remote provider into words', () => {
    expect(unslug('nightly-accuracy-check')).toBe('Nightly accuracy check');
    expect(unslug('nightly_eval_run')).toBe('Nightly eval run');
    expect(unslug('Garden planner plans')).toBe('Garden planner plans');
    expect(unslug('Nightly-Accuracy')).toBe('Nightly-Accuracy');
    expect(unslug('single')).toBe('single');
    expect(jobTitle({ provider: 'local', label: 'notes-indexed' })).toBe('notes-indexed');
    expect(jobTitle({ provider: 'runbox', label: 'nightly-accuracy-check — Started 21:53' })).toBe('Nightly accuracy check');
  });
});
