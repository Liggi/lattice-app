// @vitest-environment happy-dom

/**
 * The strip above the New screen's composer for a session started from an
 * item: the source and the item's whole title, a link back, and a × that
 * starts without it.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SessionOriginStrip } from '../../src/web/chat/components/NewSessionView/SessionOriginStrip.js';

afterEach(cleanup);

const origin = { source: 'Feed', label: 'A long headline that is shown whole rather than cut off at the edge of a phone', context: 'c', href: '/p/feed' };

describe('SessionOriginStrip', () => {
  it('shows the source and the whole label, linked back to the item', () => {
    render(<MemoryRouter><SessionOriginStrip origin={origin} onClear={() => {}} /></MemoryRouter>);
    expect(screen.getByTestId('session-origin').textContent).toBe(`Feed${origin.label}`);
    expect(screen.getByTestId('session-origin-link').getAttribute('href')).toBe('/p/feed');
  });

  it('clears with the ×, and has no link without an href', () => {
    const onClear = vi.fn();
    render(<MemoryRouter><SessionOriginStrip origin={{ ...origin, href: undefined }} onClear={onClear} /></MemoryRouter>);
    expect(screen.queryByTestId('session-origin-link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start without the Feed item' }));
    expect(onClear).toHaveBeenCalledOnce();
  });
});
