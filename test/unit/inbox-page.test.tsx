// @vitest-environment happy-dom

/**
 * The Inbox lists what waits on the user across projects. Priority shows only
 * the priority rows, All shows every one; the detail pane carries real
 * actions: an answer is held with Undo, and a card's thread can be parked. Every question is a `lattice ask` card; an open-ended
 * one (`info`, `access`) has no options and is answered in the reply box.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import type { InboxFeedResponse, InboxItem } from '../../src/types/inbox-feed.js';

const { InboxView } = await import('../../src/web/chat/components/Inbox/InboxPage.js');
const { emptyText, inboxSections, keepDashAttached, kindLabel, prRef } = await import('../../src/web/chat/components/Inbox/inbox-view.js');
const { ProjectTopLine } = await import('../../src/web/chat/components/shared/ProjectPositionHeader.js');

const NOW = Date.now();

const items: InboxItem[] = [
  {
    id: 'd1', kind: 'decision', glyph: 'decision', priority: true, conversationId: 'conv-a', projectTitle: 'Payments retry',
    title: 'Payments retry', reason: 'Backoff cap decision', since: NOW - 12 * 60_000,
    action: { kind: 'decision', decisionId: 'dec-1', question: 'Backoff cap', options: [{ label: 'Raise to 30m', description: 'Fewer retries during an outage' }, { label: 'Keep 5m cap', recommended: true }] },
  },
  {
    id: 'f1', kind: 'decision', requestKind: 'go-ahead', glyph: 'decision', priority: true, conversationId: 'conv-b', projectTitle: 'Telemetry',
    title: 'Telemetry ingestion', reason: 'Asks you to decide', since: NOW - 2 * 3_600_000,
    context: ['Ingestion paused after 12 spawn ENOENT errors'],
    action: { kind: 'decision', decisionId: 'dec-f', question: 'Restart ingestion?', options: [{ label: 'Restart' }, { label: 'Hold' }] },
  },
  {
    id: 't1', kind: 'decision', requestKind: 'info', glyph: 'decision', priority: false, conversationId: 'conv-c', projectTitle: 'Billing',
    title: 'Billing webhook', reason: 'Asks you to decide', since: NOW - 5 * 3_600_000,
    context: ['The new webhook is ready; only the cut-over day is open'],
    action: { kind: 'decision', decisionId: 'dec-2', question: 'When do we cut over?', options: [], threadSeq: 42, canPark: true },
  },
];
const feed: InboxFeedResponse = { items, priorityCount: 2, totalCount: 3, generatedAt: NOW };

const failingPr: InboxItem = {
  id: 'p1', kind: 'failing-pr', glyph: 'failed', priority: true, conversationId: 'conv-d', projectTitle: 'Release Board',
  title: 'Report session length percentiles', reason: 'Checks failing', since: NOW - 30 * 60_000,
  href: 'https://github.com/o/web-app/pull/3575', pr: { repo: 'web-app', number: 3575, failedChecks: ['typecheck', 'lint'] },
  action: { kind: 'open', label: 'Open PR' },
};

function renderOne(item: InboxItem) {
  render(<MemoryRouter><InboxView feed={{ items: [item], priorityCount: 1, totalCount: 1, generatedAt: NOW }} onChanged={() => {}} /></MemoryRouter>);
  return screen.getByTestId('inbox-detail');
}

let calls: Array<{ url: string; body: unknown }>;

beforeEach(() => {
  calls = [];
  // The Inbox keeps its place and drafts in browser storage; each test starts clean.
  sessionStorage.clear();
  localStorage.clear();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: query.includes('min-width: 768px'), media: query, addEventListener() {}, removeEventListener() {} }),
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const payload = url.endsWith('/project/replies') ? { id: 'held-1', until: NOW + 6000 } : { ok: true };
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderInbox() {
  const onChanged = vi.fn();
  render(<MemoryRouter><InboxView feed={feed} onChanged={onChanged} /></MemoryRouter>);
  return onChanged;
}

const rowIds = () => [...document.querySelectorAll('[data-inbox-row]')].map((el) => el.getAttribute('data-inbox-row'));

describe('inbox view helpers', () => {
  it('lists Priority in one panel, and splits All into Priority and Earlier', () => {
    expect(inboxSections(items, 'priority').map((p) => [p.key, p.heading, p.items.map((i) => i.id)])).toEqual([['priority', null, ['d1', 'f1']]]);
    expect(inboxSections(items, 'all').map((p) => [p.key, p.heading, p.items.map((i) => i.id)])).toEqual([
      ['priority', 'Priority', ['d1', 'f1']],
      ['earlier', 'Earlier', ['t1']],
    ]);
    expect(inboxSections([items[2]], 'priority')).toEqual([]);
    expect(emptyText('priority')).toBe('Nothing waiting in Priority');
    expect(emptyText('all')).toBe('All clear');
  });

  it('names each item by what it is', () => {
    expect(kindLabel(failingPr)).toBe('web-app #3575');
    expect(kindLabel(items[0])).toBe('Decision');
    expect(kindLabel(items[1])).toBe('Go-ahead');
    expect(kindLabel(items[2])).toBe('Info');
  });

  it('reads a pull request from its link when the feed carries no pr', () => {
    const { pr: _pr, ...bare } = failingPr;
    expect(prRef(bare)).toEqual({ repo: 'web-app', number: 3575, failedChecks: [] });
  });
});

describe('InboxView', () => {
  it('shows Priority, and All lists every row, each at a fixed time rather than a ticking age', () => {
    renderInbox();
    expect(screen.getByRole('tab', { name: 'Priority' }).textContent).toBe('Priority');
    expect(rowIds()).toEqual(['d1', 'f1']);
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    expect(rowIds()).toEqual(['d1', 'f1', 't1']);
    const when = document.querySelector('[data-inbox-row="d1"] [data-testid="inbox-row-when"]')?.textContent;
    expect(when).toMatch(/^(\d{2}:\d{2}|\d{1,2} [A-Z][a-z]{2})$/);
  });

  it('lists rows in one panel, each naming its project and kind in two lines, and keeps j/k moving through them', () => {
    const p = (id: string, name: string) => ({ id, name, kind: 'project' as const });
    const ask = (id: string, question: string, project: InboxItem['project'], since: number, recommended?: string): InboxItem => ({
      id, kind: 'decision', requestKind: 'go-ahead', glyph: 'decision', priority: true, conversationId: project?.id ?? 'conv-x', projectTitle: project?.name ?? '',
      project, title: question, reason: 'Asks you to decide', since,
      action: { kind: 'decision', decisionId: `dec-${id}`, question, options: recommended ? [{ label: recommended, recommended: true }, { label: 'Hold' }] : [{ label: 'Go' }, { label: 'Hold' }] },
    });
    const flat: InboxItem[] = [
      ask('a1', 'Run the full rebuild check?', p('pa', 'Docs site search map and flow'), NOW - 60_000, 'Run the full rebuild check'),
      ask('b1', 'Which empty state?', p('pb', 'Photo app core loop'), NOW - 2 * 60_000),
      ask('s1', 'Keep going?', { id: 'conv-s', name: 'Verify the session divider layout', kind: 'session' }, NOW - 3 * 60_000),
    ];
    render(<MemoryRouter><InboxView feed={{ items: flat, priorityCount: 3, totalCount: 3, generatedAt: NOW }} onChanged={() => {}} /></MemoryRouter>);
    const list = screen.getByTestId('inbox-list');
    // No group headings on Priority: one panel, in the feed's order.
    expect(list.querySelectorAll('h2')).toHaveLength(0);
    expect(list.querySelectorAll('[data-panel]')).toHaveLength(1);
    expect(rowIds()).toEqual(['a1', 'b1', 's1']);
    const row = (id: string) => list.querySelector(`[data-inbox-row="${id}"]`) as HTMLElement;
    expect(within(row('a1')).getByTestId('inbox-row-project').textContent).toBe('Docs site search map and flow');
    expect(within(row('a1')).getByTestId('inbox-row-project').querySelector('[data-project-mark]')).toBeTruthy();
    expect(within(row('s1')).getByTestId('inbox-row-project').textContent).toBe('Verify the session divider layout');
    // The tile says the kind; the word is on the card only.
    expect(within(row('a1')).queryByTestId('inbox-row-kind')).toBeNull();
    expect(row('a1').querySelector('[data-inbox-tile="go-ahead"]')).toBeTruthy();
    // The recommendation is in the card, not on the row.
    expect(row('a1').textContent).not.toContain('Recommended');
    fireEvent.keyDown(window, { key: 'j' });
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { name: 'Which empty state?' })).toBeTruthy();
  });

  it('names the project above the card and what it is for below it, with the thread\'s summary when the card has no context of its own', () => {
    const legacy: InboxItem = {
      id: 'l1', kind: 'decision', glyph: 'decision', priority: false, conversationId: 'conv-m', projectTitle: 'Monitoring signals validity',
      project: { id: 'conv-m', name: 'Monitoring signals validity', kind: 'project' },
      projectContext: {
        id: 'conv-m', title: 'Monitoring signals validity', outcome: 'Validate the offline benchmark as a Release Board check', now: null,
        track: [{ seq: 3, label: 'Wave 1', state: 'done' }, { seq: 5, label: 'Wave 2 Step 2', state: 'waiting' }],
        thread: { seq: 5, name: 'Wave 2 Step 2', label: 'Verifying Arm 2', nextAction: null, summary: 'Arm 2 is blocked by a stale dev model record' },
      },
      title: 'Wave 2 Step 2', reason: 'Asks you to decide', priorityReason: 'Arm 2 cannot launch until this is settled', since: NOW - 3 * 24 * 3_600_000,
      action: { kind: 'decision', decisionId: 'dec-l', question: 'Delete the stale dev model record?', threadSeq: 5, options: [{ label: 'Delete it', recommended: true }, { label: 'Keep it' }] },
    };
    render(<MemoryRouter><InboxView feed={{ items: [legacy], priorityCount: 0, totalCount: 1, generatedAt: NOW }} onChanged={() => {}} /></MemoryRouter>);
    // Three days old and holding nobody up, so it is under All, not Priority.
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    const detail = screen.getByTestId('inbox-detail');
    const card = within(detail).getByTestId('inbox-card');
    expect(within(card).getByRole('heading', { name: 'Delete the stale dev model record?' })).toBeTruthy();
    expect(within(card).getByTestId('inbox-priority-reason').textContent).toBe('Arm 2 cannot launch until this is settled');
    expect(within(card).getByTestId('inbox-card-kind').textContent).toBe('Decision');
    expect(within(card).getByLabelText('Reply to Monitoring signals validity').getAttribute('placeholder')).toBe('Reply in your own words…');
    const top = within(detail).getByTestId('project-topline');
    // Above the card, so the project is in view however tall the card is.
    expect(top.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(top.textContent).toContain('Monitoring signals validity');
    expect(within(top).getByTestId('position-track').textContent).toBe('Phase 2 of 2 — Wave 2 Step 2');
    expect([...top.querySelectorAll('[data-segment]')].map((el) => el.getAttribute('data-segment'))).toEqual(['done', 'current']);
    expect(within(top).getByRole('button', { name: /Open project/ })).toBeTruthy();
    const about = within(detail).getByTestId('project-about');
    expect(card.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(about).getByTestId('position-outcome').textContent).toBe('Validate the offline benchmark as a Release Board check');
    expect(within(about).getByTestId('position-summary').textContent).toBe('Arm 2 is blocked by a stale dev model record');
    // The name and link are not repeated below the card.
    expect(about.textContent).not.toContain('Monitoring signals validity');
    expect(within(about).queryByRole('button')).toBeNull();
    // Under All, the panel is headed Earlier: three days old and holding nobody up.
    expect([...screen.getByTestId('inbox-list').querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Earlier']);
  });

  it('opens a row full width on a phone, with one way back to the list', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }),
    });
    renderInbox();
    expect(screen.queryByTestId('inbox-phone-detail')).toBeNull();
    fireEvent.click(document.querySelector('[data-inbox-row="f1"]')!);
    const phone = screen.getByTestId('inbox-phone-detail');
    expect(within(phone).getByRole('heading', { name: 'Restart ingestion?' })).toBeTruthy();
    fireEvent.click(within(phone).getByRole('button', { name: 'Inbox' }));
    expect(screen.queryByTestId('inbox-phone-detail')).toBeNull();
  });

  it('answers a decision with a held reply and takes it back with Undo', async () => {
    renderInbox();
    const detail = screen.getByTestId('inbox-detail');
    expect(within(detail).getByRole('heading', { name: 'Backoff cap' })).toBeTruthy();
    expect(within(detail).getByText('Fewer retries during an outage')).toBeTruthy();
    fireEvent.click(within(detail).getByRole('button', { name: /Keep 5m cap/ }));
    await waitFor(() => expect(screen.getByTestId('inbox-outcome').textContent).toContain('Keep 5m cap'));
    expect(calls[0]).toEqual({ url: '/api/conv/conv-a/project/replies', body: { target: { kind: 'answer', decision: 'dec-1' }, text: 'Keep 5m cap' } });
    expect(document.querySelector('[data-inbox-row="d1"] [data-inbox-tile="answered"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls[1]?.url).toBe('/api/conv/conv-a/project/replies/held-1/undo'));
    await waitFor(() => expect(screen.queryByTestId('inbox-outcome')).toBeNull());
  });

  it('moves with j/k and Enter takes the recommended option', async () => {
    renderInbox();
    fireEvent.keyDown(window, { key: 'j' });
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { name: 'Restart ingestion?' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'k' });
    fireEvent.keyDown(window, { key: 'Enter' });
    await waitFor(() => expect(calls[0]?.body).toEqual({ target: { kind: 'answer', decision: 'dec-1' }, text: 'Keep 5m cap' }));
  });

  it('leaves the decision alone when Enter is held from the page before, or presses a tab', () => {
    renderInbox();
    fireEvent.keyDown(document.body, { key: 'Enter', repeat: true });
    fireEvent.keyDown(screen.getByRole('tab', { name: /All/ }), { key: 'Enter' });
    expect(calls).toEqual([]);
  });

  it('shows an open-ended card as context and a reply box, with no options, and sends the words as its answer', async () => {
    renderInbox();
    fireEvent.click(screen.getByRole('tab', { name: /All/ }));
    fireEvent.click(document.querySelector('[data-inbox-row="t1"]')!);
    const detail = screen.getByTestId('inbox-detail');
    expect(within(detail).getByRole('heading', { name: 'When do we cut over?' })).toBeTruthy();
    expect(within(detail).getByTestId('inbox-context').textContent).toContain('only the cut-over day is open');
    expect(within(detail).queryByRole('group', { name: 'Options' })).toBeNull();
    expect(within(detail).queryAllByTestId('inbox-option')).toHaveLength(0);
    expect(within(detail).getByRole('button', { name: 'Park' })).toBeTruthy();
    expect(within(detail).getByRole('button', { name: 'Dismiss' })).toBeTruthy();
    // Enter on the list has nothing to take blind: there is no recommended option.
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(calls).toEqual([]);
    const reply = within(detail).getByLabelText('Reply to Billing');
    fireEvent.change(reply, { target: { value: 'Thursday' } });
    fireEvent.keyDown(reply, { key: 'Enter' });
    await waitFor(() => expect(calls[0]).toEqual({ url: '/api/conv/conv-c/project/replies', body: { target: { kind: 'answer', decision: 'dec-2' }, text: 'Thursday' } }));
    await waitFor(() => expect(screen.getByTestId('inbox-outcome').textContent).toContain('Thursday'));
  });

  it('names a failing pull request\'s checks, links to it, asks the project to fix it and clears the card with Undo', async () => {
    const detail = renderOne(failingPr);
    expect(within(detail).getByTestId('inbox-status').textContent).toContain('typecheck');
    expect(within(detail).getByRole('link', { name: /Open PR/ }).getAttribute('href')).toBe('https://github.com/o/web-app/pull/3575');
    fireEvent.click(within(detail).getByRole('button', { name: 'Ask project to fix' }));
    await waitFor(() => expect(screen.getByTestId('inbox-outcome').textContent).toContain('Sent to Release Board'));
    expect(calls[0]?.url).toBe('/api/conv/conv-d/resume');
    expect((calls[0]?.body as { message: string }).message).toContain('PR #3575 in web-app');
    expect((calls[0]?.body as { message: string }).message).toContain('(typecheck, lint)');
    const inboxCalls = () => calls.filter((call) => call.url.startsWith('/api/inbox/'));
    expect(inboxCalls()).toEqual([{ url: '/api/inbox/dismiss', body: { id: 'p1' } }]);
    fireEvent.click(within(screen.getByTestId('inbox-outcome')).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(inboxCalls()[1]).toEqual({ url: '/api/inbox/restore', body: { id: 'p1' } }));
  });

  it('shows a session\'s failed run with its error and retries it', async () => {
    const failed: InboxItem = {
      id: 'r1', kind: 'failed-run', glyph: 'failed', priority: true, conversationId: 'conv-r', projectTitle: 'Docs site',
      title: 'Docs site', reason: 'Its last run failed', detail: 'Usage limit reached', since: NOW - 5 * 60_000,
      action: { kind: 'retry', errorMessage: 'Usage limit reached' },
    };
    const detail = renderOne(failed);
    expect(within(detail).getByTestId('inbox-card-kind').textContent).toBe('Failed run');
    expect(within(detail).getByTestId('inbox-status').textContent).toContain('Usage limit reached');
    fireEvent.click(within(detail).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByTestId('inbox-outcome').textContent).toContain('Retrying'));
    expect(calls[0]?.url).toBe('/api/conv/conv-r/retry');
  });

  it('never lights a phase after the current one, and drops "Phase X of Y" before a name that numbers itself', () => {
    render(<MemoryRouter><ProjectTopLine
      project={{ id: 'conv-k', title: 'Docs site', kind: 'project', track: [
        { seq: 1, label: 'Map', state: 'done' },
        { seq: 2, label: 'Phase 2: retraining loop', state: 'progress' },
        { seq: 3, label: 'Ship', state: 'waiting' },
        { seq: 4, label: 'Review', state: 'done' },
      ] }}
      highlightSeq={2}
    /></MemoryRouter>);
    const track = screen.getByTestId('position-track');
    expect(track.textContent).toBe('Phase 2: retraining loop');
    expect([...track.querySelectorAll('[data-segment]')].map((el) => el.getAttribute('data-segment'))).toEqual(['done', 'current', 'rest', 'rest']);
  });

  it('keeps a closed-up em dash on the word before it', () => {
    expect(keepDashAttached('mid-PR 2A—how to proceed — now')).toBe('mid-PR 2A\u2060—how to proceed — now');
  });

  it('parks the thread a card is about with Park', async () => {
    renderInbox();
    fireEvent.click(screen.getByRole('tab', { name: /All/ }));
    fireEvent.click(document.querySelector('[data-inbox-row="t1"]')!);
    fireEvent.click(within(screen.getByTestId('inbox-detail')).getByRole('button', { name: 'Park' }));
    await waitFor(() => expect(calls[0]?.url).toBe('/api/conv/conv-c/project/threads/42/park'));
  });

  it('says so in one quiet line when Priority is empty', () => {
    render(<MemoryRouter><InboxView feed={{ ...feed, items: [items[2]], priorityCount: 0, totalCount: 1 }} onChanged={() => {}} /></MemoryRouter>);
    expect(screen.getByTestId('inbox-list').textContent).toBe('Nothing waiting in Priority');
  });

  it('renders cold-read context, metrics, and editable draft artifacts, sending edited draft text with the chosen option', async () => {
    const draftCard: InboxItem = {
      id: 'd-draft', kind: 'decision', requestKind: 'go-ahead', glyph: 'decision', priority: true,
      priorityReason: 'Holding up release notes',
      conversationId: 'conv-r', projectTitle: 'Release Board', title: 'Weekly digest', reason: 'Asks you to decide',
      context: ['Sam asked to be pinged before any Monday shift'],
      metrics: [{ label: 'Crisis refusal', value: '-2.1 pp', tone: 'worse' }],
      artifact: { kind: 'message', label: 'Draft', meta: 'Slack DM to Sam', body: 'Original draft', editable: true },
      ifUnanswered: 'Parks after 3h',
      since: NOW - 5 * 60_000,
      action: {
        kind: 'decision', decisionId: 'dec-draft', question: 'Send Slack DM to Sam?', threadSeq: 9, canPark: true,
        options: [
          { label: 'Send DM to Sam', description: 'Posts DM', recommended: true },
          { label: 'Hold', description: 'Keeps schedule' },
        ],
      },
    };
    const detail = renderOne(draftCard);
    expect(within(detail).getByTestId('inbox-context').textContent).toContain('Sam asked to be pinged');
    expect(within(detail).getByTestId('inbox-metrics').textContent).toContain('-2.1 pp');
    expect(within(detail).getByTestId('inbox-stakes').textContent).toContain('Parks after 3h');
    fireEvent.click(within(detail).getByRole('button', { name: 'Edit' }));
    fireEvent.change(within(detail).getByLabelText('Edit Draft'), { target: { value: 'Edited draft text' } });
    fireEvent.click(within(detail).getByRole('button', { name: /Send DM to Sam \(edited\)/ }));
    await waitFor(() => expect(calls[0]).toEqual({
      url: '/api/conv/conv-r/project/replies',
      body: { target: { kind: 'answer', decision: 'dec-draft' }, text: 'Send DM to Sam\n\nEdited draft:\nEdited draft text' },
    }));
  });

  describe('decision-card images', () => {
    const imageCard = (images: Array<{ src: string; caption?: string }>): InboxItem => ({
      id: 'd-img', kind: 'decision', requestKind: 'go-ahead', glyph: 'decision', priority: true,
      conversationId: 'conv-i', projectTitle: 'Jobs', title: 'Jobs naming', reason: 'Asks you to decide', since: NOW - 60_000,
      artifact: { kind: 'image', label: 'Jobs page', images },
      action: { kind: 'decision', decisionId: 'dec-img', question: 'Ship the Jobs names?', options: [{ label: 'Ship', recommended: true }] },
    });
    const shots = [
      { src: '/api/images?path=/tmp/desktop-list.png', caption: 'Desktop list' },
      { src: '/api/images?path=/tmp/desktop-scan.png', caption: 'Scan selected' },
      { src: '/api/images?path=/tmp/phone-detail.png' },
    ];

    it('shows several images as one row of thumbnails, each opening its own image', () => {
      const detail = renderOne(imageCard(shots));
      const strip = within(detail).getByTestId('inbox-artifact-images');
      expect(strip.className).toContain('overflow-x-auto');
      const buttons = within(strip).getAllByRole('button');
      expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Open Desktop list (1 of 3)', 'Open Scan selected (2 of 3)', 'Open Jobs page (3 of 3)',
      ]);
      expect(within(strip).getByText('Desktop list').tagName).toBe('FIGCAPTION');
    });

    it('opens the full-screen viewer at the tapped image and pages through the card', () => {
      const detail = renderOne(imageCard(shots));
      fireEvent.click(within(detail).getByRole('button', { name: 'Open Scan selected (2 of 3)' }));
      const viewer = document.querySelector<HTMLElement>('[data-image-viewer]')!;
      expect(viewer).not.toBeNull();
      expect(viewer.querySelector('[data-image-viewer-position]')!.textContent).toBe('2 of 3');
      expect(viewer.querySelector('[data-image-viewer-caption]')!.textContent).toBe('Scan selected');
      expect(viewer.querySelectorAll('[data-image-viewer-thumb]')).toHaveLength(3);

      fireEvent.keyDown(window, { key: 'ArrowRight' });
      expect(viewer.querySelector('[data-image-viewer-position]')!.textContent).toBe('3 of 3');
      expect(viewer.querySelector('[data-image-viewer-caption]')!.textContent).toBe('Jobs page');
      fireEvent.click(viewer.querySelector('[data-image-viewer-prev]')!);
      fireEvent.click(viewer.querySelector('[data-image-viewer-prev]')!);
      expect(viewer.querySelector('[data-image-viewer-position]')!.textContent).toBe('1 of 3');

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(document.querySelector('[data-image-viewer]')).toBeNull();
    });

    it('shows a single image whole and opens it without paging controls', () => {
      const detail = renderOne(imageCard([shots[0]!]));
      fireEvent.click(within(detail).getByRole('button', { name: 'Open Desktop list' }));
      const viewer = document.querySelector<HTMLElement>('[data-image-viewer]')!;
      expect(viewer.querySelector('[data-image-viewer-caption]')!.textContent).toBe('Desktop list');
      expect(viewer.querySelector('[data-image-viewer-position]')).toBeNull();
      expect(viewer.querySelector('[data-image-viewer-strip]')).toBeNull();
      fireEvent.click(viewer.querySelector('[data-image-viewer-close]')!);
      expect(document.querySelector('[data-image-viewer]')).toBeNull();
    });
  });

  it('dismisses a failing pull request alert and restores it on Undo', async () => {
    const detail = renderOne(failingPr);
    fireEvent.click(within(detail).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(calls[0]).toEqual({ url: '/api/inbox/dismiss', body: { id: 'p1' } }));
    await waitFor(() => expect(screen.getByTestId('inbox-outcome').textContent).toContain('Dismissed'));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls[1]).toEqual({ url: '/api/inbox/restore', body: { id: 'p1' } }));
  });
});

function LocationProbe() {
  const navigate = useNavigate();
  return (
    <>
      <span data-testid="location">{useLocation().search}</span>
      <button type="button" onClick={() => void navigate('/inbox?item=t1')}>Jump to t1</button>
    </>
  );
}

describe('InboxView keeps the user\'s place and unsent reply', () => {
  const reply = () => within(screen.getByTestId('inbox-detail')).getByLabelText(/^Reply to /) as HTMLInputElement;
  const view = (f: InboxFeedResponse = feed, entries: string[] = ['/inbox']) =>
    render(<MemoryRouter initialEntries={entries}><InboxView feed={f} onChanged={() => {}} /><LocationProbe /></MemoryRouter>);

  it('keeps each item\'s typed reply with that item across switching rows and leaving the Inbox', () => {
    view();
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    fireEvent.click(document.querySelector('[data-inbox-row="t1"]')!);
    fireEvent.change(reply(), { target: { value: 'Thursday after the freeze' } });
    fireEvent.click(document.querySelector('[data-inbox-row="d1"]')!);
    expect(reply().value).toBe('');
    fireEvent.click(document.querySelector('[data-inbox-row="t1"]')!);
    expect(reply().value).toBe('Thursday after the freeze');

    // Leave (the view unmounts) and come back from the sidebar: All, t1 and its reply are where they were.
    cleanup();
    view();
    expect(screen.getByRole('tab', { name: 'All' }).getAttribute('aria-selected')).toBe('true');
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { name: 'When do we cut over?' })).toBeTruthy();
    expect(reply().value).toBe('Thursday after the freeze');
    // The address carries the place, never what was typed.
    expect(screen.getByTestId('location').textContent).toBe('?view=all&item=t1');
  });

  it('never carries a reply to a changed request, and offers the words back instead, even while the box stays open', () => {
    const { rerender } = view();
    fireEvent.change(reply(), { target: { value: 'Raise it' } });
    const asked = { ...items[0], since: NOW, action: { ...items[0].action!, question: 'Backoff cap, now with jitter' } } as InboxItem;
    rerender(<MemoryRouter><InboxView feed={{ ...feed, items: [asked, items[1], items[2]] }} onChanged={() => {}} /><LocationProbe /></MemoryRouter>);
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { name: 'Backoff cap, now with jitter' })).toBeTruthy();
    expect(reply().value).toBe('');
    const earlier = screen.getByTestId('inbox-earlier-reply');
    expect(earlier.textContent).toContain('Raise it');
    // Nothing was sent; the words come back only when asked for.
    expect(calls).toEqual([]);
    fireEvent.click(within(earlier).getByRole('button', { name: 'Put back in reply' }));
    expect(reply().value).toBe('Raise it');
    expect(screen.queryByTestId('inbox-earlier-reply')).toBeNull();
    // The stored draft holds a fingerprint of the request, not its text.
    expect(localStorage.getItem('inbox-draft:d1')).not.toContain('jitter');
  });

  it('keeps a draft through a refresh that briefly leaves its item out, and clears it once the item has been gone a day', async () => {
    const { rerender } = view();
    fireEvent.change(reply(), { target: { value: 'Keep 5m' } });
    rerender(<MemoryRouter><InboxView feed={{ ...feed, items: [items[1], items[2]] }} onChanged={() => {}} /><LocationProbe /></MemoryRouter>);
    rerender(<MemoryRouter><InboxView feed={feed} onChanged={() => {}} /><LocationProbe /></MemoryRouter>);
    fireEvent.click(document.querySelector('[data-inbox-row="d1"]')!);
    expect(reply().value).toBe('Keep 5m');
    const { pruneDrafts, GONE_GRACE_MS } = await import('../../src/web/chat/components/Inbox/inbox-drafts.js');
    pruneDrafts(new Set(), NOW);
    expect(localStorage.getItem('inbox-draft:d1')).not.toBeNull();
    pruneDrafts(new Set(), NOW + GONE_GRACE_MS + 1);
    expect(localStorage.getItem('inbox-draft:d1')).toBeNull();
  });

  it('puts the words back when the answer is undone, but not when the Undo fails', async () => {
    view();
    fireEvent.change(reply(), { target: { value: 'Keep it at 5m' } });
    fireEvent.keyDown(reply(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('inbox-outcome')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByTestId('inbox-outcome')).toBeNull());
    expect(reply().value).toBe('Keep it at 5m');

    fireEvent.keyDown(reply(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('inbox-outcome')).toBeTruthy());
    vi.mocked(fetch).mockImplementationOnce(async () => new Response('{"error":"gone"}', { status: 500 }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByText(/Undo failed/)).toBeTruthy());
    expect(reply().value).toBe('');
    expect(localStorage.getItem('inbox-draft:d1')).toBeNull();
  });

  it('clears the reply once it is sent', async () => {
    view();
    fireEvent.change(reply(), { target: { value: 'Keep it at 5m' } });
    fireEvent.keyDown(reply(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('inbox-outcome').textContent).toContain('Keep it at 5m'));
    expect(localStorage.getItem('inbox-draft:d1')).toBeNull();
  });

  it('opens a linked item in the tab that lists it, and selects nothing for an item that has gone', () => {
    view(feed, ['/inbox?item=t1']);
    expect(screen.getByRole('tab', { name: 'All' }).getAttribute('aria-selected')).toBe('true');
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { name: 'When do we cut over?' })).toBeTruthy();
    cleanup();
    view(feed, ['/inbox?item=decision:conv-z:ask-9']);
    expect(screen.getByTestId('inbox-missing').textContent).toBe('That request is no longer waiting');
    expect(screen.queryByTestId('inbox-detail')).toBeNull();
    expect(document.querySelector('[data-inbox-row][aria-current="true"]')).toBeNull();
  });

  it('follows a link to an item while the Inbox is already open', () => {
    view();
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { name: 'Backoff cap' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Jump to t1' }));
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { name: 'When do we cut over?' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('?item=t1&view=all');
  });

  it('moves the selection to the row in its place when the selected item leaves', () => {
    const { rerender } = view();
    fireEvent.click(document.querySelector('[data-inbox-row="f1"]')!);
    const extra = { ...items[1], id: 'g1', action: { ...items[1].action!, question: 'Ship it?' } } as InboxItem;
    rerender(<MemoryRouter><InboxView feed={{ ...feed, items: [items[0], items[1], extra] }} onChanged={() => {}} /></MemoryRouter>);
    rerender(<MemoryRouter><InboxView feed={{ ...feed, items: [items[0], extra] }} onChanged={() => {}} /></MemoryRouter>);
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { name: 'Ship it?' })).toBeTruthy();
  });

  it('keeps a phone reply through backing out of the item and opening it again', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }),
    });
    view();
    fireEvent.click(document.querySelector('[data-inbox-row="f1"]')!);
    const phoneReply = () => within(screen.getByTestId('inbox-phone-detail')).getByLabelText(/^Reply to /) as HTMLInputElement;
    fireEvent.change(phoneReply(), { target: { value: 'Hold until Monday' } });
    fireEvent.click(within(screen.getByTestId('inbox-phone-detail')).getByRole('button', { name: 'Inbox' }));
    expect(screen.queryByTestId('inbox-phone-detail')).toBeNull();
    fireEvent.click(document.querySelector('[data-inbox-row="f1"]')!);
    expect(phoneReply().value).toBe('Hold until Monday');
    // Leaving with the item open comes back to it open.
    cleanup();
    view();
    expect(phoneReply().value).toBe('Hold until Monday');
  });
});
