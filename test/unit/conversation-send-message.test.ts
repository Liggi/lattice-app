// @vitest-environment happy-dom

/**
 * A message typed while a session is compacting reaches the server. Until
 * 2026-09-23 the view held it in its own state until the compaction ended, so
 * switching session or reloading first lost it without a trace; the server
 * now keeps it and the provider reads it after the compaction.
 */

import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { refusal, RefusedError } from '@liggi/agent-ui-harness/client';
import { useConversationSendMessage } from '../../src/web/chat/components/ConversationView/use-conversation-send-message';
import { ApiRequestError } from '../../src/web/chat/services/api/core';
import { refusalReason } from '../../src/web/chat/utils/send-refusal';

function render() {
  const send = vi.fn(async () => {});
  const hook = renderHook(() => useConversationSendMessage({
    conversationId: 'conv-compacting',
    connected: true,
    send,
    compact: vi.fn(async () => {}),
    reconnect: vi.fn(),
    setLocalError: vi.fn(),
  }));
  return { send, hook };
}

describe('a message sent while the session compacts', () => {
  it('is handed to the server before the send returns, so leaving the session cannot lose it', async () => {
    const { send, hook } = render();

    let accepted = false;
    await act(async () => {
      accepted = await hook.result.current('typed during compaction', 'claude-opus-5-5');
    });
    hook.unmount();

    expect(accepted).toBe(true);
    expect(send).toHaveBeenCalledWith('typed during compaction', { model: 'claude-opus-5-5' });
  });

  it('still starts a compaction when the message is /compact', async () => {
    const compact = vi.fn(async () => {});
    const send = vi.fn(async () => {});
    const { result } = renderHook(() => useConversationSendMessage({
      conversationId: 'conv-compacting', connected: true, send, compact, reconnect: vi.fn(), setLocalError: vi.fn(),
    }));

    await act(async () => { await result.current('/compact'); });

    expect(compact).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('a message that was not accepted', () => {
  const fail = async (error: Error) => {
    const setLocalError = vi.fn();
    const { result } = renderHook(() => useConversationSendMessage({
      conversationId: 'conv-failing', connected: true, send: vi.fn(async () => { throw error; }), compact: vi.fn(), reconnect: vi.fn(), setLocalError,
    }));
    let accepted = true;
    await act(async () => { accepted = await result.current('hello'); });
    return { accepted, shown: setLocalError.mock.lastCall?.[0] as string };
  };

  it('shows the reason when Lattice refused it', async () => {
    expect(await fail(new RefusedError('The disk is full'))).toEqual({ accepted: false, shown: 'The disk is full' });
  });

  it('says it may have been sent when no answer came', async () => {
    const { accepted, shown } = await fail(new TypeError('Load failed'));
    expect(accepted).toBe(false);
    expect(shown).toContain('may have been sent');
  });

  it('counts only an answer from Lattice itself as a refusal', () => {
    expect(refusalReason(new ApiRequestError('No such folder', 400, undefined, { error: 'No such folder' }))).toBe('No such folder');
    expect(refusalReason(new ApiRequestError('HTTP 502', 502, undefined, null))).toBeNull(); // A proxy's error page.
    expect(refusalReason(new Error('Request timeout after 65000ms: /api/conv/create'))).toBeNull();
  });

  it.each([
    ['a refusal', 400, { error: 'No such session' }, 'No such session'],
    ['a command that may have run', 504, { error: 'Request to process daemon timed out' }, null],
    ['a daemon that went away mid-request', 503, { error: 'Disconnected from process daemon', code: 'DAEMON_DISCONNECTED' }, null],
  ])('reads %s the same from a send and from New session', async (_name, status, body, reason) => {
    expect(refusalReason(await refusal(new Response(JSON.stringify(body), { status }), 'Send failed'))).toBe(reason);
    expect(refusalReason(new ApiRequestError(body.error, status, undefined, body))).toBe(reason);
  });
});
