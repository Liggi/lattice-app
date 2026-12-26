// @vitest-environment happy-dom

/**
 * A job as sheets: one sheet per item up to seven, a shared
 * seven above that, none filled when there is no total, and the leading
 * sheet moving only when the count goes up while the row is on screen.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { JobProgress } from '../../src/services/sessions/job-progress.js';
import { isMoving, JobSheets, sheetNote, sheetStateOf } from '../../src/web/chat/components/shared/JobSheets.js';

const MIN = 60_000;
const now = Date.now();
const job = (over: Partial<JobProgress>): JobProgress => ({
  session: 'conv-a', label: 'Uploads replayed', source: { kind: 'files', glob: '/x/*' }, done: 3, total: 7, startDone: 0,
  startedAt: now - 20 * MIN, movedAt: now - MIN, reportedAt: now, samples: [{ at: now - 20 * MIN, done: 0 }, { at: now - 8 * MIN, done: 1 }, { at: now - MIN, done: 3 }], ...over,
});

afterEach(cleanup);

const sheets = (root: HTMLElement) => root.querySelectorAll('svg > g').length;
const filled = (root: HTMLElement) => root.querySelectorAll('clipPath').length;

describe('JobSheets', () => {
  it('draws one sheet per item up to seven, seven for more, and three empty outlines without a total', () => {
    const small = render(<JobSheets done={3} total={5} state="working" />).container;
    expect([sheets(small), filled(small)]).toEqual([5, 3]);
    const large = render(<JobSheets done={134} total={240} state="working" />).container;
    expect([sheets(large), filled(large)]).toEqual([7, 4]);
    const unknown = render(<JobSheets done={12} total={null} state="working" />).container;
    expect([sheets(unknown), filled(unknown)]).toEqual([3, 0]);
  });

  it('moves the leading sheet only when the count goes up, never on first draw, an unchanged read or a stalled job', () => {
    const animate = vi.fn();
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 33 } as DOMRect);
    const proto = SVGElement.prototype as unknown as { animate?: unknown };
    proto.animate = animate;
    const view = render(<JobSheets done={3} total={7} state="working" />);
    view.rerender(<JobSheets done={3} total={7} state="working" />);
    expect(animate).not.toHaveBeenCalled();
    view.rerender(<JobSheets done={4} total={7} state="working" />);
    expect(animate).toHaveBeenCalledTimes(1);
    view.rerender(<JobSheets done={4} total={7} state="stalled" />);
    expect(animate).toHaveBeenCalledTimes(1);
    delete proto.animate;
    rect.mockRestore();
  });
});

describe('what a job says under its name', () => {
  it('names the wait, the stall and the pace, and counts only moving jobs as running', () => {
    const waiting = job({ waiting: 'a test phone' });
    const stalled = job({ movedAt: now - 40 * MIN, samples: [{ at: now - 60 * MIN, done: 0 }, { at: now - 50 * MIN, done: 1 }, { at: now - 40 * MIN, done: 3 }] });
    const moving = job({});
    expect(sheetNote(waiting, sheetStateOf(waiting, now), now, false)).toEqual({ text: 'Waiting for a test phone', tone: 'plain' });
    expect(sheetNote(stalled, sheetStateOf(stalled, now), now, false)).toEqual({ text: 'No progress for 40 min', tone: 'caution' });
    expect(sheetNote(moving, sheetStateOf(moving, now), now, false)).toBeNull();
    expect(sheetNote(moving, sheetStateOf(moving, now), now, true)?.text).toMatch(/^One every 4 min, about \d+ min left$/);
    expect([waiting, stalled, moving].map((item) => isMoving(item, now))).toEqual([false, false, true]);
  });
});
