/** How Since your message marks what is new, and where it opens. */
import { mkdirSync } from 'node:fs';
import { test, expect, worlds, type Lattice } from './lattice';
import type { Locator, Page } from '@playwright/test';

const BEFORE = [
  'High tide is just after lunch.', 'The steps down to the beach are closed for repairs.', 'The lane behind the old school avoids the steps.',
  'The first print cut off the key at the bottom of the map.', 'The harbour office has two timetables, one for each season.', 'The key now fits on the same page.',
  'There’s a short stretch of loose gravel by the gate.', 'The first bus gets to the quay at 09:15 on Sundays.', 'The beach path floods at high tide.',
  'The detour adds about 20 minutes to the walk.', 'The path to the pier is open.',
];
const FERRY = 'The last ferry leaves at 16:40 on Sundays.';

interface Opened {
  page: Page;
  id: string;
  report: (text: string) => Promise<void>;
  reply: (text: string) => Promise<void>;
  /** The line that opens the list, with what it says is new. */
  pill: Locator;
  list: Locator;
  lines: Locator;
  dividers: Locator;
  /** The way to what is new and out of sight. */
  jump: Locator;
  close: () => Promise<void>;
  /** Goes from the project to the start page, and back, as the app's own links do. */
  leave: () => Promise<void>;
  back: () => Promise<void>;
  /** How far down the list a line is. */
  down: (text: string) => Promise<number>;
}

/** A project whose reports have all been seen, with its scene showing and the list closed. The sessions are archived from the start. */
async function open(lattice: Lattice, page: Page, world: string, folder: string): Promise<Opened> {
  mkdirSync(folder, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', {
    archived: true, coordinator: true, provider: 'claude', workingDirectory: folder, message: 'Could you check the Sunday walk again? I’d rather take the long way round than get stuck on the wrong side of the river.',
  });
  const reply = async (say: string): Promise<void> => { await lattice.call(`/api/test/act/${id}`, { say, end: true }); };
  const report = async (content: string): Promise<void> => {
    await lattice.call('/api/test/inject-message', { sessionId: id, role: 'worker', content, extra: { worker: 'conv-ferry-times' } });
    // What has been seen is kept as a time, so no two share one.
    await new Promise((after) => { setTimeout(after, 3); });
  };
  await reply('I’ll check the crossing and the inland path.');
  for (const text of BEFORE) await report(text);
  await page.addInitScript(([conversation, scene, now]) => {
    localStorage.setItem(`lattice.scene.${conversation}`, JSON.stringify(scene));
    for (const key of ['seen', 'heard']) localStorage[`lattice.since.${key}.${conversation}`] ??= now;
  }, [id, world, String(Date.now())] as const);
  await page.goto(`/c/${id}`);
  const list = page.locator('.since-lines'), lines = page.locator('.since-line[data-kind]'), pill = page.locator('.since-open');
  await expect(pill).toHaveText('Since your message');
  await expect(page.locator(`[data-testid=scene][data-world=${world}] .scene-spot[data-place]`)).toHaveCount(1);
  const go = (path: string): Promise<void> => page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')); }, path);
  const scene = page.getByTestId('scene');
  return {
    leave: async () => { await go('/'); await expect(scene).toHaveCount(0); },
    back: async () => { await go(`/c/${id}`); await expect(page.locator('.since')).toBeVisible(); },
    page, id, report, reply, pill, list, lines, dividers: page.locator('.since-fresh'), jump: page.locator('.since-new'),
    close: () => page.getByRole('button', { name: 'Back to the scene' }).click(),
    down: async (text) => (await lines.filter({ hasText: text }).boundingBox())!.y - (await list.boundingBox())!.y,
  };
}

for (const world of worlds) test.describe(world, () => {
  test('opens on the first new report under its count, and keeps the mark until it is closed', async ({ lattice, page }, info) => {
    const { report, pill, lines, dividers, jump, close, down } = await open(lattice, page, world, info.outputDir);
    await report(`${FERRY} The winter timetable applies from the end of October.`);
    await expect(pill.locator('b')).toHaveText('1 new');
    await pill.click();
    await expect(dividers).toHaveText('1 new update');
    await expect(dividers).toBeInViewport({ ratio: 1 });
    const ferry = lines.filter({ hasText: FERRY });
    await expect(ferry).toBeInViewport({ ratio: 1 });
    await expect(ferry).toHaveAccessibleName(/New: The last ferry/);
    await expect(jump).toHaveCount(0);

    const before = await down(FERRY);
    await ferry.click();
    await expect(page.locator('.since-read')).toContainText('The winter timetable applies');
    await page.getByRole('button', { name: 'Since your message', exact: true }).click();
    await expect(dividers).toHaveText('1 new update');
    await expect.poll(async () => Math.abs(await down(FERRY) - before)).toBeLessThanOrEqual(1);

    await close();
    await expect(pill).toHaveText('Since your message');
    await pill.click();
    await expect(ferry).toHaveCount(1);
    await expect(dividers).toHaveCount(0);
  });

  test('says which job failed and how things stood then, with the server’s own message behind it', async ({ lattice, page }, info) => {
    const { id, pill, lines } = await open(lattice, page, world, info.outputDir);
    const failed = 'A job in Running failed: "Check the client types, code quality and archived scenes" ended: Exited with code 1. It was started by conv-ferry-times (Try replying inside Letter while keeping the passage in view).';
    const say = (content: string): Promise<unknown> => lattice.call('/api/test/inject-message', { sessionId: id, role: 'agent', content, extra: { sender: 'the server' } });
    await say(`${failed} Its worker is still running and has the exit code.`);
    await say('A job in Running failed: "Portrait preview" ended: Stopped by SIGTERM. It was started by conv-ferry-times (Release the portrait website). Its worker has stopped: no turn is running and nothing is armed, so nobody will look into it unless you send it something.');
    await say('A job you started failed: "Compare the two covers" timed out at 118 of 1,280. Find out why, then rerun it or mark it failed.');
    await expect(pill.locator('b')).toHaveText('3 new');
    await pill.click();
    await expect(lines.last()).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('failed-jobs.png') });
    const row = lines.nth(-3).locator('.since-said');
    await expect.soft(row).toContainText('Check failed · Client types, code quality and archived scenes');
    await expect.soft(row.locator('small')).toHaveText('Worker was still running · Try replying inside Letter while keeping the passage in view');
    await expect.soft(lines.nth(-2)).toContainText('Job stopped · Portrait preview');
    await expect.soft(lines.last()).toContainText('Job timed out · Compare the two covers');
    await lines.nth(-3).click();
    const message = page.locator('.since-read').getByTestId('agent-message').first();
    await message.getByTestId('agent-message-summary').click();
    await expect(message).toContainText('Exited with code 1');
    await page.screenshot({ path: info.outputPath('opened.png') });
  });

  test('counts each run of new reports, and leaves out a reply already read', async ({ lattice, page }, info) => {
    const { id, report, reply, pill, dividers, lines } = await open(lattice, page, world, info.outputDir);
    await report(FERRY);
    await reply('I’ll add the winter timetable to the map.');
    await expect(pill.locator('b')).toHaveText('2 new');
    await page.evaluate(([key, now]) => { localStorage.setItem(key, now); }, [`lattice.since.heard.${id}`, String(Date.now())] as const);
    await report('The bus stop has moved to Market Street.');
    await report('The map now shows both stops.');
    await expect(pill.locator('b')).toHaveText('3 new');
    await pill.click();
    await expect(dividers).toHaveText(['1 new update', '2 new updates']);
    await expect(lines.filter({ hasText: 'winter timetable to the map' })).toHaveCount(1);
    await expect(dividers.first()).toBeInViewport({ ratio: 1 });
    await expect(lines.last()).toBeInViewport({ ratio: 1 });
  });

  test('still counts what was out of sight after closing, and opens there next time', async ({ lattice, page }, info) => {
    const { report, pill, list, lines, dividers, jump, close } = await open(lattice, page, world, info.outputDir);
    const many = Array.from({ length: 24 }, (_, i) => `Checked the stop at marker ${i + 1}.`);
    for (const text of many) await report(text);
    await expect(pill.locator('b')).toHaveText('24 new');
    await pill.click();
    await expect(dividers).toHaveText('24 new updates');
    await expect(dividers).toBeInViewport({ ratio: 1 });
    await expect(lines.filter({ hasText: many[0] })).toBeInViewport({ ratio: 1 });
    await expect(jump).toBeVisible();
    // Whatever is whole in the list has been seen, and nothing else.
    const count = (): Promise<{ left: number; cut: number }> => list.evaluate((it) => {
      const { bottom } = it.getBoundingClientRect(), rows = [...it.querySelectorAll('.since-line[data-kind]')];
      return { left: it.querySelectorAll('[data-unseen]').length, cut: rows.filter((row) => row.getBoundingClientRect().bottom > bottom + 1).length };
    });
    await expect.poll(async () => { const { left, cut } = await count(); return left - cut; }).toBe(0);
    const { left } = await count();
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(24);
    await expect(jump).toHaveText(`${left} new updates`);
    await close();
    await expect(pill.locator('b')).toHaveText(`${left} new`);
    await pill.click();
    await expect(dividers).toHaveText(`${left} new updates`);
    await expect(lines.filter({ hasText: many[24 - left] })).toBeInViewport({ ratio: 1 });
  });

  test('stays where the reader is when something comes in, and offers the way to it', async ({ lattice, page }, info) => {
    const { report, pill, list, lines, dividers, jump, down } = await open(lattice, page, world, info.outputDir);
    await pill.click();
    await expect(dividers).toHaveCount(0);
    await list.evaluate((it) => { it.scrollTop = 40; });
    const before = await down(BEFORE[2]);
    await report(FERRY);
    await report('The map now shows both stops.');
    await expect(jump).toHaveText('2 new updates');
    expect(await down(BEFORE[2])).toBeCloseTo(before, 0);
    await jump.click();
    await expect(dividers).toHaveText('2 new updates');
    await expect(dividers).toBeInViewport({ ratio: 1 });
    await expect(lines.last()).toBeInViewport({ ratio: 1 });
    await expect(jump).toHaveCount(0);
  });

  test('opens at the count from the picture after closing it part way up All messages', async ({ lattice, page }, info) => {
    const { report, pill, lines, dividers, close } = await open(lattice, page, world, info.outputDir);
    await pill.click();
    await lines.filter({ hasText: BEFORE[3] }).click();
    await expect(page.locator('.since-read')).toBeVisible();
    await close();
    await report(FERRY);
    await expect(pill.locator('b')).toHaveText('1 new');
    await pill.click();
    await expect(dividers).toHaveText('1 new update');
    await expect(lines.filter({ hasText: FERRY })).toBeInViewport({ ratio: 1 });
  });

  test('keeps the marks when the user writes, and holds the report in place as the message above it grows', async ({ lattice, page }, info) => {
    const { id, report, pill, dividers, down } = await open(lattice, page, world, info.outputDir);
    await report(FERRY);
    await expect(pill.locator('b')).toHaveText('1 new');
    await pill.click();
    await expect(dividers).toHaveText('1 new update');
    await expect(dividers).toBeInViewport({ ratio: 1 });
    const before = await down(FERRY);
    // As a picture in it does when it loads.
    await page.locator('.since-start').evaluate((it) => { it.style.paddingBottom = '180px'; });
    await expect.poll(async () => Math.abs(await down(FERRY) - before)).toBeLessThanOrEqual(1);
    await lattice.call('/api/test/inject-message', { sessionId: id, role: 'user', content: 'Then let’s take the inland path.' });
    await expect(page.locator('.since-line[data-kind=you]')).toHaveCount(1);
    await expect(dividers).toHaveText('1 new update');
  });

  test('starts closed with what is new counted, and after being closed stays closed', async ({ lattice, page }, info) => {
    const { report, pill, list, dividers, close, leave, back } = await open(lattice, page, world, info.outputDir);
    // Never opened in this tab.
    await leave();
    await report(FERRY);
    await back();
    await expect(pill.locator('b')).toHaveText('1 new');
    await expect(list).toHaveCount(0);
    await pill.click();
    await expect(dividers).toHaveText('1 new update');
    await expect(dividers).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-unseen]')).toHaveCount(0);
    await close();

    await leave();
    await report('The bus stop has moved to Market Street.');
    await report('The map now shows both stops.');
    await back();
    await expect(pill.locator('b')).toHaveText('2 new');
    await expect(list).toHaveCount(0);
    await pill.click();
    await expect(dividers).toHaveText('2 new updates');
    await expect(dividers).toBeInViewport({ ratio: 1 });
  });

  test('comes back open where it was left open, at the first new report when there is one', async ({ lattice, page }, info) => {
    const { report, pill, list, lines, dividers, leave, back } = await open(lattice, page, world, info.outputDir);
    await pill.click();
    await expect(list).toBeVisible();
    await leave();
    await back();
    await expect(list).toBeVisible();
    await expect(dividers).toHaveCount(0);

    await leave();
    await report(FERRY);
    await back();
    await expect(dividers).toHaveText('1 new update');
    await expect(dividers).toBeInViewport({ ratio: 1 });
    await expect(lines.filter({ hasText: FERRY })).toBeInViewport({ ratio: 1 });
  });

  test('comes back to All messages where it was left open, and at the latest message when there is something new', async ({ lattice, page }, info) => {
    const { report, pill, lines, leave, back } = await open(lattice, page, world, info.outputDir);
    const read = page.locator('.since-read');
    await pill.click();
    await lines.filter({ hasText: BEFORE[3] }).click();
    await expect(read).toBeVisible();
    await leave();
    await back();
    await expect(read).toBeVisible();
    await leave();
    await report(FERRY);
    await back();
    await expect(read.getByText(FERRY)).toBeInViewport({ ratio: 1 });
  });
});
