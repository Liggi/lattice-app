// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

const palette = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn(), isOpen: false }));
const list = vi.hoisted(() => ({ conversations: [] as Array<{ conversationId: string; archived?: boolean }> }));
vi.mock('../../src/web/chat/components/CommandPalette/CommandPalette', () => ({ useCommandPalette: () => palette }));
vi.mock('../../src/web/chat/contexts/ConversationsContext', () => ({ useConversations: () => list }));
vi.mock('../../src/web/chat/components/shared/StateGlyph', async (original) => ({ ...await original<object>(), isApplePlatform: () => true }));

const { NavigationKeys } = await import('../../src/web/chat/navigation/NavigationKeys');
const { spendEnter, usePagePart } = await import('../../src/web/chat/navigation/shortcuts');
const { sentenceAt, visit } = await import('../../src/web/chat/navigation/visits');

const Where = () => <output>{useLocation().pathname}</output>;
const at = (path: string, more?: React.ReactNode) => render(<MemoryRouter initialEntries={[path]}><NavigationKeys /><Where />{more}</MemoryRouter>);
const where = () => screen.getByRole('status').textContent;
const press = (key: string, held: object = { metaKey: true }) => fireEvent.keyDown(document.body, { key, code: `Key${key.toUpperCase()}`, ...held });

beforeEach(() => {
  list.conversations = [{ conversationId: 'conv-a' }, { conversationId: 'conv-b' }, { conversationId: 'conv-c', archived: true }];
  palette.open.mockClear();
});
afterEach(cleanup);

describe('navigation keys', () => {
  it('⌘J swaps between the last two conversations, passing over one since archived', () => {
    act(() => { visit('conv-a'); visit('conv-c'); });
    at('/c/conv-b');
    press('j'); expect(where()).toBe('/c/conv-a');
    press('j'); expect(where()).toBe('/c/conv-b');
  });

  it('stays put while a window is open over the page, or with another key held', () => {
    act(() => visit('conv-a'));
    at('/c/conv-b', <div role="dialog" aria-modal="true" />);
    press('j'); expect(where()).toBe('/c/conv-b');
    cleanup();
    at('/c/conv-b');
    press('j', { metaKey: true, shiftKey: true }); press('j', { ctrlKey: true }); expect(where()).toBe('/c/conv-b');
  });

  it('⌘I works the panel on a page that has one', () => {
    const toggle = vi.fn();
    const Page = () => { usePagePart('panel', false, toggle); return null; };
    at('/c/conv-b', <Page />);
    press('i'); expect(toggle).toHaveBeenCalledOnce();
  });

  it('starts a search from a letter on Home, but not from one typed in a field', () => {
    at('/', <input />);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'h' }); expect(palette.open).not.toHaveBeenCalled();
    press('h', {}); expect(palette.open).toHaveBeenCalledWith({ typed: 'h' });
  });

  it('spends an Enter while it is held and for a double tap, then lets the next one through', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    spendEnter();
    press('Enter', {});
    vi.advanceTimersByTime(900);
    press('Enter', { repeat: true });
    expect(seen).not.toHaveBeenCalled();
    press('Enter', {});
    expect(seen).toHaveBeenCalledOnce();
    window.removeEventListener('keydown', seen);
    vi.useRealTimers();
  });

  it('remembers a place by its whole sentence', () => {
    expect(sentenceAt('It holds. The key moved up by 1.5 lines to clear it. Done?', 25)).toBe('The key moved up by 1.5 lines to clear it.');
  });
});
