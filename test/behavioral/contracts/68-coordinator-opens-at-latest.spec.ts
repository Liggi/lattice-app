/**
 * A coordinator's chat opens at the end of its latest message. The one
 * exception is a place the reader scrolled up to, while nothing new has come
 * since they left it.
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

const reply = (name: string) => `${Array.from({ length: 40 }, (_, i) => `${name}${i} is one of many paragraphs.`).join('\n\n')}\n\n${name} ends here.`;
const say = (sessionId: string, name: string) => post('/api/test/inject-message', { sessionId, role: 'assistant', content: reply(name) });

async function open(page: Page, id: string, last: string) {
  await page.goto(`/c/${id}`);
  const list = page.getByTestId('message-list');
  await expect(page.getByText(`${last} ends here.`)).toBeAttached({ timeout: 15000 });
  // The place it was left is put back, and the rows stop sliding in.
  await page.waitForTimeout(800);
  return { list, below: () => list.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop)) };
}

test.describe('A coordinator’s chat', () => {
  let id: string;
  test.beforeEach(async () => {
    await post('/api/test/reset');
    id = (await post('/api/test/seed-conversation', { provider: 'claude', coordinator: true })).conversationId as string;
    await say(id, 'First');
  });

  test('goes back to a place scrolled up to until something new has come, and then opens at the end', async ({ page }) => {
    const first = await open(page, id, 'First');
    expect(await first.below()).toBeLessThanOrEqual(1);
    await first.list.hover();
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(300);
    const left = await first.below();
    expect(left).toBeGreaterThan(300);

    await page.goto('/inbox');
    const unchanged = await open(page, id, 'First');
    expect(Math.abs(await unchanged.below() - left)).toBeLessThanOrEqual(2);

    await page.goto('/inbox');
    await say(id, 'Second');
    const changed = await open(page, id, 'Second');
    expect(await changed.below()).toBeLessThanOrEqual(1);
  });

  test('stays at the end when the room for it changes twice in one frame', async ({ page }) => {
    const { below } = await open(page, id, 'First');
    await page.evaluate(() => {
      const foot = document.querySelector<HTMLElement>('.lattice-chat-footer')!, height = foot.offsetHeight;
      foot.style.height = `${height - 60}px`;
      void foot.offsetHeight;
      foot.style.height = `${height + 60}px`;
    });
    await expect.poll(below).toBeLessThanOrEqual(1);
  });
});
