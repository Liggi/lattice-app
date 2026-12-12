// @vitest-environment happy-dom

/**
 * LatticeComposer forwards the toolkit's whole ComposerRef, and passes the
 * caret and input attributes through, so a host's own suggestion list works
 * the same on Lattice's composer as on the toolkit's.
 */
import React, { createRef } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import type { ComposerRef } from '@liggi/agent-ui-toolkit';
import { LatticeComposer } from '../../src/web/chat/components/Composer/LatticeComposer';

function mount(onChange = vi.fn()) {
  const ref = createRef<ComposerRef>();
  const view = render(
    <LatticeComposer
      ref={ref}
      core={{
        value: 'hello world',
        onChange,
        onSubmit: vi.fn(),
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
