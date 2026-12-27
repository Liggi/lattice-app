import { type JSX, type ReactNode, useCallback, useId, useLayoutEffect, useState } from 'react';
import { isMoving, JobSheets, sheetStateOf } from '@/web/chat/components/shared/JobSheets';
import { jobName } from '@/web/chat/components/shared/job-summary';
import type { JobProgress } from '@/services/sessions/job-progress';
import { useDismiss } from '@/web/chat/hooks/useDismiss';
import { useVisualViewport } from '@/web/chat/hooks/useVisualViewport';

/** As many jobs' sheets as fit beside their number on a 360px phone. With more, any that need a look come first. */
const MOST_SHEETS = 5;
/** What the list leaves clear above it. */
const CLEAR = 10;

/**
 * Several jobs over a picture of the conversation, as one line: each one's
 * sheets, and how many there are. A tap opens the same rows as the strip has
 * in the chat, upwards over the picture, and nothing else moves. Titles
 * usually wrap on a phone (of the 1,218 jobs on record on 24 Dec 2026, half
 * have 53 letters or more), so three rows left standing there would cover the
 * people, or be cut short with a keyboard up.
 */
export function JobsPill({ jobs, now, ended, children }: { jobs: JobProgress[]; now: number; ended: boolean; children: ReactNode }): JSX.Element {
  const [opened, setOpened] = useState(false);
  const open = opened && !ended;
  const close = useCallback(() => setOpened(false), []);
  const root = useDismiss(open, close);
  const list = useId();
  const [room, setRoom] = useState(0);
  // The keyboard covers the page rather than shortening it on an iPhone.
  const viewport = useVisualViewport();
  useLayoutEffect(() => {
    const column = root.current?.closest('.lattice-chat-column');
    if (!open || !root.current || !column) return;
    const top = Math.max(column.getBoundingClientRect().top, viewport.offsetTop);
    setRoom(root.current.getBoundingClientRect().bottom - top - CLEAR);
  }, [open, viewport, root]);

  const sheets = jobs.length <= MOST_SHEETS ? jobs : [...jobs].sort((a, b) => Number(isMoving(a, now)) - Number(isMoving(b, now))).slice(0, MOST_SHEETS);
  return (
    <div className="jobs-pill">
      <div ref={root} className="jobs-pill__glass" data-open={open || undefined} style={open ? { maxHeight: room } : undefined}>
        {open && <div id={list} className="jobs-pill__list tk-scroll-fade">{children}</div>}
        <button
          type="button"
          data-testid="jobs-pill"
          className="jobs-pill__line"
          aria-expanded={open}
          aria-controls={open ? list : undefined}
          aria-label={`${jobs.length} jobs: ${jobs.map(jobName).join(', ')}`}
          onClick={() => setOpened(!open)}
        >
          {!open && sheets.map((job) => (
            <JobSheets key={`${job.session}:${job.label}`} done={job.done} total={job.total > 0 ? job.total : null} state={sheetStateOf(job, now)} width={30} />
          ))}
          <span>{jobs.length} jobs</span>
        </button>
      </div>
    </div>
  );
}
