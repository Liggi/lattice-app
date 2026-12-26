import { describe, expect, it } from 'vitest';
import { conversationItem, folderName, pastWorkItem, scoreItem, searchPalette, type PaletteItem } from '../../src/web/chat/components/CommandPalette/command-palette-search';
import type { UnifiedConversationSummary } from '../../src/web/chat/types';

function conv(id: string, overrides: Partial<UnifiedConversationSummary> = {}): UnifiedConversationSummary {
  return {
    conversationId: id,
    createdAt: '2026-11-20T10:00:00Z',
    updatedAt: '2026-11-20T10:00:00Z',
    workingDirectory: '/Users/someone/src/payments-service',
    ...overrides,
  } as UnifiedConversationSummary;
}

const action = (title: string): PaletteItem => ({ id: `action:${title}`, group: 'Go to', kind: 'action', title, target: { type: 'settings' } });

describe('command palette search', () => {
  it('names a conversation by its custom name, then mission, else "New session" rather than the first prompt', () => {
    expect(conversationItem(conv('conv-a', { customName: 'Payments retry worker migration' })).title).toBe('Payments retry worker migration');
    const unnamed = conversationItem(conv('conv-b', { initialPromptPreview: 'https://slack.com/archives/C1/p1' }));
    expect(unnamed.title).toBe('New session');
    expect(unnamed.keywords).toContain('https://slack.com/archives/C1/p1');
    expect(conversationItem(conv('conv-c')).title).toBe('New session');
  });

  it('groups projects, sessions and archived work, with the folder beside the name', () => {
    expect(conversationItem(conv('conv-a', { coordinator: true })).group).toBe('Projects');
    expect(conversationItem(conv('conv-a')).group).toBe('Sessions');
    const archived = conversationItem(conv('conv-a'), true);
    expect(archived.group).toBe('Archived');
    expect(archived.subtitle).toBe('Archived');
    expect(conversationItem(conv('conv-a')).where).toBe('payments-service');
    expect(folderName('/a/b/c/')).toBe('c');
  });

  it('ranks a title that starts with the query over a word inside one, over a folder match, over loose letters', () => {
    const start = action('Retry worker');
    const word = action('Payments retry');
    const inside = action('Autoretry');
    const folder: PaletteItem = { ...action('Docs search'), subtitle: 'retry-service' };
    const loose = action('Reading the try');
    const scores = [start, word, inside, folder, loose].map((item) => scoreItem(item, 'retry'));
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(scores.every((score) => score > 0)).toBe(true);
    expect(scoreItem(action('Settings'), 'retry')).toBe(0);
  });

  it('is case-insensitive and needs every word of the query', () => {
    expect(scoreItem(action('Payments Retry Worker'), 'PAYMENTS worker')).toBeGreaterThan(0);
    expect(scoreItem(action('Payments Retry Worker'), 'payments billing')).toBe(0);
  });

  it('with nothing typed shows the five most recently used, then pages, and no archived work', () => {
    const items: PaletteItem[] = [
      ...Array.from({ length: 7 }, (_, index) => conversationItem(conv(`conv-${index}`, {
        customName: `Session ${index}`,
        lastActivityAt: new Date(Date.UTC(2026, 10, 20, index)).toISOString(),
      }))),
      conversationItem(conv('conv-old', { customName: 'Old work' }), true),
      action('Settings'),
    ];
    const results = searchPalette(items, '');
    expect(results.filter((item) => item.group === 'Recent').map((item) => item.title)).toEqual(['Session 6', 'Session 5', 'Session 4', 'Session 3', 'Session 2']);
    expect(results.at(-1)?.title).toBe('Settings');
    expect(results.some((item) => item.group === 'Archived')).toBe(false);
  });

  it('puts where you came from first, then the rest you opened, and never the conversation on screen', () => {
    const items = ['a', 'b', 'c', 'd'].map((id, n) => conversationItem(conv(`conv-${id}`, { customName: id, lastActivityAt: new Date(Date.UTC(2026, 10, 20, n)).toISOString() })));
    const [a, b] = items;
    const rows = searchPalette(items, '', [], { visited: [b!, a!], here: 'conv:conv-d' });
    expect(rows.map((item) => [item.group, item.title])).toEqual([['Back to', 'b'], ['Recent', 'a'], ['Recent', 'c']]);
  });

  it('kept to projects lists them all and offers the wider search once something is typed', () => {
    const items = [...Array.from({ length: 12 }, (_, n) => conversationItem(conv(`conv-${n}`, { customName: `Project ${n}`, coordinator: true }))), conversationItem(conv('conv-s', { customName: 'Session' }))];
    expect(searchPalette(items, '', [], { scope: 'project' })).toHaveLength(12);
    expect(searchPalette(items, 'session', [], { scope: 'project' }).map((item) => item.target)).toEqual([{ type: 'scope', scope: null }]);
  });

  it('means the page when its whole name is typed', () => {
    const inbox: PaletteItem = { ...action('Inbox'), target: { type: 'navigate', to: '/inbox' } };
    expect(searchPalette([conversationItem(conv('conv-a', { customName: 'Inbox sync', coordinator: true })), inbox], 'inbox')[0]).toBe(inbox);
  });

  it('searches archived sessions once the reader types, after live ones', () => {
    const items = [
      conversationItem(conv('conv-old', { customName: 'Rate limiter rollout' }), true),
      conversationItem(conv('conv-live', { customName: 'Rate limiter follow-up', coordinator: true })),
    ];
    expect(searchPalette(items, 'rate limiter').map((item) => item.group)).toEqual(['Projects', 'Archived']);
  });

  it('keeps every archived match up to twenty', () => {
    const items = Array.from({ length: 30 }, (_, index) => conversationItem(conv(`conv-${index}`, { customName: `Archived thing ${index}` }), true));
    expect(searchPalette(items, 'archived')).toHaveLength(20);
  });

  it('places past work after every instant match and before archived work, as the index ranked it', () => {
    const hit = (id: string) => pastWorkItem({ conversationId: id, messageId: `h-${id}`, seq: 4, kind: 'reply', at: 0, excerpt: '\u0001retry\u0002 budget', caption: null, archived: false, title: null, target: { messageId: `h-${id}`, seq: 4 } }, 'Payments');
    const rows = searchPalette([conversationItem(conv('conv-a', { customName: 'Retry worker' })), conversationItem(conv('conv-b', { customName: 'Retry old' }), true)], 'retry', [hit('z'), hit('y')]);
    expect(rows.map((r) => r.group)).toEqual(['Sessions', 'Past work', 'Past work', 'Archived']);
    expect(rows.filter((r) => r.kind === 'hit').map((r) => r.id)).toEqual(['hit:z:h-z', 'hit:y:h-y']);
    expect(rows[1].target).toEqual({ type: 'navigate', to: '/c/z?message=h-z&seq=4' });
  });
});
