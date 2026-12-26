import { test, expect, devices } from '@playwright/test';

const BASE_URL = `http://localhost:${process.env.TEST_PORT ?? '4200'}`;
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];

test.use({ browserName: 'webkit', ...iPhone });

async function post(path: string, body: unknown = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} failed: ${await response.text()}`);
  return response.json() as Promise<Record<string, unknown>>;
}

test.describe('Reading higher in a streaming reply on a phone', () => {
  test.beforeEach(async () => {
    await post('/api/test/reset');
  });

  test('the words being read stay still while the same reply grows below', async ({ page }) => {
    await post('/api/test/set-scenario', { scenario: 'streaming-long-message' });
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
    for (let index = 0; index < 12; index++) {
      await post('/api/test/inject-message', {
        sessionId: conversationId,
        role: index % 2 ? 'assistant' : 'user',
        content: `HISTORY ${index}. ${'An earlier answer that wraps across lines on a phone. '.repeat(index % 2 ? 6 : 1)}`,
      });
    }

    await page.goto(`/c/${conversationId}`);
    const composer = page.getByTestId('composer-input');
    await expect(composer).toBeVisible({ timeout: 15000 });
    await composer.fill('Write a long answer');
    await page.getByTestId('send-button').click();
    await expect(page.getByText(/LIVE REPLY/)).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1500);

    const list = page.getByTestId('message-list');
    await list.evaluate(async (element) => {
      // Reverse direction without reaching the end. A small correction while
      // reading must not hand control back to the stream.
      for (const top of [-64, -24]) {
        const scrolled = new Promise<void>((resolve) => element.addEventListener('scroll', () => resolve(), { once: true }));
        element.scrollTop = element.scrollHeight - element.clientHeight + top;
        await scrolled;
      }
    });
    await page.waitForTimeout(300);

    const word = await list.evaluate((element) => {
      const probe = window as unknown as { tops: number[]; range: Range };
      const box = element.getBoundingClientRect();
      const at = document.caretRangeFromPoint(box.left + box.width / 2 - 40, box.top + box.height * 0.4)!;
      const text = at.startContainer.textContent ?? '';
      let start = at.startOffset;
      while (start > 0 && /\S/.test(text[start - 1])) start--;
      let end = at.startOffset;
      while (end < text.length && /\S/.test(text[end])) end++;
      probe.range = document.createRange();
      probe.range.setStart(at.startContainer, start);
      probe.range.setEnd(at.startContainer, end);
      probe.tops = [];
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { probe.tops.push(probe.range.getBoundingClientRect().top); };
      const frame = () => { channel.port2.postMessage(0); requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
      return { text: probe.range.toString(), inLiveReply: !!at.startContainer.parentElement?.closest('[data-message-id*="codex-msg-long"]') };
    });
    expect(word.inLiveReply).toBe(true);
    await page.waitForTimeout(2500);
    const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);

    expect(tops.length).toBeGreaterThan(60);
    // Even a fraction of a CSS pixel can move glyphs on a high-DPI screen.
    expect(Math.max(...tops) - Math.min(...tops)).toBe(0);

    await page.getByTestId('jump-to-latest').click();
    await expect.poll(() => list.evaluate((element) => element.scrollTop + element.clientHeight - element.scrollHeight)).toBe(0);
    await page.waitForTimeout(600);
    expect(await list.evaluate((element) => element.scrollTop + element.clientHeight - element.scrollHeight)).toBe(0);
  });
});
