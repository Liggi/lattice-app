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
    // The rows already shown stay up until the rebuilt ones replace them.
    await page.evaluate(() => {
      const state = window as Window & { leastText?: number };
      state.leastText = Infinity;
      const sample = () => {
        state.leastText = Math.min(state.leastText!, document.querySelector('[data-testid="message-list"]')?.textContent?.length ?? 0);
        requestAnimationFrame(sample);
      };
      sample();
    });
    const shown = await page.getByTestId('message-list').evaluate((element) => element.textContent!.length);
    await setHidden(page, false);

    const list = page.getByTestId('message-list');
    await expect(page.getByText(/f0399/)).toBeVisible({ timeout: 15000 });
    await expect.poll(() => overflows(page), { timeout: 10000 }).toBe(true);
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => (window as Window & { leastText?: number }).leastText)).toBeGreaterThanOrEqual(shown);
    expect(await list.evaluate((element) => element.scrollTop + element.clientHeight - element.scrollHeight)).toBe(0);
    await expect(page.getByText(/f0399/)).toBeInViewport();
    // Finishing the split reply should not fetch the earlier commands.
    await expect(page.getByText(/FINAL REPLY START/)).toBeAttached();
    await expect(page.getByText(/Checking part 0/)).toHaveCount(0);
    // One page to finish the reply, one to have two screens ready above the reader.
    expect(historyRequests.filter(url => url.includes('completeText=1')).length).toBeLessThanOrEqual(2);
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
    expect(await list.evaluate((element) => element.scrollTop + element.clientHeight - element.scrollHeight)).toBe(0);
    await expect(page.getByText(/f0399/)).toBeInViewport();
    await expect(page.getByText(/FINAL REPLY START/)).toBeAttached();
    await expect(page.getByText(/Checking part 0/)).toHaveCount(0);
    // One page to finish the reply, one to have two screens ready above the reader.
    expect(historyRequests.filter(url => url.includes('completeText=1')).length).toBeLessThanOrEqual(2);
  });

  test('scrolling while the first page is still short keeps the visible end of the reply', async ({ page }) => {
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
    await post(`/api/test/destroy-session/${conversationId}`);
    await post('/api/test/inject-message', { sessionId: conversationId, role: 'user', content: 'Earlier question' });
    await post(`/api/test/inject-events/${conversationId}`, { count: 6093, reply: true });
    await post(`/api/test/inject-events/${conversationId}`, { count: 1 });

    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/history\?.*completeText=1/, async route => {
      await held;
      await route.continue();
    });
    const loading = page.waitForRequest(/\/history\?.*completeText=1/);
    await page.goto(`/c/${conversationId}`);
    await loading;
    const list = page.getByTestId('message-list');
    await expect(page.getByText(/w6092/)).toBeInViewport();
    expect(await overflows(page)).toBe(false);
    const box = (await list.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.85);
    await list.evaluate(el => {
      el.addEventListener('wheel', () => el.setAttribute('data-wheel-seen', ''), { once: true });
    });
    await page.mouse.wheel(0, -80);
    await expect(list).toHaveAttribute('data-wheel-seen', '');
    release();

    await expect(page.getByText(/w0000/)).toBeAttached();
    expect(await overflows(page)).toBe(true);
    expect(await list.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBe(0);
  });

  test('one delayed history request brings back the whole of a long word-by-word reply', async ({ page }) => {
    const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
    await post(`/api/test/destroy-session/${conversationId}`);
    await post('/api/test/inject-message', { sessionId: conversationId, role: 'user', content: 'Earlier question' });
    await post(`/api/test/inject-events/${conversationId}`, { count: 6093, reply: true });
    await post(`/api/test/inject-events/${conversationId}`, { count: 1 });

    const requests = countHistoryRequests(page);
    await page.route(/\/history\?/, async route => {
      await new Promise(resolve => setTimeout(resolve, 600));
      await route.continue();
    });
    await page.goto(`/c/${conversationId}`);
    const list = page.getByTestId('message-list');
    await expect(page.getByText(/w6092/)).toBeInViewport();
    await expect(page.getByText(/w0000/)).toBeAttached();
    expect(await list.evaluate(element => element.scrollTop + element.clientHeight - element.scrollHeight)).toBe(0);
    expect(await list.evaluate(element => element.innerText.match(/w\d{4}/g))).toEqual(
      Array.from({ length: 6093 }, (_, i) => `w${String(i).padStart(4, '0')}`),
    );
    expect(requests.filter(url => !url.includes(String(Number.MAX_SAFE_INTEGER)))).toHaveLength(1);
    await expect(page.getByText('Earlier question')).toHaveCount(0);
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

test('the first scroll after an empty chat gains messages can load older history', async ({ page }) => {
  await post('/api/test/reset');
  const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
  await page.goto(`/c/${conversationId}`);
  await expect(page.getByText(/No messages yet/)).toBeVisible();
  await setHidden(page, true);
  await post(`/api/test/destroy-session/${conversationId}`);
  await post('/api/test/inject-message', { sessionId: conversationId, role: 'user', content: 'Earlier question' });
  await post(`/api/test/inject-events/${conversationId}`, { count: 6093, reply: true });
  await post(`/api/test/inject-events/${conversationId}`, { count: 1 });
  await setHidden(page, false);
  const list = page.getByTestId('message-list');
  await expect(page.getByText(/w6092/)).toBeInViewport();
  await expect.poll(() => overflows(page)).toBe(true);
  await expect(page.getByText('Earlier question')).toHaveCount(0);
  await list.evaluate(el => { el.scrollTop = 0; });
  await expect(page.getByText('Earlier question')).toBeAttached({ timeout: 5000 });
});

test('a phone with just a few lines of overflow can scroll back on the first swipe', async ({ page }) => {
  await post('/api/test/reset');
  await page.setViewportSize({ width: 430, height: 800 });
  const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
  await post(`/api/test/destroy-session/${conversationId}`);
  await post(`/api/test/inject-events/${conversationId}`, { count: 6000, reply: true });
  await post('/api/test/inject-message', { sessionId: conversationId, role: 'assistant', content: 'Latest reply.\n\n'.repeat(9) });
  await post(`/api/test/inject-events/${conversationId}`, { count: 99 });
  await page.goto(`/c/${conversationId}`);
  const list = page.getByTestId('message-list');
  await expect(page.getByText(/Latest reply/).first()).toBeAttached();
  // The initial tail only overflows by 60px. Have history ready before input.
  await expect(page.getByText(/w0000/).first()).toBeAttached({ timeout: 3000 });
  const start = await list.evaluate(el => el.scrollTop);
  expect(start).toBeGreaterThan(320);
  await list.evaluate(el => { el.scrollTop -= 320; });
  await page.waitForTimeout(300);
  expect(Math.abs(await list.evaluate(el => el.scrollTop) - (start - 320))).toBeLessThan(2);
});
