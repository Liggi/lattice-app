import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createCompressionMiddleware } from '../../src/middleware/compression.js';

function app(): express.Express {
  const server = express();
  server.use(createCompressionMiddleware());
  server.get('/json', (_req, res) => { res.json({ text: 'word '.repeat(2000) }); });
  server.get('/stream', (_req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(`data: ${'word '.repeat(2000)}\n\n`);
  });
  return server;
}

describe('compressing responses', () => {
  it('compresses JSON for a client that accepts it', async () => {
    const answer = await request(app()).get('/json').set('Accept-Encoding', 'gzip');
    expect(answer.headers['content-encoding']).toBe('gzip');
    expect((answer.body as { text: string }).text).toHaveLength(10_000);
  });

  it('leaves event streams as they are, so no event is held back', async () => {
    const answer = await request(app()).get('/stream').set('Accept-Encoding', 'gzip');
    expect(answer.headers['content-encoding']).toBeUndefined();
  });
});
