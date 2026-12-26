/**
 * Flinging up on a phone as earlier messages land — Behavioral Contract
 *
 * Earlier rows are added above the reader as they near the top of what is
 * shown. A touch fling still running at that moment carries on from its old
 * distance to the top of the list, while the list keeps its place from the
 * bottom, so the fling's next step threw the reader up by the whole height
 * that landed. The reader must keep moving only as fast as their fling.
 *
 * Chromium with a phone's touch emulation; the swipes are touch scroll
 * gestures with momentum, sent through the DevTools protocol.
 */

import { test, expect, devices } from '@playwright/test';

const BASE_URL = `http://localhost:${process.env.TEST_PORT ?? '4200'}`;
const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7'];

test.use({ ...phone });

async function post(path: string, body: unknown = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} failed: ${await response.text()}`);
  return response.json() as Promise<Record<string, unknown>>;
}

test.describe('Touch scrolling on a phone', () => {
  test.beforeEach(async () => {
    await post('/api/test/reset');
  });

  test('a swipe through a growing reply never reverses and comes to rest', async ({ page, context }) => {
    await post('/api/test/set-scenario', { scenario: 'streaming-long-message' });
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
    await post('/api/test/inject-message', {
      sessionId: conversationId, role: 'assistant', content: 'Earlier discussion. '.repeat(180),
    });
    await page.goto(`/c/${conversationId}`);
    await page.getByTestId('composer-input').fill('Write a long answer');
    await page.getByTestId('send-button').click();
    const list = page.getByTestId('message-list');
    const row = list.locator('[data-message-id*="codex-msg-long"]').first();
    const box = (await list.boundingBox())!;
    await expect.poll(async () => (await row.boundingBox())?.height ?? 0).toBeGreaterThan(box.height + 80);

    type Sample = { top: number; height: number };
    await row.evaluate(el => {
      const frames: Sample[] = [];
      (window as Window & { swipe?: Sample[] }).swipe = frames;
      const sample = () => {
        const { top, height } = el.getBoundingClientRect();
        frames.push({ top, height });
        requestAnimationFrame(sample);
      };
      sample();
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.synthesizeScrollGesture', {
      x: box.x + box.width / 2, y: box.y + 150, yDistance: 180,
      gestureSourceType: 'touch', speed: 490, preventFling: false,
    });
    await page.waitForTimeout(1800);
    const frames = await page.evaluate(() => (window as Window & { swipe: Sample[] }).swipe);
    // Ignore output before the finger first moves the reply down.
    const start = frames.findIndex((frame, i) => i > 0 && frame.top > frames[i - 1].top);
    expect(start).toBeGreaterThan(0);
    const end = frames.at(-1)!;
    expect(end.top - frames[start].top).toBeGreaterThan(100);
    for (let i = start; i < frames.length; i++) expect(frames[i].top).toBeGreaterThanOrEqual(frames[i - 1].top);
    const rest = frames.slice(-30);
    expect(end.height - rest[0].height).toBeGreaterThan(20);
    expect(rest.every(frame => frame.top === end.top)).toBe(true);
  });

  test('the fling carries on from where the reader is, not from the top of the old list', async ({ page, context }) => {
    test.setTimeout(90000);
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
    for (let i = 0; i < 300; i++) {
      await post('/api/test/inject-message', {
        sessionId: conversationId,
        role: i % 2 ? 'assistant' : 'user',
        content: `HISTORY ${i}. ${'An earlier answer that wraps across lines on a phone. '.repeat(i % 2 ? 8 : 1)}`,
      });
    }

    await page.goto(`/c/${conversationId}`);
    const list = page.getByTestId('message-list');
    await expect(page.getByText('HISTORY 299.')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(500);

    // The list's scroll position and height after every painted frame.
    await list.evaluate((element) => {
      const browser = window as Window & { scrollSamples?: Array<{ scrollTop: number; height: number }> };
      const samples = browser.scrollSamples = [] as Array<{ scrollTop: number; height: number }>;
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { samples.push({ scrollTop: element.scrollTop + element.clientHeight - element.scrollHeight, height: element.scrollHeight }); };
      const frame = () => { channel.port2.postMessage(0); requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
    });

    const box = (await list.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    for (let i = 0; i < 12; i++) {
      await cdp.send('Input.synthesizeScrollGesture', {
        x: box.x + box.width / 2, y: box.y + box.height / 2 - 150,
        yDistance: 500, gestureSourceType: 'touch', speed: 1500, preventFling: false,
      });
    }
    await page.waitForTimeout(1000);
    const frames = await page.evaluate(() => (window as unknown as { scrollSamples: Array<{ scrollTop: number; height: number }> }).scrollSamples);

    // Rows landed above the reader during the swipes...
    const steps = frames.slice(1).map((frame, index) => ({ grew: frame.height - frames[index].height, moved: frame.scrollTop - frames[index].scrollTop }));
    const landings = steps.filter((step, index) => step.grew > 500 || steps[index - 1]?.grew > 500);
    expect(landings.length).toBeGreaterThan(0);
    // ...and in those frames the reader moved by a fling step (tens of
    // pixels), not by the thousands of pixels that landed.
    for (const landing of landings) expect(Math.abs(landing.moved)).toBeLessThan(200);
  });
});
