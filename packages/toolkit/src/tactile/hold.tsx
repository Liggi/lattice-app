/**
 * A button with two weights: a tap does the ordinary thing, and a deliberate
 * hold, shown as a ring closing around it, does the heavy one. Letting go
 * early, or sliding off, runs the ring back out and does nothing. Needs
 * `tactile.css` (`tac-hold`, `tac-hold-ring`).
 */

import React, { useEffect, useRef } from 'react';
import { tick } from './haptics.js';
import { PRESS_SLOP } from './pointer.js';

/** A press shorter than this is a tap; past it the ring starts to fill. */
export const HOLD_TAP_MS = 180;
/** The ring takes this long to close, so the heavy action is 1.1s of deliberate holding. */
export const HOLD_FILL_MS = 920;

interface Press { x: number; y: number; ring: number; fire: number; filling: boolean }

export interface HoldHandlers {
  onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
  onClick: (event: React.MouseEvent) => void;
}

/**
 * Tap and hold for one button. `onHold` undefined leaves a plain tap. The
 * button gets `data-pressed` while down and `data-holding` while the ring
 * fills; nothing re-renders during the hold.
 */
export function useHoldPress({ onTap, onHold }: { onTap: () => void; onHold?: () => void }): HoldHandlers {
  const press = useRef<Press | null>(null);
  const node = useRef<HTMLButtonElement | null>(null);
  const latest = useRef({ onTap, onHold });
  latest.current = { onTap, onHold };

  /** Ends the press; says whether the ring had started, which is what separates a tap from a hold. */
  const release = (): boolean | null => {
    const at = press.current;
    if (!at) return null;
    press.current = null;
    window.clearTimeout(at.ring);
    window.clearTimeout(at.fire);
    if (node.current) { delete node.current.dataset.pressed; delete node.current.dataset.holding; }
    return at.filling;
  };

  useEffect(() => () => { release(); }, []);

  return {
    onPointerDown: (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      release();
      const button = event.currentTarget;
      node.current = button;
      button.dataset.pressed = '';
      // Captured, so the release is seen wherever it happens and a finger that drifts a little stays with the button.
      try { button.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
      if (!latest.current.onHold) {
        press.current = { x: event.clientX, y: event.clientY, filling: false, ring: 0, fire: 0 };
        return;
      }
      const at: Press = {
        x: event.clientX,
        y: event.clientY,
        filling: false,
        ring: window.setTimeout(() => { at.filling = true; button.dataset.holding = ''; }, HOLD_TAP_MS),
        fire: window.setTimeout(() => {
          release();
          tick();
          latest.current.onHold?.();
        }, HOLD_TAP_MS + HOLD_FILL_MS),
      };
      press.current = at;
    },
    onPointerMove: (event) => {
      const at = press.current;
      if (!at || Math.hypot(event.clientX - at.x, event.clientY - at.y) <= PRESS_SLOP) return;
      // Sliding off withdraws the press: neither action runs.
      release();
    },
    onPointerUp: () => {
      const filling = release();
      if (filling === false) latest.current.onTap();
    },
    onPointerCancel: () => { release(); },
    // A long press on a phone must not bring up the system callout over the ring.
    onContextMenu: (event) => { if (latest.current.onHold) event.preventDefault(); },
    // Pointer presses are settled on release above; a click with no pointer behind it is the keyboard.
    onClick: (event) => { if (event.detail === 0) latest.current.onTap(); },
  };
}

/** The ring that closes while the button is held. Sits inside a `tac-hold` button. */
export function HoldRing(): React.JSX.Element {
  return (
    <svg className="tac-hold-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15" pathLength={1} />
    </svg>
  );
}
