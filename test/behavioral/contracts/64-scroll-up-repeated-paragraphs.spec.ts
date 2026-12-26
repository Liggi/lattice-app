/**
 * Scrolling up into a long reply whose paragraphs all open alike — Behavioral Contract
 *
 * A long Codex reply arrives as many small events, so the newest history page
 * holds only its end, and scrolling up loads a middle stretch of the same
 * message into the row on screen. Every paragraph opens with the same words,
 * so the row's text looks unchanged at the start: nothing in the text says
 * the message grew above the reader. The numbered words being read must not
 * move when that page lands.
 */

import { test, expect } from '@playwright/test';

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

test.describe('Scrolling up into a long reply whose paragraphs all open alike', () => {
  test.beforeEach(async () => {
    await post('/api/test/reset');
  });

  test('the words being read stay put when an earlier stretch of the same reply loads above them', async ({ page }) => {
    test.setTimeout(45000);
    await page.setViewportSize({ width: 1470, height: 817 });
    await post('/api/test/set-scenario', { scenario: 'paged-repeated-middle' });
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });

    await page.goto(`/c/${conversationId}`);
    const composer = page.getByTestId('composer-input');
    await expect(composer).toBeVisible({ timeout: 15000 });
    await composer.fill('Write the long reply');
    await page.getByTestId('send-button').click();
    await expect(page.getByText(/w0259/)).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 15000 });

    await page.reload();
    const list = page.getByTestId('message-list');
    await expect(list).toBeVisible();
    await expect(page.getByText(/w0259/)).toBeAttached();
    expect(await list.evaluate((element) => element.scrollTop + element.clientHeight - element.scrollHeight)).toBe(0);
    await expect(page.getByText(/w0120\b/)).toHaveCount(0);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/history\?/, async (route) => { await held; await route.continue(); });

    // Still a full screen away from the edge, the trip for the next
    // page should already be under way. Hold it until we reach the edge.
    const started = page.waitForRequest(/\/history\?.*completeText=1/);
    // Resize after the browser's scroll-event phase so layout observes
    // the new position before the first scroll event reaches the list.
    await list.evaluate(element => new Promise<void>(resolve => {
      requestAnimationFrame(() => {
        element.scrollTop = element.clientHeight;
        element.style.height = `${element.clientHeight - 1}px`;
        resolve();
      });
    }));
    await list.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    expect(await list.evaluate(element => element.scrollTop < 2 * element.clientHeight)).toBe(true);
    await started;
    expect(await list.evaluate(element =>
      element.scrollTop,
    )).toBeGreaterThan(200);

    const box = (await list.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let index = 0; index < 150; index++) {
      await page.mouse.wheel(0, -60);
      await page.waitForTimeout(16);
      if (await list.evaluate((element) => element.scrollTop < 2)) break;
    }
    await page.waitForTimeout(300);
    // Rest with a repeated paragraph a third of the way down, where the list
    // takes its reading line: its element is the one reused for other text.
    await list.evaluate((element) => {
      const r = element.getBoundingClientRect();
      const line = r.top + r.height / 3;
      const repeated = [...element.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Checked this part') && p.getBoundingClientRect().top > line);
      if (repeated) element.scrollTop += repeated.getBoundingClientRect().top - line + 4;
    });
    await page.waitForTimeout(300);

    const token = await list.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      for (let dy = 0; dy < 300; dy += 10) {
        const at = document.caretRangeFromPoint(bounds.left + bounds.width / 2 - 40, bounds.top + bounds.height * 0.2 + dy);
        const words = at?.startContainer.textContent?.match(/w\d{4}/g);
        if (words) return words[0];
      }
      return null;
    });
    expect(token).not.toBeNull();
    const topOf = (word: string) => list.evaluate((element, targetWord) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const index = node.textContent!.indexOf(targetWord);
        if (index < 0) continue;
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + targetWord.length);
        return range.getBoundingClientRect().top;
      }
      return null;
    }, word);

    const prefix = () => list.evaluate((e) => (e.querySelector('[data-message-id*="codex-msg-repeated"]')?.textContent ?? '').slice(0, 80));
    const prefixBefore = await prefix();
    const before = await topOf(token!);
    expect(before).not.toBeNull();
    const heightBefore = await list.evaluate((element) => element.scrollHeight);
    release();
    await expect(page.getByText(/w0120\b/)).toBeAttached({ timeout: 15000 });
    await page.waitForTimeout(300);
    expect(await list.evaluate((element) => element.scrollHeight)).toBeGreaterThan(heightBefore);
    const after = await topOf(token!);
    // The row still opens with the same words: only the load itself says history arrived.
    expect(await prefix()).toBe(prefixBefore);
    expect(after).not.toBeNull();
    expect(Math.abs(after! - before!)).toBeLessThan(2);
  });
});
