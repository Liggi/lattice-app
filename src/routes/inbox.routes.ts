/**
 * `GET /api/inbox`: the cross-project Inbox (`types/inbox-feed.ts`). Reads
 * only local state, so it answers without waiting on git or GitHub.
 * `GET /api/inbox/decisions/history`: questions answered, dismissed or taken
 * down, for every open session or `?project=`.
 * `POST /api/inbox/dismiss` & `POST /api/inbox/restore`: dismiss or restore
 * alert items (`failed-run`) until their state changes.
 * `POST /api/inbox/plugin-sync`: asks an outside source's provider to read
 * its source again now, for the refresh mark on its heading.
 */

import { Router } from 'express';
import { asyncHandler } from '@/middleware/error-handler.js';
import { buildInboxFeed } from '@/services/sessions/inbox-feed.js';
import { readDecisionHistory, readInboxSources } from '@/services/sessions/inbox-feed-sources.js';
import { alertSignature, inboxDismissals } from '@/services/sessions/inbox-dismissals.js';
import { noteInboxChanged } from '@/services/sessions/session-status-changes.js';
import { findPluginInboxProvider } from '@/services/plugins/plugin-registry.js';

export function createInboxRoutes(): Router {
  const router = Router();
  router.get('/', asyncHandler(async (_req, res) => {
    res.json(buildInboxFeed(await readInboxSources()));
  }));

  router.get('/decisions/history', asyncHandler(async (req, res) => {
    res.json({ decisions: await readDecisionHistory(typeof req.query.project === 'string' ? req.query.project : undefined) });
  }));

  router.post('/dismiss', asyncHandler(async (req, res) => {
    const id = typeof (req.body as { id?: unknown } | undefined)?.id === 'string'
      ? (req.body as { id: string }).id.trim()
      : '';
    if (!id) {
      res.status(400).json({ error: 'id is required' });
      return;
    }
    const pluginMatch = /^plugin:([a-z0-9][a-z0-9-]*):(.+)$/.exec(id);
    if (pluginMatch) {
      const provider = findPluginInboxProvider(pluginMatch[1]);
      if (provider?.dismiss) {
        await provider.dismiss(pluginMatch[2]);
        noteInboxChanged(id);
        res.json({ ok: true, dismissed: true });
        return;
      }
    }
    const sources = await readInboxSources();
    const feed = buildInboxFeed({ ...sources, isDismissed: undefined });
    const item = feed.items.find((candidate) => candidate.id === id);
    const sig = item ? alertSignature(item) : null;
    if (sig) {
      inboxDismissals().dismiss(id, sig);
      noteInboxChanged(id);
    }
    res.json({ ok: true, dismissed: Boolean(sig) });
  }));

  router.post('/restore', asyncHandler(async (req, res) => {
    const id = typeof (req.body as { id?: unknown } | undefined)?.id === 'string'
      ? (req.body as { id: string }).id.trim()
      : '';
    if (!id) {
      res.status(400).json({ error: 'id is required' });
      return;
    }
    const restored = inboxDismissals().restore(id);
    if (restored) noteInboxChanged(id);
    res.json({ ok: true, restored });
  }));

  router.post('/plugin-action', asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as { pluginId?: unknown; itemId?: unknown; optionId?: unknown; note?: unknown };
    const pluginId = typeof body.pluginId === 'string' ? body.pluginId.trim() : '';
    const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
    const optionId = typeof body.optionId === 'string' ? body.optionId.trim() : '';
    const note = typeof body.note === 'string' ? body.note.trim() : undefined;
    if (!pluginId || !itemId || !optionId) {
      res.status(400).json({ error: 'pluginId, itemId, and optionId are required' });
      return;
    }
    const provider = findPluginInboxProvider(pluginId);
    if (!provider) {
      res.status(404).json({ error: `No Inbox provider for plugin "${pluginId}"` });
      return;
    }
    if (optionId === 'reply' && !note) {
      res.status(400).json({ error: 'Write a reply before sending it' });
      return;
    }
    try {
      await provider.act(itemId, optionId, note);
    } catch (error) {
      // The provider's own words reach the card, which stays open.
      res.status(502).json({ error: error instanceof Error && error.message ? error.message : `The ${pluginId} plugin could not do that` });
      return;
    }
    noteInboxChanged(itemId);
    res.json({ ok: true });
  }));

  router.post('/plugin-sync', asyncHandler(async (req, res) => {
    const raw = (req.body as { pluginId?: unknown } | undefined)?.pluginId;
    const pluginId = typeof raw === 'string' ? raw.trim() : '';
    if (!/^[a-z0-9][a-z0-9-]*$/.test(pluginId)) {
      res.status(400).json({ error: 'pluginId is required' });
      return;
    }
    const provider = findPluginInboxProvider(pluginId);
    if (!provider) {
      res.status(404).json({ error: `No Inbox provider for plugin "${pluginId}"` });
      return;
    }
    try {
      await provider.sync?.();
    } catch (error) {
      res.status(502).json({ error: error instanceof Error && error.message ? error.message : `The ${pluginId} plugin could not sync` });
      return;
    }
    res.json({ ok: true });
  }));

  return router;
}
