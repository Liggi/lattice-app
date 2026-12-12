import { describe, expect, it } from 'vitest';
import { conversationIdFromPath, screenName } from '../../src/web/chat/components/Annotations/page-context';
import { cropFrame, outlineBox } from '../../src/web/chat/components/Annotations/capture';

describe('screenName', () => {
  it('names the screens in words', () => {
    expect(screenName('/inbox', '')).toBe('Inbox / Work');
    expect(screenName('/inbox', '?tab=annotations')).toBe('Inbox / Annotations');
    expect(screenName('/running', '')).toBe('Jobs');
    expect(screenName('/c/conv-abc', '')).toBe('Chat');
    expect(screenName('/settings/providers', '')).toBe('Settings / providers');
  });

  it('reads the session id from a chat address', () => {
    expect(conversationIdFromPath('/c/conv-Ab_9-x')).toBe('conv-Ab_9-x');
    expect(conversationIdFromPath('/inbox')).toBeNull();
  });
});

describe('cropFrame', () => {
  it('pads the spot by 32px and keeps the frame inside the viewport', () => {
    const viewport = { width: 1440, height: 900 };
    expect(cropFrame({ x: 100, y: 100, width: 50, height: 20 }, viewport)).toEqual({ x: 68, y: 68, width: 114, height: 84 });
    expect(cropFrame({ x: 5, y: 880, width: 1430, height: 20 }, viewport)).toEqual({ x: 0, y: 848, width: 1440, height: 52 });
  });
});

describe('outlineBox', () => {
  it('keeps the outline a few pixels outside the spot where there is room', () => {
    expect(outlineBox({ x: 100, y: 100, width: 50, height: 20 }, 2, 2880, 1800)).toEqual({ x: 192, y: 192, width: 116, height: 56 });
  });

  it('pulls every side inside the image when the spot touches its edges', () => {
    const box = outlineBox({ x: 0, y: 0, width: 1440, height: 900 }, 2, 2880, 1800);
    expect(box).toEqual({ x: 2, y: 2, width: 2876, height: 1796 });
  });
});
