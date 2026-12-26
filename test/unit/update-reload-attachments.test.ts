// @vitest-environment happy-dom

/*
 * A page that comes back into view after a deploy reloads itself. It held off
 * for typed text and for a send, but not for a picture attached with no text,
 * which was lost: attachments live only as long as the page.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useAttachments, type LargeTextFileUpload } from '@liggi/agent-ui-toolkit';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { installStaleBuildReload } from '../../src/web/stale-build-reload.js';

vi.mock('../../src/web/chat/services/network-health.js', () => ({ getNetworkHealthMonitor: () => ({ beginUpdateReload: vi.fn() }) }));

const reload = vi.fn();
const picture = () => new File(['picture'], 'shot.png', { type: 'image/png' });
const reloads = async () => {
  reload.mockClear();
  document.dispatchEvent(new Event('visibilitychange'));
  await new Promise((resolve) => setTimeout(resolve));
  return reload.mock.calls.length;
};

beforeAll(() => {
  vi.spyOn(window.location, 'reload').mockImplementation(reload);
  document.body.innerHTML = '<script type="text/plain" src="/assets/main-old.js"></script><textarea></textarea>';
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('<script src="/assets/main-new.js"></script>')));
  installStaleBuildReload();
});
beforeEach(async () => { expect(await reloads()).toBe(1); }); // No test leaves anything behind.

it('waits for a picture with no text to be sent or removed', async () => {
  const { result } = renderHook(() => useAttachments(undefined, 'draft-a'));
  act(() => result.current.addFiles([picture()]));
  await waitFor(() => expect(result.current.isProcessing).toBe(false));
  expect(await reloads()).toBe(0);
  act(() => result.current.removeAttachment(result.current.attachments[0].id));
  expect(await reloads()).toBe(1);

  act(() => result.current.addFiles([picture()]));
  expect(await reloads()).toBe(0);
  act(() => result.current.clearAll()); // As the composer does once it hands the message over.
  expect(await reloads()).toBe(1);
});

it('waits for a picture in a draft that is not on screen', async () => {
  const draft = renderHook(() => useAttachments(undefined, 'draft-b'));
  act(() => draft.result.current.addFiles([picture()]));
  draft.unmount();
  expect(await reloads()).toBe(0);
  const back = renderHook(() => useAttachments(undefined, 'draft-b'));
  expect(back.result.current.attachments).toMatchObject([{ name: 'shot.png' }]);
  act(() => back.result.current.clearAll());
});

it('waits for a file still uploading, but not for one that failed or was refused', async () => {
  let fail!: (error: Error) => void;
  const uploads: LargeTextFileUpload = { overBytes: 1, maxBytes: 100, upload: () => new Promise((_resolve, reject) => { fail = reject; }) };
  const { result } = renderHook(() => useAttachments(uploads, 'draft-c'));
  act(() => result.current.addFiles([new File(['words'], 'long.txt', { type: 'text/plain' })]));
  expect(await reloads()).toBe(0);
  await act(async () => { fail(new Error('no room')); });
  expect(await reloads()).toBe(1);
  act(() => result.current.addFiles([new File(['zip'], 'thing.zip', { type: 'application/zip' })]));
  expect(result.current.error).toContain('Unsupported file type');
  expect(await reloads()).toBe(1);
});
