/**
 * What writing the journals may cost in a day, the past and the present
 * together, on the server's own clock.
 *
 * The most a call could cost is put down before it is sent and replaced by
 * what it did cost once it says. One that never says, because the connection
 * or the server went, stays down for the most, so neither a restart nor a lost
 * answer makes room for more than the limit.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type Database from 'better-sqlite3';
import { calculateCost } from '../infrastructure/cost-tracker.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';

const db = (): Database.Database => DatabaseProvider.getInstance().getDb();

/** US dollars. */
export const DAILY_USD = 20;
/** Tokens round one message, which take a few. The service says it doesn't charge for any it adds of its own. */
const UNSEEN = 1_000;

export interface CallUsage { input_tokens?: number | null; output_tokens?: number | null; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }

/** The date on the server's clock, as 2026-12-27. */
function dayOf(at: number): string {
  const date = new Date(at), two = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
function midnightAfter(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}
const under = new Set<number>();
const downFor = (day: string): number => db().prepare('SELECT COALESCE(SUM(COALESCE(usd, held_usd)), 0) FROM journal_calls WHERE day = ?').pluck().get(day) as number;

/**
 * The most a request can cost: a token for every byte of it as it is sent, all
 * written to the cache, and the longest answer it allows. A token stands for a
 * byte or more, so no text has more of them; `UNSEEN` is for what the service
 * puts round a message. The one time it wouldn't hold is if the service
 * counted otherwise than it says, and then what it did charge still counts.
 */
export const mostFor = (request: Anthropic.MessageCreateParamsNonStreaming): number =>
  calculateCost(request.model, 0, request.max_tokens, Buffer.byteLength(JSON.stringify(request)) + UNSEEN);

/** Puts a call down for the most it could cost. Null when that could go over what is left of today. */
export function hold(what: string, request: Anthropic.MessageCreateParamsNonStreaming, now = Date.now()): number | null {
  const most = mostFor(request);
  return db().transaction(() => {
    const day = dayOf(now);
    if (downFor(day) + most > DAILY_USD) return null;
    const id = Number(db().prepare('INSERT INTO journal_calls (day, at, what, model, held_usd) VALUES (?, ?, ?, ?, ?)').run(day, now, what, request.model, most).lastInsertRowid);
    under.add(id);
    return id;
  }).immediate();
}

/** Puts down what a call cost. */
export function settleCall(id: number, model: string, usage: CallUsage | null | undefined): void {
  under.delete(id);
  if (typeof usage?.input_tokens !== 'number' || typeof usage.output_tokens !== 'number') return;
  db().prepare('UPDATE journal_calls SET usd = ? WHERE id = ?').run(calculateCost(model, usage.input_tokens, usage.output_tokens, usage.cache_creation_input_tokens ?? 0, usage.cache_read_input_tokens ?? 0), id);
}

/** What the service itself says when it turns a request away before any of it is read by a model. */
const TURNED_AWAY: Record<number, string> = { 400: 'invalid_request_error', 401: 'authentication_error', 403: 'permission_error', 404: 'not_found_error', 413: 'request_too_large', 429: 'rate_limit_error', 529: 'overloaded_error' };
/**
 * A call that was turned away or never reached the service costs nothing. After
 * anything else, a gateway's error or one in the middle of it included, nobody
 * can say, and it stays down for the most.
 */
export function callFailed(id: number, err: unknown): void {
  under.delete(id);
  const { status, error, cause } = (err ?? {}) as { status?: number; error?: { error?: { type?: string } }; cause?: { code?: string; cause?: { code?: string } } };
  const turnedAway = typeof status === 'number' && TURNED_AWAY[status] !== undefined && error?.error?.type === TURNED_AWAY[status];
  const unreached = status === undefined && ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(cause?.code ?? cause?.cause?.code ?? '');
  if (turnedAway || unreached) db().prepare('UPDATE journal_calls SET usd = 0 WHERE id = ?').run(id);
}

export function spentToday(now = Date.now()): { usd: number; limitUsd: number; estimatedUsd: number; uncountedCalls: number; resetsAt: number } {
  const rows = db().prepare(`SELECT id, held_usd AS held, what FROM journal_calls WHERE day = ? AND usd IS NULL`).all(dayOf(now)) as { id: number; held: number; what: string }[];
  return {
    usd: downFor(dayOf(now)), limitUsd: DAILY_USD, estimatedUsd: rows.reduce((sum, { held }) => sum + held, 0),
    uncountedCalls: rows.filter(({ id, what }) => !under.has(id) && what !== 'trial').length, resetsAt: midnightAfter(now),
  };
}
