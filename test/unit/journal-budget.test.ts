/** The day's limit on writing journals holds over lost answers, restarts and midnight, and what it stopped goes on the next day. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { DatabaseProvider } = await import('../../src/services/infrastructure/database-provider.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { callFailed, DAILY_USD, hold, mostFor, settleCall, spentToday } = await import('../../src/services/sessions/journal-budget.js');

const db = () => DatabaseProvider.getInstance().getDb();
const MODEL = 'claude-sonnet-5-6', EVENING = new Date(2026, 11, 27, 21).getTime(), MORNING = new Date(2026, 11, 28, 9).getTime();
const already = (usd: number | null, held = 0, at = '2026-12-27', what = 'moments'): void => { db().prepare('INSERT INTO journal_calls (day, at, what, model, held_usd, usd) VALUES (?, ?, ?, ?, ?, ?)').run(at, EVENING, what, MODEL, held, usd); };
const request = (text = 'x', max_tokens = 9_500) => ({ model: MODEL, max_tokens, messages: [{ role: 'user' as const, content: text }] });
const MOST = mostFor(request()), call = (at = EVENING) => hold('moments', request(), at);
const refusal = (status: number, type?: string) => Object.assign(new Error(String(status)), { status, error: type ? { type: 'error', error: { type, message: 'no' } } : '<html>Bad gateway</html>' });

beforeEach(async () => {
  DatabaseProvider.resetInstance();
  await new SessionInfoService(':memory:').initialize();
});
afterEach(() => { vi.restoreAllMocks(); DatabaseProvider.resetInstance(); });

describe('a call', () => {
  it('counts for the most it could cost until it says what it did', () => {
    const id = call()!;
    expect(spentToday(EVENING)).toMatchObject({ usd: expect.closeTo(MOST), estimatedUsd: expect.closeTo(MOST), uncountedCalls: 0 });
    settleCall(id, MODEL, { input_tokens: 1_000, output_tokens: 1_000 });
    expect(spentToday(EVENING)).toMatchObject({ usd: expect.closeTo(0.012), estimatedUsd: 0, uncountedCalls: 0 });
  });

  it('has room for a token in every byte of what is sent, at the price of writing it to the cache, and for the longest answer', () => {
    // $2.50 and $10 a million on Sonnet, $5 and $20 on Opus.
    for (const text of ['{}[]();'.repeat(5_000), '語🙂'.repeat(5_000), '"\n'.repeat(5_000)]) {
      const tokens = Buffer.byteLength(text);
      expect(mostFor(request(text, 8_000))).toBeGreaterThan(tokens * 2.5e-6 + 0.08);
      expect(mostFor({ ...request(text, 8_000), model: 'claude-opus-5-5' })).toBeGreaterThan(tokens * 5e-6 + 0.16);
    }
  });

  it('is free when the service itself turned it away or was never reached', () => {
    for (const err of [refusal(529, 'overloaded_error'), refusal(429, 'rate_limit_error'), refusal(400, 'invalid_request_error'), Object.assign(new Error('Connection error.'), { cause: { cause: { code: 'ENOTFOUND' } } })]) callFailed(call()!, err);
    expect(spentToday(EVENING)).toMatchObject({ usd: 0, uncountedCalls: 0 });
  });

  it('stays down for the most when nobody can say what became of it', () => {
    const unclear = [refusal(502), refusal(529), refusal(429), refusal(500, 'api_error'), refusal(504, 'timeout_error'), new Error('Request timed out.'), Object.assign(new Error('Connection error.'), { cause: { code: 'ECONNRESET' } })];
    for (const err of unclear) callFailed(call()!, err);
    settleCall(call()!, MODEL, undefined);
    expect(spentToday(EVENING)).toMatchObject({ usd: expect.closeTo(MOST * 8), uncountedCalls: 8 });
  });
});

describe('the limit', () => {
  it('lets through a call that could just reach it, and not one that could go a hair over', () => {
    already(DAILY_USD - MOST + 1e-6);
    expect(call()).toBeNull();
    db().prepare('UPDATE journal_calls SET usd = usd - 2e-6').run();
    settleCall(call()!, MODEL, { input_tokens: 0, output_tokens: 9_500 });
    expect(spentToday(EVENING).usd).toBeLessThanOrEqual(DAILY_USD);
    expect(call()).toBeNull();
  });

  it('counts what an earlier run of the server left unanswered, and today’s trial by what was measured and what wasn’t', () => {
    already(11.46, 0, '2026-12-27', 'trial');
    already(null, 0.79, '2026-12-27', 'trial');
    already(null, 0.3);
    expect(spentToday(EVENING)).toMatchObject({ usd: expect.closeTo(12.55), estimatedUsd: expect.closeTo(1.09), uncountedCalls: 1 });
    already(DAILY_USD - 12.55 - MOST * 1.5);
    expect(call()).not.toBeNull();
    expect(call()).toBeNull();
  });

  it('starts again at midnight on the server’s clock, and a call belongs to the day it was sent', () => {
    already(DAILY_USD - MOST - 0.001);
    const { resetsAt } = spentToday(EVENING), late = call(resetsAt - 1)!;
    expect(resetsAt).toBe(new Date(2026, 11, 28).getTime());
    expect(call(resetsAt - 1)).toBeNull();
    expect(spentToday(resetsAt).usd).toBe(0);
    settleCall(late, MODEL, { input_tokens: 0, output_tokens: 5_000 });
    expect(spentToday(MORNING).usd).toBe(0);
    expect(call(MORNING)).not.toBeNull();
  });
});
