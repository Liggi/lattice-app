// @vitest-environment happy-dom

/**
 * Plugin Inbox items from an outside source (the Taskboard Queue): the
 * fields a plugin may give, how Work lists them under their own heading below
 * the user's projects, and what the card does with a reply or a failure.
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

const { pluginInboxItem, httpUrl, imagePath } = await import('../../src/services/sessions/inbox-plugin-items.js');
const { buildInboxFeed } = await import('../../src/services/sessions/inbox-feed.js');
const { createInboxRoutes } = await import('../../src/routes/inbox.routes.js');
const { InboxView } = await import('../../src/web/chat/components/Inbox/InboxPage.js');
const { inboxSections, keepDashAttached, kindLabel, rowTitle } = await import('../../src/web/chat/components/Inbox/inbox-view.js');
const { inboxLook } = await import('../../src/web/chat/components/Inbox/InboxKindTile.js');

const NOW = Date.now();

const fleetTask: LatticeInboxItem = {
  id: 'task-101',
  source: 'Taskboard Queue',
  kindLabel: 'Review',
  title: 'Is PR #3195 ready to merge with results from Featherless rather than Alibaba?',
  shortTitle: 'Merge PR #3195 with Featherless results?',
  subtitle: 'Benchmark Qwen4-35B-A3B on AshIndex v4',
  reason: 'Asks you to review',
  context: ['OpenRouter blocked Alibaba under zero data retention'],
  priority: true,
  since: NOW - 60_000,
  requestKind: 'review',
  ifUnanswered: 'Not urgent: the PR stays open',
  section: { id: 'taskboard-queue', label: 'Taskboard Queue', icon: 'fleet' },
  externalUrl: 'https://taskboard.example/queue?task=101',
  externalLabel: 'Open in Taskboard',
  pr: { label: 'example-app #3195', url: 'https://github.com/example/example-app/pull/3195' },
  allowReply: true,
  dismissible: false,
  options: [
    { id: 'opt-1', label: 'The PR is ready; I’ll merge and publish', recommended: true },
    { id: 'opt-2', label: 'Rerun on a different provider first', description: 'Tell me which provider' },
  ],
};

const checkIn: LatticeInboxItem = {
  id: 'due:cmt-1', source: 'Reminders', kindLabel: 'Overdue', title: 'Send the release notes draft', reason: 'Was due Friday',
  priority: true, since: NOW - 120_000, options: [{ id: 'done', label: 'Mark done' }],
};

const lattice: InboxItem = {
  id: 'd1', kind: 'decision', glyph: 'decision', priority: true, conversationId: 'conv-a', projectTitle: 'Payments retry',
  title: 'Payments retry', reason: 'Asks you to decide', since: NOW - 30_000,
  action: { kind: 'decision', decisionId: 'dec-1', question: 'Backoff cap?', options: [{ label: 'Keep 5m', recommended: true }] },
};

describe('pluginInboxItem', () => {
  it('passes a plugin item\'s decision-card fields through', () => {
    const item = pluginInboxItem('taskboard-inbox', fleetTask);
    expect(item).toMatchObject({
      id: 'plugin:taskboard-inbox:task-101', kind: 'plugin', requestKind: 'review', shortTitle: fleetTask.shortTitle, subtitle: fleetTask.subtitle,
      ifUnanswered: 'Not urgent: the PR stays open',
      section: { id: 'taskboard-queue', label: 'Taskboard Queue', icon: 'fleet' },
      external: { url: 'https://taskboard.example/queue?task=101', label: 'Open in Taskboard' },
      prLink: { label: 'example-app #3195', url: 'https://github.com/example/example-app/pull/3195' },
      action: { kind: 'plugin', pluginId: 'taskboard-inbox', itemId: 'task-101', allowReply: true, dismissible: false },
    });
    expect(kindLabel(item)).toBe('Review');
    expect(rowTitle(item)).toBe('Merge PR #3195 with Featherless results?');
  });

  it('leaves an older plugin\'s item as it was, dismissible and without a reply box', () => {
    const item = pluginInboxItem('reminders', checkIn);
    expect(item.section).toBeUndefined();
    expect(item.external).toBeUndefined();
    expect(item.action).toEqual({ kind: 'plugin', pluginId: 'reminders', itemId: 'due:cmt-1', options: checkIn.options });
    expect(kindLabel(item)).toBe('Overdue');
    expect(rowTitle(item)).toBe('Send the release notes draft');
  });

  it('keeps only http and https links, and drops an unknown request kind', () => {
    expect(httpUrl('javascript:alert(1)')).toBeUndefined();
    expect(httpUrl('not a url')).toBeUndefined();
    const item = pluginInboxItem('x', {
      ...fleetTask,
      requestKind: 'nonsense' as never,
      externalUrl: 'javascript:alert(1)',
      pr: { label: 'repo #1', url: 'file:///etc/passwd' },
    });
    expect(item.requestKind).toBeUndefined();
    expect(item.external).toBeUndefined();
    expect(item.prLink).toBeUndefined();
  });

  it('keeps only Lattice image paths, trims captions and keeps the first 8', () => {
    expect(imagePath('/api/plugins/taskboard-inbox/attachments/201')).toBe('/api/plugins/taskboard-inbox/attachments/201');
    expect(imagePath('/api/images?path=/tmp/a.png')).toBe('/api/images?path=/tmp/a.png');
    for (const bad of [
      'javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.example/a.png', 'https://evil.example/a.png',
      '/api/plugins/x/../../auth/me', '/api/imagesX', '/api/plugins/', '/\\evil.example/a.png', 'api/images', 42,
    ]) expect(imagePath(bad), String(bad)).toBeUndefined();

    const shots = Array.from({ length: 10 }, (_, i) => ({ url: `/api/plugins/taskboard-inbox/attachments/${i}`, caption: `  Shot ${i}  ` }));
    const item = pluginInboxItem('taskboard-inbox', { ...fleetTask, images: [{ url: 'javascript:alert(1)' }, ...shots] });
    expect(item.artifact?.kind).toBe('image');
    expect(item.artifact?.label).toBe('Screenshots');
    expect(item.artifact?.images).toHaveLength(8);
    expect(item.artifact?.images?.[0]).toEqual({ src: '/api/plugins/taskboard-inbox/attachments/0', caption: 'Shot 0' });
    expect(pluginInboxItem('x', { ...fleetTask, images: [{ url: 'data:image/png;base64,AAAA' }] }).artifact).toBeUndefined();
    expect(pluginInboxItem('x', fleetTask).artifact).toBeUndefined();
  });

  it('shows a plugin\'s own kind word, and a reply tile for requestKind reply', () => {
    expect(kindLabel(pluginInboxItem('taskboard-inbox', { ...fleetTask, requestKind: 'info', kindLabel: 'Reply' }))).toBe('Reply');
    const reply = pluginInboxItem('taskboard-inbox', { ...fleetTask, requestKind: 'reply', kindLabel: '' });
    expect(reply.requestKind).toBe('reply');
    expect(kindLabel(reply)).toBe('Reply');
    expect(inboxLook(reply)).toBe('reply');
  });

  it('counts a plugin\'s Priority items in the feed\'s Priority count, which the sidebar and Work tab show', () => {
    const feed = buildInboxFeed({
      now: NOW, conversations: [], openDecision: () => null, project: () => null, workers: () => [], failure: () => null, shipping: () => null,
      pluginItems: [pluginInboxItem('taskboard-inbox', fleetTask), pluginInboxItem('reminders', { ...checkIn, priority: false })],
    });
    expect(feed.priorityCount).toBe(1);
    expect(feed.totalCount).toBe(2);
  });
});

describe('inboxSections with an outside source', () => {
  const fleet = pluginInboxItem('taskboard-inbox', fleetTask);
  const reminder = pluginInboxItem('reminders', checkIn);

  it('keeps Priority unheaded when no item has a section', () => {
    expect(inboxSections([lattice, reminder], 'priority')).toEqual([{ key: 'priority', heading: null, items: [lattice, reminder] }]);
  });

  it('names the user\'s own Priority items Your projects and lists the source\'s items beneath under its name', () => {
    const sections = inboxSections([fleet, lattice, reminder], 'priority');
    expect(sections.map((s) => [s.key, s.heading, s.mark, s.items.map((i) => i.id)])).toEqual([
      ['priority', 'Your projects', 'lattice', ['d1', reminder.id]],
      ['section:taskboard-queue', 'Taskboard Queue', 'fleet', [fleet.id]],
    ]);
  });

  it('keeps a number range together when a row title wraps', () => {
    expect(keepDashAttached('one of your 4–5 Dec runs')).toBe('one of your 4\u2060–\u20605 Dec runs');
    expect(keepDashAttached('north – south')).toBe('north – south');
  });

  it('shows only the source\'s panel when the user\'s projects have nothing', () => {
    expect(inboxSections([fleet], 'priority').map((s) => s.heading)).toEqual(['Taskboard Queue']);
  });

  it('keeps All\'s Priority and Earlier headings and adds the source after them', () => {
    const earlier = { ...lattice, id: 'd2', priority: false };
    expect(inboxSections([fleet, lattice, earlier], 'all').map((s) => s.heading)).toEqual(['Priority', 'Earlier', 'Taskboard Queue']);
  });
});

describe('POST /api/inbox/plugin-action', () => {
  let base: string;
  let close: () => void;
  const act = vi.fn<LatticeInboxProvider['act']>();

  beforeEach(async () => {
    act.mockReset();
    providers.set('taskboard-inbox', { list: () => [], act });
    const app = express();
    app.use(express.json());
    app.use('/api/inbox', createInboxRoutes());
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/inbox`;
    close = () => server.close();
  });
  afterEach(() => { close(); providers.clear(); });

  // Node's own client: the page tests' happy-dom fetch refuses a cross-origin server.
  const post = (body: unknown) => new Promise<{ status: number; json: () => Promise<unknown> }>((resolve, reject) => {
    const req = http.request(`${base}/plugin-action`, { method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, json: async () => JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });

  it('forwards a typed reply as the note', async () => {
    const res = await post({ pluginId: 'taskboard-inbox', itemId: 'task-101', optionId: 'reply', note: '  Use Together instead  ' });
    expect(res.status).toBe(200);
    expect(act).toHaveBeenCalledWith('task-101', 'reply', 'Use Together instead');
  });

  it('refuses an empty reply without calling the plugin', async () => {
    const res = await post({ pluginId: 'taskboard-inbox', itemId: 'task-101', optionId: 'reply', note: '   ' });
    expect(res.status).toBe(400);
    expect(act).not.toHaveBeenCalled();
  });

  it('returns the plugin\'s own error words', async () => {
    act.mockRejectedValueOnce(new Error('Task 101 is not waiting on a question any more'));
    const res = await post({ pluginId: 'taskboard-inbox', itemId: 'task-101', optionId: 'opt-1' });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'Task 101 is not waiting on a question any more' });
  });
});

describe('a Fleet card in the Inbox', () => {
  let calls: Array<{ url: string; body: unknown }>;
  let fail: string | null;

  beforeEach(() => {
    calls = [];
    fail = null;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query.includes('min-width: 768px'), media: query, addEventListener() {}, removeEventListener() {} }),
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return fail
        ? new Response(JSON.stringify({ error: fail }), { status: 502, headers: { 'Content-Type': 'application/json' } })
        : new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  function renderFeed(items: InboxItem[]) {
    const feed: InboxFeedResponse = { items, priorityCount: items.filter((i) => i.priority).length, totalCount: items.length, generatedAt: NOW };
    render(<MemoryRouter><InboxView feed={feed} onChanged={() => {}} /></MemoryRouter>);
  }

  it('lists Your projects first and the Fleet under its own heading', () => {
    renderFeed([lattice, pluginInboxItem('taskboard-inbox', fleetTask)]);
    const headings = [...document.querySelectorAll('[data-section]')].map((el) => el.textContent);
    expect(headings).toEqual(['Your projects', 'Taskboard Queue']);
    expect(document.querySelector('[data-section="section:taskboard-queue"] [data-provider-mark="fleet"]')).toBeTruthy();
    const fleetRow = document.querySelector('[data-inbox-row="plugin:taskboard-inbox:task-101"]')!;
    expect(fleetRow.textContent).toContain('Merge PR #3195 with Featherless results?');
    expect(fleetRow.textContent).toContain('Benchmark Qwen4-35B-A3B on AshIndex v4');
  });

  it('shows the source, Open in Taskboard and the pull request in new tabs, the full question, and no Dismiss', () => {
    renderFeed([pluginInboxItem('taskboard-inbox', fleetTask)]);
    const detail = screen.getByTestId('inbox-detail');
    const top = within(detail).getByTestId('inbox-provider-topline');
    expect(top.textContent).toContain('Taskboard Queue');
    const open = within(top).getByTestId('inbox-external-link');
    expect(open.getAttribute('href')).toBe('https://taskboard.example/queue?task=101');
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.getAttribute('rel')).toBe('noopener noreferrer');
    expect(open.textContent).toBe('Open in Taskboard');
    const pr = within(top).getByTestId('inbox-pr-link');
    expect(pr.getAttribute('href')).toBe('https://github.com/example/example-app/pull/3195');
    expect(pr.getAttribute('rel')).toBe('noopener noreferrer');
    expect(within(detail).getByRole('heading', { level: 2 }).textContent).toBe(fleetTask.title);
    expect(within(detail).getByTestId('inbox-card-kind').textContent).toBe('Review');
    expect(within(detail).queryByRole('button', { name: 'Dismiss' })).toBeNull();
    expect(within(detail).queryByRole('button', { name: 'Open' })).toBeNull();
    expect(within(detail).getByTestId('inbox-stakes').textContent).toContain('Not urgent: the PR stays open');
  });

  it('keeps Dismiss on an older plugin\'s card', () => {
    renderFeed([pluginInboxItem('reminders', checkIn)]);
    expect(within(screen.getByTestId('inbox-detail')).getByRole('button', { name: 'Dismiss' })).toBeTruthy();
    expect(screen.queryByTestId('inbox-reply')).toBeNull();
  });

  it('sends a typed reply as option reply with its note', async () => {
    renderFeed([pluginInboxItem('taskboard-inbox', fleetTask)]);
    const box = screen.getByTestId('inbox-reply') as HTMLInputElement;
    expect(box.placeholder).toBe('Reply in your own words…');
    fireEvent.change(box, { target: { value: 'Rerun on Together' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: '/api/inbox/plugin-action', body: { pluginId: 'taskboard-inbox', itemId: 'task-101', optionId: 'reply', note: 'Rerun on Together' } });
    await waitFor(() => expect(screen.getByTestId('inbox-outcome').textContent).toContain('Rerun on Together'));
  });

  it('keeps the card, its options and the typed reply when the answer fails, and says why', async () => {
    fail = 'Task 101 is not waiting on a question any more';
    renderFeed([pluginInboxItem('taskboard-inbox', fleetTask)]);
    const box = screen.getByTestId('inbox-reply') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'Rerun on Together' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(screen.getByText(fail!)).toBeTruthy());
    expect((screen.getByTestId('inbox-reply') as HTMLInputElement).value).toBe('Rerun on Together');
    expect(screen.getAllByTestId('inbox-option')).toHaveLength(2);
    expect(screen.queryByTestId('inbox-outcome')).toBeNull();
  });

  it('shows the task\'s screenshots and opens them in the full-screen viewer', () => {
    const images = [
      { url: '/api/plugins/taskboard-inbox/attachments/201', caption: 'Sidebar' },
      { url: '/api/plugins/taskboard-inbox/attachments/202', caption: 'Detail' },
      { url: '/api/plugins/taskboard-inbox/attachments/203' },
    ];
    renderFeed([pluginInboxItem('taskboard-inbox', { ...fleetTask, images })]);
    const strip = within(screen.getByTestId('inbox-detail')).getByTestId('inbox-artifact-images');
    expect([...strip.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual(images.map((i) => i.url));
    fireEvent.click(within(strip).getByRole('button', { name: 'Open Detail (2 of 3)' }));
    const viewer = document.querySelector<HTMLElement>('[data-image-viewer]')!;
    expect(viewer.querySelector('[data-image-viewer-position]')!.textContent).toBe('2 of 3');
    expect(viewer.querySelector('[data-image-viewer-caption]')!.textContent).toBe('Detail');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('[data-image-viewer]')).toBeNull();
  });

  it('sends a chosen option by its id', async () => {
    renderFeed([pluginInboxItem('taskboard-inbox', fleetTask)]);
    fireEvent.click(screen.getAllByTestId('inbox-option')[1]);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ pluginId: 'taskboard-inbox', itemId: 'task-101', optionId: 'opt-2' });
  });
});
