/**
 * Project and worker as two depths of one place. Opening a worker carries its
 * cube and title from the row clicked into the top bar, and the project's name
 * becomes the way back; Back reverses it. The page under the bar slides the
 * way you are going. Styles: `styles/motion.css`.
 *
 * What travels is found by attribute, not by React state:
 * - a worker's row carries `data-morph-worker="<id>"` and
 *   `data-morph-surface` ("thread" or "panel"), with `data-morph-part="cube"`
 *   and `"title"` inside it;
 * - the top bar carries `data-morph-active` always, with its own cube, title
 *   and project parts;
 * - of the rows, only the one marked `data-morph-active` travels, because a
 *   worker has a row in the thread and another in the panel and two parts with
 *   one name would cancel the transition.
 */

import { createContext, useCallback, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { canViewTransition, runViewTransition } from './view-transition';

const ACTIVE = 'data-morph-active';
const ROW = '[data-morph-worker]';

/** Which kind of row the last worker was opened from, so Back lands on the same kind. */
let lastSurface: string | null = null;

function clearRowMarks(): void {
  document.querySelectorAll(`${ROW}[${ACTIVE}]`).forEach((row) => row.removeAttribute(ACTIVE));
}

/**
 * Whether the row can be seen: on screen, and not scrolled out of the thread or
 * panel it sits in. Worked out from boxes rather than a hit test, because it is
 * also asked while the browser holds the old view on screen.
 */
function inSight(row: Element): boolean {
  const rect = row.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  let top = Math.max(0, rect.top);
  let bottom = Math.min(window.innerHeight, rect.bottom);
  for (let box = row.parentElement; box; box = box.parentElement) {
    if (getComputedStyle(box).overflowY === 'visible') continue;
    const clip = box.getBoundingClientRect();
    top = Math.max(top, clip.top);
    bottom = Math.min(bottom, clip.bottom);
  }
  return bottom - top >= Math.min(rect.height, 16);
}

/** The row for this worker that should travel: the kind last opened from if it is in sight, else any in sight. */
function rowInSight(workerId: string): Element | null {
  const rows = [...document.querySelectorAll(`[data-morph-worker="${CSS.escape(workerId)}"]`)].filter(inSight);
  return rows.find((row) => row.getAttribute('data-morph-surface') === lastSurface) ?? rows[0] ?? null;
}

/** Call from a worker row's click handler, before it opens the worker: this row is the one that travels. */
export function markMorphOrigin(from: Element): void {
  clearRowMarks();
  const row = from.closest(ROW);
  if (!row) return;
  row.setAttribute(ACTIVE, '');
  lastSurface = row.getAttribute('data-morph-surface');
}

/**
 * How long the old view may stay on screen while the thread being opened loads
 * its first rows. Without the wait the new page slides in empty and its rows
 * appear afterwards, and on Back the row the worker returns to is not there to
 * land on. The limit keeps a slow load from reading as a dead click.
 */
const THREAD_WAIT_MS = 200;

/** Resolves once the open thread has a row, or after the limit. */
function threadHasRows(): Promise<void> {
  const ready = () => document.querySelector('[data-testid="message-list"] [data-message-id]') !== null;
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      observer.disconnect();
      clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(() => { if (ready()) finish(); });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(finish, THREAD_WAIT_MS);
  });
}

/** The path of a session's page. The lab mounts its fixture sessions under its own path. */
export const SessionPathContext = createContext<(sessionId: string) => string>((sessionId) => `/c/${sessionId}`);

export interface DepthNavigation {
  /** Open a worker from its project: as it was last looked at, or on its chat. */
  drillIn: (workerId: string, open?: 'chat') => void;
  /** Go back from a worker to its project. */
  drillOut: (projectId: string, workerId: string | undefined) => void;
  /** Open a session from a page that is not its project (the Inbox): the whole view slides, nothing is carried. */
  openFrom: (sessionId: string) => void;
}

export function useDepthNavigation(): DepthNavigation {
  const navigate = useNavigate();
  const pathOf = useContext(SessionPathContext);

  const drillIn = useCallback((workerId: string, open?: 'chat') => {
    if (canViewTransition() && !document.querySelector(`${ROW}[${ACTIVE}]`)) {
      // Opened from something other than its row (a report's link): its row travels if one is in sight.
      rowInSight(workerId)?.setAttribute(ACTIVE, '');
    }
    void runViewTransition('lattice-drill-in', () => {
      void navigate(pathOf(workerId), open === 'chat' ? { state: { chatFor: workerId } } : undefined);
    }, threadHasRows).then(clearRowMarks);
  }, [navigate, pathOf]);

  const drillOut = useCallback((projectId: string, workerId: string | undefined) => {
    clearRowMarks();
    void runViewTransition('lattice-drill-out', () => { void navigate(pathOf(projectId)); }, async () => {
      await threadHasRows();
      if (workerId) rowInSight(workerId)?.setAttribute(ACTIVE, '');
    }).then(clearRowMarks);
  }, [navigate, pathOf]);

  const openFrom = useCallback((sessionId: string) => {
    void runViewTransition('lattice-open', () => { void navigate(pathOf(sessionId)); }, threadHasRows);
  }, [navigate, pathOf]);

  return { drillIn, drillOut, openFrom };
}
