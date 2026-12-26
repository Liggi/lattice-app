/**
 * Earlier messages still load after a request for them goes wrong.
 *
 * A phone that wakes or changes network can lose a history request, or be
 * left with one that never answers. Either used to leave the chat unable to
 * load anything older until it was closed and opened again.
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

test.describe('Earlier messages load', () => {
  test.beforeEach(async () => { await post('/api/test/reset'); });

  for (const [name, request, answer] of [
    ['after a request for them fails', /\/history\?.*completeText=1/, 'fail'],
    ['after a request for them never answers', /\/history\?.*completeText=1/, 'hang'],
    ['after the request made on opening never answers', /\/history\?(?!.*completeText)/, 'hang'],
  ] as const) {
    test(name, async ({ page }) => {
      test.setTimeout(60000);
      await page.setViewportSize({ width: 430, height: 800 });
      await post('/api/test/set-scenario', { scenario: 'paged-long-reply' });
      const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
      await page.goto(`/c/${conversationId}`);
      await page.getByTestId('composer-input').fill('Write the long reply');
      await page.getByTestId('send-button').click();
      await expect(page.getByText(/w0519/)).toBeVisible({ timeout: 20000 });
      await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 15000 });

      let broken = 0;
      await page.route(request, async (route) => {
        if (broken++ > 0) return route.continue();
        if (answer === 'fail') await route.fulfill({ status: 503, body: '' });
      });
      await page.reload();
      const list = page.getByTestId('message-list');
      await expect(page.getByText(/w0519/)).toBeAttached();
      const box = (await list.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await expect(async () => {
        await page.mouse.wheel(0, -600);
        await expect(page.getByText(/PAGED REPLY/)).toBeAttached({ timeout: 500 });
      }).toPass({ timeout: 25000 });
      expect(broken).toBeGreaterThan(0);
    });
  }
});
