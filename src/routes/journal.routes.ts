/** What writing characters' journals has cost today (types/journal.ts). */
import { Router } from 'express';
import { requireTrustedOrigin } from '../middleware/trusted-origin.js';
import { journalUsage } from '../services/sessions/journal.js';

export function createJournalRoutes(): Router {
  const router = Router();
  router.get('/usage', requireTrustedOrigin, (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(journalUsage());
  });
  return router;
}
