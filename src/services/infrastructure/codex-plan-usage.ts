import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import readline from 'node:readline';
import { agentEnv } from './agent-env.js';
import { createLogger } from './logger.js';
import { parseJson } from '../../utils/json.js';

const logger = createLogger('CodexPlanUsage');

/** Codex answers the plan questions for its default provider, which the user's own config may point elsewhere. */
const CHATGPT_PLAN_PROVIDER_CONFIG = [
  '-c', 'model_providers.chatgpt_plan.name="ChatGPT Plan"',
  '-c', 'model_providers.chatgpt_plan.base_url="https://chatgpt.com/backend-api/codex"',
  '-c', 'model_providers.chatgpt_plan.wire_api="responses"',
  '-c', 'model_providers.chatgpt_plan.requires_openai_auth=true',
  '-c', 'model_provider="chatgpt_plan"',
];

/** One rate-limit window Codex reports for the ChatGPT plan (e.g. weekly or 5-hour). */
export interface CodexPlanLimit {
  id: string;
  window: 'week' | '5h' | 'other';
  windowMins: number;
  percentUsed: number;
  /** Epoch ms of the reset, or null when Codex reports none. */
  resetAt: number | null;
}

export type CodexPlanUsage =
  | { state: 'ok'; email: string | null; planType: string | null; limits: CodexPlanLimit[]; checkedAt: number }
  | { state: 'unavailable'; reason: string; checkedAt: number };

interface RawWindow {
  usedPercent?: unknown;
  windowDurationMins?: unknown;
  resetsAt?: unknown;
}

interface RawAccountRead {
  account?: { type?: unknown; email?: unknown; planType?: unknown } | null;
}

interface RawRateLimitsRead {
  rateLimits?: {
    planType?: unknown;
    primary?: RawWindow | null;
    secondary?: RawWindow | null;
  } | null;
}

export interface CodexPlanProbeResult {
  account: RawAccountRead;
  rateLimits: RawRateLimitsRead;
}

function toLimit(id: string, raw: RawWindow | null | undefined): CodexPlanLimit | null {
  if (!raw || typeof raw.usedPercent !== 'number' || !Number.isFinite(raw.usedPercent)) return null;
  const mins = typeof raw.windowDurationMins === 'number' && Number.isFinite(raw.windowDurationMins) && raw.windowDurationMins > 0
    ? raw.windowDurationMins
    : 0;
  const window: CodexPlanLimit['window'] = mins >= 6 * 24 * 60 ? 'week' : mins === 300 ? '5h' : 'other';
  const resetsAtSec = typeof raw.resetsAt === 'number' && Number.isFinite(raw.resetsAt) && raw.resetsAt > 0
    ? raw.resetsAt
    : null;
  return {
    id,
    window,
    windowMins: mins,
    percentUsed: Math.min(100, Math.max(0, Math.round(raw.usedPercent))),
    resetAt: resetsAtSec === null ? null : resetsAtSec * 1000,
  };
}

/** Parses `account/read` + `account/rateLimits/read` replies from Codex app-server. */
export function parseCodexPlanUsage(probe: CodexPlanProbeResult, checkedAt: number): CodexPlanUsage {
  const account = probe.account?.account;
  if (!account || account.type !== 'chatgpt') {
    return { state: 'unavailable', reason: 'Codex is not signed in to a ChatGPT plan', checkedAt };
  }
  const email = typeof account.email === 'string' && account.email.trim() ? account.email.trim() : null;
  const planType = typeof account.planType === 'string' && account.planType.trim()
    ? account.planType.trim()
    : (typeof probe.rateLimits?.rateLimits?.planType === 'string' ? probe.rateLimits.rateLimits.planType : null);
  const limits = [
    toLimit('primary', probe.rateLimits?.rateLimits?.primary),
    toLimit('secondary', probe.rateLimits?.rateLimits?.secondary),
  ].filter((limit): limit is CodexPlanLimit => limit !== null);

  if (limits.length === 0) {
    return { state: 'unavailable', reason: 'Codex reported no plan limits', checkedAt };
  }
  return { state: 'ok', email, planType, limits, checkedAt };
}

const FRESH_MS = 10 * 60_000;
const PROBE_TIMEOUT_MS = 15_000;

type ProbeRunner = () => Promise<CodexPlanProbeResult>;

/** Probes Codex app-server once for the ChatGPT account and rate limits, spending no tokens. */
const runCodexPlanProbe: ProbeRunner = () => new Promise((resolve, reject) => {
  const env = agentEnv();
  delete env.OPENAI_API_KEY;
  const child = spawn('codex', [
    ...CHATGPT_PLAN_PROVIDER_CONFIG,
    'app-server',
    '--listen', 'stdio://',
  ], {
    cwd: tmpdir(),
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let settled = false;
  let account: RawAccountRead | undefined;
  let rateLimits: RawRateLimitsRead | undefined;
  let stderrTail = '';

  const finish = (err: Error | null) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    try { child.kill('SIGTERM'); } catch { /* already exited */ }
    if (err) reject(err);
    else resolve({ account: account ?? {}, rateLimits: rateLimits ?? {} });
  };

  const timer = setTimeout(() => {
    finish(new Error('Timed out reading Codex plan usage'));
  }, PROBE_TIMEOUT_MS);

  child.on('error', (error) => finish(error));
  child.stderr.on('data', (chunk: Buffer | string) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-1024);
  });
  child.on('exit', (code) => {
    if (!settled) {
      finish(new Error(`Codex app-server exited (${code ?? 'signal'})${stderrTail ? `: ${stderrTail.trim()}` : ''}`));
    }
  });

  const send = (payload: Record<string, unknown>) => {
    if (!child.stdin.writable) return;
    child.stdin.write(`${JSON.stringify(payload)}\n`);
  };

  const lines = readline.createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    if (settled) return;
    let msg: { id?: number; result?: unknown; error?: { message?: string } };
    try {
      msg = parseJson(line) as { id?: number; result?: unknown; error?: { message?: string } };
    } catch {
      return;
    }
    if (msg.id === 1) {
      if (msg.error) {
        finish(new Error(msg.error.message || 'Codex initialize failed'));
        return;
      }
      send({ jsonrpc: '2.0', method: 'initialized', params: {} });
      send({ jsonrpc: '2.0', id: 2, method: 'account/read', params: { refreshToken: false } });
      send({ jsonrpc: '2.0', id: 3, method: 'account/rateLimits/read', params: null });
      return;
    }
    if (msg.id === 2) {
      account = (msg.result ?? {}) as RawAccountRead;
    } else if (msg.id === 3) {
      rateLimits = (msg.result ?? {}) as RawRateLimitsRead;
    }
    if (account !== undefined && rateLimits !== undefined) {
      finish(null);
    }
  });

  send({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { clientInfo: { name: 'lattice-plan-usage', version: '0.0.1' }, capabilities: { experimentalApi: true } },
  });
});

/**
 * ChatGPT plan usage, read through Codex and kept for ten minutes. A stale
 * reading is returned at once while a new one is fetched.
 */
export class CodexPlanUsageService {
  private cached: CodexPlanUsage | null = null;
  private inflight: Promise<CodexPlanUsage> | null = null;

  constructor(private readonly run: ProbeRunner = runCodexPlanProbe, private readonly now: () => number = Date.now) {}

  async get(): Promise<CodexPlanUsage> {
    if (this.cached && this.now() - this.cached.checkedAt < FRESH_MS) return this.cached;
    const refresh = this.refresh();
    return this.cached ?? refresh;
  }

  /**
   * The last reading at once, without waiting on Codex: null until the first
   * read finishes. A missing or stale reading starts a fresh one.
   */
  peek(): CodexPlanUsage | null {
    if (!this.cached || this.now() - this.cached.checkedAt >= FRESH_MS) void this.refresh();
    return this.cached;
  }

  /** Clears the cached reading so the next check fetches fresh account and limit info. */
  invalidate(): void {
    this.cached = null;
  }

  private refresh(): Promise<CodexPlanUsage> {
    this.inflight ??= this.read().then((usage) => {
      this.cached = usage;
      return usage;
    }).finally(() => { this.inflight = null; });
    return this.inflight;
  }

  private async read(): Promise<CodexPlanUsage> {
    const checkedAt = this.now();
    try {
      return parseCodexPlanUsage(await this.run(), checkedAt);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.warn('Could not read Codex plan usage', { reason });
      return { state: 'unavailable', reason, checkedAt };
    }
  }
}

export const codexPlanUsage = new CodexPlanUsageService();
