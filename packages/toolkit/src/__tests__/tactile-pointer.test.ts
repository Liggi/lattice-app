// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachDrag, createPress, detentTravel, PRESS_SLOP, SWIPE_DETENT, type DragEnd, type DragOptions } from '../tactile/pointer.js';
import { sheetLeaves } from '../tactile/sheet.js';

function pointer(type: string, x: number, y: number, pointerType = 'touch'): PointerEvent {
  return new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType, isPrimary: true, button: 0, bubbles: true });
}

/** A surface wired with `attachDrag`, recording what it was told. */
function surface(options: Partial<DragOptions> & Pick<DragOptions, 'axis'>) {
  const node = document.createElement('div');
  document.body.appendChild(node);
  const moves: number[] = [];
  const ends: DragEnd[] = [];
  let arms = 0;
  const detach = attachDrag(node, () => ({
    ...options,
    onArm: () => { arms += 1; },
    onMove: (sample) => { moves.push(options.axis === 'y' ? sample.dy : sample.dx); },
    onEnd: (end) => { ends.push(end); },
  }));
  return {
    node, moves, ends,
    arms: () => arms,
    down: (x: number, y: number, pointerType?: string) => node.dispatchEvent(pointer('pointerdown', x, y, pointerType)),
    move: (x: number, y: number) => window.dispatchEvent(pointer('pointermove', x, y)),
    up: (x: number, y: number) => window.dispatchEvent(pointer('pointerup', x, y)),
    cancel: (x: number, y: number) => window.dispatchEvent(pointer('pointercancel', x, y)),
    detach,
  };
}

describe('attachDrag', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

  it('owns a horizontal drag once it passes the axis lock, measured from where it was decided', () => {
    const s = surface({ axis: 'x', lock: 8 });
    s.down(100, 100);
    s.move(105, 101);
    expect(s.arms()).toBe(0);
    s.move(112, 102);
    expect(s.arms()).toBe(1);
    s.move(150, 103);
    expect(s.moves).toEqual([0, 38]);
    s.up(150, 103);
    expect(s.ends).toHaveLength(1);
    expect(s.ends[0]).toMatchObject({ armed: true, cancelled: false, tap: false, dx: 38 });
  });

  it('leaves a vertical drag on a horizontal surface to the page, and ignores the rest of that press', () => {
    const s = surface({ axis: 'x', lock: 8 });
    s.down(100, 100);
    s.move(102, 120);
    expect(s.ends).toHaveLength(1);
    expect(s.ends[0]).toMatchObject({ armed: false, cancelled: true, tap: false });
    s.move(180, 125);
    s.up(180, 125);
    expect(s.arms()).toBe(0);
    expect(s.moves).toEqual([]);
    expect(s.ends).toHaveLength(1);
  });

  it('reports a press released in place as a tap', () => {
    const s = surface({ axis: 'x', lock: 8 });
    s.down(100, 100);
    s.up(101, 100);
    expect(s.ends[0]).toMatchObject({ armed: false, cancelled: false, tap: true });
  });

  it('with a hold, a finger that moves past the slop before the hold is scrolling, not pressing', () => {
    const s = surface({ axis: 'y', holdMs: 135 });
    s.down(100, 100);
    s.move(100, 100 + PRESS_SLOP + 1);
    expect(s.ends[0]).toMatchObject({ armed: false, cancelled: true });
    vi.advanceTimersByTime(200);
    expect(s.arms()).toBe(0);
  });

  it('with a hold, a finger that rests owns the gesture and can then slide', () => {
    const s = surface({ axis: 'y', holdMs: 135 });
    s.down(100, 100);
    s.move(102, 103);
    vi.advanceTimersByTime(135);
    expect(s.arms()).toBe(1);
    s.move(100, 160);
    s.up(100, 160);
    expect(s.moves).toEqual([60]);
    expect(s.ends[0]).toMatchObject({ armed: true, cancelled: false, tap: false });
  });

  it('with a hold, a mouse owns the gesture at once', () => {
    const s = surface({ axis: 'y', holdMs: 135 });
    s.down(100, 100, 'mouse');
    expect(s.arms()).toBe(1);
  });

  it('ends as cancelled when the browser takes the pointer', () => {
    const s = surface({ axis: 'x', lock: 8 });
    s.down(100, 100);
    s.move(130, 100);
    s.cancel(130, 100);
    expect(s.ends[0]).toMatchObject({ armed: true, cancelled: true, tap: false });
  });

  it('stops listening once detached', () => {
    const s = surface({ axis: 'x', lock: 8 });
    s.detach();
    s.down(100, 100);
    s.up(100, 100);
    expect(s.ends).toEqual([]);
  });
});

describe('createPress', () => {
  const at = (x: number, y: number) => ({ clientX: x, clientY: y, pointerType: 'touch', button: 0 });

  it('acts on the click of a press that stayed put', () => {
    const onPress = vi.fn();
    const marks: boolean[] = [];
    const press = createPress(onPress, (pressed) => marks.push(pressed));
    press.down(at(10, 10));
    press.move(at(14, 12));
    press.up();
    expect(press.click()).toBe(true);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(marks[0]).toBe(true);
    expect(marks[marks.length - 1]).toBe(false);
  });

  it('withdraws a press that slides past the slop: its click does nothing', () => {
    const onPress = vi.fn();
    const press = createPress(onPress, () => {});
    press.down(at(10, 10));
    press.move(at(10 + PRESS_SLOP + 1, 10));
    press.up();
    expect(press.click()).toBe(false);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('withdraws a press whose finger leaves the control while down, but not one that leaves after lifting', () => {
    const onPress = vi.fn();
    const press = createPress(onPress, () => {});
    press.down(at(10, 10));
    press.leave();
    press.up();
    expect(press.click()).toBe(false);

    press.down(at(10, 10));
    press.up();
    press.leave();
    expect(press.click()).toBe(true);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('withdraws a press the browser cancelled', () => {
    const onPress = vi.fn();
    const press = createPress(onPress, () => {});
    press.down(at(10, 10));
    press.cancel();
    expect(press.click()).toBe(false);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('counts a click with no pointer behind it, which is the keyboard', () => {
    const onPress = vi.fn();
    const press = createPress(onPress, () => {});
    expect(press.click()).toBe(true);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('in release mode acts once on the release, not again on the click that follows, and never after sliding off', () => {
    const onPress = vi.fn();
    const press = createPress(onPress, () => {}, { on: 'release' });
    press.down(at(10, 10));
    press.up();
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(press.click()).toBe(false);
    expect(onPress).toHaveBeenCalledTimes(1);

    press.down(at(10, 10));
    press.move(at(40, 10));
    press.up();
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('swipe and sheet thresholds', () => {
  it('follows the finger up to 52px, holds near the 72px detent, and resists past it', () => {
    expect(detentTravel(30)).toBe(30);
    expect(detentTravel(-30)).toBe(-30);
    expect(detentTravel(SWIPE_DETENT)).toBe(SWIPE_DETENT);
    expect(detentTravel(100)).toBeLessThan(SWIPE_DETENT + 4);
    expect(detentTravel(400)).toBeLessThan(160);
  });

  it('dismisses a sheet on a flick down or a drag past 40%, and never while it is moving back up', () => {
    expect(sheetLeaves(20, 0.8, 400)).toBe(true);
    expect(sheetLeaves(200, 0, 400)).toBe(true);
    expect(sheetLeaves(100, 0.1, 400)).toBe(false);
    expect(sheetLeaves(300, -0.4, 400)).toBe(false);
  });
});
