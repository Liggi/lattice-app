// @vitest-environment happy-dom

/**
 * A job as sheets: one sheet per item up to seven, a shared
 * seven above that, none filled when there is no total, and the leading
 * sheet moving only when the count goes up while the row is on screen.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { JobProgress } from '../../src/services/sessions/job-progress.js';
import { encodeLocalJobId } from '../../src/types/jobs.js';
import { mapLocalJob } from '../../src/services/sessions/job-registry.js';
import { isMoving, JobSheetRow, JobSheets, sheetNote, timeLeft, sheetStateOf } from '../../src/web/chat/components/shared/JobSheets.js';
import { jobName, recordNote, wholeReason } from '../../src/web/chat/components/shared/job-summary.js';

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
    expect(sheetNote(moving, sheetStateOf(moving, now), now, false)?.text).toMatch(/^About \d+\smin left$/);
    expect(sheetNote(moving, sheetStateOf(moving, now), now, true)?.text).toMatch(/^One every 4 min, about \d+ min left$/);
    expect([20_000, 4 * MIN].map(timeLeft)).toEqual(['under a minute left', 'about 4\u00a0min left']);
    expect([waiting, stalled, moving].map((item) => isMoving(item, now))).toEqual([false, false, true]);
  });

  it('says the same on every surface, and leaves what a program printed to the job’s page', () => {
    const queue = 'the tide.check.ts run and then ferry.check.ts';
    const error = 'the command exited with code 1: ssh: connect to host tide-gauge port 22: Operation timed out';
    const says = (over: Partial<JobProgress>): unknown[] => {
      const local = job(over), record = mapLocalJob(local, now, () => null);
      const note = sheetNote(local, sheetStateOf(local, now), now, false);
      expect(recordNote(record)?.text).toBe(note?.text);
      return [note?.text, wholeReason(record)?.text];
    };
    expect(says({ waiting: 'the Cloud Run deployment' })).toEqual(['Waiting for the Cloud Run deployment', undefined]);
    expect(says({ waiting: queue })).toEqual(['Waiting', `T${queue.slice(1)}`]);
    expect(says({ waiting: 'names=reading; routes=scanning' })).toEqual(['Waiting', 'Names=reading; routes=scanning']);
    expect(says({ readError: { message: error, since: now - MIN, failures: 3 } })).toEqual(['Can’t read its progress', `T${error.slice(1)}`]);
    expect(says({ stopped: 'Exited with code 1', exitCode: 1 })[0]).toBe('Failed');
    expect(says({ stopped: 'Exited with code 124', exitCode: 124 })[0]).toBe('Timed out');
  });

  it('puts a browser check in words, and keeps which checks and checkouts it waited behind', () => {
    const label = 'Browser checks: high-tide.check.ts (every view)';
    expect(jobName({ label })).toBe('Browser checks: high tide (every view)');
    expect(jobName({ label: 'Browser checks: rerun high-tide.check.ts' })).toBe('Browser checks: rerun high-tide.check.ts');
    const waiting = job({ label, waiting: 'its turn after ferry-times.check.ts --all in coast-map-2, ferry-times.check.ts in coast-map-3, browser in coast-map-4' });
    expect(sheetNote(waiting, 'waiting', now, false)?.text).toBe('Waiting for other browser checks');
    const record = mapLocalJob(waiting, now, () => null);
    expect(record).toMatchObject({ id: encodeLocalJobId('conv-a', label), label });
    expect(wholeReason(record)?.checks).toEqual([
      { name: 'Ferry times (every view)', checkout: 'coast-map-2' }, { name: 'Ferry times', checkout: 'coast-map-3' }, { name: 'Browser', checkout: 'coast-map-4' },
    ]);
  });

  it('calls a job by its title, and opens it by its label', () => {
    const open = vi.fn();
    const { getByRole } = render(<JobSheetRow job={job({ label: 'tides-v2', title: 'Check the tide tables' })} now={now} place="chat" pace={false} testId="job" onOpen={open} />);
    fireEvent.click(getByRole('button', { name: /^Check the tide tables/ }));
    expect(open).toHaveBeenCalledWith(encodeLocalJobId('conv-a', 'tides-v2'));
  });
});
