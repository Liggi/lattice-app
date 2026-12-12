/**
 * `/api/annotations`: notes the user pins on the Lattice screen, with their
 * screenshots, kept under `<configDir>/annotations/`.
 *
 * - `GET /` lists them newest first, with counts per status
 * - `POST /` saves one with its crop and full-screen PNGs
 * - `PATCH /:id` changes the note, status or linked session
 * - `DELETE /:id` removes it and its PNGs
 * - `GET /:id/image/:variant` serves a PNG (`crop` or `full`)
 * - `POST /fix-brief` returns the first message and working directory for a fix session
 * - `POST /launch-fix` marks annotations as being fixed in a session the page started
 *
 * The page starts the fix session itself through `POST /api/conv/create`, as
 * Feedback's "Address" does, so it runs through the one launch path.
 */

import path from 'node:path';
import fs from 'node:fs';
import { Router } from 'express';
import { asyncHandler } from '@/middleware/error-handler.js';
import { requireTrustedOrigin } from '@/middleware/trusted-origin.js';
import { configDirNow } from '@/utils/constants.js';
import { LatticeError } from '@/types/index.js';
import type { AnnotationFixBrief, AnnotationListResponse, CreateAnnotationRequest, LaunchFixResponse, UpdateAnnotationRequest } from '@/types/annotations.js';
import { AnnotationStore, isAnnotationId, isImageVariant } from '@/services/annotations/annotation-store.js';
import { buildFixPrompt, latticeSourceTarget } from '@/services/annotations/annotation-fix-prompt.js';
import { isFeatureOn } from '@/services/infrastructure/features.js';

function idsFrom(body: unknown): string[] {
  const ids = (body as { ids?: unknown } | undefined)?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === 'string' && isAnnotationId(id))) {
    throw new LatticeError('INVALID_ANNOTATION', 'ids must be a non-empty list of annotation ids', 400);
  }
  return [...new Set(ids as string[])];
}

/**
 * Screen annotations are opt-in (`features.screenAnnotations`). While they are
 * off the list reads as empty and every other call is refused, so nothing can
 * queue a note or start a fix from a page that shows no Annotate control.
 * Saved notes stay on disk and come back when the feature is turned on again.
 */
export function createAnnotationRoutes(
  store = new AnnotationStore(path.join(configDirNow(), 'annotations')),
  enabled: () => boolean = () => isFeatureOn('screenAnnotations'),
): Router {
  const router = Router();

  router.use((req, res, next) => {
    if (enabled()) { next(); return; }
    if (req.method === 'GET' && req.path === '/') {
      const counts = { open: 0, in_progress: 0, resolved: 0, dismissed: 0 };
      const body: AnnotationListResponse = { annotations: [], counts, defaultTarget: null, imagesDir: store.imagesDirectory() };
      res.json(body);
      return;
    }
    next(new LatticeError('ANNOTATIONS_OFF', 'Screen annotations are off. Turn them on in Settings → General', 403));
  });

  const found = (ids: string[]) => ids.map((id) => {
    const item = store.get(id);
    if (!item) throw new LatticeError('ANNOTATION_NOT_FOUND', `No annotation ${id}`, 404);
    return item;
  });

  router.get('/', asyncHandler(async (_req, res) => {
    const body: AnnotationListResponse = { annotations: store.list(), counts: store.counts(), defaultTarget: latticeSourceTarget(), imagesDir: store.imagesDirectory() };
    res.json(body);
  }));

  router.post('/', requireTrustedOrigin, asyncHandler(async (req, res) => {
    res.status(201).json({ annotation: store.create(req.body as CreateAnnotationRequest) });
  }));

  router.post('/fix-brief', asyncHandler(async (req, res) => {
    const items = found(idsFrom(req.body));
    const dirs = new Set(items.map((item) => item.target.workingDirectory));
    if (dirs.size > 1) {
      throw new LatticeError('INVALID_ANNOTATION', 'These notes go to different places; fix them in separate sessions', 400);
    }
    const brief: AnnotationFixBrief = {
      prompt: buildFixPrompt(items, (id, variant) => store.imagePath(id, variant)),
      workingDirectory: items[0].target.workingDirectory,
      ids: items.map((item) => item.id),
    };
    res.json(brief);
  }));

  router.post('/launch-fix', asyncHandler(async (req, res) => {
    const ids = idsFrom(req.body);
    const conversationId = (req.body as { conversationId?: unknown }).conversationId;
    if (typeof conversationId !== 'string' || !/^conv-[\w-]+$/.test(conversationId)) {
      throw new LatticeError('INVALID_ANNOTATION', 'conversationId must be the conv- id of the fix session', 400);
    }
    found(ids);
    const body: LaunchFixResponse = { conversationId, url: `/c/${conversationId}`, annotations: store.linkSession(ids, conversationId) };
    res.json(body);
  }));

  router.patch('/:id', asyncHandler(async (req, res) => {
    res.json({ annotation: store.update(req.params.id, req.body as UpdateAnnotationRequest) });
  }));

  router.delete('/:id', asyncHandler(async (req, res) => {
    if (!store.remove(req.params.id)) throw new LatticeError('ANNOTATION_NOT_FOUND', `No annotation ${req.params.id}`, 404);
    res.json({ ok: true });
  }));

  router.get('/:id/image/:variant', asyncHandler(async (req, res) => {
    const { id, variant } = req.params;
    if (!isAnnotationId(id) || !isImageVariant(variant)) throw new LatticeError('INVALID_ANNOTATION', 'Bad annotation id or image variant', 400);
    const file = store.imagePath(id, variant);
    if (!fs.existsSync(file)) throw new LatticeError('ANNOTATION_NOT_FOUND', `No ${variant} image for ${id}`, 404);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    fs.createReadStream(file).pipe(res);
  }));

  return router;
}
