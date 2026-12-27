/**
 * `/api/characters`: all there is to say of one character, what is in the
 * things they carry, and the user putting it right or having it forgotten.
 * Every call says which conversation it is `from`, and gets only what may be
 * read there (services/sessions/knowledge.ts).
 */
import { Router, type Request, type Response } from 'express';
import { asyncHandler } from '@/middleware/error-handler.js';
import { requireTrustedOrigin } from '@/middleware/trusted-origin.js';
import { bookOf, forget, learnedBy, restore } from '@/services/sessions/character-book.js';
import { experienceOf } from '@/services/sessions/experience.js';
import { isJournalId } from '@/services/sessions/journal.js';
import { correct, itemsFor, material, tell, viewerOf } from '@/services/sessions/knowledge.js';
import { rewriteGist, writeGists } from '@/services/sessions/note-gists.js';
import { rename } from '@/services/sessions/people.js';
import { hasSecret } from '@/services/sessions/reference-files.js';
import type { ItemScope } from '@/types/character.js';

const from = (req: Request): string => (typeof req.query.from === 'string' ? req.query.from : '');
const missing = (res: Response): void => { res.status(404).json({ error: 'There is nobody by that id to read about from this conversation.' }); };
const gone = (res: Response): void => { res.status(404).json({ error: 'It isn’t here any more.' }); };

function offsetIn(req: Request, res: Response): number | null {
  const offset = Number(req.query.offset ?? 0);
  if (Number.isInteger(offset) && offset >= 0) return offset;
  res.status(400).json({ error: 'offset must be a whole number' });
  return null;
}

export function createCharacterRoutes(): Router {
  const router = Router();
  const answer = (req: Request, res: Response): void => {
    const book = bookOf(req.params.characterId, from(req));
    if (book) res.json({ book });
    else missing(res);
  };
  /** The item has to be this person's. */
  const theirs = (req: Request): boolean => itemsFor(req.params.characterId, from(req), { limit: 1, ids: [req.params.itemId] }).length === 1;

  router.get('/:characterId', asyncHandler(async (req, res) => { answer(req, res); }));

  router.get('/:characterId/items', asyncHandler(async (req, res) => {
    const offset = offsetIn(req, res);
    if (offset === null) return;
    const learned = learnedBy(req.params.characterId, from(req), offset);
    if (learned) res.json(learned);
    else missing(res);
  }));

  router.get('/:characterId/experience', asyncHandler(async (req, res) => {
    const offset = offsetIn(req, res), viewer = viewerOf(from(req));
    if (offset === null) return;
    if (!viewer || !bookOf(req.params.characterId, from(req))) { missing(res); return; }
    const { total, entries } = experienceOf(req.params.characterId, viewer, offset).experience;
    res.json({ total, entries });
  }));

  router.patch('/:characterId', requireTrustedOrigin, asyncHandler(async (req, res) => {
    const { name } = (req.body ?? {}) as { name?: unknown }, given = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
    if (!given || hasSecret(given)) { res.status(400).json({ error: 'Send the name to give them.' }); return; }
    const viewer = viewerOf(from(req));
    if (!viewer || !bookOf(req.params.characterId, from(req))) { missing(res); return; }
    if (rename(req.params.characterId, given)) {
      tell(viewer);
      answer(req, res);
    } else res.status(409).json({ error: `Somebody else is called ${given}.` });
  }));

  router.get('/:characterId/items/:itemId/material', asyncHandler(async (req, res) => {
    const held = theirs(req) ? material(req.params.itemId, from(req)) : null;
    if (held) res.json(held);
    else gone(res);
  }));

  router.patch('/:characterId/items/:itemId', requireTrustedOrigin, asyncHandler(async (req, res) => {
    const { text, scope, lasting } = (req.body ?? {}) as { text?: unknown; scope?: unknown; lasting?: unknown };
    if ((text !== undefined && typeof text !== 'string') || (lasting !== undefined && typeof lasting !== 'boolean') || (text === undefined && scope === undefined && lasting === undefined)) {
      res.status(400).json({ error: 'Send text, scope or lasting.' });
      return;
    }
    if (!theirs(req)) { gone(res); return; }
    const result = correct(req.params.itemId, from(req), { text, lasting, ...(scope !== undefined && { scope: scope as ItemScope }) });
    if (result.ok) {
      void writeGists(req.params.itemId);
      answer(req, res);
    }
    else res.status(result.code === 'not-found' ? 404 : 400).json({ error: result.reason });
  }));

  /** Sums this one note up again. `written` is false when it couldn't be, and then `gist` is the one it had. */
  router.post('/:characterId/items/:itemId/gist', requireTrustedOrigin, asyncHandler(async (req, res) => {
    if (!theirs(req)) { gone(res); return; }
    const written = await rewriteGist(req.params.itemId);
    const [item] = itemsFor(req.params.characterId, from(req), { limit: 1, ids: [req.params.itemId] });
    if (item) res.json({ written, gist: item.gist });
    else gone(res);
  }));

  router.delete('/:characterId/items/:itemId', requireTrustedOrigin, asyncHandler(async (req, res) => {
    const { characterId, itemId } = req.params;
    const book = bookOf(characterId, from(req));
    const result = itemId.startsWith('t:') || isJournalId(itemId) || theirs(req) ? forget(characterId, itemId, from(req)) : 'not-found';
    if (result === 'forgotten') res.json({ book: bookOf(characterId, from(req)) ?? { ...book!, learned: { total: 0, entries: [] }, belongings: [], used: null } });
    else if (result === 'elsewhere') res.status(409).json({ error: 'This can only be forgotten in the project it is from.' });
    else gone(res);
  }));

  router.post('/:characterId/items/:itemId/restore', requireTrustedOrigin, asyncHandler(async (req, res) => {
    if (restore(req.params.characterId, req.params.itemId, from(req))) answer(req, res);
    else gone(res);
  }));

  return router;
}
