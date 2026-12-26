/**
 * A bottom sheet whose position is one CSS variable. A drag writes the
 * variable on the panel, and how far open it is on the backdrop, so both move
 * without a React render; the release velocity decides between settling open
 * and leaving. Neither variable inherits (`tactile.css`), so a move restyles
 * those two elements and nothing the sheet holds. The root carries
 * `tac-sheet-root`, the panel `tac-sheet`, and a backdrop, if there is one,
 * `tac-sheet-backdrop`.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { tick } from './haptics.js';
import { rubberBand, useDrag } from './pointer.js';

/** How long the sheet takes to rise on opening and to return after a drag that did not dismiss it. */
const OPEN_MS = 420;
/** How long a close asked for by a button, the backdrop or Escape takes. */
const CLOSE_MS = 240;

export interface SheetOptions {
  /** Holds the state (`data-dragging`, `data-settle`, `data-rest`); the backdrop and the panel are inside it. */
  root: RefObject<HTMLElement | null>;
  /** The panel that moves. */
  sheet: RefObject<HTMLElement | null>;
  /** What a finger drags: the panel itself, or only its top bar when its body scrolls. Defaults to the panel. */
  handle?: RefObject<HTMLElement | null>;
  /** Called once the sheet has left the screen. */
  onClose: () => void;
}

/** Whether a release leaves: not while moving back up, and either a flick down or past 40% of the sheet. */
export function sheetLeaves(dy: number, vy: number, height: number): boolean {
  return vy > -0.15 && (vy > 0.5 || dy > height * 0.4);
}

/** A fast flick finishes fast: the remaining distance at the release speed, between 140 and 360ms. */
export function sheetLeaveMs(dy: number, vy: number, height: number): number {
  return Math.max(140, Math.min(360, (height - dy) / Math.max(vy, 0.9)));
}

/** Wires the sheet and returns `close`, which sends it off the screen and then calls `onClose`. */
export function useSheet({ root, sheet, handle, onClose }: SheetOptions): { close: () => void } {
  const leaving = useRef(false);
  const resting = useRef(0);
  const done = useRef(onClose);
  done.current = onClose;

  const place = (y: number) => {
    const panel = sheet.current;
    if (!panel) return;
    const height = panel.offsetHeight || 1;
    panel.style.setProperty('--tac-sheet-y', `${y}px`);
    root.current?.querySelector<HTMLElement>('.tac-sheet-backdrop')
      ?.style.setProperty('--tac-sheet-p', String(Math.max(0, Math.min(1, 1 - y / height))));
  };

  const settle = (to: 'open' | 'closed', ms: number) => {
    const node = root.current;
    if (!node || leaving.current) return;
    delete node.dataset.dragging;
    delete node.dataset.rest;
    window.clearTimeout(resting.current);
    node.dataset.settle = to;
    node.style.setProperty('--tac-sheet-ms', `${Math.round(ms)}ms`);
    place(to === 'open' ? 0 : (sheet.current?.offsetHeight ?? 0) + 24);
    if (to === 'closed') {
      leaving.current = true;
      window.setTimeout(() => done.current(), ms);
    } else {
      // Settled: the transform comes off, so the panel is an ordinary box for anything fixed inside it.
      resting.current = window.setTimeout(() => { node.dataset.rest = ''; }, ms);
    }
  };
  const settleNow = useRef(settle);
  settleNow.current = settle;
  const placeNow = useRef(place);
  placeNow.current = place;

  // Mounted below the screen, then let go: the opening is the same settle a drag ends with.
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    node.dataset.dragging = '';
    placeNow.current((sheet.current?.offsetHeight ?? 0) + 24);
    void node.offsetHeight;
    settleNow.current('open', OPEN_MS);
    return () => window.clearTimeout(resting.current);
  }, [root, sheet]);

  useDrag(handle ?? sheet, {
    axis: 'y',
    lock: 6,
    onStart: () => !leaving.current,
    onArm: () => {
      const node = root.current;
      if (!node) return;
      window.clearTimeout(resting.current);
      delete node.dataset.rest;
      node.dataset.dragging = '';
    },
    onMove: ({ dy }) => place(dy >= 0 ? dy : -rubberBand(-dy, 48)),
    onEnd: ({ dy, vy, cancelled, armed }) => {
      if (!armed) return;
      const height = sheet.current?.offsetHeight || 1;
      if (!cancelled && sheetLeaves(dy, vy, height)) {
        tick();
        settle('closed', sheetLeaveMs(dy, vy, height));
      } else {
        settle('open', OPEN_MS);
      }
    },
  });

  const close = useCallback(() => settleNow.current('closed', CLOSE_MS), []);
  return { close };
}

/** Closes a sheet on Escape, ahead of anything under it. */
export function useEscape(onEscape: () => void): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      latest.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
