/**
 * What the agent in a conversation keeps and goes back to (`lattice session
 * learn` and `recall`, services/sessions/practice.ts). Reading, correcting and
 * forgetting for the user is under /api/characters.
 */
import { Router } from 'express';
import { changeItem, everyonesHere, learnLesson, recall, type ItemChange } from '@/services/sessions/practice.js';
import { ConversationService } from '@/services/sessions/conversation-service.js';
import { ITEM_KINDS, ITEM_SCOPES, type ItemKind, type ItemScope } from '@/types/character.js';

export function createPracticeRoutes(): Router {
  const router = Router();
  const NOT_THEIRS = 'there is nothing with that id that you can read from this session; `lattice session recall <conv>` lists what you have';

  router.param('conv', (req, res, next, conv: string) => {
    if (ConversationService.getInstance().getConversation(conv)) next();
    else res.status(404).json({ error: `No conversation ${conv}` });
  });

  router.get('/:conv/items', (req, res) => {
    // The query parser has made a number of it (middleware/query-parser.ts).
    res.json(Number(req.query.everyone) === 1 ? { items: everyonesHere(req.params.conv) } : recall(req.params.conv) ?? { items: [] });
  });

  router.post('/:conv/items', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = (key: string): string | undefined => (typeof body[key] === 'string' && body[key].trim() ? body[key].trim() : undefined);
    // Sessions already running were told to keep a `check`, which is now what the user wanted of one piece of work.
    const kind = (text('kind') === 'check' ? 'preference' : text('kind')) as ItemKind | undefined, scope = text('scope') as ItemScope | undefined, what = text('text');
    if (!kind || !ITEM_KINDS.includes(kind) || !what) {
      res.status(400).json({ error: `a kind (${ITEM_KINDS.join(', ')}) and text are needed` });
      return;
    }
    if (scope && !ITEM_SCOPES.includes(scope)) {
      res.status(400).json({ error: `scope is one of ${ITEM_SCOPES.join(', ')}` });
      return;
    }
    const outcome = learnLesson(req.params.conv, { kind, text: what, scope, because: text('because'), reference: text('reference'), messageId: text('messageId'), said: text('said'), lasting: body.lasting === true, replaces: text('replaces') });
    if (outcome.status === 'refused') res.status(422).json({ error: outcome.reason, code: outcome.code });
    else res.json(outcome);
  });

  router.post('/:conv/items/:id/open', (req, res) => {
    const found = recall(req.params.conv, req.params.id);
    if (found) res.json(found);
    else res.status(404).json({ error: NOT_THEIRS });
  });

  router.post('/:conv/items/:id', (req, res) => {
    const { do: what, because, messageId, replacedBy } = (req.body ?? {}) as Record<string, unknown>;
    const change: ItemChange | null = what === 'used' ? { do: 'used' }
      : what === 'again' ? { do: 'again', ...(typeof messageId === 'string' && messageId ? { messageId } : {}) }
      : what === 'retire' && typeof because === 'string' && because.trim() ? { do: 'retire', because: because.trim(), ...(typeof replacedBy === 'string' && replacedBy ? { replacedBy } : {}) } : null;
    if (!change) {
      res.status(400).json({ error: 'do is used, again, or retire with a because' });
      return;
    }
    const item = changeItem(req.params.conv, req.params.id, change);
    if (item === 'kept') res.status(409).json({ error: 'it stays as it is: the user put it in these words, it is from another project, or the one replacing it is not yours. If you think it is wrong, tell them' });
    else if (item) res.json({ item });
    else res.status(404).json({ error: NOT_THEIRS });
  });

  return router;
}
