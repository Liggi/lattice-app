/**
 * The words being read stay where they are while the page around them changes.
 *
 * An image higher in the same message arrives late, the window changes width,
 * or the phone's session list opens over the chat. The message's top stays put
 * in the first two while the words inside it move, so it is the words that
 * are measured here.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE_URL = `http://localhost:${process.env.TEST_PORT ?? '4200'}`;
const IMAGE = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="500"><rect width="600" height="500" fill="teal"/></svg>';

async function post(path: string, body: unknown = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} failed: ${await response.text()}`);
  return response.json() as Promise<Record<string, unknown>>;
}

const paragraphs = (from: number, to: number) => Array.from({ length: to - from }, (_, i) =>
  `mark${from + i} ${'words that wrap across several lines of the column '.repeat(6)}`).join('\n\n');

/** Opens one long message with images near its top, and rests with a paragraph below them on the reading line. */
async function openReading(page: Page, viewport: { width: number; height: number }, sizes: 'known' | 'unknown') {
  await page.setViewportSize(viewport);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/api\/images\/sizes/, (route) => route.fulfill({ json: {
    sizes: new URL(route.request().url()).searchParams.getAll('path').map(() => (sizes === 'known' ? { width: 600, height: 500 } : null)),
  } }));
  await page.route(/\/api\/images\?/, async (route) => { await held; await route.fulfill({ contentType: 'image/svg+xml', body: IMAGE }); });
  const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
  await post('/api/test/inject-message', { sessionId: conversationId, role: 'user', content: 'Show me' });
  await post('/api/test/inject-message', {
    sessionId: conversationId, role: 'assistant',
    content: `${paragraphs(0, 2)}\n\n![one](/tmp/one.png)\n\n![two](/tmp/two.png)\n\n${paragraphs(2, 16)}`,
  });
  await page.goto(`/c/${conversationId}`);
  const list = page.getByTestId('message-list');
  await expect(page.getByText(/mark15/)).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(500);
  await list.evaluate((el) => {
    const p = [...el.querySelectorAll('p')].find((node) => node.textContent?.startsWith('mark4 '))!;
    const box = el.getBoundingClientRect();
    el.scrollTop += p.getBoundingClientRect().top - (box.top + box.height * 0.33);
  });
  await page.waitForTimeout(400);
  // Within the list: the header above it is a different height at some widths.
  const top = () => page.getByText(/^mark4 /).evaluate((el) =>
    el.getBoundingClientRect().top - el.closest('[data-testid="message-list"]')!.getBoundingClientRect().top);
  return { list, release, top, height: () => list.evaluate((el) => el.scrollHeight) };
}

const loaded = (page: Page) => expect.poll(() => page.evaluate(() =>
  [...document.querySelectorAll<HTMLImageElement>('[data-testid="message-list"] img')].every((img) => img.naturalWidth > 0))).toBe(true);

test.describe('The words being read stay put', () => {
  test.beforeEach(async () => { await post('/api/test/reset'); });

  test('when images higher in the same message arrive', async ({ page }) => {
    const { release, top, height } = await openReading(page, { width: 1470, height: 900 }, 'unknown');
    const before = await top();
    const heightBefore = await height();
    release();
    await loaded(page);
    await page.waitForTimeout(200);
    expect(await height()).toBeGreaterThan(heightBefore + 500);
    expect(Math.abs(await top() - before)).toBeLessThan(2);
  });

  test('when the page grows in the same frame as a scroll', async ({ page }) => {
    const { list, release, top } = await openReading(page, { width: 430, height: 800 }, 'unknown');
    const before = await top();
    await list.evaluate((el) => new Promise<void>((resolve) => {
      // Scroll events are dispatched ahead of resize observers in a frame.
      requestAnimationFrame(() => {
        el.scrollTop -= 60;
        el.querySelector('p')!.style.paddingTop = '700px';
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
    }));
    expect(Math.abs(await top() - before - 60)).toBeLessThan(2);
    release();
  });

  for (const viewport of [{ width: 1470, height: 900 }, { width: 430, height: 800 }]) {
    test(`because an image's space is held before it arrives, at ${viewport.width}px`, async ({ page }) => {
      const { release, height } = await openReading(page, viewport, 'known');
      const heightBefore = await height();
      release();
      await loaded(page);
      await page.waitForTimeout(200);
      expect(Math.abs(await height() - heightBefore)).toBeLessThan(2);
    });
  }

  test('when a keyboard slides the whole chat up the screen', async ({ page }) => {
    const { list } = await openReading(page, { width: 430, height: 800 }, 'known');
    const before = await list.evaluate((el) => el.scrollTop);
    // The list also changes height by a line, as it does when the composer
    // takes focus: that is what makes it check its place.
    await list.evaluate((el) => {
      document.body.style.transform = 'translateY(-356px)';
      el.style.height = `${el.clientHeight - 22}px`;
    });
    await page.waitForTimeout(300);
    expect(Math.abs(await list.evaluate((el) => el.scrollTop) - before)).toBeLessThan(2);
  });

  test('when the window changes width', async ({ page }) => {
    const { top } = await openReading(page, { width: 1000, height: 900 }, 'known');
    const before = await top();
    await page.setViewportSize({ width: 600, height: 900 });
    await page.waitForTimeout(300);
    expect(Math.abs(await top() - before)).toBeLessThan(2);
  });

  test('when the session list opens over the chat on a phone', async ({ page }) => {
    const { list, top, height } = await openReading(page, { width: 430, height: 800 }, 'known');
    const before = await top();
    const heightBefore = await height();
    await page.getByRole('button', { name: 'Open sessions sidebar' }).filter({ visible: true }).click();
    const close = page.getByRole('button', { name: 'Close sidebar', exact: true });
    await expect(close).toBeVisible();
    await page.waitForTimeout(300);
    expect(await list.evaluate((el) => el.clientWidth)).toBeGreaterThan(400);
    expect(await height()).toBe(heightBefore);
    await close.click();
    await page.waitForTimeout(300);
    expect(Math.abs(await top() - before)).toBeLessThan(2);
  });
});
