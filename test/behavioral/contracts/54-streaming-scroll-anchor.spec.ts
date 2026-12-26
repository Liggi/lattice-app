/**
 * Streaming Scroll Anchor — Behavioral Contract
 *
 * A reader who scrolls into history during an active response must keep the
 * same text under their eyes while the live message grows below the viewport.
 */

import { test, expect, type Page } from '@playwright/test';

const BASE_URL = `http://localhost:${process.env.TEST_PORT ?? '4200'}`;

async function resetServer() {
  await fetch(`${BASE_URL}/api/test/reset`, { method: 'POST' });
}

async function setScenario(scenario: string) {
  const response = await fetch(`${BASE_URL}/api/test/set-scenario`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario }),
  });
  if (!response.ok) throw new Error(`set-scenario failed: ${await response.text()}`);
}

async function seedConversation(provider = 'claude'): Promise<string> {
  const response = await fetch(`${BASE_URL}/api/test/seed-conversation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider }),
  });
  const data = (await response.json()) as { conversationId: string };
  return data.conversationId;
}

async function injectMessage(sessionId: string, role: 'user' | 'assistant', content: string) {
  const response = await fetch(`${BASE_URL}/api/test/inject-message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, role, content }),
  });
  if (!response.ok) throw new Error(`inject-message failed: ${await response.text()}`);
}

async function sendMessage(page: Page, text: string) {
  const composer = page.getByTestId('composer-input');
  await expect(composer).toBeVisible({ timeout: 15000 });
  await composer.fill(text);
  await page.getByTestId('send-button').click();
}

test.describe('Streaming scroll anchor', () => {
  test.beforeEach(async () => {
    await resetServer();
  });

  test('the opening lines stay pixel-identical while the same reply grows offscreen', async ({ page }) => {
    await page.setViewportSize({ width: 1250, height: 700 });
    await setScenario('streaming-long-message');
    const conversationId = await seedConversation('codex');
    await injectMessage(conversationId, 'assistant', 'Previous discussion. '.repeat(120));
    await page.goto(`/c/${conversationId}`);
    await sendMessage(page, 'Write a long answer');

    const row = page.getByTestId('message-list').locator('[data-message-id*="codex-msg-long"]').first();
    await expect.poll(() => row.evaluate(el => el.getBoundingClientRect().height - el.closest('[data-testid=message-list]')!.clientHeight)).toBeGreaterThan(80);
    await row.evaluate(el => {
      const list = el.closest('[data-testid=message-list]')!;
      list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - 60;
    });
    await expect(page.getByTestId('jump-to-latest')).toBeVisible();
    const box = (await row.boundingBox())!;
    // Compare the actual pixels of the first few lines at fixed screen coordinates.
    const clip = { x: Math.round(box.x + box.width / 2 - 330), y: Math.round(box.y + 10), width: 240, height: 100 };
    const first = await page.screenshot({ clip });
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(75);
      expect((await page.screenshot({ clip })).equals(first)).toBe(true);
    }
    expect((await row.boundingBox())!.height - box.height).toBeGreaterThan(50);
  });

  test('keeps historical text fixed while the live response grows', async ({ page }) => {
    await setScenario('streaming-scroll-growth');
    const conversationId = await seedConversation();

    await injectMessage(
      conversationId,
      'assistant',
      `OLDER CONTEXT. ${'This is historical filler above the reading position. '.repeat(45)}`,
    );
    await injectMessage(conversationId, 'user', 'What part should I keep reading?');
    await injectMessage(
      conversationId,
      'assistant',
      `READING ANCHOR. ${'This sentence is the text the reader wants to keep in place. '.repeat(35)}`,
    );
    await injectMessage(conversationId, 'user', 'A more recent historical question');
    await injectMessage(
      conversationId,
      'assistant',
      `RECENT CONTEXT. ${'This is historical filler below the reading position. '.repeat(45)}`,
    );

    await page.goto(`/c/${conversationId}`);
    await sendMessage(page, 'Stream a long response');

    await expect(page.getByText('FIRST STREAM BLOCK')).toBeVisible({ timeout: 15000 });

    const anchor = page.getByTestId('assistant-message').filter({ hasText: 'READING ANCHOR' });
    await expect(anchor).toBeVisible();
    await anchor.evaluate((element) => {
      element.scrollIntoView({ block: 'center', behavior: 'instant' });
    });

    const messageList = page.getByTestId('message-list');
    await expect.poll(() => messageList.evaluate((element) => element.scrollTop + element.clientHeight - element.scrollHeight)).toBeLessThan(-96);
    await expect(page.getByTestId('jump-to-latest')).toBeVisible();

    const before = await anchor.boundingBox();
    expect(before).not.toBeNull();

    await expect(page.getByText('FINAL STREAM BLOCK')).toBeVisible({ timeout: 15000 });

    const after = await anchor.boundingBox();
    expect(after).not.toBeNull();
    expect(Math.abs(after!.y - before!.y)).toBeLessThan(2);
  });
});
