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

test.describe('Scrolling up into older history of the reply being read', () => {
  test.beforeEach(async () => {
    await post('/api/test/reset');
  });

  async function openPagedReply(page: Page, viewport: { width: number; height: number }) {
    test.setTimeout(45000);
    await page.setViewportSize(viewport);
    await post('/api/test/set-scenario', { scenario: 'paged-long-reply' });
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });

    await page.goto(`/c/${conversationId}`);
    const composer = page.getByTestId('composer-input');
    await expect(composer).toBeVisible({ timeout: 15000 });
    await composer.fill('Write the long reply');
    await page.getByTestId('send-button').click();
    await expect(page.getByText(/w0519/)).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 15000 });

    // Older history is asked for as soon as the chat has opened, so it is held from before then.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/history\?.*completeText=1/, async (route) => { await held; await route.continue(); });
    const requested = page.waitForRequest(/\/history\?.*completeText=1/);
    await page.reload();
    const list = page.getByTestId('message-list');
    await expect(list).toBeVisible();
    await expect(page.getByText(/w0519/)).toBeAttached();
    expect(await list.evaluate((element) => element.scrollTop + element.clientHeight - element.scrollHeight)).toBe(0);
    await expect(page.getByText(/PAGED REPLY/)).toHaveCount(0);
    return { list, release, requested };
  }

  test.describe('mobile momentum', () => {
    test.use({ hasTouch: true });

    test('scrolling resumes without another touch event before history arrives', async ({ page }) => {
      const { list, release, requested } = await openPagedReply(page, { width: 430, height: 800 });
      const height = await list.evaluate(el => el.scrollHeight);
      await page.waitForTimeout(300);
      await list.evaluate(el => { el.scrollTop = 875; });
      await requested;
      const received = page.waitForResponse(/\/history\?.*completeText=1/);
      release();
      await received;
      const heights = await list.evaluate(async el => {
        const samples = [];
        for (const top of [811, 725, 657, 605, 570, 550, 538, 532]) {
          el.scrollTop = top;
          await new Promise(resolve => setTimeout(resolve, 40));
          samples.push(el.scrollHeight);
        }
        return samples;
      });
      expect(new Set(heights)).toEqual(new Set([height]));
      await expect(page.getByText(/PAGED REPLY/)).toBeAttached();
      const offset = await list.evaluate(el => el.scrollHeight - el.scrollTop);
      expect(Math.abs(offset - (height - 532))).toBeLessThan(2);
    });
  });

  test('a history response waits for touch momentum to finish before moving the page', async ({ page }) => {
    const { list, release, requested } = await openPagedReply(page, { width: 430, height: 800 });
    await list.evaluate(el => {
      el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true }));
      el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true }));
      el.scrollTop = 900;
    });
    await requested;
    const height = await list.evaluate(el => el.scrollHeight);
    const received = page.waitForResponse(/\/history\?.*completeText=1/);
    release();
    await received;
    await page.waitForTimeout(250);
    expect(await list.evaluate(el => el.scrollHeight)).toBe(height);
    // The phone continues sending positions in the original coordinate
    // system after the finger lifts. Replay a slowing swipe.
    await list.evaluate(async el => {
      el.dispatchEvent(new TouchEvent('touchend', { bubbles: true }));
      for (const top of [875, 855, 840, 830, 825, 823]) {
        el.scrollTop = top;
        await new Promise(resolve => setTimeout(resolve, 45));
      }
    });
    expect(await list.evaluate(el => el.scrollHeight)).toBe(height);
    await expect(page.getByText(/PAGED REPLY/)).toBeAttached();
    const offset = await list.evaluate(el => el.scrollHeight - el.scrollTop);
    expect(Math.abs(offset - (height - 823))).toBeLessThan(2);
  });

  test('the words being read stay put when the start of the same reply loads above them', async ({ page }) => {
    const { list, release, requested } = await openPagedReply(page, { width: 1470, height: 817 });
    // The reading position must survive even if the browser's pointer
    // hit test misses the message while older history arrives.
    await page.addStyleTag({ content: '[data-testid="message-list"] * { pointer-events: none !important; }' });
    const beforeRequest = await list.evaluate(el => el.scrollHeight);
    const box = (await list.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let index = 0; index < 150; index++) {
      await page.mouse.wheel(0, -60);
      await page.waitForTimeout(16);
      if (await list.evaluate((element) => element.scrollTop < 2)) break;
    }
    await requested;
    expect(await list.evaluate(el => el.scrollHeight)).toBe(beforeRequest);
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

    const before = await topOf(token!);
    expect(before).not.toBeNull();
    const heightBefore = await list.evaluate((element) => element.scrollHeight);
    release();
    await expect(page.getByText(/PAGED REPLY/)).toBeAttached({ timeout: 15000 });
    await page.waitForTimeout(300);
    expect(await list.evaluate((element) => element.scrollHeight)).toBeGreaterThan(heightBefore);
    const after = await topOf(token!);
    expect(after).not.toBeNull();
    expect(Math.abs(after! - before!)).toBeLessThan(2);
  });
});
