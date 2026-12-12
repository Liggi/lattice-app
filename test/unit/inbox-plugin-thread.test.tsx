// @vitest-environment happy-dom

/**
 * An outside item as one conversation (Model A): its earlier turns, the
 * working state after the user answers, the heading's sync control, and how
 * the card moves from question to working to the next question while its id
 * stays the same.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { LatticeInboxItem, LatticeInboxProvider } from '@liggi/lattice-plugin-kit';
import type { InboxFeedResponse, InboxItem } from '../../src/types/inbox-feed.js';

const providers = new Map<string, LatticeInboxProvider>();
vi.mock('../../src/services/plugins/plugin-registry.js', () => ({
  findPluginInboxProvider: (id: string) => providers.get(id),
  pluginInboxProviders: () => [...providers].map(([pluginId, provider]) => ({ pluginId, provider })),
}));

const { pluginInboxItem } = await import('../../src/services/sessions/inbox-plugin-items.js');
const { buildInboxFeed } = await import('../../src/services/sessions/inbox-feed.js');
const { createInboxRoutes } = await import('../../src/routes/inbox.routes.js');
const { InboxView } = await import('../../src/web/chat/components/Inbox/InboxPage.js');
const { inboxSections, pluginNotesMessage, boxRegion } = await import('../../src/web/chat/components/Inbox/inbox-view.js');

const NOW = Date.now();
const section = { id: 'taskboard-queue', label: 'Taskboard Queue', icon: 'fleet' as const, syncedAt: NOW - 60_000 };

const question: LatticeInboxItem = {
  id: 'task-101', source: 'Taskboard Queue', kindLabel: 'Review', requestKind: 'review', section,
  title: 'Is PR #3195 ready to merge?', reason: 'Asks you to review', priority: true, priorityReason: 'Waiting on you',
  since: NOW - 120_000, allowReply: true,
  options: [{ id: 'opt-1', label: 'Merge it', recommended: true }, { id: 'opt-2', label: 'Rerun first' }],
  thread: [{ from: 'source', at: NOW - 600_000, text: 'Which provider should the benchmark use?' }],
};
const other: LatticeInboxItem = {
  id: 'task-102', source: 'Taskboard Queue', kindLabel: 'Decision', section, title: 'What should the interview say about price?',
  reason: 'Asks you', priority: true, since: NOW - 300_000, options: [],
};

describe('pluginInboxItem with a thread and working state', () => {
  it('keeps valid turns oldest first, at most the latest 12', () => {
    const thread = [
      ...Array.from({ length: 14 }, (_, i) => ({ from: 'source' as const, at: NOW - (20 - i) * 1000, text: `turn ${i}` })),
      { from: 'you' as const, at: NOW - 100_000, text: '  earliest  ', via: 'Slack' },
      { from: 'bot' as never, at: NOW, text: 'dropped' },
      { from: 'you' as const, at: Number.NaN, text: 'dropped' },
      { from: 'you' as const, at: NOW, text: '   ' },
    ];
    const item = pluginInboxItem('taskboard-inbox', { ...question, thread });
    expect(item.thread).toHaveLength(12);
    expect(item.thread![0].text).toBe('turn 2');
    expect(item.thread!.at(-1)!.text).toBe('turn 13');
    const withEarliest = pluginInboxItem('taskboard-inbox', { ...question, thread: thread.slice(12) });
    expect(withEarliest.thread!.map((t) => t.text)).toEqual(['earliest', 'turn 12', 'turn 13']);
    expect(withEarliest.thread![0].via).toBe('Slack');
  });

  it('passes the section\'s syncedAt and a valid working state; drops a bad one', () => {
    const item = pluginInboxItem('taskboard-inbox', { ...question, working: { since: NOW, url: 'https://taskboard.example/tasks/101', label: ' Taskboard is checking ' } });
    expect(item.section?.syncedAt).toBe(section.syncedAt);
    expect(item.working).toEqual({ since: NOW, url: 'https://taskboard.example/tasks/101', label: 'Taskboard is checking' });
    expect(pluginInboxItem('taskboard-inbox', { ...question, working: { since: NOW, url: 'javascript:alert(1)' } }).working).toEqual({ since: NOW });
    expect(pluginInboxItem('taskboard-inbox', { ...question, working: { since: 'now' as never } }).working).toBeUndefined();
  });

  it('keeps a section logo only when the plugin serves it itself', () => {
    const own = pluginInboxItem('taskboard-inbox', { ...question, section: { ...section, iconUrl: '/api/plugins/taskboard-inbox/logo.png' } });
    expect(own.section?.iconUrl).toBe('/api/plugins/taskboard-inbox/logo.png');
    expect(pluginInboxItem('taskboard-inbox', { ...question, section: { ...section, iconUrl: 'https://elsewhere.example/logo.png' } }).section?.iconUrl).toBeUndefined();
    expect(pluginInboxItem('taskboard-inbox', { ...question, section: { ...section, iconUrl: '/api/plugins/other/logo.png' } }).section?.iconUrl).toBeUndefined();
  });

  it('never counts a working item as waiting, so the sidebar badge leaves it out', () => {
    const working = pluginInboxItem('taskboard-inbox', { ...question, working: { since: NOW } });
    expect(working.priority).toBe(false);
    expect(working.priorityReason).toBeUndefined();
    const feed = buildInboxFeed({
      now: NOW, conversations: [], openDecision: () => null, project: () => null, workers: () => [], failure: () => null, shipping: () => null,
      pluginItems: [working, pluginInboxItem('taskboard-inbox', other)],
    });
    expect(feed.priorityCount).toBe(1);
  });

  it('lists a working item in Priority after the ones waiting on the user', () => {
    const working = pluginInboxItem('taskboard-inbox', { ...question, working: { since: NOW } });
    const waiting = pluginInboxItem('taskboard-inbox', other);
    const [fleet] = inboxSections([working, waiting], 'priority');
    expect(fleet.items.map((i) => i.id)).toEqual([waiting.id, working.id]);
    expect(fleet.syncedAt).toBe(section.syncedAt);
  });
});

describe('POST /api/inbox/plugin-sync', () => {
  let base: string;
  let close: () => void;

  beforeEach(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/inbox', createInboxRoutes());
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/inbox`;
    close = () => server.close();
  });
  afterEach(() => { close(); providers.clear(); });

  const post = (body: unknown) => new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const req = http.request(`${base}/plugin-sync`, { method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });

  it('runs the provider\'s sync and answers once it has finished', async () => {
    let done = false;
    providers.set('taskboard-inbox', { list: () => [], act: () => {}, sync: async () => { await new Promise((r) => setTimeout(r, 20)); done = true; } });
    expect(await post({ pluginId: 'taskboard-inbox' })).toEqual({ status: 200, body: { ok: true } });
    expect(done).toBe(true);
  });

  it('answers ok for a provider with nothing to sync', async () => {
    providers.set('reminders', { list: () => [], act: () => {} });
    expect((await post({ pluginId: 'reminders' })).status).toBe(200);
  });

  it('refuses a missing or malformed plugin id, and names an unknown one', async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ pluginId: '../etc' })).status).toBe(400);
    expect(await post({ pluginId: 'nope' })).toEqual({ status: 404, body: { error: 'No Inbox provider for plugin "nope"' } });
  });

  it('returns the provider\'s own words when sync fails', async () => {
    providers.set('taskboard-inbox', { list: () => [], act: () => {}, sync: () => { throw new Error('Runbox did not answer'); } });
    expect(await post({ pluginId: 'taskboard-inbox' })).toEqual({ status: 502, body: { error: 'Runbox did not answer' } });
  });
});

describe('pluginNotesMessage', () => {
  const images = [
    { src: '/api/plugins/taskboard-inbox/attachments/204', caption: 'The Failed list' },
    { src: '/api/plugins/taskboard-inbox/attachments/205' },
  ];

  it('names each screenshot by number, caption and region, with no Lattice address, then the typed text', () => {
    const message = pluginNotesMessage([
      { note: 'Make this grey', image: { src: images[0].src, box: { x: 0.7, y: 0.1, w: 0.2, h: 0.05 } } },
      { note: ' Too tall ', image: { src: images[1].src, box: { x: 0, y: 0, w: 1, h: 1 } } },
    ], images, ' Otherwise good ');
    expect(message).toBe([
      'Notes on the screenshots:',
      '1. Screenshot 1 of 2 ("The Failed list"), top right area: Make this grey',
      '2. Screenshot 2 of 2, the whole image: Too tall',
      '',
      'Otherwise good',
    ].join('\n'));
    expect(message).not.toContain('/api/');
  });

  it('sends the notes alone when nothing was typed, and the typed text alone with no notes', () => {
    expect(pluginNotesMessage([{ note: 'Here', image: { src: '/gone.png', box: { x: 0.4, y: 0.4, w: 0.1, h: 0.1 } } }], images, ''))
      .toBe('Note on a screenshot:\n1. A screenshot, centre area: Here');
    expect(pluginNotesMessage([], images, ' Hi ')).toBe('Hi');
  });

  it('describes regions in words', () => {
    expect(boxRegion({ x: 0, y: 0.8, w: 0.1, h: 0.1 })).toBe('bottom left');
    expect(boxRegion({ x: 0.45, y: 0.05, w: 0.1, h: 0.1 })).toBe('top');
  });
});

describe('one Taskboard task moving through the Inbox', () => {
  let calls: Array<{ url: string; body: unknown }>;

  beforeEach(() => {
    calls = [];
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query.includes('min-width: 768px'), media: query, addEventListener() {}, removeEventListener() {} }),
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify({ ok: true, dismissed: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  const feedOf = (items: InboxItem[]): InboxFeedResponse => ({ items, priorityCount: items.filter((i) => i.priority).length, totalCount: items.length, generatedAt: NOW });

  it('answers, shows the working card, takes a note into the trail, and hides', async () => {
    const onChanged = vi.fn();
    const asked = pluginInboxItem('taskboard-inbox', question);
    const view = (item: InboxItem) => <MemoryRouter><InboxView feed={feedOf([item])} onChanged={onChanged} /></MemoryRouter>;
    const { rerender } = render(view(asked));

    // Answer: the feed is read again at once, since a plugin answer cannot be undone.
    fireEvent.click(screen.getAllByTestId('inbox-option')[1]);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls[0]).toEqual({ url: '/api/inbox/plugin-action', body: { pluginId: 'taskboard-inbox', itemId: 'task-101', optionId: 'opt-2' } });
    expect(screen.getByTestId('inbox-outcome').textContent).toContain('Rerun first');

    // Same id, now working: the held answer gives way to the working card.
    const sentAt = NOW - 1000;
    const working = pluginInboxItem('taskboard-inbox', {
      ...question, priority: false, options: [],
      working: { since: sentAt },
      thread: [...question.thread!, { from: 'source', at: question.since, text: question.title }, { from: 'you', at: sentAt, text: 'Rerun first' }],
    });
    rerender(view(working));
    const card = await screen.findByTestId('inbox-working');
    expect(screen.queryByTestId('inbox-outcome')).toBeNull();
    expect(document.querySelector('[data-inbox-row="plugin:taskboard-inbox:task-101"]')!.getAttribute('data-inbox-working')).toBe('true');

    // A note goes to the source as a reply and the box clears.
    const box = within(card).getByTestId('inbox-reply') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'Use Together' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].body).toEqual({ pluginId: 'taskboard-inbox', itemId: 'task-101', optionId: 'reply', note: 'Use Together' });
    await waitFor(() => expect((within(screen.getByTestId('inbox-working')).getByTestId('inbox-reply') as HTMLInputElement).value).toBe(''));
    expect(onChanged).toHaveBeenCalledTimes(2);

    // The refreshed feed carries the note in the trail.
    const noted = pluginInboxItem('taskboard-inbox', {
      ...question, priority: false, options: [], working: { since: sentAt },
      thread: [...working.thread!, { from: 'you', at: NOW, text: 'Use Together' }],
    });
    rerender(view(noted));
    await waitFor(() => expect(screen.getByTestId('inbox-thread').textContent).toContain('Use Together'));

    // Hide asks the source to put it away, with no Undo, and reads the feed at once.
    fireEvent.click(within(screen.getByTestId('inbox-working')).getByRole('button', { name: /Hide until Fleet asks again/ }));
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]).toEqual({ url: '/api/inbox/dismiss', body: { id: 'plugin:taskboard-inbox:task-101' } });
    await waitFor(() => expect(screen.getByTestId('inbox-working-hidden')).toBeTruthy());
    expect(onChanged).toHaveBeenCalledTimes(3);
    rerender(<MemoryRouter><InboxView feed={feedOf([])} onChanged={onChanged} /></MemoryRouter>);
    expect(screen.queryByTestId('inbox-working')).toBeNull();
  });

  it('shows the next question in place of the working card when the source asks again', async () => {
    const working = pluginInboxItem('taskboard-inbox', { ...question, priority: false, options: [], working: { since: NOW - 1000 } });
    const { rerender } = render(<MemoryRouter><InboxView feed={feedOf([working])} onChanged={() => {}} /></MemoryRouter>);
    expect(screen.getByTestId('inbox-working')).toBeTruthy();
    const next = pluginInboxItem('taskboard-inbox', { ...question, title: 'Merge now that Together passed?', since: NOW });
    rerender(<MemoryRouter><InboxView feed={feedOf([next])} onChanged={() => {}} /></MemoryRouter>);
    expect(screen.queryByTestId('inbox-working')).toBeNull();
    expect(within(screen.getByTestId('inbox-detail')).getByRole('heading', { level: 2 }).textContent).toBe('Merge now that Together passed?');
  });

  it('syncs the source from its heading, spinning until done, then reloads the feed', async () => {
    const onChanged = vi.fn();
    let finish: () => void = () => {};
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Promise<Response>((resolve) => { finish = () => resolve(new Response('{"ok":true}', { status: 200 })); });
    }));
    render(<MemoryRouter><InboxView feed={feedOf([pluginInboxItem('taskboard-inbox', question)])} onChanged={onChanged} /></MemoryRouter>);
    const sync = document.querySelector<HTMLButtonElement>('[data-inbox-sync]')!;
    fireEvent.click(sync);
    fireEvent.click(sync);
    expect(calls).toEqual([{ url: '/api/inbox/plugin-sync', body: { pluginId: 'taskboard-inbox' } }]);
    expect(sync.getAttribute('aria-busy')).toBe('true');
    expect(onChanged).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(sync.getAttribute('aria-busy')).toBeNull();
  });
});
