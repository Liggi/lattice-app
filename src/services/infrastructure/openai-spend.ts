import { open, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, relative, sep } from 'node:path';
import Database from 'better-sqlite3';
import { CODEX_API_KEY_PROVIDER, codexModelProvider } from '../../constants/codex-models.js';
import { parseJson } from '../../utils/json.js';
import { ConfigService } from './config-service.js';
import { DatabaseProvider } from './database-provider.js';
import { userBudgetUsd } from './spend-budget.js';

const API_PROVIDERS = new Set([CODEX_API_KEY_PROVIDER, 'openai_platform']);
const pricesPerMillion = new Map([
  ['gpt-6.3-astra', { input: 8, cached: 0.4, output: 40 }],
  ['gpt-6.2-astra', { input: 8, cached: 0.4, output: 40 }],
  ['gpt-6-astra', { input: 10, cached: 1, output: 50 }],
  ['gpt-6.1-sol', { input: 2, cached: 0.1, output: 10 }],
  ['gpt-5.6-sol', { input: 5, cached: 0.5, output: 30 }],
  ['gpt-5.6-terra', { input: 2, cached: 0.2, output: 12 }],
  ['gpt-5.6-luna', { input: 0.2, cached: 0.02, output: 1.2 }],
]);

export interface OpenAISpend {
  usd: number | null;
  /** The user's own budget (`openai.spendBudgetUsd`), or null when they set none: then no comparison is shown. */
  limitUsd: number | null;
  incomplete: boolean;
}

interface Tokens {
  input_tokens: number;
  cached_input_tokens: number;
  cache_write_input_tokens?: number;
  output_tokens: number;
}

export function openAIRequestUsd(model: string, tokens: Tokens, fast: boolean): number | null {
  const prices = pricesPerMillion.get(model);
  const { input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: written = 0, output_tokens: output } = tokens;
  if (!prices || ![input, cached, written, output].every((count) => Number.isSafeInteger(count) && count >= 0)
    || cached + written > input || input + output === 0) return null;
  const long = input > 272_000;
  const inputCost = (input - cached - written) * prices.input + written * prices.input * 1.25 + cached * prices.cached;
  return (inputCost * (long ? 2 : 1) + output * prices.output * (long ? 1.5 : 1)) * (fast ? 2 : 1) / 1_000_000;
}

interface Thread { id: string; model: string | null; service_tier: string | null }
interface Receipt { rollout_path: string; model_provider: string; tokens_used: number }
interface Total { usd: number; requests: number; incomplete: boolean }
interface RolloutRecord {
  type: string;
  payload: {
    model?: string;
    type?: string;
    info?: { last_token_usage?: Tokens; total_token_usage?: { total_tokens: number } };
  };
}

async function readRequests(file: string, fast: boolean): Promise<Total> {
  const total = { usd: 0, requests: 0, incomplete: false };
  const handle = await open(file, 'r');
  let model = '';
  let seenTokens = 0;
  try {
    for await (const line of handle.readLines()) {
      if (!line.includes('"turn_context"') && !line.includes('"token_count"')) continue;
      let record: RolloutRecord;
      try {
        record = parseJson(line) as RolloutRecord;
      } catch {
        total.incomplete = true;
        if (line.includes('"turn_context"')) model = '';
        continue;
      }
      if (record.type === 'turn_context') model = record.payload.model ?? '';
      if (record.type !== 'event_msg' || record.payload.type !== 'token_count' || !record.payload.info) continue;
      const { last_token_usage: tokens, total_token_usage: running } = record.payload.info;
      if (running && running.total_tokens === seenTokens) continue;
      const cost = tokens && openAIRequestUsd(model, tokens, fast);
      if (running && running.total_tokens !== seenTokens + (tokens?.input_tokens ?? 0) + (tokens?.output_tokens ?? 0)) total.incomplete = true;
      if (running) seenTokens = running.total_tokens;
      if (cost == null) {
        total.incomplete = true;
        continue;
      }
      total.usd += cost;
      total.requests++;
    }
  } finally {
    await handle.close();
  }
  return total;
}

const receipts = new Map<string, { version: string; total: Total }>();

async function threadSpend(home: string, thread: Thread, receipt: Receipt): Promise<Total> {
  const file = await realpath(receipt.rollout_path);
  const root = relative(home, file).split(sep)[0];
  if (!['sessions', 'archived_sessions'].includes(root) || !basename(file).endsWith(`-${thread.id}.jsonl`)) {
    throw new Error('Not a Codex session log');
  }
  const info = await stat(file);
  const fast = thread.service_tier === 'priority';
  const version = `${info.mtimeMs}:${info.size}:${fast}`;
  const cached = receipts.get(file);
  if (cached?.version === version) return cached.total;
  const total = await readRequests(file, fast);
  if (receipt.tokens_used > 0 && !total.requests) total.incomplete = true;
  receipts.set(file, { version, total });
  return total;
}

export async function estimateOpenAISpend(db: Database.Database, codexHome: string, configured: boolean, limitUsd: number | null = null): Promise<OpenAISpend | undefined> {
  const threads = db.prepare(`SELECT s.provider_session_id AS id, s.model, c.service_tier
    FROM conversation_segments s JOIN conversations c USING (conversation_id)
    WHERE s.provider = 'codex' AND s.provider_session_id NOT LIKE 'pending-%'
    GROUP BY s.provider_session_id`).all() as Thread[];
  if (!threads.length) return configured ? { usd: 0, limitUsd, incomplete: false } : undefined;
  const home = await realpath(codexHome);
  const index = (await readdir(home)).filter((name) => /^state_\d+\.sqlite$/.test(name))
    .sort((left, right) => right.localeCompare(left, 'en', { numeric: true }))[0];
  if (!index) throw new Error('Codex session index unavailable');
  const state = new Database(join(home, index), { readonly: true, timeout: 100 });
  const spend: Total = { usd: 0, requests: 0, incomplete: false };
  let hasApi = configured;
  try {
    const lookup = state.prepare<[string], Receipt>('SELECT rollout_path, model_provider, tokens_used FROM threads WHERE id = ?');
    for (const thread of threads) {
      const receipt = lookup.get(thread.id);
      if (!receipt) {
        if (codexModelProvider(thread.model, configured)) {
          hasApi = true;
          spend.incomplete = true;
        }
        continue;
      }
      if (!API_PROVIDERS.has(receipt.model_provider)) continue;
      hasApi = true;
      try {
        const total = await threadSpend(home, thread, receipt);
        spend.usd += total.usd;
        spend.incomplete ||= total.incomplete;
        spend.requests += total.requests;
      } catch {
        spend.incomplete = true;
      }
    }
  } finally {
    state.close();
  }
  if (!hasApi) return undefined;
  return {
    usd: !spend.requests && spend.incomplete ? null : spend.usd,
    limitUsd,
    incomplete: spend.incomplete,
  };
}

let cached: { until: number; result: Promise<OpenAISpend | undefined> } | undefined;

export function openAISpend(): Promise<OpenAISpend | undefined> {
  if (!cached || cached.until <= Date.now()) {
    const home = process.env.CODEX_HOME || join(homedir(), '.codex');
    const openai = ConfigService.getInstance().getConfig().openai;
    const configured = Boolean(openai?.apiKey);
    const limitUsd = userBudgetUsd(openai?.spendBudgetUsd);
    const result = estimateOpenAISpend(DatabaseProvider.getInstance().getDb(), home, configured, limitUsd)
      .catch(() => ({ usd: null, limitUsd, incomplete: true }));
    cached = { until: Date.now() + 60_000, result };
  }
  return cached.result;
}
