// @vitest-environment happy-dom

/**
 * One emoji sent on its own is drawn large, from either side. Anything with
 * words, code, a second emoji or an attachment keeps the ordinary text size.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { isSoloEmoji } from '../../src/web/chat/utils/solo-emoji.js';

const { MessageItem } = await import('../../src/web/chat/components/MessageList/MessageItem.js');

type Message = Parameters<typeof MessageItem>[0]['message'];
const message = (type: 'user' | 'assistant', content: unknown): Message =>
  ({ id: 'm', messageId: 'm', type, content, timestamp: '2026-12-23T21:00:00Z', provider: 'claude' }) as Message;
const large = (container: HTMLElement) => container.querySelector('[data-solo-emoji]')?.textContent?.trim() ?? null;

afterEach(cleanup);

describe('isSoloEmoji', () => {
  it.each(['😏', ' 😏\n', '❤️', '☝🏽', '👍🏿', '👩‍💻', '👨‍👩‍👧‍👦', '🧑🏻‍🦰', '👩🏽‍❤️‍💋‍👨🏿', '🤷‍♂', '🏳️‍🌈', '🏴‍☠️', '🇬🇧', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', '1️⃣'])('takes %j as one', (text) => {
    expect(isSoloEmoji(text)).toBe(true);
  });

  it.each(['', '😏😏', '😏 ok', 'ok', '`😏`', ':smirk:', '1', '#', '©', '❤', '❤︎', '🇬', '🇬🇧🇫🇷', '→', '✓'])('leaves %j alone', (text) => {
    expect(isSoloEmoji(text)).toBe(false);
  });
});

describe('a message that is one emoji', () => {
  it('is drawn large from the user and from the agent', () => {
    expect(large(render(<MessageItem message={message('user', '😏')} />).container)).toBe('😏');
    expect(large(render(<MessageItem message={message('assistant', [{ type: 'text', text: '😏\n' }])} />).container)).toBe('😏');
  });

  it('is not drawn large beside words, or an image it was sent with', () => {
    expect(large(render(<MessageItem message={message('assistant', [{ type: 'text', text: '😏 nice' }])} />).container)).toBeNull();
    const image = { type: 'image', source: { type: 'url', url: '/a.png', media_type: 'image/png' } };
    expect(large(render(<MessageItem message={message('user', [image, { type: 'text', text: '😏' }])} />).container)).toBeNull();
  });

  it('waits until the agent has finished it, then stays large through the next turn', () => {
    const reply = message('assistant', [{ type: 'text', text: '😏' }]);
    const { container, rerender } = render(<MessageItem message={reply} isStreaming isBeingWritten />);
    expect(large(container)).toBeNull();
    rerender(<MessageItem message={reply} />);
    expect(large(container)).toBe('😏');
    rerender(<MessageItem message={reply} isStreaming isBeingWritten />);
    expect(large(container)).toBe('😏');
  });
});
