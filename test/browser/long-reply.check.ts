/** A reply of thousands of fragments, longer than the page keeps: whole and in order wherever it is read. */
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect, worlds, type Lattice } from './lattice';

const WORDS = 3200;
const word = (n: number): string => `w${String(n).padStart(4, '0')}`;

async function longReply(lattice: Lattice, folder: string): Promise<{ id: string; say: (from: number, to: number) => Promise<void>; act: (step: object) => Promise<void> }> {
  mkdirSync(folder, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', {
    archived: true, coordinator: true, provider: 'claude', workingDirectory: folder, message: 'Which way round is best?',
  });
  const act = async (step: object): Promise<void> => { await lattice.call(`/api/test/act/${id}`, step); };
  for (let n = 0; n < 12; n++) await act({ say: `Earlier note ${n}. ${'The path follows the river. '.repeat(12)}` });
  return { id, act, say: async (from, to) => { for (let n = from; n < to; n++) await act({ say: `${word(n)}${n % 40 === 39 ? '\n\n' : ' '}`, more: true }); } };
}

/** The numbered words of the long reply as the thread has them, and its message's id. */
const read = (page: Page): Promise<{ words: string[]; ids: string[] }> => page.getByTestId('message-list').evaluate((list) => {
  const rows = [...list.querySelectorAll('[data-message-id]')].filter((row) => /w\d{4}/.test(row.textContent ?? '') && !row.querySelector('[data-message-id]'));
  return { words: rows.flatMap((row) => row.textContent?.match(/w\d{4}/g) ?? []), ids: rows.map((row) => row.getAttribute('data-message-id') ?? '') };
});
const upTo = async (page: Page, text: string): Promise<void> => {
  await expect.poll(async () => { await page.getByTestId('message-list').evaluate((list) => { list.scrollTop -= 4000; }); return page.getByTestId('message-list').getByText(text).count(); }, { timeout: 30_000 }).toBeGreaterThan(0);
};
const toEnd = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: /latest/i }).click();
  await expect(page.getByRole('button', { name: /latest/i })).toHaveCount(0);
};
const loaded = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __latticeDebug: { eventCount: number } }).__latticeDebug.eventCount);

test('Chat: whole while it arrives, on reading back, and again after returning to the live end', async ({ lattice, page }, info) => {
  test.setTimeout(180_000);
  const { id, say, act } = await longReply(lattice, info.outputDir);
  await page.addInitScript((conversation) => { localStorage.setItem(`lattice.scene.${conversation}`, '"chat"'); }, id);
  await page.goto(`/c/${id}`);
  await expect(page.getByTestId('message-list')).toContainText('Earlier note 11');
  await say(0, WORDS);
  const all = Array.from({ length: WORDS }, (_, n) => word(n));
  await expect.poll(async () => (await read(page)).words.length).toBe(WORDS);
  expect((await read(page)).words).toEqual(all);

  await upTo(page, 'Earlier note 11');
  await page.screenshot({ path: info.outputPath('read-back.png') });
  await toEnd(page);
  await say(WORDS, WORDS + 20);
  await expect.poll(async () => (await read(page)).words.length).toBe(WORDS + 20);
  const back = await read(page);
  expect(back.words).toEqual([...all, ...Array.from({ length: 20 }, (_, n) => word(WORDS + n))]);
  expect(new Set(back.ids).size).toBe(1);

  // Followed by enough to put all of it past what the page keeps, which is this newer reply, whole.
  await act({ say: 'That is all of it.' });
  await expect.poll(async () => {
    for (let n = 0; n < 1000; n++) await act({ say: n % 40 === 39 ? 'river.\n\n' : 'path ', more: true });
    return (await read(page)).words.length;
  }, { timeout: 25_000 }).toBe(0);
  await upTo(page, word(WORDS - 1));
  await upTo(page, word(0));
  await expect.poll(async () => (await read(page)).words).toEqual([...all, ...Array.from({ length: 20 }, (_, n) => word(WORDS + n))]);
  expect((await read(page)).ids).toEqual(back.ids);
});

for (const world of worlds) test(`${world}: Since your message has all of it, and a note on it names the same message as Chat`, async ({ lattice, page }, info) => {
  test.setTimeout(180_000);
  const { id, say, act } = await longReply(lattice, info.outputDir);
  await page.addInitScript(([conversation, scene]) => { localStorage[`lattice.scene.${conversation}`] ??= JSON.stringify(scene); }, [id, world] as const);
  await page.goto(`/c/${id}`);
  await expect(page.locator('.since-open')).toBeVisible();
  await say(0, WORDS);
  await act({ end: true });
  await page.locator('.since-open').click();
  await page.locator('.since-line[data-kind=coordinator]').filter({ hasText: word(0) }).click();
  const all = Array.from({ length: WORDS }, (_, n) => word(n)), box = page.locator('.since-read');
  await expect.poll(async () => (await box.innerText()).match(/w\d{4}/g)).toEqual(all);
  const inSince = await box.locator('[data-message-id]').filter({ hasText: word(0) }).last().getAttribute('data-message-id');
  await page.evaluate((conversation) => { localStorage.setItem(`lattice.scene.${conversation}`, '"chat"'); }, id);
  await page.reload();
  await expect.poll(async () => (await read(page)).words.at(-1)).toBe(word(WORDS - 1));
  expect((await read(page)).ids).toEqual([inSince]);
});

for (const world of worlds) test(`${world}: the first sentence of it is quoted from the letter once it is longer than the page keeps, and is the same message as in Chat`, async ({ lattice, page, isMobile }, info) => {
  test.setTimeout(180_000);
  const FIRST = 'Begin at the old lighthouse.';
  const { id, say, act } = await longReply(lattice, info.outputDir);
  const { character } = await lattice.call<{ character: { startedAt: number } }>(`/api/conv/${id}/character`, undefined, 'GET');
  await page.addInitScript(([conversation, scene, startedAt]) => {
    localStorage.setItem(`lattice.began.${conversation}`, startedAt);
    localStorage[`lattice.scene.${conversation}`] ??= JSON.stringify(scene);
  }, [id, world, String(character.startedAt)] as const);
  const posted: string[] = [];
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith(`/api/harness/${id}/send`)) posted.push((request.postDataJSON() as { input: string }).input); });
  await page.goto(`/c/${id}`);
  const host = page.locator('.scene-spot[data-who="0"][data-place]'), talk = page.getByTestId('talk'), list = page.locator('.talk-list');
  await expect(host).toHaveCount(1);
  // Sent in pieces, as the rest of it is.
  for (const piece of FIRST.match(/\s?\S+/g)!) await act({ say: piece, more: true });
  await act({ say: '\n\n', more: true });
  await say(0, WORDS);
  // What came before it has been let go, so the limit has been crossed.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __latticeDebug: { lastEventSeq: number } }).__latticeDebug.lastEventSeq)).toBeGreaterThan(WORDS);
  expect(await loaded(page)).toBeGreaterThanOrEqual(2000);
  await act({ end: true });
  await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0);
  const { width } = (await host.boundingBox())!;
  if (await talk.count() === 0) await host.click({ position: { x: width / 2, y: 12 } });
  await expect(talk).toBeVisible();
  await page.waitForTimeout(600);
  const line = list.locator('.talk-line[data-by=them]').filter({ hasText: word(WORDS - 1) });
  await expect.poll(async () => (await line.innerText()).match(/w\d{4}/g)?.length).toBe(WORDS);
  expect((await line.innerText()).trim().startsWith(FIRST)).toBe(true);

  await list.evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); });
  await line.getByText(FIRST).evaluate((it) => { it.scrollIntoView({ block: 'center' }); });
  const press = (it: ReturnType<Page['locator']>): Promise<void> => (isMobile ? it.tap() : it.click());
  await press(talk.getByRole('textbox', { name: /^Reply to / }));
  await press(talk.getByRole('button', { name: 'Quote a sentence' }));
  await press(line.getByText(FIRST));
  await expect(page.locator('.reply-quote > span')).toHaveText(`“${FIRST}”`);
  const box = page.locator('[data-composer-box] [role=textbox]');
  await box.fill('Is it open early?');
  const kept = await page.evaluate((conversation) => JSON.parse(localStorage[`lattice.reply.paused.${conversation}`]) as { id: string; quote: string; at: number }[], id);
  expect(kept).toMatchObject([{ quote: FIRST, at: 0, id: await line.getAttribute('data-line') }]);
  await page.screenshot({ path: info.outputPath('quoted.png') });
  await press(page.getByTestId('send-button'));
  await expect.poll(() => posted).toEqual([`“${FIRST}”\nIs it open early?`]);

  await page.evaluate((conversation) => { localStorage.setItem(`lattice.scene.${conversation}`, '"chat"'); }, id);
  await page.reload();
  await upTo(page, FIRST);
  await expect.poll(async () => (await read(page)).words.length).toBe(WORDS);
  expect((await read(page)).ids).toEqual([kept[0].id]);
});
