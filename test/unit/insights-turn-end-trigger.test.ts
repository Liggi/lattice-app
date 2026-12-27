/**
 * When a session is named: on the user's message, once more while the agent
 * works on it, and when it has answered, until it has a name. After that it used to re-run on every new user
 * message, which in long sessions cycled the title through synonyms (107 calls
 * in a day for one coordinator), and to retry at once on every turn end after
 * a failure (589 attempts while the ChatGPT plan was paused, 2026-10-01).
 *
 * As in insights-backfill-backoff.test.ts, the engine is built off the
 * prototype with only what the turn-end path touches injected.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __setGenerationOverridesForTests } from '@/services/infrastructure/generation-gates.js';
import { anthropicService, isRetryableError } from '../../src/services/insights/anthropic-service.js';
import { InsightsEngine, namingDue } from '../../src/services/insights/insights-engine.js';
import { PlanError } from '../../src/services/infrastructure/chatgpt-plan-auth.js';

describe('namingDue', () => {
  it('waits for the second user message, or a worker brief', () => {
    expect(namingDue(null, 1, false)).toBe(false);
    expect(namingDue(null, 2, false)).toBe(true);
    expect(namingDue(null, 0, true)).toBe(true);
  });

  it('runs again only on reaching 4, 8, 16 and so on', () => {
    const due = [3, 4, 5, 7, 8, 9, 16].filter((count) => namingDue(2, count, false));
    expect(due).toEqual([4, 5, 7, 8, 9, 16]);
    expect([5, 6, 7, 8].filter((count) => namingDue(4, count, false))).toEqual([8]);
    // A long session named at 211 messages waits for 256.
    expect(namingDue(211, 255, false)).toBe(false);
    expect(namingDue(211, 256, false)).toBe(true);
  });

  it('treats a brief-only run as no milestone reached', () => {
    expect(namingDue(0, 1, true)).toBe(false);
    expect(namingDue(0, 2, true)).toBe(true);
  });
});

describe('isRetryableError', () => {
  it('does not retry a ChatGPT plan at its usage limit', () => {
    expect(isRetryableError(new PlanError('subscription_sharing_usage_limit_exceeded', 429))).toBe(false);
    expect(isRetryableError(new Error('rate_limit_error'))).toBe(true);
  });
});

describe('InsightsEngine naming', () => {
  const row = { archived: 0, custom_name: null as string | null, project_name: null as string | null };
  const named = { context: { project: 'Tides', area: null, mission: 'Speed up the harbour page', scope: 'feature' }, theme: 'pruning', categories: null, tags: null };
  const declined = { context: null, theme: '', categories: null, tags: null };
  const prompts = { count: 2 };
  const replies: string[] = [];
  let stored: { message_count: number } | null;
  let extract: ReturnType<typeof vi.spyOn>;
  let engine: InsightsEngine;

  beforeEach(() => {
    __setGenerationOverridesForTests({ insights: true });
    row.archived = 0;
    row.custom_name = null;
    row.project_name = null;
    replies.length = 0;
    prompts.count = 2;
    stored = null;
    vi.spyOn(anthropicService, 'isConfigured').mockReturnValue(true);
    extract = vi.spyOn(anthropicService, 'extractSessionInsights').mockResolvedValue(named as never);
    engine = Object.create(InsightsEngine.prototype) as InsightsEngine;
    Object.assign(engine, {
      logger: { warn: () => {}, info: () => {}, debug: () => {}, error: () => {} },
      db: { prepare: () => ({ get: () => row }) },
      namingInFlight: new Set<string>(),
      namingAgain: new Map<string, unknown>(),
      openTopics: new Map<string, unknown>(), nextRead: new Map<string, unknown>(),
      backfillCooldownUntil: new Map<string, number>(),
      failedUntil: new Map<string, number>(),
      readUserInputs: () => ({ userPrompts: Array.from({ length: prompts.count }, (_, i) => `message ${i}`), inputCount: prompts.count, brief: null }),
      readAssistantContent: () => ({ assistantTexts: replies, todoState: null, contentCount: 0 }),
      buildInsightsConversationText: () => 'conversation',
      getInsightsRecord: async () => stored,
      setInsightsRecord: async (record: { message_count: number }) => { stored = record; },
    });
  });
  afterEach(() => {
    __setGenerationOverridesForTests(null);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('skips a session named by hand', async () => {
    row.custom_name = 'Canary reports';
    await engine.onTurnEnd('conv-a');
    expect(extract).not.toHaveBeenCalled();
  });

  it('names at 2 messages and not again until 4', async () => {
    vi.useFakeTimers();
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(120_000);
    prompts.count = 3;
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(120_000);
    prompts.count = 4;
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it('waits ten minutes after a failure instead of retrying on the next turn end', async () => {
    vi.useFakeTimers();
    extract.mockRejectedValue(new PlanError('subscription_sharing_usage_limit_exceeded', 429));
    await engine.onTurnEnd('conv-a');
    await engine.onTurnEnd('conv-a');
    vi.advanceTimersByTime(9 * 60_000);
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2 * 60_000);
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it('names a session on its first message, and again on the second', async () => {
    prompts.count = 1;
    await engine.onInputSent('conv-a');
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(1);
    prompts.count = 2;
    await engine.onInputSent('conv-a');
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it('reads what the agent wrote when it then works in silence, not its first piece', async () => {
    vi.useFakeTimers();
    extract.mockResolvedValue(declined as never);
    prompts.count = 1;
    await engine.onInputSent('conv-a');
    await engine.onInputSent('conv-a');
    replies.push('I\u2019ll open');
    engine.onAgentWrote('conv-a');
    await vi.advanceTimersByTimeAsync(9_000);
    expect(extract).toHaveBeenCalledTimes(1);
    replies.push('It caches the tide tables.');
    engine.onAgentWrote('conv-a');
    extract.mockResolvedValue(named as never);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(extract).toHaveBeenCalledTimes(2);
    replies.push('More.');
    engine.onAgentWrote('conv-a');
    await vi.advanceTimersByTimeAsync(3_600_000);
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it('improves a label that only says what the user pointed at, in the same turn', async () => {
    vi.useFakeTimers();
    extract.mockResolvedValue({ ...named, topicUnclear: true } as never);
    prompts.count = 1;
    await engine.onInputSent('conv-a');
    replies.push('It caches the tide tables.');
    engine.onAgentWrote('conv-a');
    extract.mockResolvedValue(named as never);
    await vi.advanceTimersByTimeAsync(10_000);
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it('keeps a real name when a later read finds only a label or nothing, and leaves its topic closed', async () => {
    vi.useFakeTimers();
    prompts.count = 1;
    await engine.onInputSent('conv-a');
    for (const [count, answer] of [[2, { ...named, context: { ...named.context, mission: 'Review pull request 77' }, topicUnclear: true }], [4, declined]] as const) {
      extract.mockResolvedValue(answer as never);
      prompts.count = count;
      await engine.onInputSent('conv-a');
      expect(stored).toMatchObject({ context: named.context, message_count: count });
      replies.push('It caches the tide tables.');
      engine.onAgentWrote('conv-a');
      await vi.advanceTimersByTimeAsync(60_000);
      await engine.onTurnEnd('conv-a');
    }
    expect(extract).toHaveBeenCalledTimes(3);
  });

  it('reads a talkative agent about nine times in an hour, and not again after its answer until the user writes', async () => {
    vi.useFakeTimers();
    extract.mockResolvedValue(declined as never);
    prompts.count = 1;
    await engine.onInputSent('conv-a');
    for (let second = 0; second < 3600; second++) {
      replies.push('Still going.');
      engine.onAgentWrote('conv-a');
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(extract.mock.calls.length).toBeGreaterThan(7);
    expect(extract.mock.calls.length).toBeLessThan(11);
    replies.push('Done.');
    await engine.onTurnEnd('conv-a');
    const calls = extract.mock.calls.length;
    replies.push('A background job ended.');
    engine.onAgentWrote('conv-a');
    await vi.advanceTimersByTimeAsync(3_600_000);
    await engine.onTurnEnd('conv-a');
    expect(extract).toHaveBeenCalledTimes(calls);
    prompts.count = 2;
    await engine.onInputSent('conv-a');
    prompts.count = 3;
    await engine.onInputSent('conv-a');
    expect(extract).toHaveBeenCalledTimes(calls + 2);
  });

  it('reads a message that arrives during a read when that read finishes', async () => {
    let finish: (value: unknown) => void = () => {};
    extract.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }) as never);
    prompts.count = 1;
    const first = engine.onInputSent('conv-a');
    await vi.waitFor(() => { expect(extract).toHaveBeenCalledTimes(1); });
    prompts.count = 2;
    await engine.onInputSent('conv-a');
    finish(declined);
    await first;
    await vi.waitFor(() => { expect(stored?.message_count).toBe(2); });
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it('names a session whose message arrives while the list is looking at it empty', async () => {
    Object.assign(engine, { getCachedInsightsForSessions: async () => new Map(), resolveCanonicalSessionId: (id: string) => id });
    prompts.count = 0;
    await engine.backfillMissing(['conv-a']);
    prompts.count = 1;
    await engine.onInputSent('conv-a');
    await vi.waitFor(() => { expect(stored?.message_count).toBe(1); });
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it('does not wait for a mission in a project that has a name', async () => {
    row.project_name = 'Harbour timetable';
    extract.mockResolvedValue(declined as never);
    prompts.count = 1;
    await engine.onInputSent('conv-a');
    await engine.onTurnEnd('conv-a');
    expect(extract).not.toHaveBeenCalled();
  });

  it('makes no call with generation off or for an archived session', async () => {
    row.archived = 1;
    await engine.onInputSent('conv-a');
    row.archived = 0;
    __setGenerationOverridesForTests({ insights: false });
    await engine.onInputSent('conv-a');
    expect(extract).not.toHaveBeenCalled();
  });
});
