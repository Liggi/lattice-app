/**
 * Which project is using this computer. Every minute it writes a line to
 * `logs/usage.jsonl`: the CPU and memory of each project's processes, and how
 * long the server was held up, so that "why was it slow at seven?" can be
 * answered afterwards. Read it with `jq` or as plain lines.
 *
 * It also has whatever agents run give way to the server and open pages.
 *
 * Off unless the server is started with `LATTICE_USAGE_RECORD=on`, because it
 * reads the environment of the processes agents start to tell their projects.
 */

import Database from 'better-sqlite3';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { InsightsEngine } from '../insights/insights-engine.js';
import { projectOf } from '../sessions/people.js';
import { SessionInfoService } from '../sessions/session-info-service.js';
import { DatabaseProvider } from './database-provider.js';
import { takeStalls } from './event-loop-monitor.js';
import { createLogger } from './logger.js';
import { appendJsonlRecord, LATTICE_LOG_DIR } from './structured-log-files.js';

const logger = createLogger('UsageRecord');

// Named here because the process that runs the agents loads structured-log-files.ts, and is restarted with all of them when it changes.
export const USAGE_LOG_PATH = path.join(LATTICE_LOG_DIR, 'usage.jsonl');
/** About two months of lines. The two months before are kept as well. */
const LOG_BYTES = 100 * 1024 * 1024;

/** Often enough that a browser test, which runs for a minute or so, gives way for most of it. Each look starts one process. */
const LOOK_MS = 5_000;
const LOOKS_IN_A_LINE = 12;
/** Longer than a look: `ps` is slowest when the computer is overloaded, which is when browsers most need putting aside. */
const PS_TIMEOUT_MS = 15_000;
/** With 20 busy processes, the slowest 5% of short tasks took 34ms, 29ms with those at 10 and 17ms with them at 15 (27 Dec 2026). */
export const AGENT_PRIORITY = 15;

export interface Running { pid: number; parent: number; nice: number; cpuSeconds: number; mb: number; command: string }

/** `ps` writes time as [[days-]hours:]minutes:seconds, with hundredths on a Mac. */
const secondsOf = (time: string): number => time.split(/[-:]/).reduce((sum, part, i, { length }) => sum * (length === 4 && i === 1 ? 24 : 60) + Number(part), 0);
export function readRunning(output: string): Running[] {
  return output.split('\n').flatMap((line) => {
    const it = line.match(/^\s*(\d+)\s+(\d+)\s+(-?\d+)\s+([\d:.-]+)\s+(\d+)\s+(.*)$/);
    return it ? [{ pid: Number(it[1]), parent: Number(it[2]), nice: Number(it[3]), cpuSeconds: secondsOf(it[4]), mb: Number(it[5]) / 1024, command: it[6] }] : [];
  });
}

/** What to call a process: its program, and the script it runs. Never its other arguments, which can hold anything. */
export function labelOf(command: string): string {
  // By the program itself: a shell or an agent can have a browser's name in what it was given, and is not to be put in the background for it.
  if (/^((\/bin\/)?bash )?\/\S*(ms-playwright\/|headless.shell|Google Chrome for Testing)/.test(command)) return 'test browser';
  const [program = '', ...rest] = command.split(' '), name = path.basename(program);
  const script = /^(node|python[\d.]*|Python|bun|deno|ruby|bash|sh|zsh)$/.test(name) ? rest.find((part) => /\.(\w?[jt]sx?|py|rb|sh)$/.test(part) && !/preflight|loader/.test(part)) : undefined;
  return script ? `${name} ${path.basename(script)}` : name;
}

/** Everything started by one of `roots`, and they themselves. Nothing under `apart`, which are Lattice's own. */
export function under(roots: ReadonlySet<number>, running: readonly Running[], apart: ReadonlySet<number>): Set<number> {
  const parents = new Map(running.map(({ pid, parent }) => [pid, parent])), found = new Set<number>();
  for (const { pid } of running) {
    const way: number[] = [];
    let at: number | undefined = pid;
    while (at !== undefined && at > 1 && !apart.has(at) && !way.includes(at)) {
      way.push(at);
      if (roots.has(at) || found.has(at)) { for (const each of way) found.add(each); break; }
      at = parents.get(at);
    }
  }
  return found;
}

/** The processes of browser checks that have a turn or wait for one, as `test/browser/turns.ts` keeps them. */
export function checksTakingTurns(folder = process.env.LATTICE_CHECKS_DIR ?? `/tmp/lattice-checks-${os.userInfo().uid}`): Set<number> {
  const file = path.join(folder, 'turns-1.db');
  if (!fs.existsSync(file)) return new Set();
  try {
    const db = new Database(file, { readonly: true });
    // One that has not said it is there for a minute has gone, and its number may be another's by now.
    try { return new Set(db.prepare('SELECT pid FROM claims WHERE seen > ?').pluck().all(Date.now() - 60_000) as number[]); } finally { db.close(); }
  } catch (error) {
    logger.warn('Could not read which browser checks have a turn, so theirs go in the background too', { error: error instanceof Error ? error.message : String(error) });
    return new Set();
  }
}

const run = (args: string[]): Promise<string> => new Promise((resolve, reject) => {
  execFile('ps', args, { maxBuffer: 64 * 1024 * 1024, timeout: PS_TIMEOUT_MS }, (error, stdout) => {
    // It says so when one of those asked about has ended, and still answers for the rest.
    // Cut off by the time limit, what it had listed is not everything, and all it left out would look newly started.
    if (error && (error.killed || !stdout)) reject(error); else resolve(stdout);
  });
});

/** The conversation an agent's process says it is for, by what the provider calls that session. Its environment holds secrets, so nothing else of it is kept. */
function conversationIn(environment: string): string | null {
  const job = environment.match(/\bLATTICE_JOB_SESSION=(conv-[\w-]+)/)?.[1];
  if (job) return job;
  const session = environment.match(/\b(?:CLAUDE_CODE_SESSION_ID|CODEX_THREAD_ID)=([\w-]+)/)?.[1];
  if (!session) return null;
  return DatabaseProvider.getInstance().getDb().prepare('SELECT conversation_id FROM conversation_segments WHERE provider_session_id = ? LIMIT 1').pluck().get(session) as string | undefined ?? null;
}
/** What the sidebar calls it. */
async function nameOf(conversationId: string): Promise<string | undefined> {
  const info = SessionInfoService.getInstance().getSessionInfoSync(conversationId);
  return info?.custom_name?.trim() || info?.project_name?.trim()
    || (await InsightsEngine.getInstance().getInsightsRecord(conversationId).catch(() => null))?.context?.mission?.trim() || undefined;
}

const round = (n: number): number => Math.round(n * 100) / 100;
/** The five programs that used most, in cores. */
const topOf = (by: ReadonlyMap<string, number>, seconds: number): Record<string, number> =>
  Object.fromEntries([...by].map(([label, spent]): [string, number] => [label, round(spent / seconds)]).filter(([, cores]) => cores > 0).sort((a, b) => b[1] - a[1]).slice(0, 5));

interface Used { cpuSeconds: number; mb: number; processes: number; by: Map<string, number> }

export function createUsageRecord(agentRunner: () => Promise<number | null>): { look: () => Promise<void> } {
  let before = new Map<number, Running>(), projects = new Map<number, string | null>(), runner: number | null = null, looks = 0, since = Date.now();
  /** Each test browser's processes, and whether they were put in the background. */
  let inBackground = new Map<number, boolean>();
  let used = new Map<string | null, Used>();

  /** New processes only, as each says for as long as it runs. One that doesn't say belongs with whoever started it. */
  async function findProjects(running: readonly Running[]): Promise<void> {
    const fresh = running.filter(({ pid }) => !projects.has(pid)), known = new Map([...projects].filter(([pid]) => running.some((it) => it.pid === pid)));
    if (fresh.length) {
      const said = new Map((await run(['eww', '-o', 'pid=,command=', '-p', fresh.map(({ pid }) => pid).join(',')])).split('\n').map((line) => [Number(line.match(/^\s*(\d+)/)?.[1]), line]));
      for (const { pid } of fresh) {
        const conversation = conversationIn(said.get(pid) ?? '');
        known.set(pid, conversation && projectOf(conversation));
      }
      for (const { pid, parent } of fresh) if (!known.get(pid) && known.get(parent)) known.set(pid, known.get(parent)!);
    }
    projects = known;
  }

  /**
   * Chrome sets the priority of its own threads, so on a Mac they ran at 37 whatever `nice` said, and the server at 31.
   * In the background they run at 4, and so does whatever they start. With about 50 of their processes busy, the server was
   * held up for 10 to 19% of the time before and 0 to 3% after (28 Dec 2026).
   * This goes for every test browser, as a job started with `lattice run` is no longer under the agent that started it, except
   * those of browser checks that share turns: there are only ever a few of these at once, and in the background they took so
   * long to draw that checks failed on their time limits.
   */
  function putBrowsersInBackground(running: readonly Running[]): void {
    if (process.platform !== 'darwin') return;
    const taking = under(checksTakingTurns(), running, new Set());
    const now = new Map(running.filter(({ command }) => labelOf(command) === 'test browser').map(({ pid }) => [pid, !taking.has(pid)]));
    // One seen for the first time is told either way, as it starts out like the browser that started it.
    for (const [pid, back] of now) if (inBackground.get(pid) !== back) {
      execFile('/usr/sbin/taskpolicy', [back ? '-b' : '-B', '-p', String(pid)], () => { /* it has already ended */ });
    }
    inBackground = now;
  }

  function giveWay(running: readonly Running[]): void {
    const own = new Set([process.pid, ...(runner === null ? [] : [runner])]);
    const agents = new Set(running.filter(({ parent, command }) => parent === runner || (parent === process.pid && /(^|\/)(codex|agy|opencode)\b/.test(command.split(' ')[0]))).map(({ pid }) => pid));
    const theirs = under(agents, running, own);
    for (const { pid, nice } of running) if (theirs.has(pid) && nice < AGENT_PRIORITY) {
      try { os.setPriority(pid, AGENT_PRIORITY); } catch { /* it has already ended */ }
    }
  }

  async function write(): Promise<void> {
    const now = Date.now(), seconds = (now - since) / 1000;
    const taken = [...used];
    used = new Map();
    since = now;
    const most = taken
      .map(([project, { cpuSeconds, mb, processes, by }]) => ({ project, cores: round(cpuSeconds / seconds), gb: round(mb / 1024), processes, most: topOf(by, seconds) }))
      .filter(({ cores, gb }) => cores >= .01 || gb >= .1)
      .sort((x, y) => y.cores - x.cores);
    const rows = await Promise.all(most.map(async ({ project, ...row }) => (project ? { project, name: await nameOf(project), ...row } : { name: 'Everything else', ...row })));
    appendJsonlRecord(USAGE_LOG_PATH, {
      time: new Date(now).toISOString(), seconds: Math.round(seconds), cores: round(rows.reduce((sum, row) => sum + row.cores, 0)), of: os.cpus().length, waiting: round(os.loadavg()[0]),
      server: { ...takeStalls(), mb: Math.round(process.memoryUsage.rss() / 1024 / 1024), priority: os.getPriority() }, projects: rows,
    });
  }

  return {
    async look() {
      const running = readRunning(await run(['-Ao', 'pid=,ppid=,nice=,time=,rss=,command=']));
      if (!running.some(({ pid }) => pid === runner)) runner = await agentRunner().catch(() => null);
      giveWay(running);
      putBrowsersInBackground(running);
      await findProjects(running);
      const first = before.size === 0;
      for (const each of used.values()) { each.mb = 0; each.processes = 0; }
      for (const it of running) {
        const project = projects.get(it.pid) ?? null, was = before.get(it.pid);
        const mine = used.get(project) ?? { cpuSeconds: 0, mb: 0, processes: 0, by: new Map<string, number>() };
        used.set(project, mine);
        // One that started since the last look spent all it has since then. A number used again starts from nothing.
        const spent = first ? 0 : it.cpuSeconds - (was && was.cpuSeconds <= it.cpuSeconds ? was.cpuSeconds : 0), label = labelOf(it.command);
        mine.cpuSeconds += spent;
        mine.mb += it.mb;
        mine.processes++;
        mine.by.set(label, (mine.by.get(label) ?? 0) + spent);
      }
      before = new Map(running.map((it) => [it.pid, it]));
      if (++looks % LOOKS_IN_A_LINE === 0) await write();
    },
  };
}

let timer: NodeJS.Timeout | null = null;
/** `agentRunner` is the process that runs the Claude agents. */
export function startUsageRecord(agentRunner: () => Promise<number | null>): void {
  // Only the real server looks after the computer: those of browser checks, a dozen at a time, each undid what it had set for the others' browsers.
  if (timer || process.platform === 'win32' || process.env.NODE_ENV === 'test') return;
  if (os.getPriority() > 0) logger.warn('The server itself is running at low priority, so everything else on this computer goes first', { priority: os.getPriority() });
  try {
    if (fs.statSync(USAGE_LOG_PATH).size > LOG_BYTES) fs.renameSync(USAGE_LOG_PATH, USAGE_LOG_PATH.replace('.jsonl', '.old.jsonl'));
  } catch { /* there is none yet */ }
  const record = createUsageRecord(agentRunner);
  let looking = false, failed = '';
  timer = setInterval(() => {
    // On a busy computer one look can still be going when the next is due.
    if (looking) return;
    looking = true;
    record.look().then(() => { failed = ''; }, (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== failed) logger.warn('Could not record what is using this computer', { error: message });
      failed = message;
    }).finally(() => { looking = false; });
  }, LOOK_MS);
  timer.unref();
}
export function stopUsageRecord(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
