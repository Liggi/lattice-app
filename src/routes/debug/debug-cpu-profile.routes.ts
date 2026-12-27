/**
 * A CPU profile of this server, recorded in-process.
 *
 * The event-loop monitor says the loop was blocked, not what blocked it. This
 * records a V8 sampling profile over the next `seconds` and writes it to the
 * log directory, where a long block shows up as the function that held the
 * thread. No inspector port is opened: it uses `node:inspector` in-process.
 *
 *   POST /api/debug/cpu-profile  { seconds?: number }  202 { file, seconds }
 */

import fs from 'node:fs';
import path from 'node:path';
import { Session } from 'node:inspector/promises';
import { Router } from 'express';
import { createLogger } from '../../services/infrastructure/logger.js';
import { LATTICE_LOG_DIR } from '../../services/infrastructure/structured-log-files.js';

const logger = createLogger('CpuProfile');

const DEFAULT_SECONDS = 120;
const MAX_SECONDS = 600;

let recording: string | null = null;

async function record(file: string, seconds: number): Promise<void> {
  const session = new Session();
  session.connect();
  try {
    await session.post('Profiler.enable');
    await session.post('Profiler.setSamplingInterval', { interval: 1000 });
    await session.post('Profiler.start');
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    const { profile } = await session.post('Profiler.stop');
    await fs.promises.writeFile(file, JSON.stringify(profile));
    logger.info('CPU profile written', { file, seconds });
  } finally {
    session.disconnect();
  }
}

export function createDebugCpuProfileRoutes(): Router {
  const router = Router();

  router.post('/cpu-profile', (req, res) => {
    if (recording) {
      res.status(409).json({ error: 'already_recording', file: recording });
      return;
    }
    const requested = Number((req.body as { seconds?: unknown } | undefined)?.seconds ?? DEFAULT_SECONDS);
    if (!Number.isFinite(requested) || requested <= 0 || requested > MAX_SECONDS) {
      res.status(400).json({ error: 'invalid_seconds', max: MAX_SECONDS });
      return;
    }
    const file = path.join(LATTICE_LOG_DIR, `cpu-${new Date().toISOString().replace(/[:.]/g, '-')}.cpuprofile`);
    recording = file;
    record(file, requested)
      .catch((err) => logger.error('CPU profile failed', { file, error: err instanceof Error ? err.message : String(err) }))
      .finally(() => { recording = null; });
    res.status(202).json({ file, seconds: requested });
  });

  return router;
}
