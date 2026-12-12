/**
 * One light haptic tick, where the device has one. Android has
 * `navigator.vibrate`. Safari on iOS has no haptics API, but gives a system
 * tick when a native `<input type="checkbox" switch>` is toggled (iOS 17.4+),
 * so a hidden one is clicked through its label and removed again. It lives in
 * `<head>`, so it never takes part in layout.
 *
 * Asked for only on touch screens, and a no-op everywhere a tick cannot
 * happen. Whether iOS honours a tick asked for mid-drag rather than on a tap
 * is the system's call; callers should not depend on it.
 */

let enabled = true;

/** Turns ticks off (or back on) for the whole page. */
export function setHapticsEnabled(next: boolean): void {
  enabled = next;
}

function touchScreen(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches;
}

function clickHiddenSwitch(): void {
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  label.appendChild(input);
  document.head.appendChild(label);
  label.click();
  label.remove();
}

/** Asks for one tick. */
export function tick(): void {
  if (!enabled || typeof document === 'undefined' || !touchScreen()) return;
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(8);
    else clickHiddenSwitch();
  } catch { /* not allowed here */ }
}
