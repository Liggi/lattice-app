/**
 * Where a server start spends its time, from this process's launch to the
 * moment it can answer a request. A step is named when it ends and claims all
 * the time since the one before it, so the steps add up to the whole and a slow
 * part always shows up under some name. Logged once, when the server listens.
 */

import { performance } from 'node:perf_hooks';
import { createLogger } from '../services/infrastructure/logger.js';

const logger = createLogger('StartupTiming');

const stepsMs: Record<string, number> = {};
// performance.now() counts from the launch of the process.
let stepStartedAt = 0;
let listening = false;

/** Name the step that ends here. */
export function startupStep(name: string): void {
  if (listening) return;
  const now = performance.now();
  stepsMs[name] = (stepsMs[name] ?? 0) + Math.round(now - stepStartedAt);
  stepStartedAt = now;
}

/** The server listens: log what the start came to. */
export function startupListening(): void {
  if (listening) return;
  startupStep('listen');
  listening = true;
  logger.info('Server startup timing', { totalMs: Math.round(stepStartedAt), stepsMs });
}
