/**
 * Acts once on what a browser sent once. When a connection drops after a send
 * has gone out, Chromium quietly sends the same POST again, and Lattice made a
 * second session or gave the agent the message twice (found 24 Dec 2026). The
 * page puts an id on each send (src/web/sends-once.ts) and the browser's repeat
 * carries it: only the first is acted on, and a repeat gets the first's answer,
 * waiting for it if need be. A second send of the same words has its own id.
 *
 * WebKit gives up instead, and the page called a send failed that had gone
 * through; it can ask for the answer it lost at /api/sends/<id>.
 *
 * A restart forgets every send, so a repeat that reaches the restarted server is
 * acted on again.
 */

import { Router } from 'express';
import type { Response } from 'express';
import { createLogger } from '@/services/infrastructure/logger.js';

const logger = createLogger('SendOnce');

interface Answer { status: number; body: unknown }

const SENDS = [
  '/api/conv/create',
  '/api/conv/:conversationId/resume',
  '/api/harness/:sessionId/start',
  '/api/harness/:sessionId/send',
];

/**
 * How long an answer is kept once given. A browser repeats a send, or the page
 * asks about it, as soon as it sees the connection is gone; this leaves time for
 * one that went quiet to be noticed, and is well past the 65 s the page gives a
 * new session. Without a limit every answer would stay for the server's lifetime.
 */
const KEPT_MS = 10 * 60_000;

export function createSendOnce(): Router {
  const answers = new Map<string, Promise<Answer>>();
  // With the path, so that an id only ever gets the answer of the send it was put on.
  const key = (path: string, id: string): string => `${path} ${id}`;
  const router = Router();

  router.get('/api/sends/:id', (req, res, next) => {
    const first = answers.get(key(String(req.query.path), req.params.id));
    if (!first) {
      next();
      return;
    }
    logger.info('A page lost the answer to a send and asked for it');
    void first.then(({ status, body }) => res.status(status).json(body));
  });

  router.post(SENDS, (req, res, next) => {
    const id = req.get('X-Lattice-Send-Id');
    if (!id) {
      next();
      return;
    }
    const send = key(req.path, id);
    const first = answers.get(send);
    if (first) {
      logger.info('A browser repeated a send; answered with the first result', { route: req.path.split('/').pop() });
      void first.then(({ status, body }) => res.status(status).json(body));
      return;
    }
    // These routes answer with res.json, refusals and thrown errors included,
    // whether or not the connection is still there to take it.
    answers.set(send, new Promise((resolve) => {
      const json = res.json.bind(res) as Response['json'];
      res.json = (body: unknown) => {
        resolve({ status: res.statusCode, body });
        setTimeout(() => answers.delete(send), KEPT_MS).unref();
        return json(body);
      };
    }));
    next();
  });

  return router;
}
