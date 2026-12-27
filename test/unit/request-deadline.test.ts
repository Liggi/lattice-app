/**
 * A request's body has 5 minutes to arrive, an attachment upload longer, and an
 * upload that stalls or is cut off leaves nothing on disk. Run over real
 * connections with short limits.
 */
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createRequestDeadline } from '../../src/middleware/request-deadline.js';
import { receiveUpload, uploadsDir } from '../../src/services/sessions/large-attached-files.js';

let dir: string;
let server: http.Server;

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'request-deadline-')); });
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((closed) => { server.close(closed); });
  fs.rmSync(dir, { recursive: true, force: true });
});

async function listen(limits: { requestMs: number; uploadMs: number; stallMs: number }): Promise<void> {
  const app = express();
  app.use(createRequestDeadline(limits));
  app.post('/api/attachment-uploads', (req, res) => {
    receiveUpload(req, { configDir: dir, stallMs: limits.stallMs }).then((saved) => res.json(saved), () => res.status(500).end());
  });
  // Answers at once, without reading what it was sent.
  app.post('/unread', (_req, res) => { res.json({}); });
  app.put('/api/attachment-uploads', (_req, res) => { res.json({}); });
  app.post('/other', express.raw({ type: () => true }), (_req, res) => { res.json({}); });
  server = app.listen(0, '127.0.0.1');
  server.requestTimeout = 0;
  await new Promise((ready) => { server.once('listening', ready); });
}

/** Sends a byte every 20 ms, `count` in all or until `stopAfter`, and says how the connection ended. */
function send(route: string, count: number, stopAfter = count, hangUp = false, method = 'POST'): Promise<number | 'cut off'> {
  return new Promise((resolve) => {
    let status: number | undefined, sent = 0;
    const request = http.request({ port: (server.address() as AddressInfo).port, path: route, method, headers: { 'Content-Length': count, 'Content-Type': 'application/octet-stream' } }, (response) => {
      status = response.statusCode;
      response.resume();
      if (sent === count) resolve(status!);
    });
    const timer = setInterval(() => {
      request.write('x');
      if (++sent < stopAfter) return;
      clearInterval(timer);
      if (sent === count) request.end();
      else if (hangUp) request.destroy();
    }, 20);
    request.on('error', () => {});
    request.on('close', () => { clearInterval(timer); resolve(sent === count && status ? status : 'cut off'); });
  });
}

const left = (): string[] => fs.readdirSync(uploadsDir(dir));

it('lets a steady upload outlast the limit on other requests', async () => {
  await listen({ requestMs: 100, uploadMs: 5000, stallMs: 1000 });
  expect(await send('/api/attachment-uploads', 20)).toBe(200);
  expect(left()).toHaveLength(1);
  expect(await send('/other', 20)).toBe('cut off');
  expect(await send('/unread', 20)).toBe('cut off');
  // Only a POST there is an upload.
  expect(await send('/api/attachment-uploads', 20, 20, false, 'PUT')).toBe('cut off');
});

it.each([
  ['stalls', { requestMs: 5000, uploadMs: 5000, stallMs: 150 }, 3, false],
  ['never finishes', { requestMs: 5000, uploadMs: 200, stallMs: 5000 }, 1000, false],
  ['is cut off', { requestMs: 5000, uploadMs: 5000, stallMs: 5000 }, 3, true],
])('ends an upload that %s, and keeps none of it', async (_how, limits, stopAfter, hangUp) => {
  await listen(limits);
  expect(await send('/api/attachment-uploads', 1000, stopAfter, hangUp)).toBe('cut off');
  await expect.poll(left).toEqual([]);
});
