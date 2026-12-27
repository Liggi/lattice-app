/**
 * Event Loop Lag Monitor
 *
 * Detects when the Node.js event loop is blocked for longer than a threshold.
 * Uses a simple setInterval approach: if the callback fires significantly later
 * than expected, the event loop was blocked during that interval.
 *
 * This is lightweight (~0.01% CPU) and catches the exact symptom we care about:
 * the event loop being unavailable to process SSE events and API requests.
 */

import { createLogger } from './logger.js';
import { takeRequestWork } from './request-work.js';

const logger = createLogger('EventLoopMonitor');

const CHECK_INTERVAL_MS = 200;
const WARN_THRESHOLD_MS = 500;
const ERROR_THRESHOLD_MS = 2000;

let interval: NodeJS.Timeout | null = null;
let lastCheck = 0;
let lagCount = 0;
let maxLagMs = 0;
let stalls = { freezes: 0, frozenMs: 0, longestMs: 0 };

/** How long the server was held up since this was last called, counting only what is worth a warning. */
export function takeStalls(): typeof stalls {
  const taken = stalls;
  stalls = { freezes: 0, frozenMs: 0, longestMs: 0 };
  return taken;
}

export function startEventLoopMonitor(): void {
  if (interval) return;

  lastCheck = Date.now();
  lagCount = 0;
  maxLagMs = 0;

  interval = setInterval(() => {
    const now = Date.now();
    const elapsed = now - lastCheck;
    const lag = elapsed - CHECK_INTERVAL_MS;
    lastCheck = now;
    const requests = takeRequestWork();
    if (lag > WARN_THRESHOLD_MS) stalls = { freezes: stalls.freezes + 1, frozenMs: stalls.frozenMs + lag, longestMs: Math.max(stalls.longestMs, lag) };

    if (lag > ERROR_THRESHOLD_MS) {
      lagCount++;
      if (lag > maxLagMs) maxLagMs = lag;
      logger.error(`Event loop blocked for ${lag}ms (check interval ${CHECK_INTERVAL_MS}ms, elapsed ${elapsed}ms)`, {
        lagMs: lag,
        elapsedMs: elapsed,
        lagCount,
        maxLagMs,
        requests,
      });
    } else if (lag > WARN_THRESHOLD_MS) {
      lagCount++;
      if (lag > maxLagMs) maxLagMs = lag;
      logger.warn(`Event loop lag: ${lag}ms (check interval ${CHECK_INTERVAL_MS}ms, elapsed ${elapsed}ms)`, {
        lagMs: lag,
        elapsedMs: elapsed,
        lagCount,
        maxLagMs,
        requests,
      });
    }
  }, CHECK_INTERVAL_MS);

  // Don't let the monitor prevent process exit
  interval.unref();

  logger.info('Event loop monitor started', {
    checkIntervalMs: CHECK_INTERVAL_MS,
    warnThresholdMs: WARN_THRESHOLD_MS,
    errorThresholdMs: ERROR_THRESHOLD_MS,
  });
}

export function stopEventLoopMonitor(): void {
  if (interval) {
    clearInterval(interval);
    interval = null;
    logger.info('Event loop monitor stopped', { lagCount, maxLagMs });
  }
}
