// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlanUsageMenuRow, planUsageAlert } from '../../src/web/chat/components/ConversationHeader/PlanUsageControl';

const NOW = Date.parse('2026-11-25T20:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Claude at 50% / 28% two days before its reset (pace 71%: lasting). */
const claude = {
  state: 'ok' as const,
  checkedAt: NOW,
  limits: [
    { window: 'week' as const, scope: 'all models', percentUsed: 50, resets: 'Nov 27 at 8pm' },
    { window: 'week' as const, scope: 'Fable', percentUsed: 28, resets: 'Nov 27 at 8pm' },
  ],
};
const spend = { today: { usd: 0, countedTurns: 0, uncountedTurns: 0 }, last7Days: { usd: 1000, countedTurns: 1, uncountedTurns: 0 }, budget: { usd: 1402, countedTurns: 1, uncountedTurns: 0, limitUsd: 500, days: 30 } };

function gemini(weekly: number, fiveHour: number, fiveHourResetIn = 4 * HOUR, others = 0, weeklyResetIn = 6 * DAY) {
  return {
    state: 'ok' as const,
    checkedAt: NOW,
    limits: [
      { id: 'gemini-weekly', group: 'Gemini Models', window: 'week' as const, percentUsed: weekly, resetAt: NOW + weeklyResetIn },
      { id: 'gemini-5h', group: 'Gemini Models', window: '5h' as const, percentUsed: fiveHour, resetAt: NOW + fiveHourResetIn },
      { id: '3p-weekly', group: 'Claude and GPT models', window: 'week' as const, percentUsed: others, resetAt: others ? NOW + 6 * DAY : null },
      { id: '3p-5h', group: 'Claude and GPT models', window: '5h' as const, percentUsed: 0, resetAt: null },
    ],
  };
}

const renderPanel = (body: unknown) => renderRow(body);

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Gemini plan in the usage display', () => {
  it('a healthy Gemini plan raises no alert, though the old API estimate is far over $500', () => {
    expect(planUsageAlert({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 13) })).toBeNull();
    expect(planUsageAlert({ claude, gemini: spend })).toBe('rose');
  });

  it('a 5-hour limit pacing to run out within half an hour is rose; later before the reset is amber', () => {
    // An hour into the 5-hour window (20% gone): 80% used runs out 15 minutes from now.
    expect(planUsageAlert({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 80) })).toBe('rose');
    // 30% used runs out at 67% of the window, two and a third hours from now.
    expect(planUsageAlert({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 30) })).toBe('amber');
  });

  it('an unreadable Gemini plan adds no tone of its own', () => {
    expect(planUsageAlert({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: { state: 'unavailable', reason: 'x', checkedAt: NOW } })).toBeNull();
  });

  it('shows the weekly and 5-hour limits and hides an unused model group', async () => {
    const row = await renderPanel({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 13) });
    expect(row.getAttribute('aria-label')).toContain('Gemini weekly 3% used, 5-hour 13% used');
    expect(screen.getByText('Gemini plan')).toBeTruthy();
    expect(screen.getAllByText('Lasts until the reset')).toHaveLength(2);
    expect(screen.getByText('Weekly')).toBeTruthy();
    expect(screen.getByText('5-hour')).toBeTruthy();
    expect(screen.queryByText('Claude, GPT')).toBeNull();
    expect(screen.queryByText('Gemini API')).toBeNull();
  });

  it('does not judge pace before a tenth of the window has gone', async () => {
    // Five hours into the week (3% gone) with 3% used: a straight-line pace would run out an hour before the reset.
    await renderPanel({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 13, 55 * 60_000, 0, 7 * DAY - 5 * HOUR + 10 * 60_000) });
    expect(screen.getAllByText('Lasts until the reset')).toHaveLength(2);
  });

  it('names the 5-hour limit when it runs out first, and lists a model group once used', async () => {
    await renderPanel({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 30, 4 * HOUR, 12) });
    expect(screen.getByText(/^5-hour runs out \d{1,2}(:\d{2})?[ap]m, resets \d{1,2}(:\d{2})?[ap]m$/)).toBeTruthy();
    expect(screen.getByText('Claude, GPT')).toBeTruthy();
    expect(screen.getByText('12%')).toBeTruthy();
  });

  it('marks an unreadable plan instead of falling back to the API budget', async () => {
    const row = await renderPanel({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: { state: 'unavailable', reason: 'agy is not signed in', checkedAt: NOW } });
    expect(row.getAttribute('aria-label')).toContain('Gemini plan unreadable');
    expect(screen.getByText("Couldn't read the plan: agy is not signed in")).toBeTruthy();
  });

  it('keeps the API spend view when a Cloud project is billed', async () => {
    await renderPanel({ claude, gemini: spend, geminiMode: 'api' });
    expect(screen.getByText('Gemini API')).toBeTruthy();
    expect(screen.queryByText('Gemini plan')).toBeNull();
  });
});

async function renderRow(body: unknown, ok = true) {
  vi.stubGlobal('fetch', vi.fn(async () => (ok ? new Response(JSON.stringify(body)) : new Response('down', { status: 503 }))));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PlanUsageMenuRow open onToggle={() => {}} className="flex" />
    </QueryClientProvider>,
  );
  const row = await screen.findByTestId('plan-usage');
  await vi.waitFor(() => expect(row.getAttribute('aria-label')).not.toBe('Usage: Usage loading'));
  return row;
}

const meters = (row: HTMLElement) => [...row.querySelectorAll<HTMLElement>('[data-meter]')];

describe('OpenAI API budget', () => {
  const base = { claude, gemini: spend, geminiMode: 'plan' as const, geminiPlan: gemini(3, 13) };

  it('adds one cumulative spend bar alongside, not instead of, the two plans', async () => {
    const reading = { ...base, openai: { usd: 125, limitUsd: 500, incomplete: false } };
    const row = await renderRow(reading);
    expect(meters(row)).toHaveLength(5);
    expect((meters(row)[4].firstElementChild as HTMLElement).style.width).toBe('25%');
    expect(row.getAttribute('aria-label')).toContain('OpenAI API $125.00 of $500 estimated');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('125');
    expect(screen.getByText('OpenAI API spend')).toBeTruthy();
    expect(screen.getByText('$500 budget')).toBeTruthy();
    expect(planUsageAlert(reading)).toBeNull();
  });

  it('caps the fill but keeps the full dollar amount and signals an incomplete estimate', async () => {
    const reading = { ...base, openai: { usd: 548.67, limitUsd: 500, incomplete: true } };
    const row = await renderRow(reading);
    expect((meters(row)[4].firstElementChild as HTMLElement).style.width).toBe('100%');
    expect(screen.getByText('$548.67')).toBeTruthy();
    expect(screen.getByText('Some requests not counted')).toBeTruthy();
    expect(planUsageAlert(reading)).toBe('rose');
  });

  it('does not present an unreadable estimate as zero or obscure the other plans', async () => {
    const row = await renderRow({ ...base, openai: { usd: null, limitUsd: 500, incomplete: true } });
    expect(meters(row)).toHaveLength(4);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText("Couldn't read Codex API usage")).toBeTruthy();
  });

  it('shows the ChatGPT plan meter when OpenAI is in plan mode, without raising an alert from old API spend', async () => {
    const reading = {
      ...base,
      openaiMode: 'plan' as const,
      openaiPlan: {
        state: 'ok' as const,
        email: 'sam@example.com',
        planType: 'prolite',
        checkedAt: NOW,
        limits: [{ id: 'primary', window: 'week' as const, windowMins: 10080, percentUsed: 8, resetAt: NOW + 6 * DAY }],
      },
      openai: { usd: 548.67, limitUsd: 500, incomplete: false },
    };
    const row = await renderRow(reading);
    expect(meters(row)).toHaveLength(5);
    expect(row.getAttribute('aria-label')).toContain('ChatGPT weekly 8% used');
    expect(screen.getByText('ChatGPT plan')).toBeTruthy();
    expect(screen.queryByText('OpenAI API spend')).toBeNull();
    expect(planUsageAlert(reading)).toBeNull();
  });

  it('shows the spend alone, with no bar or alert, when the user has set no budget', async () => {
    const reading = { ...base, openai: { usd: 812.4, limitUsd: null, incomplete: false } };
    const row = await renderRow(reading);
    expect(meters(row)).toHaveLength(4);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByTestId('openai-spend-alone').textContent).toBe('$812.40 so far');
    expect(row.getAttribute('aria-label')).toContain('OpenAI API $812.40 estimated');
    expect(row.getAttribute('aria-label')).not.toContain('budget');
    expect(planUsageAlert(reading)).toBeNull();
  });

  it('compares Gemini API spend with nothing until the user sets a budget', async () => {
    const reading = { claude, gemini: { ...spend, budget: { ...spend.budget, limitUsd: null } }, geminiMode: 'api' as const };
    const row = await renderRow(reading);
    expect(meters(row).length).toBe(2);
    expect(screen.getByTestId('gemini-spend-alone').textContent).toBe('$1,402 spent');
    expect(screen.getByText('Last 30 days')).toBeTruthy();
    expect(planUsageAlert(reading)).not.toBe('rose');
  });
});

describe('usage bars', () => {
  it('draws two bars per provider on the Gemini plan, and one for the API budget', async () => {
    expect(meters(await renderRow({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 13) }))).toHaveLength(4);
    cleanup();
    expect(meters(await renderRow({ claude, gemini: spend, geminiMode: 'api' }))).toHaveLength(3);
  });

  it('shows any use as at least a stub, and no fill at 0%', async () => {
    const [, , weekly, fiveHour] = meters(await renderRow({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(4, 0) }));
    expect((weekly.firstElementChild as HTMLElement).style.width).toBe('4%');
    expect((weekly.firstElementChild as HTMLElement).style.minWidth).toBe('3px');
    expect(fiveHour.firstElementChild).toBeNull();
  });

  it('colours only the bar that runs out', async () => {
    const tones = meters(await renderRow({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 80) })).map((m) => m.dataset.meter);
    expect(tones).toEqual(['calm', 'calm', 'calm', 'rose']);
  });

  it('marks how much of each window has gone on the popover bars', async () => {
    await renderRow({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 13) });
    const gone = screen.getAllByTestId('pace-mark').map((m) => Number(m.parentElement!.dataset.elapsed));
    // Claude two days before a weekly reset; Gemini weekly six days before, 5-hour four hours before.
    expect(gone).toEqual([71, 71, 14, 20]);
    expect(screen.getAllByTitle('71% of the week gone')).toHaveLength(2);
    expect(screen.getByTitle('20% of the 5 hours gone')).toBeTruthy();
  });

  it('draws no bars for an unreadable Claude plan', async () => {
    const row = await renderRow({ claude: { state: 'unavailable', reason: 'not signed in', checkedAt: NOW }, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 13) });
    expect(row.getAttribute('aria-label')).toContain('Claude plan unreadable');
    expect(meters(row)).toHaveLength(2);
  });

  it('says so when usage cannot be fetched, without drawing bars', async () => {
    const row = await renderRow(null, false);
    expect(row.getAttribute('aria-label')).toBe("Usage: Usage couldn't be loaded");
    expect(meters(row)).toHaveLength(0);
    expect(screen.getByText("Couldn't load usage right now")).toBeTruthy();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ claude, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 13) }))));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await vi.waitFor(() => expect(meters(row)).toHaveLength(4));
  });

  it('keys the pace marks, names the Gemini weekly reset, and drops a reset the verdict already gives', async () => {
    const used = { ...claude, limits: [{ ...claude.limits[0], percentUsed: 100 }, claude.limits[1]] };
    await renderRow({ claude: used, gemini: spend, geminiMode: 'plan', geminiPlan: gemini(3, 13) });
    expect(screen.getByText("Time gone in each limit's window")).toBeTruthy();
    expect(screen.getByText(/^Weekly resets /)).toBeTruthy();
    expect(screen.getByText(/^Used up until /)).toBeTruthy();
    expect(screen.queryByText(/^Resets /)).toBeNull();
  });

  it('shows no pace key in budget mode, where no bar has a mark', async () => {
    await renderRow({ claude: { state: 'unavailable', reason: 'x', checkedAt: NOW }, gemini: spend, geminiMode: 'api' });
    expect(screen.queryByTestId('pace-mark')).toBeNull();
    expect(screen.queryByText("Time gone in each limit's window")).toBeNull();
  });
});
