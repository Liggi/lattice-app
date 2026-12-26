// @vitest-environment happy-dom

/**
 * A send the server refuses is reported to the composer, which puts the draft
 * back; one it accepts, including a message saved to wait in the inbox, is
 * not, so the same message is not offered for a second send.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('../../src/web/chat/services/api', () => ({ api: { unifiedUpdateConversation: vi.fn() } }));

const { useConversationSendHandlers } = await import(
  '../../src/web/chat/components/ConversationView/use-conversation-send-handlers.js'
);
const { useMessageAnnotations } = await import('../../src/web/chat/hooks/useMessageAnnotations.js');

const conversationId = 'conv-refusal';

function handlers(accepted: boolean) {
  const onAnnotationsSent = vi.fn();
  const { result } = renderHook(() => useConversationSendHandlers({
    conversationId,
    provider: 'claude',
    session: {
      messages: [],
      isActive: false,
      isConnected: true,
      clearNextSteps: () => {},
      addOptimisticUserMessage: () => {},
      sendMessage: async () => accepted,
      enqueueMessage: async () => {},
    },
    setSessionOptimisticOngoing: () => {},
    invalidateConversations: async () => {},
    setSessionFailureError: () => {},
    nextStepsDismissedRef: { current: false },
    getPendingAnnotations: () => [{ id: 'note-1', quote: 'q', note: 'n' } as never],
    onAnnotationsSent,
  }));
  return { send: result.current.handleSendMessage, onAnnotationsSent };
}

afterEach(() => localStorage.clear());

describe('what the composer is told of a send', () => {
  it('is that it was not accepted, when the send is refused', async () => {
    const { send, onAnnotationsSent } = handlers(false);
    expect(await send('line one')).toBe(false);
    // The notes did not go anywhere either, so they stay for the next attempt.
    expect(onAnnotationsSent).not.toHaveBeenCalled();
  });

  it('is that it was, when the send is saved to wait or delivered', async () => {
    const { send, onAnnotationsSent } = handlers(true);
    expect(await send('sent once')).toBe(true);
    expect(onAnnotationsSent).toHaveBeenCalledWith(['note-1']);
  });
});

/** The real notes hook wired to the send handler, with a send held open. */
function notesAndSend() {
  const releases: Array<(accepted: boolean) => void> = [];
  const sendMessage = vi.fn(() => new Promise<boolean>((resolve) => releases.push(resolve)));
  const { result } = renderHook(() => {
    const notes = useMessageAnnotations(conversationId);
    const { handleSendMessage } = useConversationSendHandlers({
      conversationId,
      provider: 'claude',
      session: {
        messages: [],
        isActive: true,
        isConnected: true,
        clearNextSteps: () => {},
        addOptimisticUserMessage: () => {},
        sendMessage,
        enqueueMessage: async () => {},
      },
      setSessionOptimisticOngoing: () => {},
      invalidateConversations: async () => {},
      setSessionFailureError: () => {},
      nextStepsDismissedRef: { current: false },
      getPendingAnnotations: notes.getPendingAnnotations,
      onAnnotationsSending: notes.beginSendingAnnotations,
      onAnnotationsReleased: notes.releaseAnnotations,
      onAnnotationsSent: notes.consumeAnnotations,
    });
    return { notes, send: handleSendMessage };
  });
  act(() => result.current.notes.addAnnotation({ messageId: 'msg-1', quote: 'the quote', note: 'the note' }));
  return { result, sendMessage, releases };
}

describe('notes submitted with no typed message', () => {
  it('go out once however many times submit is clicked while the send is open', async () => {
    const { result, sendMessage, releases } = notesAndSend();

    const clicks: Promise<boolean>[] = [];
    act(() => {
      for (let i = 0; i < 3; i++) clicks.push(result.current.send(''));
    });

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][0]).toContain('the note');
    // The notes show as sending, and none are left for another submit.
    expect(result.current.notes.sendingCount).toBe(1);
    expect(result.current.notes.getPendingAnnotations()).toEqual([]);

    await act(async () => {
      releases[0](true);
      await Promise.all(clicks);
    });
    expect(result.current.notes.annotations).toEqual([]);
    expect(result.current.notes.sendingCount).toBe(0);
  });

  it('are pending again, and can be sent, after the server refuses the send', async () => {
    const { result, sendMessage, releases } = notesAndSend();

    let first!: Promise<boolean>;
    act(() => { first = result.current.send(''); });
    await act(async () => {
      releases[0](false);
      await first;
    });

    expect(result.current.notes.annotations).toHaveLength(1);
    expect(result.current.notes.sendingCount).toBe(0);

    act(() => { void result.current.send(''); });
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });
});
