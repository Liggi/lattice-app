/**
 * Reading history while a tool-heavy reply streams — Behavioral Contract
 *
 * Moving up by even a trackpad's few pixels stops following, so the next row
 * of output does not pull the reader back. While they read, the passage under
 * their eyes stays put and the rows above it are not dropped as the live
 * reply adds blocks (dropping them made the scrollbar creep and then jump when
 * the load-more sentinel restored them). Jump to latest resumes following.
 */

import { test, expect, type Page } from '@playwright/test';

const BASE_URL = `http://localhost:${process.env.TEST_PORT ?? '4200'}`;

async function post(path: string, body: unknown = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} failed: ${await response.text()}`);
  return response.json() as Promise<Record<string, unknown>>;
}

/** Starts sampling the list after every frame: scroll position, row count, and the reading line's element. */
async function startSampling(page: Page) {
  await page.getByTestId('message-list').evaluate((list) => {
    const w = window as unknown as { samples: Array<{ scrollTop: number; rows: number; anchorTop: number | null }>; anchor: Element | null };
    w.samples = [];
    w.anchor = null;
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      w.samples.push({
        scrollTop: list.scrollTop + list.clientHeight - list.scrollHeight,
        rows: list.querySelectorAll(':scope > div > [data-message-id]').length,
        anchorTop: w.anchor?.isConnected ? w.anchor.getBoundingClientRect().top : null,
      });
    };
    const frame = () => { channel.port2.postMessage(0); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  });
}

async function samples(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { samples: Array<{ scrollTop: number; rows: number; anchorTop: number | null }> };
    return w.samples.splice(0);
  });
}

test.describe('Reading while a tool-heavy reply streams', () => {
  test.beforeEach(async () => {
    await post('/api/test/reset');
  });

  test('a small scroll up holds; the passage and the rows above it stay; Jump to latest follows again', async ({ page }) => {
    test.setTimeout(45000);
    await page.setViewportSize({ width: 1470, height: 817 });
    await post('/api/test/set-scenario', { scenario: 'streaming-tool-rows' });
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'claude' });
    // More history than the block budget renders at once, so the live reply's
    // blocks would push older rows out.
    for (let i = 0; i < 60; i++) {
      await post('/api/test/inject-message', {
        sessionId: conversationId,
        role: i % 2 ? 'assistant' : 'user',
        content: `HISTORY ${i}. ${'Earlier discussion the reader may come back to. '.repeat(i % 2 ? 10 : 2)}`,
      });
    }

    await page.goto(`/c/${conversationId}`);
    const composer = page.getByTestId('composer-input');
    await expect(composer).toBeVisible({ timeout: 15000 });
    await composer.fill('Work through the search');
    await page.getByTestId('send-button').click();
    await expect(page.getByText('STREAM 2.').first()).toBeVisible({ timeout: 15000 });

    const list = page.getByTestId('message-list');
    await startSampling(page);
    const box = (await list.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

    // A trackpad nudge, inside the distance that used to count as "at the bottom".
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -25);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(1200);
    const nudge = await samples(page);
    const nudged = nudge.at(-1)!.scrollTop;
    expect(nudged).toBeLessThan(-50);
    // Output kept arriving, and nothing scrolled the reader back toward the end
    // (scrollTop rising toward 0); holding their place only ever lowers it.
    for (let i = 1; i < nudge.length; i++) expect(nudge[i].scrollTop).toBeLessThanOrEqual(nudge[i - 1].scrollTop);

    // Read further up, then let go.
    for (let i = 0; i < 20; i++) {
      await page.mouse.wheel(0, -60);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(200);
    await list.evaluate((element) => {
      const r = element.getBoundingClientRect();
      const hit = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height * 0.4).find((n) => n !== element && element.contains(n));
      (window as unknown as { anchor: Element | null }).anchor = hit ?? null;
    });
    await samples(page);
    await page.waitForTimeout(3000);
    const reading = (await samples(page)).filter((s) => s.anchorTop !== null);
    expect(reading.length).toBeGreaterThan(20);
    const tops = reading.map((s) => s.anchorTop!);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2);
    // The rows above the reader were not dropped as the reply grew.
    const rows = reading.map((s) => s.rows);
    for (let i = 1; i < rows.length; i++) expect(rows[i]).toBeGreaterThanOrEqual(rows[i - 1]);

    await page.getByTestId('jump-to-latest').click();
    await expect.poll(() => list.evaluate((element) => element.scrollTop + element.clientHeight - element.scrollHeight)).toBe(0);
    await samples(page);
    await page.waitForTimeout(1200);
    // Following again: the end stays in view as rows keep arriving.
    expect((await samples(page)).every((s) => s.scrollTop === 0)).toBe(true);
    await expect(page.getByText('FINAL STREAM BLOCK')).toBeInViewport({ timeout: 15000 });
  });
});
