import { sendClientTelemetry } from '../../services/client-telemetry';

// Enabled only on a diagnostic build. An already open tab also stops recording.
const until = Number(import.meta.env.VITE_SCROLL_TRACE_UNTIL);
type Cause = 'open' | 'wheel' | 'touch' | 'key' | 'scrollbar' | 'scroll' | 'resize'
  | 'history' | 'follow' | 'reading' | 'lost-row' | 'adjust' | 'adjusted' | 'jump' | 'unpark' | 'undone';

interface ScrollTrace {
  record(cause: Cause, drift?: number): void;
  stop(): void;
}

export function watchScroll(list: HTMLElement, following: () => boolean, streaming: () => boolean): ScrollTrace | undefined {
  if (!(Date.now() < until)) return;
  const opened = performance.now();
  const snapshot = (cause: Cause, drift?: number) => ({
    ms: Math.round(performance.now() - opened), cause,
    top: Math.round(list.scrollTop), height: list.scrollHeight, viewport: list.clientHeight, width: list.clientWidth,
    rows: list.firstElementChild?.childElementCount ?? 0,
    following: following(), streaming: streaming(), aligning: list.dataset.aligningJump !== undefined,
    parked: Math.round(-parseFloat((list.firstElementChild as HTMLElement | null)?.style.marginTop || '0')),
    drift: drift === undefined ? undefined : Math.round(drift),
  });
  type Sample = ReturnType<typeof snapshot>;
  const recent: Sample[] = [snapshot('open')];
  let pending: Sample[] | undefined;
  let timer: number | undefined;
  let firstInput = true;
  let triggeredAt = -Infinity;
  let reason = '';
  const flush = () => {
    window.clearTimeout(timer);
    if (!pending) return;
    // The server retains warnings. Debug-level telemetry is discarded on the mini.
    if (Date.now() < until) sendClientTelemetry({
      component: 'MessageList', event: 'scroll-trace', severity: 'warn',
      details: { reason, build: __GIT_HASH__, touch: navigator.maxTouchPoints > 0, samples: pending },
    });
    pending = undefined;
  };
  const hide = () => { if (document.hidden) flush(); };
  document.addEventListener('visibilitychange', hide);
  const record = (cause: Cause, drift?: number) => {
    if (Date.now() >= until) return;
    const last = recent[recent.length - 1];
    if ((cause === 'touch' || cause === 'wheel') && cause === last.cause && performance.now() - opened - last.ms < 80) return;
    const sample = snapshot(cause, drift);
    recent.push(sample);
    if (recent.length > 12) recent.shift();
    const input = cause === 'wheel' || cause === 'touch' || cause === 'key' || cause === 'scrollbar';
    const first = input && firstInput && sample.ms < 30000;
    if (input) firstInput = false;
    const limit = Math.max(100, sample.viewport / 3);
    const large = Math.abs(sample.top - last.top) >= limit ||
      Math.abs(sample.height - last.height) >= limit || Math.abs(drift ?? 0) >= limit;
    if (pending) {
      // Keep the lead-up to a large movement even during a long first swipe.
      if (large && reason === 'first-input') {
        reason = 'large-change';
        pending = recent.slice();
      } else {
        if (pending.length === 20) pending.splice(12, 1);
        pending.push(sample);
      }
    } else if (first || (large && (!firstInput || !sample.following) && sample.ms - triggeredAt > 1200)) {
      reason = large ? 'large-change' : 'first-input';
      triggeredAt = sample.ms;
      pending = recent.slice();
      timer = window.setTimeout(flush, 750);
    }
  };
  return { record, stop() { document.removeEventListener('visibilitychange', hide); flush(); } };
}
