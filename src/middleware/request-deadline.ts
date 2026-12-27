import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Node's own limit on receiving a request, kept for everything but uploads. */
const REQUEST_MS = 5 * 60 * 1000;
/**
 * An upload may be up to 1 GB, from a phone. This lets one of that size finish at
 * about 1.2 Mbit/s, and ends one that is kept open by a trickle of bytes.
 * One that goes quiet is ended much sooner, by receiveUpload.
 */
const UPLOAD_MS = 2 * 60 * 60 * 1000;

/**
 * Ends a request whose body has not all arrived in time. Node's limit
 * (`server.requestTimeout`) is one number for every route, so the server turns
 * that off and this takes its place. Node still limits how long headers take.
 */
export function createRequestDeadline({ requestMs = REQUEST_MS, uploadMs = UPLOAD_MS } = {}): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (req.headers['content-length'] !== undefined || req.headers['transfer-encoding'] !== undefined) {
      const isUpload = req.method === 'POST' && /^\/api\/attachment-uploads\/?$/i.test(req.path);
      const timer = setTimeout(() => { if (!req.complete) req.socket.destroy(); }, isUpload ? uploadMs : requestMs);
      timer.unref();
      req.once('close', () => clearTimeout(timer));
    }
    next();
  };
}
