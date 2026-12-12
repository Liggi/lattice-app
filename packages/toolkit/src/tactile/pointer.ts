/**
 * The one pointer foundation the touch surfaces are built on. Pointer Events
 * only, so a mouse drag and a finger drag take the same path.
 *
 * Vertical page scrolling on a phone is never taken away up front: a surface
 * either owns the horizontal axis only (`touch-action: pan-y` plus an axis
 * lock), or asks a finger to rest for a moment before it owns the gesture
 * (`holdMs`). Until then the browser is free to scroll, and when it does it
 * sends `pointercancel`, which ends the gesture as cancelled.
 */

import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject, type TouchEvent as ReactTouchEvent } from 'react';

/** A press that travels this far before it is owned is a scroll or a change of mind, not a press. */
export const PRESS_SLOP = 10;

export interface DragSample {
  /** Pointer position in the viewport. */
  x: number;
  y: number;
  /** Travel since the gesture was owned (or since the press, before that). */
  dx: number;
  dy: number;
  /** Velocity over the last ~100ms, in px per ms. */
  vx: number;
  vy: number;
  pointerType: string;
}

export interface DragEnd extends DragSample {
  /** The browser took the gesture (scroll), or it moved off-axis or out of slop before it was owned. */
  cancelled: boolean;
  /** The gesture was owned by this surface at some point. */
  armed: boolean;
  /** Pressed and released in place without ever being owned: a plain tap or click. */
  tap: boolean;
}

export interface DragOptions {
  /** The axis this surface owns. `both` owns the gesture from the press. */
  axis: 'x' | 'y' | 'both';
  /** Travel before the axis is decided. Off-axis travel past it cancels. */
  lock?: number;
  /**
   * A finger must rest this long before the surface owns the gesture; moving
   * first leaves it to the browser. A mouse owns it at once, since a mouse
   * drag never scrolls.
   */
  holdMs?: number;
  /** Return false to refuse the press (wrong target, surface busy). */
  onStart?: (sample: DragSample, event: PointerEvent) => boolean | void;
  /** The surface now owns the gesture. */
  onArm?: (sample: DragSample) => void;
  onMove?: (sample: DragSample, event: PointerEvent) => void;
  onEnd?: (end: DragEnd, event: PointerEvent) => void;
}

interface Active {
  id: number;
  originX: number;
  originY: number;
  downX: number;
  downY: number;
  armed: boolean;
  dead: boolean;
  travelled: boolean;
  timer: number | null;
  trail: Array<{ x: number; y: number; t: number }>;
  pointerType: string;
}

function sampleOf(active: Active, x: number, y: number): DragSample {
  const trail = active.trail;
  const first = trail[0];
  const last = trail[trail.length - 1];
  const dt = first && last ? last.t - first.t : 0;
  return {
    x,
    y,
    dx: x - active.originX,
    dy: y - active.originY,
    vx: dt > 0 && first && last ? (last.x - first.x) / dt : 0,
    vy: dt > 0 && first && last ? (last.y - first.y) / dt : 0,
    pointerType: active.pointerType,
  };
}

/** A drag that ends over a button must not also press it. */
function swallowNextClick(node: HTMLElement): void {
  const swallow = (event: MouseEvent) => { event.stopPropagation(); event.preventDefault(); };
  node.addEventListener('click', swallow, { capture: true, once: true });
  window.setTimeout(() => node.removeEventListener('click', swallow, { capture: true }), 60);
}

/**
 * Wires a drag surface with native listeners and returns the function that
 * unwires it. `read` is called on every event, so the options can close over
 * current state. `useDrag` is this with a ref and an effect around it.
 */
export function attachDrag(node: HTMLElement, read: () => DragOptions): () => void {
  let active: Active | null = null;

  const track = (event: PointerEvent) => {
    if (!active) return;
    const now = event.timeStamp;
    active.trail.push({ x: event.clientX, y: event.clientY, t: now });
    while (active.trail.length > 2 && now - (active.trail[0]?.t ?? now) > 100) active.trail.shift();
  };

  // While a press is in hand its moves and release are read from the window: a fast mouse can
  // leave a narrow surface between two events, before the surface has captured it.
  const watch = () => {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };
  const unwatch = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
  };

  const arm = (x: number, y: number, rebase: boolean) => {
    if (!active || active.armed || active.dead) return;
    active.armed = true;
    // Captured only once owned: capturing on the press would retarget the click of a button inside the surface.
    try { node.setPointerCapture(active.id); } catch { /* the pointer is already gone */ }
    for (const pressed of node.querySelectorAll<HTMLElement>('[data-pressed]')) delete pressed.dataset.pressed;
    if (rebase) {
      // Measure from where the axis was decided, so the surface does not jump by the lock distance.
      active.originX = x;
      active.originY = y;
    }
    read().onArm?.(sampleOf(active, x, y));
  };

  const finish = (event: PointerEvent, cancelled: boolean) => {
    if (!active) return;
    const done = active;
    active = null;
    unwatch();
    if (done.timer !== null) window.clearTimeout(done.timer);
    try { if (node.hasPointerCapture?.(done.id)) node.releasePointerCapture(done.id); } catch { /* already released */ }
    if (done.dead) return;
    if (done.armed && done.travelled) swallowNextClick(node);
    read().onEnd?.({
      ...sampleOf(done, event.clientX, event.clientY),
      cancelled,
      armed: done.armed,
      tap: !cancelled && !done.armed,
    }, event);
  };

  const kill = (event: PointerEvent) => {
    if (!active || active.dead) return;
    const done = active;
    if (done.timer !== null) window.clearTimeout(done.timer);
    done.timer = null;
    read().onEnd?.({ ...sampleOf(done, event.clientX, event.clientY), cancelled: true, armed: done.armed, tap: false }, event);
    // Stays until the pointer lifts, so the rest of this press is ignored.
    done.dead = true;
  };

  const onDown = (event: PointerEvent) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if (active) {
      // An owned gesture is still in hand. An unowned one whose release was never seen (a mouse let go outside) is stale.
      if (active.armed && !active.dead) return;
      if (active.timer !== null) window.clearTimeout(active.timer);
      active = null;
      unwatch();
    }
    const opts = read();
    const next: Active = {
      id: event.pointerId,
      originX: event.clientX,
      originY: event.clientY,
      downX: event.clientX,
      downY: event.clientY,
      armed: false,
      dead: false,
      travelled: false,
      timer: null,
      trail: [{ x: event.clientX, y: event.clientY, t: event.timeStamp }],
      pointerType: event.pointerType,
    };
    if (opts.onStart?.(sampleOf(next, event.clientX, event.clientY), event) === false) return;
    active = next;
    watch();
    const waits = opts.holdMs !== undefined && event.pointerType !== 'mouse';
    if (waits) {
      next.timer = window.setTimeout(() => {
        next.timer = null;
        if (active === next) arm(next.downX, next.downY, false);
      }, opts.holdMs);
    } else if (opts.axis === 'both' || !opts.lock) {
      arm(event.clientX, event.clientY, false);
    }
  };

  function onMove(event: PointerEvent): void {
    if (!active || event.pointerId !== active.id || active.dead) return;
    track(event);
    const opts = read();
    const fromDownX = event.clientX - active.downX;
    const fromDownY = event.clientY - active.downY;
    if (!active.armed) {
      if (active.timer !== null) {
        // Still resting: moving now means the finger is scrolling, not pressing.
        if (Math.hypot(fromDownX, fromDownY) > PRESS_SLOP) kill(event);
        return;
      }
      const lock = opts.lock ?? 0;
      if (Math.abs(fromDownX) < lock && Math.abs(fromDownY) < lock) return;
      const horizontal = Math.abs(fromDownX) > Math.abs(fromDownY);
      if ((opts.axis === 'x') === horizontal) arm(event.clientX, event.clientY, true);
      else { kill(event); return; }
    }
    if (Math.hypot(fromDownX, fromDownY) > PRESS_SLOP) active.travelled = true;
    opts.onMove?.(sampleOf(active, event.clientX, event.clientY), event);
  }

  function onUp(event: PointerEvent): void {
    if (active && event.pointerId === active.id) { track(event); finish(event, false); }
  }
  function onCancel(event: PointerEvent): void {
    if (active && event.pointerId === active.id) finish(event, true);
  }
  // Once the surface owns a finger, the page under it holds still.
  const onTouchMove = (event: TouchEvent) => {
    if (active?.armed && !active.dead && event.cancelable) event.preventDefault();
  };

  node.addEventListener('pointerdown', onDown);
  node.addEventListener('touchmove', onTouchMove, { passive: false });
  return () => {
    if (active?.timer != null) window.clearTimeout(active.timer);
    active = null;
    unwatch();
    node.removeEventListener('pointerdown', onDown);
    node.removeEventListener('touchmove', onTouchMove);
  };
}

/**
 * A drag surface whose pointermove costs no React render: handlers write
 * straight to CSS variables. Options are read fresh on every event. Pass
 * `mounted` when the surface comes and goes, so the listeners follow the node.
 */
export function useDrag(ref: RefObject<HTMLElement | null>, options: DragOptions, mounted: unknown = true): void {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    return attachDrag(node, () => latest.current);
  }, [ref, mounted]);
}

/** The slice of a pointer event a press reads, so the logic can be driven without a DOM. */
export interface PressPoint {
  clientX: number;
  clientY: number;
  pointerType?: string;
  button?: number;
}

export interface PressOptions {
  /**
   * `click` (the default) acts on the click that follows the release, so the
   * keyboard and assistive taps arrive the same way. `release` acts on the
   * pointer's release itself, for a control that is unmounted before its
   * click can land (a bar a text selection brings up).
   */
  on?: 'click' | 'release';
}

/**
 * The state machine behind `usePress`: a press that slides past the slop, or
 * off the control, or is taken by the browser, is withdrawn and does nothing.
 * `mark` is told when the control is held down, for its sunk style.
 */
export function createPress(onPress: () => void, mark: (pressed: boolean) => void, options: PressOptions = {}) {
  let press: { x: number; y: number; withdrawn: boolean; released: boolean } | null = null;
  // A release that acted is followed, on a mouse, by its click within a few ms; a later click is a new press (the keyboard).
  let actedAt = -Infinity;
  return {
    down(point: PressPoint): void {
      if (point.pointerType === 'mouse' && point.button !== 0) return;
      press = { x: point.clientX, y: point.clientY, withdrawn: false, released: false };
      actedAt = -Infinity;
      mark(true);
    },
    move(point: PressPoint): void {
      if (!press || press.withdrawn || press.released) return;
      if (Math.hypot(point.clientX - press.x, point.clientY - press.y) > PRESS_SLOP) {
        press.withdrawn = true;
        mark(false);
      }
    },
    up(): void {
      mark(false);
      if (!press || press.released) return;
      press.released = true;
      if (options.on === 'release' && !press.withdrawn) {
        actedAt = Date.now();
        onPress();
      }
    },
    cancel(): void {
      if (press) press.withdrawn = true;
      mark(false);
    },
    leave(): void {
      // A finger "leaves" the control right after it lifts, before the click; only a leave while still down withdraws.
      if (press && !press.released) press.withdrawn = true;
      mark(false);
    },
    /** Returns false when the click must do nothing (withdrawn, or already acted on at release). */
    click(): boolean {
      const withdrawn = press?.withdrawn ?? false;
      const acted = Date.now() - actedAt < 700;
      press = null;
      actedAt = -Infinity;
      if (withdrawn || acted) return false;
      onPress();
      return true;
    },
  };
}

export interface PressHandlers<T extends HTMLElement> {
  onPointerDown: (event: ReactPointerEvent<T>) => void;
  onPointerMove: (event: ReactPointerEvent<T>) => void;
  onPointerUp: (event: ReactPointerEvent<T>) => void;
  onPointerCancel: (event: ReactPointerEvent<T>) => void;
  onPointerLeave: (event: ReactPointerEvent<T>) => void;
  onClick: (event: ReactMouseEvent<T>) => void;
  onTouchEnd?: (event: ReactTouchEvent<T>) => void;
}

/**
 * Press feedback for a button: with the `tac-press` class it sinks to 0.97
 * under the pointer and springs back on release. A press that slides past the
 * slop, or off the button, is withdrawn and its click does nothing. Keyboard
 * presses arrive as plain clicks and always count.
 */
export function usePress<T extends HTMLElement = HTMLButtonElement>(onPress: () => void, options: PressOptions = {}): PressHandlers<T> {
  const callback = useRef(onPress);
  callback.current = onPress;
  const node = useRef<T | null>(null);
  const machine = useRef<ReturnType<typeof createPress> | null>(null);
  if (!machine.current) {
    machine.current = createPress(
      () => callback.current(),
      (pressed) => {
        if (!node.current) return;
        if (pressed) node.current.dataset.pressed = '';
        else delete node.current.dataset.pressed;
      },
      options,
    );
  }
  const press = machine.current;
  const handlers: PressHandlers<T> = {
    onPointerDown: (event) => { node.current = event.currentTarget; press.down(event); },
    onPointerMove: (event) => press.move(event),
    onPointerUp: () => press.up(),
    onPointerCancel: () => press.cancel(),
    onPointerLeave: () => press.leave(),
    onClick: (event) => { if (!press.click()) event.preventDefault(); },
  };
  // Acting on release: the click that would follow is suppressed, so it cannot land on whatever replaces the control.
  if (options.on === 'release') handlers.onTouchEnd = (event) => { if (event.cancelable) event.preventDefault(); };
  return handlers;
}

/** Resistance past a limit: travel keeps answering the finger, less and less. */
export function rubberBand(distance: number, range: number): number {
  return (distance * range * 0.55) / (range + 0.55 * distance);
}

/** Where a swiped row's detent sits, and where the action behind it is armed (a little before, where the magnet takes over). */
export const SWIPE_DETENT = 72;
export const SWIPE_ARM_AT = 64;

/**
 * Finger travel to row travel for a swipe row. Free up to 52px, then pulled
 * into the 72px detent, sticky across it, and rubber-banded past it.
 */
export function detentTravel(raw: number): number {
  const a = Math.abs(raw);
  let m: number;
  if (a <= 52) m = a;
  else if (a <= SWIPE_DETENT) { const t = (a - 52) / 20; m = 52 + 20 * (1 - (1 - t) ** 2); }
  else if (a <= 104) m = SWIPE_DETENT + (a - SWIPE_DETENT) * 0.1;
  else m = SWIPE_DETENT + 3.2 + rubberBand(a - 104, 90);
  return Math.sign(raw) * m;
}
