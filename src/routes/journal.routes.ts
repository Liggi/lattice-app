/** Who has a journal in a project, and what writing them has cost today (types/journal.ts). */
import { Router } from 'express';
import { requireTrustedOrigin } from '../middleware/trusted-origin.js';
import { journalOwners, journalUsage } from '../services/sessions/journal.js';
import { viewerOf } from '../services/sessions/knowledge.js';

export function createJournalRoutes(): Router {
  const router = Router();
  router.get('/usage', requireTrustedOrigin, (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(journalUsage());
  });
  router.get('/people', (req, res) => {
    const viewer = viewerOf(typeof req.query.from === 'string' ? req.query.from : '');
    if (viewer) res.json({ people: journalOwners(viewer) });
    else res.status(404).json({ error: 'There is no such conversation.' });
  });
  return router;
}
