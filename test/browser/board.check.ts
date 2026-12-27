import type { Page } from '@playwright/test';
import { test, expect, goToView, type Lattice } from './lattice';
import { boardProject, boardQuestion, boardJob, boardResult } from './project-in-hand';

const board = (page: Page) => page.getByTestId('project-board');
const picture = async (page: Page, name: string): Promise<void> => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: 'disabled' });
};

async function openBoard(page: Page, lattice: Lattice) {
  const fixture = await boardProject(lattice, page);
  await page.goto(`/c/${fixture.project.coordinator}`);
  await expect(page.getByTestId('message-list')).toContainText(boardQuestion);
  await goToView(page, 'Board');
  await expect(board(page)).toContainText(boardQuestion);
  await expect(board(page)).toContainText(boardJob);
  await expect(board(page)).toContainText(boardResult);
  await expect(board(page)).toContainText('Checking Sundays');
  return fixture;
}

test('Board shows the same decision, job, worker reports and reply', async ({ lattice, page }) => {
  const { job } = await openBoard(page, lattice);
  const root = board(page);
  await picture(page, 'board');
  await expect(root.getByText(boardQuestion, { exact: true })).toHaveCount(1);
  await expect(root.getByText(boardJob, { exact: true })).toHaveCount(1);
  await expect(page.getByTestId('running-jobs-strip')).toBeHidden();
  await expect(root).toContainText('2 reports');
  await root.getByRole('button', { name: /Review options/ }).click();
  const decision = page.getByRole('dialog', { name: 'High tide route' });
  await expect(decision.getByText(boardQuestion)).toBeVisible();
  await expect(decision.getByRole('radio', { name: 'Show the tide times' })).toBeInViewport({ ratio: 1});
  await expect(decision.getByRole('button', { name: 'Send answer' })).toBeDisabled();
  await decision.getByRole('radio', { name: 'Mark the detour' }).check();
  await picture(page, 'decision');
  await decision.getByRole('button', { name: 'In transcript' }).click();
  const card = page.getByTestId('message-list').getByRole('button', { name: /Mark the detour/ });
  await expect(card).toBeInViewport({ ratio: 1});
  // Check the landing after the jobs strip has taken its full height.
  await page.evaluate(async () => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await Promise.allSettled(document.getAnimations()
      .filter((item) => Number(item.effect?.getTiming().iterations) < Infinity)
      .map((item) => item.finished));
  });
  await picture(page, 'landed');
  const second = page.getByTestId('message-list').getByRole('button', { name: /Show the tide times/ });
  await expect(card).toBeInViewport();
  await expect(second).toBeInViewport({ ratio: 0.95 });
  await expect.poll(() => second.evaluate((button) => {
    const box = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
  await picture(page, 'transcript');
  await page.getByTestId('transcript-switch').click();
  await expect(root).toBeVisible();
  await job.update(37);
  const crossing = root.getByRole('button', { name: /Check safe crossing times/ });
  await expect(crossing).toContainText('37 of 48');
  await crossing.click();
  await expect.poll(() => new URL(page.url()).searchParams.get('job')).toBe(job.id);
  await expect(page.getByText(boardJob, { exact: true }).filter({ visible: true }).last()).toBeVisible();
  await picture(page, 'job');
  await page.goBack();
  await expect(root).toContainText('37 of 48');
});

test('a user can review the reports, reach their source and answer once without leaving the board', async ({ lattice, page }) => {
  const { project, decision } = await openBoard(page, lattice);
  const root = board(page);
  await root.getByText('Your answer and 2 reports').click();
  const details = page.getByRole('dialog', { name: 'Last ferry' });
  await expect(details.getByRole('button', { name: /Report/ })).toHaveCount(2);
  await expect(details).toContainText('You chose “Use 16:40”');
  await picture(page, 'reports');
  await details.getByRole('button', { name: /harbour office lists/ }).click();
  await expect(page.getByTestId('message-list').getByText(/The harbour office lists/).last()).toBeInViewport();
  await page.getByTestId('transcript-switch').click();
  await root.getByText('Your answer and 2 reports').click();
  await details.getByRole('button', { name: /Changed the last ferry/ }).click();
  await expect(page.getByTestId('message-list').getByText(/Changed the last ferry/).last()).toBeInViewport();
  await page.getByTestId('transcript-switch').click();
  const target = `/api/harness/${project.coordinator}/decisions/${decision}/answer`;
  const requests: string[] = [];
  page.on('request', r => { if (r.url().endsWith(target)) requests.push(r.postData()!); });
  await root.getByText('Review options').click();
  const sheet = page.getByRole('dialog', { name: 'High tide route' });
  await sheet.getByRole('radio', { name: 'Mark the detour' }).check();
  await sheet.getByRole('radio', { name: 'Show the tide times' }).check();
  expect(requests.length).toBe(0);
  await sheet.getByRole('button', { name: 'Send answer' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(root).toContainText('You chose “Show the tide times”');
  await expect(root.getByText(boardQuestion)).toHaveCount(0);
  expect(requests).toEqual([JSON.stringify({ answer: 'Show the tide times' })]);
  await picture(page, 'answered');
  await goToView(page, 'Classic');
  await expect(root).toHaveCount(0);
  await expect(page.getByTestId('message-list').getByText('Show the tide times', { exact: true }).last()).toBeVisible();
  await goToView(page, 'Board');
  await expect(root).toContainText('You chose “Show the tide times”');
});

test('one draft and one decision follow Classic, both Pixel Art worlds and Board', async ({ lattice, page }) => {
  const { job, project, decision } = await openBoard(page, lattice);
  const editor = page.locator('[data-composer-box] [role=textbox]');
  const draft = 'Leave room for the timetable on the back';
  await editor.click();
  await page.keyboard.type(draft);
  for (const world of ['Harbour', 'Moon']) {
    await goToView(page, world);
    await expect(page.getByTestId('scene')).toHaveAttribute('data-world', world.toLowerCase());
    await expect(editor).toContainText(draft);
    // Switching worlds preserves the open paper.
    if (world === 'Harbour') {
      await page.locator('.since-open').click();
      await page.locator('.since').getByRole('button', { name: boardQuestion, exact: true }).click();
    }
    await expect(page.getByTestId('talk')).toContainText(boardQuestion);
    await expect(page.getByTestId('talk').getByRole('button', { name: /^Mark the detour/ })).toBeVisible();
  }
  await job.update(42);
  await goToView(page, 'Board');
  await expect(board(page)).toContainText('42 of 48');
  await expect(editor).toContainText(draft);
  await board(page).getByText('Review options').click();
  const sheet = page.getByRole('dialog', { name: 'High tide route' });
  await sheet.getByRole('radio', { name: 'Write my own answer' }).check();
  await sheet.getByRole('textbox').fill('Mark the detour on the back only.');
  const done = page.waitForResponse((r) => r.url().endsWith(`/decisions/${decision}/answer`));
  await sheet.getByRole('button', { name: 'Send answer' }).click();
  expect((await done).ok()).toBeTruthy();
  await expect(board(page)).toContainText('Mark the detour on the back only.');
  await expect(editor).toContainText(draft);
  await goToView(page, 'Classic');
  await expect(editor).toContainText(draft);
  await expect(page.getByTestId('message-list')).toContainText('Mark the detour on the back only.');
  await goToView(page, 'Harbour');
  await expect(page.getByTestId('scene')).toHaveAttribute('data-world', 'harbour');
  await expect(editor).toContainText(draft);
  await expect(page.getByTestId('talk').getByRole('button', { name: /^Mark the detour/ })).toHaveCount(0);
  // The hidden tab keeps its last text for the closing transition.
  await expect(page.locator('.lattice-dock')).toHaveAttribute('data-question', 'false');
  await page.locator('.since-open').click();
  await expect(page.locator('.since').getByRole('button', { name: /You answered “Mark the detour on the back only.”/ })).toBeVisible();
  await expect(page.locator('.since').getByRole('button', { name: boardQuestion, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the scene' }).click();
  await goToView(page, 'Board');
  await expect(board(page)).toContainText('Mark the detour on the back only.');
  expect(new URL(page.url()).pathname).toBe(`/c/${project.coordinator}`);
});

test('worker links, live activity and a job ending', async ({ lattice, page }) => {
  const { project, job, walk } = await openBoard(page, lattice);
  const root = board(page);
  await project.setLine(walk.worker, 'Tracing the winter route around a closed bridge');
  await expect(root).toContainText('Tracing the winter route around a closed bridge');
  await root.getByText('Walking routes').click();
  await expect.poll(() => new URL(page.url()).pathname).toBe(`/c/${walk.worker}`);
  await expect(page.getByTestId('message-list')).toContainText('I’m checking the footbridge');
  await page.getByTestId('back-to-project').click();
  await expect(root).toContainText(boardJob);
  await job.finish();
  await expect(root.getByText(boardJob)).toHaveCount(0);
  await expect(root).toContainText('Render the map sheets');
  await expect(root).toContainText('Checking Sundays through March');
});

test('a long second question at 320px sends to that decision and leaves the first open', async ({ lattice, page }) => {
  // Start narrow. Resizing a desktop session leaves its open sidebar over the page.
  await page.setViewportSize({ width: 320, height: 568 });
  const { project } = await openBoard(page, lattice);
  const root = board(page);
  const question = 'Would you like the folded map to include a guide to the new winter ferry shelters and the bus stops nearby?';
  const { id } = await lattice.call<{ id: string }>(`/api/harness/${project.coordinator}/decisions`, {
    separate: true, requestKind: 'decision', title: 'Guide to the ferry shelters', question,
    context: [
      'There is just enough room on the back of the new proof. The guide has to share a fold with the winter timetable.',
      'The bus stops are close to the pier. Shelters are a little further up the hill.',
    ],
    options: [
      { label: 'Show all the shelters', consequence: 'Keep the large lettering and put the bus stops on a separate fold' },
      { label: 'Just mark the stops', consequence: 'Use the rest of the space to show the footpath closures instead' },
    ],
  });
  await project.act(project.coordinator, { end: true });
  const newer = root.getByRole('button', { name: question, exact: true });
  await expect(newer).toBeVisible();
  await expect(root.getByText(boardQuestion)).toBeVisible();
  expect(await root.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await picture(page, 'narrow');
  await newer.click();
  const drawer = page.getByRole('dialog', { name: 'Guide to the ferry shelters' });
  await expect(drawer.getByRole('button', { name: 'Send answer' })).toBeInViewport({ ratio: 1 });
  await drawer.getByRole('radio', { name: 'Just mark the stops' }).check();
  expect(await drawer.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await picture(page, 'narrow-question');
  const done = page.waitForResponse(res => res.url().endsWith(`/decisions/${id}/answer`));
  await drawer.getByRole('button', { name: 'Send answer' }).click();
  expect((await done).ok()).toBeTruthy();
  await expect(newer).toHaveCount(0);
  await expect(root.getByText(boardQuestion)).toBeVisible();
  await expect(root).toContainText('You chose “Just mark the stops”');
});

test('a job stays with the task it was started for once its worker has another', async ({ lattice, page }) => {
  const { project, tides, job } = await openBoard(page, lattice);
  const root = board(page);
  const note = (body: object) => lattice.call<{ seq: number }>(`/api/conv/${project.coordinator}/project/note`, body);
  // A new report moves Last ferry outside the first three rows while it is being read.
  await root.getByText('Your answer and 2 reports').click();
  const reports = page.getByRole('dialog', { name: 'Last ferry' });
  await project.act(tides.worker, { say: 'The crossing check can run on its own now.', end: true });
  await expect(root).toContainText('The crossing check can run on its own now.');
  await expect(reports.getByRole('button', { name: /Report/ })).toHaveCount(2);
  await reports.getByRole('button', { name: 'Close' }).click();
  await root.getByRole('button', { name: /^Show \d more$/ }).click();
  await expect(root.getByText('Your answer and 2 reports')).toBeVisible();
  const task = 'Check the new slipway next to the sailing club';
  const { seq } = await note({ kind: 'open', name: 'Slipway access', text: task });
  await lattice.call(`/api/harness/${tides.worker}/send`, {
    input: task, from: project.coordinator, task, thread: seq, summary: task,
  });
  await project.setLine(tides.worker, 'Measuring the slope of the ramp');
  await job.update(38);
  const slipway = root.getByRole('article').filter({ hasText: 'Slipway access' });
  await expect(slipway).toContainText('Measuring the slope of the ramp');
  await expect(slipway).not.toContainText(boardJob);
  const original = root.getByRole('article').filter({ hasText: boardJob });
  await expect(original).toContainText('Tide tables');
  await expect(original).toContainText('38 of 48');
  await expect(root.getByText(boardJob)).toHaveCount(1);
  await original.getByText(boardJob).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('job')).toBe(job.id);
  await expect(page.getByText(boardJob, { exact: true }).filter({ visible: true }).last()).toBeVisible();
  // A phone's page has it twice, one of them hidden.
  const position = page.getByTestId('project-position').filter({ visible: true });
  await expect(position).toContainText('Tide tables');
  await expect(position).not.toContainText('Slipway access');
  await picture(page, 'reassigned');
});

/** Opens straight on the board, as a project does whose view it is, so that the transcript hasn't shown what came last. */
async function arrive(page: Page, lattice: Lattice, before?: (fixture: Awaited<ReturnType<typeof boardProject>>) => Promise<void>) {
  const fixture = await boardProject(lattice, page);
  await before?.(fixture);
  await page.addInitScript((id) => { localStorage[`lattice.scene.${id}`] ??= JSON.stringify('board'); }, fixture.project.coordinator);
  await page.goto(`/c/${fixture.project.coordinator}`);
  await expect(board(page)).toContainText(boardJob);
  const updates = board(page).getByRole('region', { name: 'Since your message' });
  return { ...fixture, updates, count: updates.locator('.board-new'), rows: updates.locator('.board-change'), seen: updates.locator('.board-seen .board-change') };
}

test('what is new comes first, and what was read here is read in Harbour too', async ({ lattice, page }) => {
  const { updates, count, rows, seen } = await arrive(page, lattice);
  await expect(count).toHaveText('3 new');
  await expect(rows).toHaveText([/^Map key/, /last ferry at 16:40/, /^Last ferryYour answer and 2 reports/]);
  await expect(seen).toHaveCount(0);
  await expect(updates.getByRole('button', { name: /^Show/ })).toHaveCount(0);
  await picture(page, 'new');
  await rows.last().scrollIntoViewIfNeeded();
  // Two were quoted. The third is only counted, so it hasn't been read.
  await goToView(page, 'Harbour');
  const pill = page.locator('.since-open');
  await expect(pill.locator('b')).toHaveText('1 new');
  await goToView(page, 'Board');
  await expect(count).toHaveText('1 new');
  await expect(rows.first()).toContainText('Last ferry');
  await expect(updates.getByRole('heading', { name: 'Already seen' })).toBeVisible();
  await expect(seen.first()).toContainText('Map key');
  await picture(page, 'part-seen');
  await rows.first().getByRole('button').click();
  const reports = page.getByRole('dialog', { name: 'Last ferry' });
  await expect(reports.getByText('New', { exact: true })).toHaveCount(1);
  await reports.getByRole('button', { name: 'Close' }).click();
  await goToView(page, 'Harbour');
  await expect(pill).toBeVisible();
  await expect(pill.locator('b')).toHaveCount(0);
  await goToView(page, 'Board');
  await expect(updates.getByRole('heading', { name: 'Already seen' })).toBeVisible();
  await expect(count).toHaveCount(0);
});

test('opening one update leaves the ones out of sight new, and one that arrives goes on top', async ({ lattice, page }) => {
  const { project, proofs, tides, walk, updates, count, rows } = await arrive(page, lattice, async ({ project: { act }, proofs: a, tides: b, walk: c }) => {
    await act(a.worker, { say: 'Both proofs are ready to look at.', end: true });
    await act(b.worker, { say: 'The Sunday tides match the harbour table.', end: true });
    await act(c.worker, { say: 'The footbridge is open until March.', end: true });
  });
  expect(new Set([proofs.worker, tides.worker, walk.worker]).size).toBe(3);
  await expect(count).toHaveText('6 new');
  await rows.nth(2).scrollIntoViewIfNeeded();
  await expect(rows.nth(2)).toBeInViewport({ ratio: 1 });
  await rows.first().getByRole('button').click();
  await expect(page.getByTestId('message-list').getByText('The footbridge is open until March.').last()).toBeInViewport();
  await page.getByTestId('transcript-switch').click();
  await expect(count).toHaveText('3 new');
  await expect(rows.first()).toContainText('Map key');
  await updates.getByRole('button', { name: /^Show \d more$/ }).click();
  const work = board(page).getByRole('region', { name: 'In progress' }).getByRole('heading');
  await work.evaluate((node) => { const root = node.closest('.project-board')!; root.scrollTop += node.getBoundingClientRect().top - root.getBoundingClientRect().top - 40; });
  await page.waitForTimeout(100);
  const top = async (): Promise<number> => (await work.boundingBox())!.y;
  const scrolled = await board(page).evaluate((node) => node.scrollTop), before = await top();
  await project.act(project.coordinator, { say: 'I’ve sent both proofs to the printer.', end: true });
  await expect(rows.first()).toContainText('sent both proofs');
  await expect(count).toHaveText('4 new');
  if (scrolled > 0) expect(Math.abs(await top() - before)).toBeLessThanOrEqual(1);
});

test('says what is held up, and leaves failures that agents have in hand to Jobs', async ({ lattice, page }) => {
  test.setTimeout(150_000);
  const label = 'Print the first 40 copies';
  const { project } = await arrive(page, lattice, async ({ project: { coordinator, act } }) => {
    const note = (data: object): Promise<unknown> => lattice.call(`/api/test/event/${coordinator}`, { type: 'project:noted', data: { by: 'coordinator', kind: 'open', ...data } });
    await note({ text: 'Pick the paper', name: 'Paper for the map', owner: { kind: 'user' }, label: 'Choose waterproof or plain, which the printer needs before it can start' });
    await note({ text: 'Print the pocket map', name: 'Printing the map', owner: { kind: 'coordinator' }, waitingOn: { kind: 'resource', text: 'the print shop to reopen on Monday' }, nextAction: 'Print 40 copies for the Sunday walk' });
    await lattice.call('/api/test/inject-message', { sessionId: coordinator, role: 'agent', content: 'A job in Running failed: "Check the page numbers" ended: Exited with code 1. It was started by conv-ferry-times (Check the numbers). Its worker is still running and has the exit code.', extra: { sender: 'the server', id: 'notice-1' } });
    await lattice.call(`/api/test/event/${coordinator}`, { type: 'input:read', data: { ids: ['notice-1'] } });
    await act(coordinator, { end: true });
  });
  const root = board(page), held = root.getByRole('region', { name: 'Held up' }), work = root.getByRole('region', { name: 'In progress' });
  await expect(held.locator('.board-change')).toHaveText([/^Paper for the mapWaiting for you: Choose waterproof or plain/]);
  await expect(work.getByRole('article').filter({ hasText: 'Printing the map' })).toContainText('Waiting on the print shop to reopen on Monday. Next: Print 40 copies for the Sunday walk');
  const wait = work.getByRole('article').filter({ hasText: 'Printing the map' }).locator('.board-note');
  expect(await wait.evaluate((node) => node.scrollHeight <= node.clientHeight)).toBe(true);
  await expect(work).not.toContainText('Paper for the map');
  await expect(root).not.toContainText('Check the page numbers');
  await picture(page, 'held-up');
  const jobs = `/api/conv/${project.coordinator}/jobs`;
  await lattice.call(jobs, { label, managed: true });
  // Stopped, so nobody is told of it.
  await lattice.call(`/api/test/event/${project.coordinator}`, { type: 'stop:requested', data: { source: 'user' } });
  await lattice.call(`/api/test/event/${project.coordinator}`, { type: 'run:end', data: { reason: 'stopped' } });
  await lattice.call(`${jobs}/finish`, { label, exitCode: 1 });
  const failed = held.getByRole('button', { name: new RegExp(label) });
  await expect(async () => { await page.reload(); await expect(failed).toBeVisible({ timeout: 3000 }); }).toPass({ timeout: 90_000 });
  await expect(failed).toContainText('failed, and no agent is working on it');
  await picture(page, 'failed');
  await failed.click();
  await expect.poll(() => new URL(page.url()).searchParams.get('job')).toContain(encodeURIComponent(label).slice(0, 5));
});

test('at 320px a long answer is in sight once chosen, and is kept until it is sent', async ({ lattice, page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const { project } = await openBoard(page, lattice);
  const question = 'Which paper should the pocket map use?';
  const { id } = await lattice.call<{ id: string }>(`/api/harness/${project.coordinator}/decisions`, {
    separate: true, requestKind: 'decision', title: 'Paper for the map', question,
    context: ['The print shop has both in stock. The waterproof one is thicker, so the map has one fold fewer and the key moves to the back.'],
    options: [
      { label: 'Plain paper', consequence: 'Fold it to fit a shirt pocket' },
      { label: 'Waterproof paper for the winter print, and plain paper for the copies that go to the ticket office', recommended: true,
        consequence: 'Walkers can use it in the rain. The shop needs two more days for the first 40 copies, so the Sunday walk would use last year’s map with a slip about the 16:40 ferry. The ticket office gets its copies on Friday as planned.' },
    ],
  });
  await project.act(project.coordinator, { end: true });
  const open = (): Promise<void> => board(page).getByRole('button', { name: question, exact: true }).click();
  await open();
  const sheet = page.getByRole('dialog', { name: 'Paper for the map' }), chosen = sheet.locator('label').filter({ hasText: 'Waterproof paper' });
  const fits = (what: typeof chosen): Promise<boolean> => what.evaluate((node) => {
    const box = node.getBoundingClientRect(), body = node.closest('.board-sheet-body')!.getBoundingClientRect();
    return box.top >= body.top - 1 && box.bottom <= body.bottom + 1;
  });
  await chosen.locator('strong').click();
  await expect.poll(() => fits(chosen)).toBe(true);
  await picture(page, 'long-answer');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await goToView(page, 'Classic');
  await goToView(page, 'Board');
  await open();
  await expect(sheet.getByRole('radio', { name: 'Waterproof paper' })).toBeChecked();
  await expect.poll(() => fits(chosen)).toBe(true);
  await sheet.getByRole('radio', { name: 'Write my own answer' }).check();
  const own = sheet.getByRole('textbox');
  await expect.poll(() => fits(own)).toBe(true);
  await own.fill('Waterproof for both, and the ticket office can wait until Monday.');
  // A tap outside it closes it too, and loses nothing.
  await page.mouse.click(160, 8);
  await expect(sheet).toHaveCount(0);
  await open();
  await expect(own).toHaveValue('Waterproof for both, and the ticket office can wait until Monday.');
  await picture(page, 'own-answer');
  const sent = page.waitForRequest((request) => request.url().endsWith(`/decisions/${id}/answer`));
  await sheet.getByRole('button', { name: 'Send answer' }).click();
  expect((await sent).postDataJSON()).toEqual({ answer: 'Waterproof for both, and the ticket office can wait until Monday.' });
  await expect(board(page).getByText(boardQuestion)).toBeVisible();
});

test('every view can be read and chosen at 320px', async ({ lattice, page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  // Playwright's WebKit stops answering once a page asks for its push subscription, as these settings do on a desktop.
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'PushManager'); });
  const project = await lattice.createProject({ workers: 0, archived: true });
  await page.goto('/settings/general');
  await expect(page.getByTestId('settings-launch-folder')).toBeEnabled();
  const choices = page.getByRole('radiogroup', { name: 'Default view' }).getByRole('radio');
  await expect(choices).toHaveText(['Classic', 'Pixel Art', 'Board']);
  await choices.first().scrollIntoViewIfNeeded();
  for (const choice of await choices.all()) {
    await expect(choice).toBeInViewport({ ratio: 1 });
    expect(await choice.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await picture(page, 'settings-narrow');
  await choices.filter({ hasText: 'Board' }).click();
  await expect(choices.filter({ hasText: 'Board' })).toHaveAttribute('aria-checked', 'true');
  await page.goto(`/c/${project.coordinator}`);
  await expect(board(page)).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const menu = page.getByTestId('view-menu');
  await picture(page, 'menu-narrow');
  for (const name of ['Classic', 'Pixel Art', 'Harbour', 'Moon', 'Board']) {
    const choice = menu.getByRole('button', { name, exact: true });
    await choice.scrollIntoViewIfNeeded();
    await expect(choice).toBeInViewport({ ratio: 0.99 });
  }
});
