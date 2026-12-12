// @vitest-environment happy-dom

/**
 * The composer takes focus once a conversation's details load, unless the
 * reader opened ⌘K or another field meanwhile: the details can arrive after
 * the page shows, and the palette's query went into chat (2026-12-11).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { maybeFocusComposerOnInitialConversationLoad } from '@/web/chat/components/ConversationView/conversation-load-helpers';

describe('initial composer focus', () => {
  let focusInput: ReturnType<typeof vi.fn>;
  const load = () => maybeFocusComposerOnInitialConversationLoad({
    hasInitiallyFocusedRef: { current: false },
    composerRef: { current: { focusInput } },
  });

  beforeEach(() => {
    vi.useFakeTimers();
    focusInput = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('focuses the composer when nothing else has focus', () => {
    load();
    vi.advanceTimersByTime(100);
    expect(focusInput).toHaveBeenCalledOnce();
  });

  it('focuses the composer after a click on a sidebar link', () => {
    document.body.innerHTML = '<nav><a href="/c/x" id="link">Project</a></nav>';
    document.getElementById('link')!.focus();
    load();
    vi.advanceTimersByTime(100);
    expect(focusInput).toHaveBeenCalledOnce();
  });

  it('leaves focus in the ⌘K search field opened before the details arrived', () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"><input id="query" /></div>';
    load();
    document.getElementById('query')!.focus();
    vi.advanceTimersByTime(100);
    expect(focusInput).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('query');
  });

  it('leaves focus on a button inside an open dialog', () => {
    document.body.innerHTML = '<div role="dialog"><button id="open">Open project</button></div>';
    document.getElementById('open')!.focus();
    load();
    vi.advanceTimersByTime(100);
    expect(focusInput).not.toHaveBeenCalled();
  });

  it('focuses only once per conversation', () => {
    const ref = { current: false };
    maybeFocusComposerOnInitialConversationLoad({ hasInitiallyFocusedRef: ref, composerRef: { current: { focusInput } } });
    maybeFocusComposerOnInitialConversationLoad({ hasInitiallyFocusedRef: ref, composerRef: { current: { focusInput } } });
    vi.advanceTimersByTime(100);
    expect(focusInput).toHaveBeenCalledOnce();
  });
});
