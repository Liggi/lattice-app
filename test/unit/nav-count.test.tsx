// @vitest-environment happy-dom

/**
 * Sidebar and Inbox-tab counts. A count shows only when there is something to
 * count, caps at "99+", and the icon badge cuts its ring from the row behind it.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Activity } from 'lucide-react';

const { NavIconBadge, NavTabCount, formatNavCount, navRingClass } = await import('../../src/web/chat/components/shared/NavCount.js');

afterEach(cleanup);

describe('nav counts', () => {
  it('formats exact counts up to 99, then 99+', () => {
    expect(formatNavCount(1)).toBe('1');
    expect(formatNavCount(99)).toBe('99');
    expect(formatNavCount(100)).toBe('99+');
  });

  it('renders nothing at zero', () => {
    const { container } = render(<><NavIconBadge n={0} tone="attention" /><NavTabCount n={0} /></>);
    expect(container.innerHTML).toBe('');
  });

  it('draws the Inbox badge in coral and the Jobs badge in dark teal, both ringed by the row colour', () => {
    render(<><NavIconBadge n={4} tone="attention" /><NavIconBadge n={3} tone="activity" /></>);
    const [inbox, jobs] = screen.getAllByTestId('nav-icon-badge');
    expect(inbox.textContent).toBe('4');
    expect(inbox.style.background).toMatch(/e5484d|229, 72, 77/i);
    expect(jobs.style.background).toBe('var(--badge-activity-bg)');
    expect(jobs.style.color).toBe('var(--badge-activity-fg)');
    expect(inbox.style.boxShadow).toContain('var(--nav-ring');
    // Absolutely positioned, so a count appearing or gaining a digit never moves the label.
    expect(inbox.className).toContain('absolute');
  });

  it('centres a 99+ badge on the icon edge so it does not reach the label', () => {
    render(<NavIconBadge n={140} tone="attention" />);
    const badge = screen.getByTestId('nav-icon-badge');
    expect(badge.textContent).toBe('99+');
    expect(badge.style.transform).toBe('translateX(-50%)');
  });

  it('sets the ring to the selected row colour, or to the sidebar and hover colours', () => {
    expect(navRingClass(true)).toContain('--color-surface-2');
    expect(navRingClass(false)).toContain('--color-bg-2');
    expect(navRingClass(false)).toContain('hover:[--nav-ring:var(--color-surface)]');
  });

  it('shows tab counts as a coral pill', () => {
    render(<NavTabCount n={12} />);
    expect(screen.getByTestId('nav-tab-count').textContent).toBe('12');
  });

  it('shows the jobs running inside a closed More as a teal pill with the Jobs icon', () => {
    render(<NavTabCount n={3} tone="activity" icon={Activity} />);
    const pill = screen.getByTestId('nav-tab-count');
    expect(pill.textContent).toBe('3');
    expect(pill.style.background).toBe('var(--badge-activity-bg)');
    expect(pill.querySelector('svg')).not.toBeNull();
  });
});
