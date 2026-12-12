/**
 * GET /api/search?q=…&limit=… — past work matching what the reader typed in
 * the palette: messages, replies and their screenshot captions, worker
 * reports, and project decisions and findings, from the local search index.
 * Only conversations the reader's own lists show are searched (see
 * search-index.ts), and `coverage` says whether older history is still being
 * indexed.
 */

import { Router } from 'express';
import { asyncHandler } from '@/middleware/error-handler.js';
import { historySearchOn, readNote, searchPastWork } from '@/services/search/search-index-service.js';

/** More rows than the palette has room for is work nobody reads. */
const MAX_LIMIT = 30;

export function createSearchRoutes(): Router {
  const router = Router();
  router.get('/', asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 1), MAX_LIMIT);
    if (q.length < 2) {
      res.json({ hits: [], coverage: null, enabled: historySearchOn() });
      return;
    }
    res.json(searchPastWork(q, limit));
  }));
  // GET /api/search/note/:conversationId/:seq — one project decision or
  // finding, whole, for the palette's detail view; 404 once it is hidden or gone.
  router.get('/note/:conversationId/:seq', asyncHandler(async (req, res) => {
    const note = readNote(req.params.conversationId, Number(req.params.seq));
    if (note === 'unavailable') {
      res.status(503).json({ error: 'Search is not available right now' });
      return;
    }
    if (!note) {
      res.status(404).json({ error: 'That note is no longer available' });
      return;
    }
    res.json(note);
  }));
  return router;
}
