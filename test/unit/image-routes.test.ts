import express from 'express';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createImageRoutes, defaultAgentImageRoots } from '../../src/routes/system/image.routes.js';
import { errorHandler } from '../../src/middleware/error-handler.js';
import { localImageUrl } from '../../src/web/chat/components/MessageList/MessageItem.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const PHONE = Buffer.concat([PNG, Buffer.from('phone')]);

describe('GET /api/images', () => {
  let server: Server;
  let baseUrl: string;
  let tmp: string;
  let workDir: string;
  let agentRootParent: string;
  let agentRoot: string;
  let outside: string;

  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'img-route-'));
    fs.writeFileSync(path.join(tmp, 'shot.png'), PNG);
    fs.writeFileSync(path.join(tmp, 'secret.png'), 'not really a png');
    fs.writeFileSync(path.join(tmp, 'notes.txt'), 'hello');
    // Session working dirs, agent artifact roots, and "outside" live under $HOME, away from temp roots.
    workDir = fs.mkdtempSync(path.join(os.homedir(), '.img-route-work-'));
    agentRootParent = fs.mkdtempSync(path.join(os.homedir(), '.img-route-agent-'));
    agentRoot = path.join(agentRootParent, 'brain');
    fs.mkdirSync(path.join(agentRoot, 'conv-1', 'scratch'), { recursive: true });
    outside = fs.mkdtempSync(path.join(os.homedir(), '.img-route-outside-'));
    fs.writeFileSync(path.join(workDir, 'repo-shot.png'), PNG);
    fs.writeFileSync(path.join(agentRoot, 'conv-1', 'scratch', 'artifact.png'), PNG);
    fs.writeFileSync(path.join(agentRootParent, 'sibling-secret.png'), PNG);
    fs.writeFileSync(path.join(outside, 'private.png'), PNG);
    fs.symlinkSync(path.join(outside, 'private.png'), path.join(tmp, 'link.png'));
    fs.symlinkSync(path.join(outside, 'private.png'), path.join(agentRoot, 'escape.png'));
    // figkit writes the figure, then its phone layout; an older figure has only an inline preview, -phone.png.
    const past = new Date(Date.now() - 60_000);
    fs.writeFileSync(path.join(tmp, 'fig.png'), PNG);
    fs.utimesSync(path.join(tmp, 'fig.png'), past, past);
    fs.writeFileSync(path.join(tmp, 'fig.phone.png'), PHONE);
    fs.writeFileSync(path.join(tmp, 'old-phone.png'), PHONE);
    fs.writeFileSync(path.join(tmp, 'old.png'), PNG);
    fs.writeFileSync(path.join(tmp, 'redrawn.phone.png'), PHONE);
    fs.utimesSync(path.join(tmp, 'redrawn.phone.png'), past, past);
    fs.writeFileSync(path.join(tmp, 'redrawn.png'), PNG);

    const app = express();
    app.use('/api/images', createImageRoutes({
      listWorkingDirectories: async () => [workDir],
      listAgentImageRoots: () => [agentRoot],
    }));
    app.use(errorHandler);
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/images?path=`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const d of [tmp, workDir, agentRootParent, outside]) fs.rmSync(d, { recursive: true, force: true });
  });

  const get = (p: string) => fetch(baseUrl + encodeURIComponent(p));

  it('serves a PNG from a temp directory, session working directory, and agent output directory', async () => {
    for (const p of [
      path.join(tmp, 'shot.png'),
      path.join(workDir, 'repo-shot.png'),
      path.join(agentRoot, 'conv-1', 'scratch', 'artifact.png'),
    ]) {
      const res = await get(p);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
    }
  });

  it('refuses files outside the allowed roots, including siblings and symlinks', async () => {
    expect((await get(path.join(outside, 'private.png'))).status).toBe(403);
    expect((await get(path.join(agentRootParent, 'sibling-secret.png'))).status).toBe(403);
    expect((await get(path.join(tmp, 'link.png'))).status).toBe(403);
    expect((await get(path.join(agentRoot, 'escape.png'))).status).toBe(403);
  });

  it('serves the stacked phone layout for variant=phone only when it is figkit\'s and at least as new as the figure', async () => {
    const body = async (p: string, variant?: string) =>
      Buffer.from(await (await fetch(baseUrl + encodeURIComponent(p) + (variant ? `&variant=${variant}` : ''))).arrayBuffer());
    expect((await body(path.join(tmp, 'fig.png'), 'phone')).equals(PHONE)).toBe(true);
    expect((await body(path.join(tmp, 'fig.png'))).equals(PNG)).toBe(true);
    expect((await body(path.join(tmp, 'old.png'), 'phone')).equals(PNG)).toBe(true);
    expect((await body(path.join(tmp, 'redrawn.png'), 'phone')).equals(PNG)).toBe(true);
    expect((await body(path.join(tmp, 'shot.png'), 'phone')).equals(PNG)).toBe(true);
  });

  it('refuses non-images and files whose bytes are not the claimed image type', async () => {
    expect((await get(path.join(tmp, 'notes.txt'))).status).toBe(415);
    expect((await get(path.join(tmp, 'secret.png'))).status).toBe(415);
    expect((await get('relative/shot.png')).status).toBe(400);
  });

  it('gives the size of each image asked about, in order, and null for one it will not serve', async () => {
    const wide = path.join(tmp, 'wide.png');
    await sharp({ create: { width: 30, height: 20, channels: 3, background: 'red' } }).png().toFile(wide);
    await sharp({ create: { width: 10, height: 40, channels: 3, background: 'red' } }).png().toFile(path.join(tmp, 'wide.phone.png'));
    const ask = async (paths: string[], extra: Record<string, string> = {}) => {
      const query = new URLSearchParams([...paths.map((p) => ['path', p]), ...Object.entries(extra)]);
      return (await fetch(new URL(`/api/images/sizes?${query}`, baseUrl))).json();
    };
    expect(await ask([wide, path.join(outside, 'private.png'), wide])).toEqual({ sizes: [{ width: 30, height: 20 }, null, { width: 30, height: 20 }] });
    expect(await ask([wide], { variant: 'phone' })).toEqual({ sizes: [{ width: 10, height: 40 }] });
    expect((await ask(Array<string>(30).fill(wide)) as { sizes: unknown[] }).sizes).toHaveLength(30);
  });
});

describe('defaultAgentImageRoots', () => {
  it('scopes to agent output subdirectories rather than top-level config homes', () => {
    const home = os.homedir();
    const roots = defaultAgentImageRoots();
    expect(roots).toContain(path.join(home, '.gemini', 'antigravity-cli', 'brain'));
    expect(roots).toContain(path.join(home, '.gemini', 'antigravity', 'brain'));
    expect(roots).toContain(path.join(home, '.codex', 'generated_images'));
    expect(roots).toContain(path.join(home, '.claude', 'projects'));
    expect(roots).not.toContain(path.join(home, '.gemini'));
    expect(roots).not.toContain(path.join(home, '.gemini', 'antigravity-cli'));
    expect(roots).not.toContain(path.join(home, '.claude'));
    expect(roots).not.toContain(path.join(home, '.codex'));
  });
});

describe('localImageUrl', () => {
  it('routes absolute host paths and file:/// URLs through the image route and leaves web URLs alone', () => {
    expect(localImageUrl('/tmp/a%20b.png')).toBe('/api/images?path=%2Ftmp%2Fa%20b.png');
    expect(localImageUrl('file:///tmp/a%20b.png')).toBe('/api/images?path=%2Ftmp%2Fa%20b.png');
    expect(localImageUrl('file://remote-host/share/x.png')).toBe('file://remote-host/share/x.png');
    expect(localImageUrl('https://example.com/x.png')).toBe('https://example.com/x.png');
    expect(localImageUrl('/api/images?path=x')).toBe('/api/images?path=x');
    expect(localImageUrl('//cdn.example.com/x.png')).toBe('//cdn.example.com/x.png');
  });

  it('gives the same file a different URL in each message, so a rewritten file is fetched again', () => {
    expect(localImageUrl('/tmp/a.png', 'msg 1')).toBe('/api/images?path=%2Ftmp%2Fa.png&v=msg%201');
    expect(localImageUrl('https://example.com/x.png', 'msg 1')).toBe('https://example.com/x.png');
  });
});
