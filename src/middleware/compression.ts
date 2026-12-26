import compression from 'compression';
import type { RequestHandler } from 'express';

/**
 * Compresses text responses. Lattice is mostly read on a phone over Tailscale,
 * whose proxy passes bodies through as they are: opening the app after a
 * deploy sent 6MB, and a project's panel 0.6-1.1MB of JSON.
 *
 * Event streams are left alone, since a compressor holds small writes back.
 */
export function createCompressionMiddleware(): RequestHandler {
  return compression({
    filter: (req, res) => {
      const type = res.getHeader('Content-Type');
      if (typeof type === 'string' && type.startsWith('text/event-stream')) return false;
      return compression.filter(req, res);
    },
  });
}
