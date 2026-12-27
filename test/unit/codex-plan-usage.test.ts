import { describe, expect, it } from 'vitest';
import { CodexPlanUsageService, parseCodexPlanUsage } from '../../src/services/infrastructure/codex-plan-usage.js';

const NOW = Date.parse('2026-12-12T20:00:00Z');
const RESET_SEC = Math.floor(Date.parse('2026-12-19T20:00:00Z') / 1000);

describe('CodexPlanUsage', () => {
  it('parses ChatGPT account email, plan type and weekly/5h windows', () => {
    const parsed = parseCodexPlanUsage({
      account: { account: { type: 'chatgpt', email: 'sam@example.com', planType: 'prolite' } },
      rateLimits: {
        rateLimits: {
          planType: 'prolite',
          primary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: RESET_SEC },
          secondary: { usedPercent: 4, windowDurationMins: 300, resetsAt: RESET_SEC },
        },
      },
    }, NOW);

    expect(parsed).toEqual({
      state: 'ok',
      email: 'sam@example.com',
      planType: 'prolite',
      checkedAt: NOW,
      limits: [
        { id: 'primary', window: 'week', windowMins: 10080, percentUsed: 12, resetAt: RESET_SEC * 1000 },
        { id: 'secondary', window: '5h', windowMins: 300, percentUsed: 4, resetAt: RESET_SEC * 1000 },
      ],
    });
  });

  it('reports unavailable when Codex is not signed in to ChatGPT', () => {
    expect(parseCodexPlanUsage({ account: { account: null }, rateLimits: {} }, NOW)).toEqual({
      state: 'unavailable',
      reason: 'Codex is not signed in to a ChatGPT plan',
      checkedAt: NOW,
    });
  });

  it('caches readings for ten minutes and refreshes immediately after invalidate', async () => {
    let now = NOW;
    let calls = 0;
    const service = new CodexPlanUsageService(async () => {
      calls += 1;
      return {
        account: { account: { type: 'chatgpt', email: 'sam@example.com', planType: 'prolite' } },
        rateLimits: { rateLimits: { primary: { usedPercent: calls * 5, windowDurationMins: 10080, resetsAt: RESET_SEC } } },
      };
    }, () => now);

    const first = await service.get();
    expect(first.state === 'ok' && first.limits[0].percentUsed).toBe(5);
    now += 5 * 60_000;
    const second = await service.get();
    expect(second.state === 'ok' && second.limits[0].percentUsed).toBe(5);
    expect(calls).toBe(1);

    service.invalidate();
    const third = await service.get();
    expect(third.state === 'ok' && third.limits[0].percentUsed).toBe(10);
    expect(calls).toBe(2);
  });
});
