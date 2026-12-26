/**
 * What a browser check starts with: a private Lattice, a made-up project in it
 * whose agents do what the check tells them, and a page.
 *
 * Run it with `pnpm check:browser <file>`; README.md has an example and
 * the options. Tests in a file run at the same time, each with its own project, in
 * worker processes that each have their own server and data.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import type { PuppetStep } from '../behavioral/puppets';

export { expect };

// Not import.meta: a check outside the checkout, in /tmp say, is loaded as CommonJS and takes this file with it.
const ROOT = process.cwd();

/** The scenes to check: the one asked for, or both with `--all`. */
export const worlds = (process.env.CHECK_WORLDS ?? 'harbour').split(',');

export interface Lattice {
  url: string;
  /** Calls the API, and throws on anything but a success. */
  call<T = Record<string, unknown>>(route: string, body?: unknown, method?: string): Promise<T>;
  /** Starts a made-up project: a coordinator, free after its first turn, and its workers, all at work. */
  createProject(options?: { name?: string; workers?: number }): Promise<Project>;
}

export interface Project {
  coordinator: string;
  workers: string[];
  /** Where they all work. */
  folder: string;
  /** Has one of its agents take a step: `{ tool, input }`, `{ say }`, `{ end: true }`, or `{ read: true }` for a message sent during its turn. */
  act(session: string, step: PuppetStep): Promise<void>;
  /**
   * Keeps a worker at one kind of work, a step now and one every 4 seconds, until
   * it is given another kind or its process stops.
   */
  keepWorking(worker: string, kind: Work): Promise<void>;
  /** Sets the line on a worker's card that says what it is doing, which a model writes in the real app. */
  setLine(worker: string, line: string): Promise<void>;
  /** Has the coordinator ask the user something, with a card of answers to choose from. */
  ask(question: string, options: string[]): Promise<void>;
  /** Sends another worker out, as `lattice session new` does. */
  addWorker(task?: string): Promise<string>;
  /** Writes to one of its agents, which starts a turn: to the coordinator as the user, to a worker as the coordinator. */
  send(session: string, text: string, options?: { task?: string }): Promise<void>;
}

/** What the scenes tell apart: reading, making something, testing it, and finding out why. */
export type Work = 'read' | 'make' | 'check' | 'look';
const STEPS: Record<Work, (n: number) => PuppetStep> = {
  read: (n) => ({ tool: 'Read', input: { file_path: `/atlas/notes/place-names-${n}.md` } }),
  make: (n) => ({ tool: 'Edit', input: { file_path: `/atlas/map/sheet-${n}.svg`, old_string: 'a', new_string: 'b' } }),
  check: () => ({ tool: 'Bash', input: { command: 'npm test -- tides', description: 'Check the tide tables' } }),
  look: () => ({ tool: 'Bash', input: { command: './ferries --trace', description: 'Investigate why the ferry times differ' } }),
};

const TASKS = ['Place names for the map', 'Draw the walking routes', 'Find out why the ferry times differ', 'Check the tide tables', 'Choose the paper', 'Compare the two covers'];

async function freePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((ready) => { probe.listen(0, '127.0.0.1', ready); });
  const { port } = probe.address() as net.AddressInfo;
  await new Promise((closed) => { probe.close(closed); });
  return port;
}

/** Starts the server, and resolves when it says it is running. Rejects with its output if it stops first. */
async function startServer(): Promise<{ url: string; stop: () => Promise<void> }> {
  const port = await freePort();
  const server = spawn(process.execPath, ['--import', 'tsx', 'test/behavioral/server.ts'], {
    cwd: ROOT,
    env: { ...process.env, TEST_PORT: String(port), TEST_AGENTS: 'puppets' },
    // The channel lets the server notice that this process is gone, however it went.
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const exited = new Promise<void>((resolve) => { server.once('exit', () => { resolve(); }); });
  let output = '';
  await new Promise<void>((resolve, reject) => {
    const read = (chunk: Buffer): void => {
      output += chunk.toString();
      if (output.includes('Test server running')) resolve();
    };
    server.stdout?.on('data', read);
    server.stderr?.on('data', read);
    server.once('exit', (code) => { reject(new Error(`The test server stopped (${code}) before it was ready:\n${output}`)); });
  });
  return {
    url: `http://127.0.0.1:${port}`,
    stop: async () => {
      server.kill('SIGTERM');
      await exited;
    },
  };
}

function client(url: string, folder: string): Lattice {
  const call: Lattice['call'] = async <T>(route: string, body?: unknown, method = 'POST') => {
    const response = await fetch(url + route, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${route} answered ${response.status}: ${await response.text()}`);
    return await response.json() as T;
  };
  const createProject: Lattice['createProject'] = async ({ name = 'Coast path pocket map', workers = 2 } = {}) => {
    const workingDirectory = fs.mkdtempSync(path.join(folder, 'project-'));
    const create = async (body: object): Promise<string> =>
      (await call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory, ...body })).conversationId;
    const coordinator = await create({ coordinator: true, message: 'Let’s make a pocket map of the coast path.' });
    await call(`/api/test/describe/${coordinator}`, { name });
    const working = new Map<string, NodeJS.Timeout>();
    const project: Project = {
      coordinator,
      workers: [],
      folder: workingDirectory,
      act: async (session, step) => { await call(`/api/test/act/${session}`, step); },
      keepWorking: async (worker, kind) => {
        clearInterval(working.get(worker));
        let n = 0;
        const step = (): Promise<void> => project.act(worker, STEPS[kind](n++));
        await step();
        const timer = setInterval(() => { step().catch(() => { clearInterval(timer); }); }, 4000);
        timer.unref();
        working.set(worker, timer);
      },
      setLine: async (worker, line) => { await call(`/api/test/describe/${worker}`, { line, coordinator }); },
      ask: async (question, options) => { await call(`/api/test/ask/${coordinator}`, { question, options }); },
      send: async (session, text, { task } = {}) => {
        const from = session === coordinator ? {} : { from: coordinator, summary: text };
        await call(`/api/harness/${session}/send`, { input: text, ...from, ...(task && { task }) });
      },
      addWorker: async (task = TASKS[project.workers.length % TASKS.length]) => {
        const worker = await create({ pickedUpFrom: coordinator, task, message: `${task}.` });
        project.workers.push(worker);
        return worker;
      },
    };
    for (let i = 0; i < workers; i++) await project.addWorker();
    await project.act(coordinator, { say: 'I’ve split up the work.', end: true });
    return project;
  };
  return { url, call, createProject };
}

interface Checks {
  project: Project;
  /** Opens a project's conversation with one of the scenes, and waits until everyone in it is drawn. */
  openProject: (project: Project, options?: { world?: string }) => Promise<Page>;
  /**
   * How long, in milliseconds, new work goes on before a worker walks to a place
   * for it. The app waits 90 seconds. `test.use({ walksAfter: 3000 })` for checks
   * that need somebody to walk; leave it for checks of when they do.
   */
  walksAfter: number | undefined;
  setWalksAfter: undefined;
  /** Fails the test if the page reported an error. On by default. */
  noPageErrors: undefined;
}

export const test = base.extend<Checks, { lattice: Lattice }>({
  lattice: [async ({}, use) => {
    const { url, stop } = await startServer();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-check-'));
    await use(client(url, folder));
    await stop();
    fs.rmSync(folder, { recursive: true, force: true });
  }, { scope: 'worker' }],

  baseURL: async ({ lattice }, use) => { await use(lattice.url); },

  project: async ({ lattice }, use) => { await use(await lattice.createProject()); },

  openProject: async ({ page }, use) => {
    await use(async (project, { world = worlds[0] } = {}) => {
      await page.addInitScript(([id, scene]) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(scene)); }, [project.coordinator, world] as const);
      await page.goto(`/c/${project.coordinator}`);
      await expect(page.locator(`[data-testid=scene][data-world=${world}] .scene-spot[data-place]`)).toHaveCount(project.workers.length + 1);
      return page;
    });
  },

  walksAfter: [undefined, { option: true }],

  setWalksAfter: [async ({ lattice, walksAfter }, use) => {
    if (walksAfter !== undefined) await lattice.call('/api/test/walks-after', { ms: walksAfter });
    await use(undefined);
    if (walksAfter !== undefined) await lattice.call('/api/test/walks-after', {});
  }, { auto: true }],

  noPageErrors: [async ({ page, lattice, browserName }, use) => {
    const errors: string[] = [];
    // WebKit reports each request a page leaves unfinished by going elsewhere as an error, between asking for the
    // next page and starting it. A request that was really refused reads the same, so only that moment is let through.
    let leaving = false;
    page.on('request', (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) leaving = true; });
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) leaving = false; });
    const left = ({ message }: Error): boolean => browserName === 'webkit' && leaving
      && message.startsWith(`/${new URL(lattice.url).host}/`) && message.endsWith(' due to access control checks.');
    page.on('pageerror', (error) => { if (!left(error)) errors.push(error.message); });
    await use(undefined);
    expect(errors, 'errors the page reported').toEqual([]);
  }, { auto: true }],
});
