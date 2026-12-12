import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AnnotationStore, decodePng } from '../../src/services/annotations/annotation-store.js';
import { buildFixPrompt } from '../../src/services/annotations/annotation-fix-prompt.js';
import { createAnnotationRoutes } from '../../src/routes/annotations.routes.js';
import { errorHandler } from '../../src/middleware/error-handler.js';
import type { CreateAnnotationRequest } from '../../src/types/annotations.js';

// A real 1×1 PNG.
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function request(overrides: Partial<CreateAnnotationRequest> = {}): CreateAnnotationRequest {
  return {
    note: 'The Fix all button sits too close to the list; give it room',
    target: { kind: 'lattice', workingDirectory: '/src/lattice', label: 'Lattice UI' },
    context: {
      url: '/inbox?tab=annotations',
      screen: 'Inbox / Annotations',
      viewport: { width: 1440, height: 900 },
      device: 'desktop',
      mode: 'element',
      components: ['AnnotationsQueueView', 'InboxPage'],
      selector: '[data-testid="annotations-fix-all"]',
      rect: { x: 300, y: 60, width: 120, height: 32 },
      text: 'Fix all (3)',
      conversationId: null,
    },
    cropPng: `data:image/png;base64,${PNG_1PX}`,
    fullPng: PNG_1PX,
    ...overrides,
  };
}

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-annotations-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('AnnotationStore', () => {
  it('saves a note with both PNGs and reads it back from disk', () => {
    const created = new AnnotationStore(dir).create(request());
    expect(created.id).toMatch(/^ann-[a-f0-9]{12}$/);
    expect(created.status).toBe('open');
    expect(created.images).toEqual({ crop: true, full: true });

    const fresh = new AnnotationStore(dir);
    expect(fresh.list().map((item) => item.id)).toEqual([created.id]);
    const crop = fs.readFileSync(fresh.imagePath(created.id, 'crop'));
    expect(crop.subarray(1, 4).toString()).toBe('PNG');
    expect(fs.readdirSync(dir).filter((f) => f.includes('.tmp'))).toEqual([]);
  });

  it('lists newest first and counts by status', () => {
    const store = new AnnotationStore(dir);
    const older = store.create(request(), new Date('2026-12-01T10:00:00Z'));
    const newer = store.create(request(), new Date('2026-12-02T10:00:00Z'));
    store.update(older.id, { status: 'resolved' });
    expect(store.list().map((item) => item.id)).toEqual([newer.id, older.id]);
    expect(store.counts()).toEqual({ open: 1, in_progress: 0, resolved: 1, dismissed: 0 });
    expect(store.get(older.id)?.resolvedAt).not.toBeNull();
  });

  it('links a fix session and marks the notes in progress', () => {
    const store = new AnnotationStore(dir);
    const a = store.create(request());
    const [linked] = store.linkSession([a.id], 'conv-abc123');
    expect(linked).toMatchObject({ status: 'in_progress', sessionId: 'conv-abc123', sessionUrl: '/c/conv-abc123' });
  });

  it('deletes the record and its PNGs', () => {
    const store = new AnnotationStore(dir);
    const a = store.create(request());
    expect(store.remove(a.id)).toBe(true);
    expect(fs.existsSync(store.imagePath(a.id, 'crop'))).toBe(false);
    expect(fs.existsSync(store.imagePath(a.id, 'full'))).toBe(false);
    expect(store.list()).toEqual([]);
  });

  it('refuses images that are not PNGs, and ids that could leave the folder', () => {
    expect(() => decodePng(Buffer.from('<svg/>').toString('base64'))).toThrow(/not a PNG/);
    expect(() => decodePng('not base64 at all!')).toThrow(/not base64/);
    const store = new AnnotationStore(dir);
    expect(() => store.imagePath('../../etc/passwd', 'crop')).toThrow();
    expect(() => store.create(request({ cropPng: Buffer.from('GIF89a').toString('base64') }))).toThrow(/not a PNG/);
    expect(store.list()).toEqual([]);
  });

  it('requires an absolute working directory for the fix', () => {
    const store = new AnnotationStore(dir);
    expect(() => store.create(request({ target: { kind: 'lattice', workingDirectory: 'relative/path', label: 'x' } }))).toThrow(/absolute/);
  });
});

describe('buildFixPrompt', () => {
  it('gives each note whole, its place on screen, and the screenshot paths', () => {
    const store = new AnnotationStore(dir);
    const a = store.create(request({ note: 'First line of a long note\nand a second line that rambles on' }));
    const b = store.create(request({ cropPng: undefined, fullPng: undefined, context: { ...request().context, mode: 'region', selector: null, components: [] } }));
    const prompt = buildFixPrompt([a, b], (id, variant) => store.imagePath(id, variant));
    expect(prompt).toContain('I pinned 2 notes');
    expect(prompt).toContain('> and a second line that rambles on');
    expect(prompt).toContain('AnnotationsQueueView < InboxPage');
    expect(prompt).toContain(store.imagePath(a.id, 'crop'));
    expect(prompt).toContain(store.imagePath(a.id, 'full'));
    expect(prompt).toContain('a dragged region');
    expect(prompt).not.toContain(store.imagePath(b.id, 'crop'));
  });
});

describe('/api/annotations routes', () => {
  let server: Server | undefined;
  afterEach(async () => { if (server) await new Promise<void>((resolve) => server?.close(() => resolve())); server = undefined; });

  async function listen(store: AnnotationStore, enabled = true): Promise<string> {
    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/annotations', createAnnotationRoutes(store, () => enabled));
    app.use(errorHandler);
    server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/annotations`;
  }

  it('creates, serves the PNG, builds a brief, links a session and deletes', async () => {
    const store = new AnnotationStore(dir);
    const base = await listen(store);
    const created = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request()) });
    expect(created.status).toBe(201);
    const { annotation } = await created.json() as { annotation: { id: string } };

    const image = await fetch(`${base}/${annotation.id}/image/crop`);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(8);
    expect((await fetch(`${base}/${annotation.id}/image/other`)).status).toBe(400);

    const brief = await (await fetch(`${base}/fix-brief`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [annotation.id] }) })).json() as { prompt: string; workingDirectory: string };
    expect(brief.workingDirectory).toBe('/src/lattice');
    expect(brief.prompt).toContain(store.imagePath(annotation.id, 'full'));

    const launched = await (await fetch(`${base}/launch-fix`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [annotation.id], conversationId: 'conv-xyz' }) })).json() as { url: string; annotations: Array<{ status: string }> };
    expect(launched.url).toBe('/c/conv-xyz');
    expect(launched.annotations[0].status).toBe('in_progress');

    const list = await (await fetch(base)).json() as { counts: { in_progress: number }; imagesDir: string };
    expect(list.counts.in_progress).toBe(1);
    expect(list.imagesDir).toBe(path.join(dir, 'images'));

    expect((await fetch(`${base}/${annotation.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await fetch(`${base}/${annotation.id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('lists nothing and refuses new notes and fixes while screen annotations are off, keeping saved ones', async () => {
    const store = new AnnotationStore(dir);
    const saved = store.create(request());
    const base = await listen(store, false);
    const list = await (await fetch(base)).json() as { annotations: unknown[]; counts: { open: number } };
    expect(list.annotations).toEqual([]);
    expect(list.counts.open).toBe(0);
    const created = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request()) });
    expect(created.status).toBe(403);
    expect((await fetch(`${base}/fix-brief`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [saved.id] }) })).status).toBe(403);
    expect(store.list().map((a) => a.id)).toEqual([saved.id]);
  });
});
