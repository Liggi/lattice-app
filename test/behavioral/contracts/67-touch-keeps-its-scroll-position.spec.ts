/**
 * A phone owns the scroll position while it is being touched.
 *
 * During a drag or a fling, iOS carries on from its own number and undoes any
 * the page writes. Recorded on 22 Dec 2026: earlier rows landed, the list was
 * scrolled by 262px to make up for them, and 13ms later the phone put the old
 * position back, moving the words by 262px. The phone here does the same: it
 * sets its own position every frame of a gesture, whatever the page wrote.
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

async function openLong(page: Page, messages = 300) {
  await page.setViewportSize({ width: 430, height: 800 });
  const { conversationId } = await post('/api/test/seed-conversation', { provider: 'codex' });
  for (let i = 0; i < messages; i++) {
    await post('/api/test/inject-message', {
      sessionId: conversationId, role: i % 2 ? 'assistant' : 'user',
      content: `HISTORY ${i}. ${'An earlier answer that wraps across lines on a phone. '.repeat(i % 2 ? 8 : 1)}`,
    });
  }
  await page.goto(`/c/${conversationId}`);
  await expect(page.getByText(`HISTORY ${messages - 1}.`)).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('[data-testid="message-list"]')!;
    const touch = (type: string) => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [{ clientY: 100 }] });
      list.dispatchEvent(event);
    };
    const frame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
    /** The row in the middle of the view, by name. */
    const reading = () => {
      const box = list.getBoundingClientRect();
      const row = [...list.querySelectorAll('[data-message-id]')].find((el) => el.getBoundingClientRect().bottom > box.top + box.height / 2
        && el.getBoundingClientRect().top <= box.top + box.height / 2)!;
      return { row, top: row.getBoundingClientRect().top };
    };
    Object.assign(window, { phone: { list, touch, frame, reading } });
  });
}

interface Phone {
  list: HTMLElement;
  touch: (type: string) => void;
  frame: () => Promise<void>;
  reading: () => { row: Element; top: number };
}

test.describe('A list scrolled by touch', () => {
  test.beforeEach(async () => { await post('/api/test/reset'); });

  test('the words move only with the finger as earlier rows land', async ({ page }) => {
    test.setTimeout(90000);
    await openLong(page);
    const result = await page.evaluate(async () => {
      const { list, touch, frame, reading } = (window as unknown as { phone: Phone }).phone;
      let landed = 0;
      let worst = 0;
      for (let swipe = 0; swipe < 12; swipe++) {
        touch('touchstart');
        let position = list.scrollTop;
        for (let i = 0; i < 70; i++) {
          if (i === 10) touch('touchend'); // The rest is momentum.
          const before = reading();
          const rows = list.firstElementChild!.childElementCount;
          const step = Math.min(position, Math.max(1, 40 - i));
          position -= step;
          list.scrollTop = position;
          await frame();
          // The phone's next report, whatever the page wrote meanwhile.
          list.scrollTop = position;
          if (list.firstElementChild!.childElementCount > rows) landed++;
          if (before.row.isConnected) worst = Math.max(worst, Math.abs(before.row.getBoundingClientRect().top - before.top - step));
        }
        for (let i = 0; i < 25; i++) await frame();
      }
      return { landed, worst };
    });
    expect(result.landed).toBeGreaterThan(0);
    expect(result.worst).toBeLessThan(2);
  });

  test('a finger that lands as the list settles does not move the words', async ({ page }) => {
    test.setTimeout(90000);
    await openLong(page);
    const result = await page.evaluate(async () => {
      const { list, touch, frame, reading } = (window as unknown as { phone: Phone }).phone;
      let undone = 0;
      let worst = 0;
      for (let swipe = 0; swipe < 12 && undone < 3; swipe++) {
        touch('touchstart');
        for (let i = 0; i < 40; i++) { list.scrollTop -= Math.min(list.scrollTop, 25); await frame(); }
        touch('touchend');
        const held = reading();
        let last = list.scrollTop;
        for (let i = 0; i < 60; i++) {
          await frame();
          if (Math.abs(list.scrollTop - last) > 50) {
            // The page moved the position. The phone puts its own back, once.
            list.scrollTop = last;
            undone++;
            await frame();
            await frame();
            if (held.row.isConnected) worst = Math.max(worst, Math.abs(held.row.getBoundingClientRect().top - held.top));
            break;
          }
          last = list.scrollTop;
        }
      }
      return { undone, worst };
    });
    expect(result.undone).toBeGreaterThan(0);
    expect(result.worst).toBeLessThan(2);
  });

  test('the first message can still be reached', async ({ page }) => {
    test.setTimeout(90000);
    await openLong(page, 120);
    await page.evaluate(async () => {
      const { list, touch, frame } = (window as unknown as { phone: Phone }).phone;
      for (let swipe = 0; swipe < 60 && !list.textContent!.includes('HISTORY 0.'); swipe++) {
        touch('touchstart');
        for (let i = 0; i < 20; i++) { list.scrollTop -= 60; await frame(); }
        touch('touchend');
        for (let i = 0; i < 20; i++) await frame();
      }
    });
    await expect(async () => {
      await page.evaluate(async () => {
        const { list, touch, frame } = (window as unknown as { phone: Phone }).phone;
        touch('touchstart');
        while (list.scrollTop > 0) { list.scrollTop -= 100; await frame(); }
        touch('touchend');
      });
      await expect(page.getByText('HISTORY 0.')).toBeInViewport({ timeout: 100 });
    }).toPass();
  });

  test('swiping again and again at the top keeps reaching earlier rows', async ({ page }) => {
    test.setTimeout(90000);
    await openLong(page);
    const stuck = await page.evaluate(async () => {
      const { list, touch, frame } = (window as unknown as { phone: Phone }).phone;
      let longest = 0;
      let since = performance.now();
      // Each gap between swipes is shorter than the pause that counts as stillness.
      for (let swipe = 0; swipe < 40; swipe++) {
        touch('touchstart');
        for (let i = 0; i < 12; i++) {
          if (list.scrollTop > 0) since = performance.now();
          longest = Math.max(longest, performance.now() - since);
          list.scrollTop -= 90;
          await frame();
        }
        touch('touchend');
        for (let i = 0; i < 6; i++) { list.dispatchEvent(new Event('scroll')); await frame(); }
      }
      return longest;
    });
    // One swipe's length on top of a history request.
    expect(stuck).toBeLessThan(1000);
  });

  test('a chat that grows as it is scrolled to the end stays at the end', async ({ page }) => {
    await openLong(page, 40);
    const fromEnd = await page.evaluate(async () => {
      const { list, frame } = (window as unknown as { phone: Phone }).phone;
      const newest = list.querySelector<HTMLElement>('[data-message-id]')!;
      newest.style.paddingBottom = '300px';
      await frame();
      // Grows again after the list was scrolled to its end, before the scroll event for it.
      requestAnimationFrame(() => { newest.style.paddingBottom = '700px'; });
      list.addEventListener('scroll', () => { newest.style.paddingBottom = '900px'; }, { once: true, capture: true });
      for (let i = 0; i < 10; i++) await frame();
      return list.scrollHeight - list.clientHeight - list.scrollTop;
    });
    expect(fromEnd).toBeLessThanOrEqual(1);
  });
});

test('scrolling past a question keeps the reading viewport stable', async ({ page }) => {
  await post('/api/test/reset');
  await page.setViewportSize({ width: 430, height: 800 });
  const { conversationId: sessionId } = await post('/api/test/seed-conversation', { provider: 'codex' });
  for (let i = 1; i <= 12; i++) {
    await post('/api/test/inject-message', { sessionId, role: 'user', content: 'What is on the agenda for day ' + i + '?' });
    await post('/api/test/inject-message', { sessionId, role: 'assistant', content: 'We will review the drawings in the morning and walk the site after lunch. Bring the survey notes and a copy of the original plans.' });
  }
  await post('/api/test/inject-message', { sessionId, role: 'question', content: 'When should we send the revised plans to the whole team for review?' });
  await page.goto(`/c/${sessionId}`);
  const dock = page.locator('.lattice-dock');
  const cue = page.getByText('Type your answer in the reply box');
  await expect(cue).toBeInViewport();
  await expect(dock).toHaveAttribute('data-question', 'false');
  await page.waitForTimeout(400);
  const list = page.getByTestId('message-list');
  const drift = await list.evaluate(async el => {
    const row = document.elementFromPoint(215, 260)!.closest('[data-message-id]')!;
    const top = row.getBoundingClientRect().top;
    const height = el.clientHeight;
    const start = performance.now();
    let worst = 0;
    el.scrollTop -= 460;
    do {
      await new Promise<void>(resolve => { requestAnimationFrame(() => resolve()); });
      worst = Math.max(worst, Math.abs(row.getBoundingClientRect().top - top - 460), Math.abs(el.clientHeight - height));
    } while (performance.now() - start < 500);
    return worst;
  });
  await expect(dock).toHaveAttribute('data-question', 'true');
  await expect(page.getByTestId('open-question-jump')).toBeInViewport();
  expect(drift).toBeLessThan(2);
  await page.getByTestId('open-question-jump').click();
  await expect(cue).toBeInViewport();
  await expect(dock).toHaveAttribute('data-question', 'false');
});
