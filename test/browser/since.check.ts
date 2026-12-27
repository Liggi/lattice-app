/** How Since your message sets what is new apart, keeps track of what has been seen, and says what is held up. */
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
  /** What hasn't been seen, in a group of its own over the rest. */
  fresh: Locator;
  /** The name of each group. */
  headings: Locator;
  /** The way up to what came in while the reader was further down. */
  jump: Locator;
  /** What is held up and who is at work, under the list. */
  now: Locator;
  /** One of the coordinator's notes on the project. */
  note: (data: object) => Promise<void>;
  close: () => Promise<void>;
  /** Goes from the project to the start page, and back, as the app's own links do. */
  leave: () => Promise<void>;
  back: () => Promise<void>;
  /** How far down the list a line is. */
  down: (text: string) => Promise<number>;
}

/** A project whose reports have all been seen, with its scene showing and the list closed. The sessions are archived from the start. */
async function open(lattice: Lattice, page: Page, world: string, folder: string, { apart = 0 } = {}): Promise<Opened> {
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
  // With `apart`, that many minutes after each other, and the last two not seen yet.
  const texts = apart ? [...BEFORE, FERRY, 'The map now shows both stops.'] : BEFORE;
  for (const text of texts) {
    if (apart) await lattice.call(`/api/test/backdate/${id}`, { minutes: apart });
    await report(text);
  }
  await page.addInitScript(([conversation, scene, now]) => {
    localStorage.setItem(`lattice.scene.${conversation}`, JSON.stringify(scene));
    localStorage[`lattice.since.seen.${conversation}`] ??= now;
  }, [id, world, String(Date.now() - apart * 90_000)] as const);
  await page.goto(`/c/${id}`);
  const list = page.locator('.since-lines'), lines = page.locator('.since-line[data-kind]'), pill = page.locator('.since-open');
  await expect(pill).toHaveText(`Since your message${apart ? '2 new' : ''}`);
  await expect(page.locator(`[data-testid=scene][data-world=${world}] .scene-spot[data-place]`)).toHaveCount(1);
  const go = (path: string): Promise<void> => page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')); }, path);
  const scene = page.getByTestId('scene');
  return {
    leave: async () => { await go('/'); await expect(scene).toHaveCount(0); },
    back: async () => { await go(`/c/${id}`); await expect(page.locator('.since')).toBeVisible(); },
    page, id, report, reply, pill, list, lines, fresh: page.locator('.since-group[data-new] .since-line'), headings: page.locator('.since-heading'), jump: page.locator('.since-new'), now: page.locator('.since-now'),
    note: async (data) => { await lattice.call(`/api/test/event/${id}`, { type: 'project:noted', data: { by: 'coordinator', ...data } }); },
    close: () => page.getByRole('button', { name: 'Back to the scene' }).click(),
    down: async (text) => (await lines.filter({ hasText: text }).boundingBox())!.y - (await list.boundingBox())!.y,
  };
}

/** The way up is clear of every line's words, and of its heading's. */
const clear = (page: Page): Promise<void> => expect.poll(() => page.locator('.since-new').evaluate((jump) => {
  const it = jump.getBoundingClientRect(), words = document.createRange(), pane = jump.closest('.since-pane')!;
  const heading = [...pane.querySelectorAll('.since-heading')].filter((each) => Math.abs(each.getBoundingClientRect().top - it.top) < 2).at(-1)!;
  words.selectNodeContents(heading);
  const apart = words.getBoundingClientRect().right + 8 <= it.left, behind = heading.getBoundingClientRect().bottom >= it.bottom - 1;
  return apart && behind;
})).toBe(true);

for (const world of worlds) test.describe(world, () => {
  test('puts what is new on top, newest first, and keeps it there until the list is closed', async ({ lattice, page }, info) => {
    const { report, pill, lines, fresh, headings, jump, close, down } = await open(lattice, page, world, info.outputDir);
    await report(`${FERRY} The winter timetable applies from the end of October.`);
    await report('The map now shows both stops.');
    await expect(pill.locator('b')).toHaveText('2 new');
    await pill.click();
    await expect(headings).toHaveText(['2 new updates', 'Already seen']);
    await expect(fresh).toHaveText([/The map now shows both stops/, /The last ferry/]);
    await expect(lines.nth(2)).toContainText(BEFORE.at(-1)!);
    await expect(lines.last()).toContainText('I’ll check the crossing');
    await expect(jump).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('new-on-top.png') });

    const before = await down(FERRY);
    await fresh.last().click();
    await expect(page.locator('.since-read')).toContainText('The winter timetable applies');
    await page.getByRole('button', { name: 'Since your message', exact: true }).click();
    await expect(headings.first()).toHaveText('2 new updates');
    await expect.poll(async () => Math.abs(await down(FERRY) - before)).toBeLessThanOrEqual(1);

    await close();
    await expect(pill).toHaveText('Since your message');
    await pill.click();
    await expect(headings).toHaveText('Already seen');
    await expect(lines.first()).toContainText('The map now shows both stops');
  });

  test('runs from the newest down within each group', async ({ lattice, page }, info) => {
    const { pill, list, headings } = await open(lattice, page, world, info.outputDir, { apart: 4 });
    await pill.click();
    await expect(headings).toHaveText(['2 new updates', 'Already seen']);
    const times = await list.locator('.since-group').evaluateAll((groups) => groups.map((group) => [...group.querySelectorAll('.since-line time')].map((time) => time.textContent)));
    for (const group of times) expect(new Set(group).size).toBeGreaterThan(1);
    await page.screenshot({ path: info.outputPath('newest-first.png') });
  });

  test('says which group is in sight wherever the list has been scrolled to', async ({ lattice, page }, info) => {
    const { report, pill, list, headings } = await open(lattice, page, world, info.outputDir);
    for (let i = 1; i <= 24; i++) await report(`Checked the stop at marker ${i}.`);
    await pill.click();
    const topmost = (): Promise<string | undefined> => list.evaluate((it) => {
      const { left, top } = it.getBoundingClientRect();
      return document.elementsFromPoint(left + 40, top + 12).find((each) => each.matches('.since-heading'))?.textContent ?? undefined;
    });
    await expect(headings.first()).toHaveText('24 new updates');
    await list.evaluate((it) => { it.scrollTop = 400; });
    await expect.poll(topmost).toBe('24 new updates');
    await page.screenshot({ path: info.outputPath('part-way-new.png') });
    await list.evaluate((it) => { it.scrollTop = it.querySelectorAll<HTMLElement>('.since-group')[1].offsetTop + 60; });
    await expect.poll(topmost).toBe('Already seen');
    // Passed over in one jump, they are still to be seen.
    await expect(page.locator('.since-new')).toHaveText(/^\d+ new updates?$/);
    await clear(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await list.evaluate((it) => { it.scrollTop = it.querySelectorAll<HTMLElement>('.since-group')[1].offsetTop + 60; });
    await clear(page);
    await page.screenshot({ path: info.outputPath('part-way-seen-320.png') });
    await report(FERRY);
    await list.evaluate((it) => { it.scrollTop = 300; });
    await expect.poll(topmost).toBe('25 new updates');
    await expect(page.locator('.since-new')).toBeVisible();
    await clear(page);
    await page.screenshot({ path: info.outputPath('part-way-new-320.png') });
    await page.screenshot({ path: info.outputPath('part-way-seen.png') });
  });

  test('counts only the lines that were in sight as seen, and has the rest on top next time', async ({ lattice, page }, info) => {
    const { report, pill, list, fresh, headings, close, leave, back } = await open(lattice, page, world, info.outputDir);
    const many = Array.from({ length: 24 }, (_, i) => `Checked the stop at marker ${i + 1}.`);
    for (const text of many) await report(text);
    await expect(pill.locator('b')).toHaveText('24 new');
    await pill.click();
    await expect(headings.first()).toHaveText('24 new updates');
    await expect(fresh.first()).toContainText(many[23]);
    await expect(fresh.first()).toBeInViewport({ ratio: 1 });
    const left = (): Promise<number> => list.locator('[data-unseen]').count();
    const cut = (): Promise<number> => list.evaluate((it) => {
      const { bottom } = it.getBoundingClientRect();
      return [...it.querySelectorAll('.since-group[data-new] .since-line')].filter((row) => row.getBoundingClientRect().bottom > bottom + 1).length;
    });
    await expect.poll(async () => await left() - await cut()).toBe(0);
    const unseen = await left();
    expect(unseen).toBeGreaterThan(0);
    expect(unseen).toBeLessThan(24);
    await close();
    await expect(pill.locator('b')).toHaveText(`${unseen} new`);
    await leave();
    await report(FERRY);
    await back();
    await expect(pill.locator('b')).toHaveText(`${unseen + 1} new`);
    await pill.click();
    // The oldest of them were never in sight, and are over the newer ones that were.
    await expect(headings).toHaveText([`${unseen + 1} new updates`, 'Already seen']);
    await expect(fresh.first()).toContainText(FERRY);
    await expect(fresh.nth(1)).toContainText(many[unseen - 1]);
    await expect(page.locator('.since-group:not([data-new]) .since-line').first()).toContainText(many[23]);
    await page.screenshot({ path: info.outputPath('rest-on-top.png') });
  });

  test('stays where the reader is when something comes in, and offers the way up to it', async ({ lattice, page }, info) => {
    const { report, pill, list, fresh, headings, jump, down } = await open(lattice, page, world, info.outputDir);
    for (let i = 1; i <= 24; i++) await report(`Checked the stop at marker ${i}.`);
    await pill.click();
    await list.evaluate((it) => { it.scrollTop = 500; });
    // Every line passed on the way down, for the count to be only of what comes in.
    for (const top of [250, 0, 250, 500]) { await list.evaluate((it, to) => { it.scrollTop = to; }, top); await page.waitForTimeout(80); }
    const reading = await list.evaluate((it) => [...it.querySelectorAll('.since-line')].find((row) => row.getBoundingClientRect().top > it.getBoundingClientRect().top + 60)!.querySelector('.since-said')!.textContent!);
    const before = await down(reading);
    await expect(jump).toHaveCount(0);
    await report(FERRY);
    await report('The map now shows both stops.');
    await expect(jump).toHaveText('2 just arrived');
    await clear(page);
    expect(Math.abs(await down(reading) - before)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath('came-in.png') });
    await jump.click();
    await expect(headings.first()).toHaveText('26 new updates');
    await expect(fresh.first()).toContainText('The map now shows both stops');
    await expect(fresh.nth(1)).toBeInViewport({ ratio: 1 });
    await expect(jump).toHaveCount(0);
  });

  test('keeps the line under the reader’s finger when something comes in with the list at its top', async ({ lattice, page }, info) => {
    const { report, pill, fresh, jump } = await open(lattice, page, world, info.outputDir);
    for (let i = 1; i <= 24; i++) await report(`Checked the stop at marker ${i}.`);
    await pill.click();
    const first = fresh.filter({ hasText: 'at marker 24.' }), at = async (): Promise<number> => (await first.boundingBox())!.y, before = await at();
    await report(FERRY);
    await expect(jump).toHaveText('1 just arrived');
    expect(Math.abs(await at() - before)).toBeLessThanOrEqual(1);
  });

  test('leaves the older ones new after the latest message is read in All messages', async ({ lattice, page }, info) => {
    const { report, reply, pill, fresh, close } = await open(lattice, page, world, info.outputDir);
    await reply('I’ll add the winter timetable to the map.');
    for (let i = 1; i <= 24; i++) await report(`Checked the stop at marker ${i}. ${'It is by the wall, under the tree. '.repeat(12)}`);
    await reply('Every stop is on the map.');
    await expect(pill.locator('b')).toHaveText('26 new');
    await pill.click();
    await page.getByRole('button', { name: 'All messages' }).click();
    await expect(page.locator('.since-read').getByText('Every stop is on the map.')).toBeInViewport();
    await page.getByRole('button', { name: 'Since your message', exact: true }).click();
    await close();
    await pill.click();
    await expect(fresh.last()).toContainText('I’ll add the winter timetable');
    await expect(fresh.filter({ hasText: 'Every stop is on the map' })).toHaveCount(0);
  });

  test('keeps the marks when the user writes', async ({ lattice, page }, info) => {
    const { id, report, pill, headings, lines } = await open(lattice, page, world, info.outputDir);
    await report(FERRY);
    await pill.click();
    await expect(headings.first()).toHaveText('1 new update');
    await lattice.call('/api/test/inject-message', { sessionId: id, role: 'user', content: 'Then let’s take the inland path.' });
    await expect(page.locator('.since-line[data-kind=you]')).toHaveCount(1);
    await expect(headings.first()).toHaveText('1 new update');
    await expect(lines.first()).toContainText(FERRY);
  });

  test('goes further back under the user’s message, without moving what is being read', async ({ lattice, page }, info) => {
    const { id, report, pill, list, lines, down } = await open(lattice, page, world, info.outputDir);
    await lattice.call('/api/test/inject-message', { sessionId: id, role: 'user', content: 'Then let’s take the inland path.' });
    await report(FERRY);
    await pill.click();
    await expect(lines).toHaveCount(1);
    await page.getByRole('button', { name: 'Since an earlier message' }).click();
    await expect(lines.filter({ hasText: 'You wrote “Then let’s take the inland path.”' })).toHaveCount(1);
    await expect(lines.last()).toContainText('I’ll check the crossing');
    expect(await list.evaluate((it) => it.scrollTop)).toBe(0);
    expect(await down(FERRY)).toBeGreaterThan(0);
  });

  test('starts closed with what is new counted, and comes back open where it was left open', async ({ lattice, page }, info) => {
    const { report, pill, list, fresh, headings, leave, back } = await open(lattice, page, world, info.outputDir);
    await leave();
    await report(FERRY);
    await back();
    await expect(pill.locator('b')).toHaveText('1 new');
    await expect(list).toHaveCount(0);
    await pill.click();
    await expect(headings.first()).toHaveText('1 new update');
    await expect(page.locator('[data-unseen]')).toHaveCount(0);
    await leave();
    await report('The bus stop has moved to Market Street.');
    await back();
    await expect(headings).toHaveText(['1 new update', 'Already seen']);
    await expect(fresh).toContainText('The bus stop has moved');
    await expect(fresh).toBeInViewport({ ratio: 1 });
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

  test('leaves failed jobs that agents have in hand to Jobs, and says what really is held up until it isn’t', async ({ lattice, page }, info) => {
    const { id, report, reply, pill, lines, fresh, now, note, close } = await open(lattice, page, world, info.outputDir);
    const worker = 'It was started by conv-ferry-times (Try managing the same map from a board on desktop and phone). Its worker is still running and has the exit code.';
    await reply('The board shows the ferry and the inland path side by side.');
    let n = 0;
    for (const [label, how] of [['Check the board types and code quality', 'ended'], ['Follow one draft through both maps', 'ended at 4 of 4'], ['Verify both report links in all three views', 'ended at 4 of 4'], ['Check two decisions on a narrow phone', 'ended at 3 of 3']]) {
      await lattice.call('/api/test/inject-message', { sessionId: id, role: 'agent', content: `A job in Running failed: "${label}" ${how}: Exited with code 1. ${worker}`, extra: { sender: 'the server', id: `notice-${++n}` } });
    }
    await lattice.call(`/api/test/event/${id}`, { type: 'input:read', data: { ids: Array.from({ length: n }, (_, i) => `notice-${i + 1}`) } });
    const label = 'Check the board types and code quality', jobs = `/api/conv/${id}/jobs`;
    await lattice.call(jobs, { label, managed: true });
    await lattice.call(`${jobs}/finish`, { label, exitCode: 1 });
    await expect(pill).toHaveText('Since your message1 new');
    await pill.click();
    await expect(fresh).toHaveText([/side by side/]);
    await expect(lines.filter({ hasText: /failed/i })).toHaveCount(0);
    await expect(now).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('routine-failures.png') });
    // The messages are where they were, and so is the job.
    await page.getByRole('button', { name: 'All messages' }).click();
    await expect(page.locator('.since-read').getByTestId('agent-message')).toHaveCount(4);
    await page.getByRole('button', { name: 'Since your message', exact: true }).click();
    const { jobs: kept } = await lattice.call<{ jobs: { label: string; session: string; state: string }[] }>('/api/jobs', undefined, 'GET');
    expect(kept.filter((job) => job.session === id && job.label === label)).toMatchObject([{ state: 'failed' }]);

    // Held up, in the coordinator's words, and one that waits for the user with no card.
    await note({ kind: 'open', text: 'Print the pocket map', name: 'Printing the map', owner: { kind: 'coordinator' }, waitingOn: { kind: 'resource', text: 'the print shop to reopen on Monday' }, nextAction: 'Print 40 copies for the Sunday walk' });
    await note({ kind: 'open', text: 'Pick the paper', name: 'Paper for the map', owner: { kind: 'user' }, label: 'Choose waterproof or plain, which the printer needs before it can start' });
    const held = now.locator('.since-held .since-line');
    await expect(held).toHaveText([/^Paper for the mapWaiting for you: Choose waterproof or plain/, /^Printing the mapWaiting on the print shop to reopen on Monday\. Next: Print 40 copies/]);
    await expect(held.first()).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('held-up.png') });
    await report(FERRY);
    await close();
    await expect(pill).toContainText('2 held up');
    await page.screenshot({ path: info.outputPath('held-up-closed.png') });

    // Dealt with, so it goes.
    const { project } = await lattice.call<{ project: { open: { seq: number }[] } }>(`/api/conv/${id}/workers`, undefined, 'GET');
    for (const { seq } of project.open) await note({ kind: 'close', ref: seq, text: 'Done' });
    await expect(pill).not.toContainText('held up');
    await pill.click();
    await expect(now).toHaveCount(0);
  });

  test('says so when a job failed and no agent is on it, and stops once one has been', async ({ lattice, page }, info) => {
    test.setTimeout(120_000);
    const { id, pill, now, reply } = await open(lattice, page, world, info.outputDir);
    const label = 'Print the first 40 copies', jobs = `/api/conv/${id}/jobs`;
    await lattice.call(jobs, { label, managed: true });
    await lattice.call(`/api/test/event/${id}`, { type: 'stop:requested', data: { source: 'user' } });
    await lattice.call(`/api/test/event/${id}`, { type: 'run:end', data: { reason: 'stopped' } });
    await lattice.call(`${jobs}/finish`, { label, exitCode: 1 });
    // Half a minute goes by before anybody could be said to have missed it.
    await expect(async () => { await page.reload(); await expect(pill).toContainText('1 held up', { timeout: 3000 }); }).toPass({ timeout: 70_000 });
    await pill.click();
    const row = now.locator('.since-held .since-line');
    await expect(row).toContainText(`“${label}” failed, and no agent is working on it`);
    await expect(row).toContainText('write to the coordinator');
    await page.screenshot({ path: info.outputPath('unattended.png') });
    await lattice.call(`/api/harness/${id}/send`, { input: 'Could you look at the print run?' });
    await expect(now.locator('.since-held')).toHaveCount(0);
    await reply('The printer was out of paper. I’ve started it again.');
    await page.waitForTimeout(1500);
    await expect(now.locator('.since-held')).toHaveCount(0);
  });

  test('has a question for the user in sight, with who is at work and what is held up folded away on a phone', async ({ page, openProject, lattice }, info) => {
    const project = await lattice.createProject({ workers: 4 });
    await openProject(project, { world });
    for (const [i, text] of BEFORE.entries()) await lattice.call('/api/test/inject-message', { sessionId: project.coordinator, role: 'worker', content: `${text} ${i % 3 ? '' : 'It took a second visit to be sure of it, as the notice on the gate and the one online disagree.'}`, extra: { worker: project.workers[i % 4] } });
    await lattice.call(`/api/conv/${project.workers[0]}/jobs`, { label: 'Compare the ferry timetables with last winter’s', total: 48, managed: true });
    await lattice.call(`/api/test/event/${project.coordinator}`, { type: 'project:noted', data: { by: 'coordinator', kind: 'open', text: 'Print', name: 'Printing the map', owner: { kind: 'coordinator' }, waitingOn: { kind: 'resource', text: 'the print shop to reopen on Monday' }, nextAction: 'Print 40 copies for the Sunday walk' } });
    await project.ask('Should the map show the ferry or the inland path?', ['The ferry', 'The inland path']);
    await page.screenshot({ path: info.outputPath('busy-closed.png') });
    const opener = page.locator('.since-open');
    if (await opener.count() === 0) await page.keyboard.press('Escape');
    await opener.click();
    await expect(page.locator('.since-question')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.since-group[data-new] .since-line').first()).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('busy.png') });
    const toggle = page.locator('.since-toggle'), was = await toggle.getAttribute('aria-expanded');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', was === 'true' ? 'false' : 'true');
    await page.screenshot({ path: info.outputPath('busy-toggled.png') });
  });
});
