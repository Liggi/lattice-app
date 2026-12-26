/**
 * A list row that can be swiped away: drag it right or left and the action
 * for that side shows behind it; past the 72px detent the action is armed,
 * and letting go there takes it. Short of the detent the row springs back. A
 * side with no action only gives a little and returns.
 *
 * The row owns the horizontal axis only (`touch-action: pan-y` and an 8px
 * axis lock), so a vertical drag that starts on it stays the list's scroll.
 * The drag writes CSS variables and never renders. Styled in
 * `styles/tactile.css`.
 */

import { type CSSProperties, type JSX, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { SWIPE_ARM_AT, SWIPE_DETENT, detentTravel, rubberBand, tick, useDrag } from '@liggi/agent-ui-toolkit';

export interface SwipeSide {
  label: string;
  icon: ReactNode;
  /** The action cannot be read as harmless: its label turns rose once armed. */
  danger?: boolean;
  /** Takes the action. Resolving false says it failed, and the row comes back. */
  run: () => void | Promise<boolean | void>;
}

type Direction = 'right' | 'left';

export function SwipeRow({ right, left, held, resetKey, compact = false, className = '', style, children }: {
  /** Taken by dragging the row right; shown at its left edge. */
  right?: SwipeSide;
  /** Taken by dragging the row left; shown at its right edge. */
  left?: SwipeSide;
  /** Shown in the row's place once it has been swiped away, until it comes back or its list drops it. */
  held?: ReactNode;
  /** When this changes, a row that was swiped away comes back. */
  resetKey?: unknown;
  /** A one-line row: the actions show as icons alone. */
  compact?: boolean;
  className?: string;
  /** Set `--tac-row-bg` here to the colour the row sits on, which it takes while it moves. */
  style?: CSSProperties;
  children: ReactNode;
}): JSX.Element {
  const wrap = useRef<HTMLDivElement | null>(null);
  const row = useRef<HTMLDivElement | null>(null);
  const under = useRef<HTMLDivElement | null>(null);
  const armed = useRef(false);
  const [away, setAway] = useState<Direction | null>(null);
  const [pending, setPending] = useState(false);

  const place = (x: number, side: Direction | null) => {
    row.current?.style.setProperty('--tac-x', `${x}px`);
    under.current?.style.setProperty('--tac-p', String(Math.min(1, Math.abs(x) / SWIPE_DETENT)));
    if (side && wrap.current) wrap.current.dataset.side = side;
  };

  useDrag(row, {
    axis: 'x',
    lock: 8,
    onStart: () => away === null && Boolean(right || left),
    onArm: () => { if (wrap.current) wrap.current.dataset.dragging = ''; },
    onMove: ({ dx }) => {
      const node = wrap.current;
      if (!node) return;
      const side: Direction = dx >= 0 ? 'right' : 'left';
      const offered = side === 'right' ? right : left;
      if (!offered) {
        // Nothing on this side: the row gives a little, so the refusal is felt, and no action shows.
        place(Math.sign(dx) * rubberBand(Math.abs(dx), 28), side);
        if (armed.current) { armed.current = false; delete node.dataset.armed; }
        return;
      }
      place(detentTravel(dx), side);
      const now = Math.abs(dx) >= SWIPE_ARM_AT;
      if (now !== armed.current) {
        armed.current = now;
        tick();
        if (now) node.dataset.armed = '';
        else delete node.dataset.armed;
      }
    },
    onEnd: ({ dx, cancelled, armed: owned }) => {
      const node = wrap.current;
      if (!node) return;
      delete node.dataset.dragging;
      const side: Direction = dx >= 0 ? 'right' : 'left';
      const action = side === 'right' ? right : left;
      const go = owned && !cancelled && armed.current && action;
      armed.current = false;
      delete node.dataset.armed;
      if (!go) { place(0, null); return; }
      place((side === 'right' ? 1 : -1) * (node.offsetWidth + 12), side);
      tick();
      setAway(side);
      setPending(true);
      void Promise.resolve(action.run()).then(
        (ok) => { setPending(false); if (ok === false) setAway(null); },
        () => { setPending(false); setAway(null); },
      );
    },
  });

  // The action was taken back (its Undo), or its list asked for the row again.
  const showsHeld = held !== undefined && held !== null && held !== false;
  useLayoutEffect(() => {
    if (away !== null && !pending && held !== undefined && !showsHeld) setAway(null);
  }, [away, pending, held, showsHeld]);
  const lastReset = useRef(resetKey);
  useLayoutEffect(() => {
    if (lastReset.current === resetKey) return;
    lastReset.current = resetKey;
    setAway(null);
  }, [resetKey]);
  useLayoutEffect(() => {
    const node = wrap.current;
    if (away !== null || !node) return;
    delete node.dataset.armed;
    row.current?.style.setProperty('--tac-x', '0px');
    under.current?.style.setProperty('--tac-p', '0');
  }, [away]);

  return (
    <div
      ref={wrap}
      className={`tac-swipe ${className}`}
      style={style}
      data-away={away ?? undefined}
      data-compact={compact || undefined}
      onTransitionEnd={(event) => {
        // Home again: the actions behind the row are put away until the next drag.
        const node = wrap.current;
        if (node && event.target === row.current && row.current.style.getPropertyValue('--tac-x') === '0px') delete node.dataset.side;
      }}
    >
      <div ref={under} className="tac-swipe-under" aria-hidden={!(away && showsHeld)}>
        {away && showsHeld ? held : (
          <>
            {right ? <SideLabel side={right} at="right" compact={compact} /> : <span />}
            {left && <SideLabel side={left} at="left" compact={compact} />}
          </>
        )}
      </div>
      <div ref={row} className="tac-swipe-row" inert={away !== null}>
        {children}
      </div>
    </div>
  );
}

function SideLabel({ side, at, compact }: { side: SwipeSide; at: Direction; compact: boolean }): JSX.Element {
  return (
    <span className="tac-swipe-action" data-for={at} data-danger={side.danger || undefined}>
      {side.icon}
      {!compact && <span>{side.label}</span>}
    </span>
  );
}
