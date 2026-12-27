// @vitest-environment happy-dom

/**
 * LatticeComposer forwards the toolkit's whole ComposerRef, and passes the
 * caret and input attributes through, so a host's own suggestion list works
 * the same on Lattice's composer as on the toolkit's.
 */
import React, { createRef } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import type { ComposerRef } from '@liggi/agent-ui-toolkit';
import { LatticeComposer } from '../../src/web/chat/components/Composer/LatticeComposer';

function mount(onChange = vi.fn(), onSubmit = vi.fn()) {
  const ref = createRef<ComposerRef>();
  const view = render(
    <LatticeComposer
      ref={ref}
      core={{
        value: 'hello world',
        onChange,
        onSubmit,
        inputAttributes: { id: 'lattice-input', 'aria-label': 'Message Lattice' },
      }}
    />,
  );
  return { ref, view, onChange };
}

describe('LatticeComposer host API', () => {
  it('forwards the selection getters and setSelectionRange', () => {
    const { ref } = mount();
    act(() => ref.current!.setSelectionRange(2, 5));
    expect(ref.current!.selectionStart).toBe(2);
    expect(ref.current!.selectionEnd).toBe(5);
  });

  it('clamps a selection past the end of the text', () => {
    const { ref } = mount();
    act(() => ref.current!.setSelectionRange(50, 60));
    expect(ref.current!.selectionStart).toBe('hello world'.length);
  });

  it('puts the host attributes on the editable element', () => {
    const { view } = mount();
    const input = view.getByTestId('composer-input');
    expect(input.id).toBe('lattice-input');
    expect(input.getAttribute('aria-label')).toBe('Message Lattice');
    expect(input.getAttribute('contenteditable')).toBe('true');
  });

  it('reports the caret with an insert', () => {
    const { ref, onChange } = mount();
    act(() => ref.current!.setSelectionRange(5, 5));
    act(() => ref.current!.insertText(','));
    expect(onChange).toHaveBeenLastCalledWith('hello, world', 6);
  });
});

describe('recordings', () => {
  it.each([
    ['Voice memo.M4A', 'audio/x-m4a'],
    ['Voice memo.M4A', 'audio/mp4'],
    ['Voice memo.M4A', 'audio/m4a'],
    ['Voice memo.M4A', ''],
    ['clip.mp4', 'video/mp4'],
    ['IMG_0412.MOV', 'video/quicktime'],
    ['IMG_0412.MOV', ''],
    ['trace.webm', 'video/webm'],
    ['trace.webm', ''],
    ['screen', 'video/quicktime', 'screen.mov'],
  ])('streams %s even when small (%s)', async (name, type, sentAs = name) => {
    const file = new File(['recording'], name, { type });
    const uploadId = '12345678-1234-1234-1234-123456789abc';
    const upload = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ uploadId }) });
    vi.stubGlobal('fetch', upload);
    const submit = vi.fn();
    const { view } = mount(vi.fn(), submit);
    try {
      const picker = view.container.querySelector<HTMLInputElement>('input[type="file"]')!;
      for (const kind of ['.m4a', '.mp4', '.mov', '.webm', 'video/quicktime']) expect(picker.accept.split(',')).toContain(kind);
      await act(async () => { fireEvent.change(picker, { target: { files: [file] } }); });
      expect(upload).toHaveBeenCalledWith('/api/attachment-uploads', expect.objectContaining({ body: file }));
      fireEvent.click(view.getByTestId('send-button'));
      expect(submit.mock.calls[0]?.[4]).toEqual([
        { type: 'text', text: `[File: ${sentAs}]\nLattice upload ${uploadId}, 9 bytes` },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ['an unsupported kind', new File(['x'], 'clip.avi', { type: 'video/x-msvideo' }), 'clip.avi: Unsupported recording (video/x-msvideo); use M4A, MP4, MOV, WEBM'],
    ['an empty file', new File([], 'clip.mov', { type: 'video/quicktime' }), 'clip.mov: The file is empty'],
    ['an upload that is cut off', new File(['x'], 'clip.mov', { type: 'video/quicktime' }), 'clip.mov: The upload was cut off. Attach it again'],
  ])('says why it did not take %s', async (_case, file, why) => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Load failed')));
    const { view } = mount();
    try {
      await act(async () => { fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } }); });
      expect(view.getByText(why)).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
