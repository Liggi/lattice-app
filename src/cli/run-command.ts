/**
 * `lattice run` — run a long command under Lattice supervision so progress is
 * accurate, near-real-time, and trustworthy.
 *
 * Unlike `cmd &` + `lattice job start --pid $!`, `lattice run` owns the child
 * process group directly:
 * - Captures exact exit code (clean exit 0 with skipped/filtered items finishes
 *   cleanly instead of falsely reading as stopped short).
 * - Streams child stdout/stderr untouched while retaining a rolling 40-line log
 *   tail for `Running now`.
 * - Passes `$LATTICE_JOB_EVENTS` (an append-only NDJSON file) so scripts can
 *   push structured `{ done, total, skipped, failed, stage, message }` updates
 *   with zero dependencies.
 * - Also supports `--from-lines` / `--from-files` watched in near-real-time via
 *   `fs.watch` (~1s throttle) for unmodified scripts.
 * - Forwards `SIGINT`/`SIGTERM` cleanly to the child process group so `Stop` in
 *   `Running now` terminates the whole job cleanly.
 * - With `--background`, starts itself again in a process of its own and
 *   returns once the job is registered. That process outlives the agent's turn,
 *   its CLI and a server restart, and the server messages the session when the
 *   job ends (`job-ended-notice.ts`).
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WHY_FLAGS, whyFromFlags } from './job-command.js';
import { serverAuthHeaders } from './server-auth.js';
import { readServerAddress } from './session-commands.js';
import { parseJson } from '../utils/json.js';
import { jobLabelProblem, MAX_JOB_LABEL } from '../types/jobs.js';

export const RUN_USAGE = `  lattice run --session <conv-id> "<label>" [--total <n> | --total-lines <file>]
              [--from-lines <file> [--match <regex>] | --from-files '<glob>']
              [--unit <word>] [--each <time>] [--why "<reason>"]
              [--waiting "<what for>" | --service [--ttl <time|never>]]
              [--background] -- <command ...>
      Run a long command so Lattice tracks its live progress, exact exit code,
      and last 40 lines of output in Running now and the project panel.
      Pass --total only when something advances the count: --from-lines /
      --from-files (an unmodified script's output, ~1s updates via fs.watch),
      or the command appending JSON lines to $LATTICE_JOB_EVENTS, such as
      {"done":42,"total":500,"skipped":2,"stage":"Scoring"}.
      For a long command or remote wait with no item count, leave --total out:
        lattice run --session <conv-id> "<label>" -- <command ...>
      It then shows as running while the command prints output, and as stuck
      only after 20 minutes with no output.
      When one counted item takes over 20 minutes, pass --each (e.g. --each 30m).
      When the command mostly waits (for a time, a sweep, another run) before
      doing anything, pass --waiting "<what for>": Jobs shows it as Waiting,
      not Running, and never as stuck while it is quiet. The command can
      switch with JSON lines: {"waiting":"the 05:41 sweep"} to wait,
      {"waiting":""} once it starts working.
      When the command is a server or preview kept up for people to use
      (a static site, a dev server, a docs preview), pass --service: Jobs
      lists it under Services, where it can be stopped, and does not count it
      as running work, call it stuck, or show it in the project panel. It
      stops after 24h by default. Use --ttl 2h for a different lifetime or
      --ttl never to keep it up until stopped in Jobs. --service takes
      no --total, --from-lines, --from-files, --each or --waiting. Start the
      build or export that produces what it serves as its own job first. A
      server already running under lattice run without --service moves to
      Services, still running, with lattice job service.
      Pass --background to return as soon as the job is running. Carry on or end
      your turn: when it ends, however it ends, your session gets a message with
      its result and last lines, and the path of everything it printed.
      The label is at most ${MAX_JOB_LABEL} characters (one line in Jobs); a longer
      one is refused before the command starts.
      --why (or --context) says in one plain line why the job is running,
      shown under its title in Jobs; without it, Jobs shows the task the
      session was dispatched on.
      Clean exit 0 always finishes as completed even when skipped items leave
      done < total.
`;

/** The note printed when --total is given with nothing named to count it; null when the count has a source. */
export function unwiredTotalNote(flags: Record<string, string>): string | null {
  const counted = flags['--total'] !== undefined || flags['--total-lines'] !== undefined;
  if (!counted || flags['--from-lines'] !== undefined || flags['--from-files'] !== undefined) return null;
  return 'lattice run: note — --total without --from-lines or --from-files counts only JSON progress lines the command appends to $LATTICE_JOB_EVENTS; '
    + 'leave --total out for an uncounted wait, or pass --each <time> if one item takes over 20 minutes.\n';
}

const NOT_FOR_SERVICE = ['--total', '--total-lines', '--from-lines', '--match', '--from-files', '--unit', '--each', '--waiting'] as const;

export function serviceFlagProblem(flags: Record<string, string>): string | null {
  const clash = NOT_FOR_SERVICE.filter((flag) => flags[flag] !== undefined);
  if (clash.length === 0) return null;
  return `--service is for a server, which has nothing to count or wait for; drop ${clash.join(', ')}. `
    + 'Run the build that feeds it as its own job first.';
}

interface EventPayload {
  done?: number;
  total?: number;
  skipped?: number;
  failedCount?: number;
  stage?: string;
  message?: string;
  waiting?: string;
}

const LOG_TAIL_LIMIT = 40;
const PUSH_THROTTLE_MS = 1_000;

function fail(message: string): never {
  process.stderr.write(`lattice run: ${message}\n`);
  process.exit(1);
}

function duration(flag: string, text: string): number {
  const match = text.trim().match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  const ms = match ? (Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)) * 1000 : 0;
  if (ms <= 0) fail(`${flag} needs a length of time, such as 90s, 25m or 1h30m.`);
  return ms;
}

function whole(flag: string, text: string | undefined): number {
  const value = Number((text ?? '').replace(/,/g, ''));
  if (!Number.isInteger(value) || value <= 0) fail(`${flag} needs a whole number above 0.`);
  return value;
}

async function postJson(session: string, route: string, body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const { host, port } = readServerAddress();
  const response = await fetch(`http://${host}:${port}/api/conv/${encodeURIComponent(session)}/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...serverAuthHeaders() },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, status: response.status, data };
}

class RingLog {
  private lines: string[] = [];
  private partial = '';

  push(chunk: Buffer | string): void {
    const text = this.partial + chunk.toString('utf-8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const parts = text.split('\n');
    this.partial = parts.pop() ?? '';
    for (const line of parts) {
      const cleaned = stripAnsi(line).trimEnd();
      if (cleaned.length === 0) continue;
      this.lines.push(cleaned.length > 400 ? `${cleaned.slice(0, 399)}…` : cleaned);
      if (this.lines.length > LOG_TAIL_LIMIT) this.lines.shift();
    }
  }

  snapshot(): string[] {
    const tail = this.partial.trim();
    if (!tail) return [...this.lines];
    const extra = stripAnsi(tail).slice(0, 400);
    return [...this.lines, extra].slice(-LOG_TAIL_LIMIT);
  }
}

function stripAnsi(input: string): string {
  return input.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '');
}

/** Reads newly appended JSON lines from `LATTICE_JOB_EVENTS` and merges them into `latest`. */
export function readAppendedEvents(file: string, offset: number): { offset: number; patch: EventPayload | null } {
  let fd: number;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return { offset, patch: null };
  }
  try {
    const size = fs.fstatSync(fd).size;
    if (size <= offset) return { offset, patch: null };
    const buf = Buffer.alloc(size - offset);
    const bytes = fs.readSync(fd, buf, 0, buf.length, offset);
    const text = buf.toString('utf-8', 0, bytes);
    const lastNewline = text.lastIndexOf('\n');
    if (lastNewline < 0) return { offset, patch: null };
    const consumed = Buffer.byteLength(text.slice(0, lastNewline + 1), 'utf-8');
    const lines = text.slice(0, lastNewline).split('\n');
    let patch: EventPayload | null = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      try {
        const parsed = parseJson(line);
        if (!parsed || typeof parsed !== 'object') continue;
        const record = parsed as Record<string, unknown>;
        patch ??= {};
        if (typeof record.done === 'number' && Number.isFinite(record.done)) patch.done = Math.max(0, Math.floor(record.done));
        if (typeof record.total === 'number' && Number.isFinite(record.total)) patch.total = Math.max(0, Math.floor(record.total));
        if (typeof record.skipped === 'number' && Number.isFinite(record.skipped)) patch.skipped = Math.max(0, Math.floor(record.skipped));
        const failed = typeof record.failed === 'number' ? record.failed : typeof record.failedCount === 'number' ? record.failedCount : undefined;
        if (failed !== undefined && Number.isFinite(failed)) patch.failedCount = Math.max(0, Math.floor(failed));
        if (typeof record.stage === 'string') patch.stage = record.stage;
        if (typeof record.message === 'string') patch.message = record.message;
        if (typeof record.waiting === 'string') patch.waiting = record.waiting;
        else if (record.waiting === false || record.waiting === null) patch.waiting = '';
      } catch {
        // Ignore malformed lines so one bad write never breaks tracking.
      }
    }
    return { offset: offset + consumed, patch };
  } finally {
    fs.closeSync(fd);
  }
}

/** Names the file that has a background job's output, to the process that runs it. */
const OUTPUT_FILE = 'LATTICE_RUN_OUTPUT';

/** Runs this same command in a process of its own, and returns once Lattice has the job. */
async function startInBackground(label: string): Promise<void> {
  const outputFile = path.join(os.tmpdir(), `lattice-run-${crypto.randomUUID()}.log`);
  const output = fs.openSync(outputFile, 'w', 0o600);
  const runner = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    env: { ...process.env, [OUTPUT_FILE]: outputFile },
    stdio: ['ignore', output, output, 'ipc'],
    detached: true,
  });
  const registered = await new Promise<boolean>((resolve) => {
    runner.once('message', (message) => { resolve((message as { registered: boolean }).registered); });
    runner.once('error', () => { resolve(false); });
    runner.once('exit', () => { resolve(false); });
  });
  if (!registered) {
    process.stderr.write(fs.readFileSync(outputFile, 'utf-8'));
    fail(`"${label}" was not started.`);
  }
  if (runner.connected) runner.disconnect();
  runner.unref();
  process.stdout.write(`"${label}" is running in the background. You will get a message with its result when it ends, so carry on or end your turn.\n`
    + `Its output: ${outputFile}\n`);
}

export async function runManagedJobCommand(args: string[]): Promise<void> {
  if (args.length === 0 || args[0] === '-h' || args[0] === '--help') {
    process.stdout.write(`Usage:\n${RUN_USAGE}`);
    return;
  }
  const sep = args.indexOf('--');
  const flagArgs = sep >= 0 ? args.slice(0, sep) : args;
  const cmdArgs = sep >= 0 ? args.slice(sep + 1) : [];

  if (flagArgs.includes('-h') || flagArgs.includes('--help')) {
    process.stdout.write(`Usage:\n${RUN_USAGE}`);
    return;
  }

  const withValue = new Set(['--session', '--total', '--total-lines', '--from-lines', '--match', '--from-files', '--unit', '--each', '--waiting', '--ttl', ...WHY_FLAGS]);
  const flags: Record<string, string> = {};
  const words: string[] = [];
  let service = false;
  let background = false;
  for (let i = 0; i < flagArgs.length; i++) {
    const arg = flagArgs[i];
    if (arg === '--service') {
      service = true;
      continue;
    }
    if (arg === '--background') {
      background = true;
      continue;
    }
    if (withValue.has(arg)) {
      const val = flagArgs[++i];
      if (val === undefined) fail(`${arg} needs a value.`);
      flags[arg] = val;
      continue;
    }
    if (arg.startsWith('--')) fail(`unknown flag ${arg}.\n\nUsage:\n${RUN_USAGE}`);
    words.push(arg);
  }

  const session = flags['--session'] || process.env.LATTICE_JOB_SESSION || process.env.LATTICE_SESSION;
  if (!session) fail(`--session <your conv id> is required.\n\nUsage:\n${RUN_USAGE}`);
  const label = words.join(' ').trim();
  if (!label) fail(`give the job a plain-English label in quotes.\n\nUsage:\n${RUN_USAGE}`);
  const labelProblem = jobLabelProblem(label);
  if (labelProblem) fail(labelProblem);
  if (cmdArgs.length === 0) fail(`missing command after --.\n\nUsage:\n${RUN_USAGE}`);

  const whyFlag = whyFromFlags(flags);
  if (whyFlag.error) fail(whyFlag.error);
  if (!service && flags['--ttl'] !== undefined) fail('--ttl requires --service.');
  const ttl = service && flags['--ttl'] !== 'never' ? duration('--ttl', flags['--ttl'] ?? '24h') : null;
  if (ttl !== null && !Number.isFinite(new Date(Date.now() + ttl).getTime())) fail('--ttl is too long.');
  const serviceProblem = service ? serviceFlagProblem(flags) : null;
  if (serviceProblem) fail(serviceProblem);
  const note = unwiredTotalNote(flags);
  if (note) process.stderr.write(note);

  if (background && process.env[OUTPUT_FILE] === undefined) return startInBackground(label);
  const outputFile = background ? process.env[OUTPUT_FILE] : undefined;

  const cwd = process.cwd();
  const abs = (p: string) => path.resolve(cwd, p);
  const eventsFile = path.join(os.tmpdir(), `lattice-job-${process.pid}-${crypto.randomBytes(4).toString('hex')}.jsonl`);
  fs.writeFileSync(eventsFile, '');

  const commandDisplay = cmdArgs.map((part) => (/\s/.test(part) ? JSON.stringify(part) : part)).join(' ');

  // Spawn child in its own process group so Stop / SIGTERM cleanly terminates any child subprocesses.
  const child = spawn(cmdArgs[0], cmdArgs.slice(1), {
    cwd,
    // The wrapper points tsx at Lattice's own tsconfig; a tsx command in another checkout must use its own.
    env: { ...process.env, TSX_TSCONFIG_PATH: undefined, LATTICE_JOB_EVENTS: eventsFile, LATTICE_JOB_SESSION: session, LATTICE_JOB_LABEL: label, [OUTPUT_FILE]: undefined },
    stdio: ['inherit', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });

  if (!child.pid) {
    try { fs.unlinkSync(eventsFile); } catch { /* ignore */ }
    fail(`could not start ${cmdArgs[0]}.`);
  }
  const childPid = child.pid;
  const childPgid = process.platform !== 'win32' ? childPid : undefined;
  // Batch work gives way to the Lattice server and open pages, and still gets every core they leave.
  // With 20 busy processes, the slowest 5% of short tasks took 34ms, 29ms with those at 10 and 17ms with them at 15 (27 Dec 2026).
  // What it starts inherits this.
  if (!service) {
    try { os.setPriority(childPid, 15); } catch { /* it has already ended */ }
  }

  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on('exit', (code, signal) => resolve({ code, signal }));
    child.on('error', () => resolve({ code: 1, signal: null }));
  });

  // The wrapper owns the process group even when the Lattice server restarts.
  const expiresAt = ttl === null ? null : Date.now() + ttl;
  let expired = false;
  let expiryTimer: NodeJS.Timeout | undefined;
  let killTimer: NodeJS.Timeout | undefined;
  let forcedStop: Promise<void> | undefined;
  const scheduleExpiry = () => {
    if (expiresAt === null || child.exitCode !== null || child.signalCode !== null) return;
    const remaining = expiresAt - Date.now();
    if (remaining > 0) {
      expiryTimer = setTimeout(scheduleExpiry, Math.min(remaining, 2_147_483_647));
      return;
    }
    expired = true;
    const signal = (sig: NodeJS.Signals) => {
      try {
        if (childPgid) process.kill(-childPgid, sig);
        else child.kill(sig);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
      }
    };
    signal('SIGTERM');
    forcedStop = new Promise<void>((resolve) => {
      killTimer = setTimeout(() => { signal('SIGKILL'); resolve(); }, 5000);
    });
  };
  scheduleExpiry();

  const log = new RingLog();
  // When the command last printed anything, and the last such time sent to the server.
  let lastOutputAt = 0;
  let sentOutputAt = 0;
  child.stdout?.on('data', (chunk: Buffer) => {
    process.stdout.write(chunk);
    log.push(chunk);
    if (chunk.length > 0) lastOutputAt = Date.now();
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(chunk);
    log.push(chunk);
    if (chunk.length > 0) lastOutputAt = Date.now();
  });

  // Register the job with lattice-server right away (best-effort if server is restarting).
  const startBody: Record<string, unknown> = {
    label,
    managed: true,
    pid: childPid,
    wrapperPid: process.pid,
    ...(childPgid !== undefined ? { pgid: childPgid } : {}),
    runCommand: commandDisplay,
    eventsFile,
    ...(flags['--from-lines'] !== undefined ? { lines: abs(flags['--from-lines']) } : {}),
    ...(flags['--match'] !== undefined ? { match: flags['--match'] } : {}),
    ...(flags['--from-files'] !== undefined ? { files: abs(flags['--from-files']) } : {}),
    ...(flags['--total'] !== undefined ? { total: whole('--total', flags['--total']) } : {}),
    ...(flags['--total-lines'] !== undefined ? { totalLines: abs(flags['--total-lines']) } : {}),
    ...(flags['--unit'] !== undefined ? { unit: flags['--unit'] } : {}),
    ...(whyFlag.why ? { why: whyFlag.why } : {}),
    ...(flags['--each'] !== undefined ? { each: duration('--each', flags['--each']) } : {}),
    ...(flags['--waiting']?.trim() ? { waiting: flags['--waiting'].trim() } : {}),
    ...(service ? { service: true } : {}),
    ...(outputFile ? { background: outputFile } : {}),
  };

  let registered = false;
  let exitFile: string | undefined;
  try {
    const res = await postJson(session, 'jobs', startBody);
    if (!res.ok) {
      process.stderr.write(`lattice run: warning — server rejected registration (${typeof res.data.error === 'string' ? res.data.error : res.status})${outputFile ? '' : '; command continues'}.\n`);
    } else {
      registered = true;
      if (typeof res.data.exitFile === 'string') exitFile = res.data.exitFile;
    }
  } catch (error) {
    process.stderr.write(`lattice run: warning — could not reach Lattice server (${error instanceof Error ? error.message : String(error)})${outputFile ? '' : '; command continues'}.\n`);
  }

  if (outputFile) {
    // A job nobody is told of is no use in the background, so it runs only if Lattice took it.
    if (!registered) {
      try { process.kill(childPgid ? -childPgid : childPid, 'SIGTERM'); } catch { /* it has ended */ }
      try { fs.unlinkSync(eventsFile); } catch { /* ignore */ }
    }
    process.send?.({ registered });
    process.disconnect?.();
    if (!registered) process.exit(1);
  }

  let eventsOffset = 0;
  let pendingPatch: EventPayload | null = null;
  let flushTimer: NodeJS.Timeout | null = null;
  let latestMerged: EventPayload = {};

  const mergePatch = (patch: EventPayload) => {
    pendingPatch = { ...(pendingPatch ?? {}), ...patch };
    latestMerged = { ...latestMerged, ...patch };
  };

  /** Send new events, and new output with its time; nothing when neither has changed since the last push. */
  const push = async () => {
    const { offset, patch } = readAppendedEvents(eventsFile, eventsOffset);
    eventsOffset = offset;
    if (patch) mergePatch(patch);
    const newOutput = lastOutputAt > sentOutputAt;
    if (!registered || (!pendingPatch && !newOutput)) return;
    const toSend = pendingPatch ?? {};
    const outputAt = lastOutputAt;
    pendingPatch = null;
    sentOutputAt = outputAt;
    try {
      await postJson(session, 'jobs/update', {
        label,
        ...toSend,
        logTail: log.snapshot(),
        ...(newOutput ? { outputAt } : {}),
      });
    } catch {
      // Server might be restarting; keep latest state in `latestMerged` for next push or finish.
    }
  };

  if (service && registered) {
    const message = expiresAt === null ? 'No automatic expiry'
      : `Expires ${new Date(expiresAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })}`;
    mergePatch({ message });
    void push();
  }

  const flushEvents = async () => {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    await push();
  };

  const scheduleFlush = () => {
    if (flushTimer) return;
    flushTimer = setTimeout(() => { void flushEvents(); }, PUSH_THROTTLE_MS);
  };

  let eventsWatcher: fs.FSWatcher | null = null;
  try {
    eventsWatcher = fs.watch(eventsFile, { persistent: false }, () => {
      scheduleFlush();
    });
  } catch {
    // Fallback periodic check below covers platforms where file watch fails.
  }
  // Periodic log tail + events safety flush every 10s so Running now sees fresh output even between milestones.
  const periodicFlush = setInterval(() => { void push(); }, 10_000);
  periodicFlush.unref?.();

  let signalled: NodeJS.Signals | null = null;
  const forwardSignal = (sig: NodeJS.Signals) => {
    signalled = sig;
    try {
      if (childPgid) process.kill(-childPgid, sig);
      else child.kill(sig);
    } catch {
      // Process may already be gone.
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  const exitResult = await exited;
  const endedAt = Date.now();
  clearTimeout(expiryTimer);
  if (expired && childPgid) {
    // A shell may exit before its server. Give the remaining group the same grace period.
    try { process.kill(-childPgid, 0); await forcedStop; } catch { /* group already gone */ }
  }
  clearTimeout(killTimer);
  clearInterval(periodicFlush);
  if (flushTimer) clearTimeout(flushTimer);
  try { eventsWatcher?.close(); } catch { /* ignore */ }

  // Final drain of events file before reporting exit outcome.
  const finalRead = readAppendedEvents(eventsFile, eventsOffset);
  if (finalRead.patch) mergePatch(finalRead.patch);
  try { fs.unlinkSync(eventsFile); } catch { /* ignore */ }

  const exitCode = expired ? 0 : exitResult.code ?? (exitResult.signal || signalled ? 143 : 1);
  const reason = !expired && (exitResult.signal || signalled)
    ? `Stopped by ${exitResult.signal ?? signalled}`
    : exitCode !== 0
      ? `Exited with code ${exitCode}`
      : undefined;

  if (registered) {
    const reported = await postJson(session, 'jobs/finish', {
      label,
      exitCode,
      ...latestMerged,
      ...(expired ? { message: 'Service expired' } : {}),
      logTail: log.snapshot(),
      ...(reason ? { reason } : {}),
    }).then((res) => res.ok, () => false);
    if (!reported && exitFile) {
      // A server that is restarting finds the exit here when it is back (JobWatch.takeLeftExit), so the command need not wait for it.
      const { done, total, skipped, failedCount } = latestMerged;
      try {
        fs.writeFileSync(exitFile, JSON.stringify({ exitCode, endedAt, reason, done, total, skipped, failedCount }), { flag: 'wx', mode: 0o600 });
      } catch { /* The data folder has moved or gone: the exit stays unknown. */ }
    }
  }

  process.exit(exitCode);
}
