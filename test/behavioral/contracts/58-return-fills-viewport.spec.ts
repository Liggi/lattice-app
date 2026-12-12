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

async function openAndSend(page: Page, conversationId: string, text: string) {
  await page.goto(`/c/${conversationId}`);
  const composer = page.getByTestId('composer-input');
  await expect(composer).toBeVisible({ timeout: 15000 });
  await composer.fill(text);
  await page.getByTestId('send-button').click();
}

const setHidden = (page: Page, hidden: boolean) => page.evaluate((value) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

const overflows = (page: Page) =>
  page.getByTestId('message-list').evaluate((element) => element.scrollHeight > element.clientHeight + 1);

function countHistoryRequests(page: Page) {
  const urls: string[] = [];
  page.on('request', (request) => { if (/\/history\?/.test(request.url())) urls.push(request.url()); });
  return urls;
}

// The scenario is one Codex turn: forty notes and commands, then a final reply
// streamed one word (f0000..f0399) per event, so its newest 100 events are a
// few lines of that reply, well short of the screen.
test.describe('Coming back to a conversation fills the screen with its history, without a scroll', () => {
  test.beforeEach(async ({ page }) => {
    await post('/api/test/reset');
    await page.setViewportSize({ width: 1470, height: 817 });
  });

  test('a tab hidden while a long Codex reply streamed loads the rest of the reply when shown again', async ({ page }) => {
    test.setTimeout(60000);
    await post('/api/test/set-scenario', { scenario: 'codex-analysis-turn' });
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
    await openAndSend(page, conversationId as string, 'Analyse the data');
    // The whole short conversation is loaded, so the view knows of no older history.
    await page.waitForTimeout(400);
    await setHidden(page, true);
    // Hundreds of events arrive while hidden, so the server rebuilds the
    // reconnecting tab from the newest events alone.
    await page.waitForTimeout(8000);
    const historyRequests = countHistoryRequests(page);
    await setHidden(page, false);

    const list = page.getByTestId('message-list');
    await expect(page.getByText(/f0399/)).toBeVisible({ timeout: 15000 });
    await expect.poll(() => overflows(page), { timeout: 10000 }).toBe(true);
    await page.waitForTimeout(1000);
    expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
    await expect(page.getByText(/f0399/)).toBeInViewport();
    // Loading stopped once the screen was full.
    await expect(page.getByText(/FINAL REPLY START/)).toHaveCount(0);
    expect(historyRequests.length).toBeLessThan(10);
  });

  test('a fresh load whose newest events are a few lines of one long reply loads older pages until the screen is full', async ({ page }) => {
    test.setTimeout(60000);
    await post('/api/test/set-scenario', { scenario: 'codex-analysis-turn' });
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
    await openAndSend(page, conversationId as string, 'Analyse the data');
    await expect(page.getByText(/f0399/)).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 15000 });

    const historyRequests = countHistoryRequests(page);
    await page.reload();
    const list = page.getByTestId('message-list');
    await expect(page.getByText(/f0399/)).toBeVisible({ timeout: 15000 });
    await expect.poll(() => overflows(page), { timeout: 10000 }).toBe(true);
    await page.waitForTimeout(1000);
    expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
    await expect(page.getByText(/f0399/)).toBeInViewport();
    await expect(page.getByText(/FINAL REPLY START/)).toHaveCount(0);
    expect(historyRequests.length).toBeLessThan(10);
  });

  test('a conversation shorter than the screen asks for no more history and keeps its newest text', async ({ page }) => {
    test.setTimeout(60000);
    await post('/api/test/set-scenario', { scenario: 'simple-response' });
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'claude' });
    await openAndSend(page, conversationId as string, 'Say hello');
    await expect(page.getByText(/Here's what I found/)).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 15000 });

    const historyRequests = countHistoryRequests(page);
    await page.reload();
    await expect(page.getByText(/Here's what I found/)).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(2000);
    expect(await overflows(page)).toBe(false);
    expect(historyRequests.length).toBeLessThan(3);
  });
});
