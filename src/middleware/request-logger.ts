import { performance } from 'node:perf_hooks';
import { Response, NextFunction } from 'express';
import { RequestWithRequestId } from '@/types/express.js';
import { noteRequestWork } from '@/services/infrastructure/request-work.js';

export function requestLogger(req: RequestWithRequestId, res: Response, next: NextFunction): void {
  const requestId = Math.random().toString(36).substring(7);
  req.requestId = requestId;
  const startedAt = performance.now();
  try {
    next();
  } finally {
    // next() returns at the handler's first await, so this is time nothing else could run.
    noteRequestWork(`${req.method} ${req.originalUrl.split('?')[0]}`, performance.now() - startedAt);
  }
}
