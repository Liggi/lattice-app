/** The notifications tray and running jobs: getting to a project without a stop on the way, clearing, what stays quiet, and getting back. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test as base, expect, client, startServer, type Lattice } from './lattice';
import { seedNotifications, type World } from './notifications-world';

const SHOTS = process.env.SHOTS;
/** One day per test: each answers things the others count. */
const test = base.extend<{ day: World & { lattice: Lattice } }>({
  day: async ({}, use) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-notifications-'));
    const { url, stop } = await startServer({ TEST_PLUGINS: path.join(process.cwd(), 'test/browser/fixtures/plugins') });
    const lattice = client(url, folder);
    await use({ ...await seedNotifications(lattice.call, folder), lattice });
    await stop();
    fs.rmSync(folder, { recursive: true, force: true });
  },
  baseURL: async ({ day }, use) => { await use(day.lattice.url); },
});
test.setTimeout(120_000);

/** Five wait: four questions and the print shop. */
const WAITING = 5;
const tray = (page: Page): Locator => page.getByRole('dialog', { name: 'Notifications' });
const card = (page: Page, name: string): Locator => tray(page).getByTestId('tray-card').filter({ has: page.locator('.tray-meta', { hasText: name }) });
const row = (page: Page, day: World, name: string): Locator => page.getByTestId(`session-${day.ids[name]}`);
/** The state a row's icon draws: `needs-you` is the yellow one. */
const icon = (page: Page, day: World, name: string): Locator => row(page, day, name).locator('svg.ssi');
const opener = (page: Page): Locator => page.locator('button[aria-label="Open sessions sidebar"]:visible');
const shot = async (page: Page, name: string): Promise<void> => {
  if (!SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
async function openMap(page: Page, day: World): Promise<void> {
  await page.goto(`/c/${day.ids['Coast path pocket map']}`);
  await expect(page.getByText('The last boat back from the island').first()).toBeVisible();
}
async function openSidebar(page: Page): Promise<void> {
  if (await opener(page).count()) await opener(page).click();
  await expect(page.getByTestId('open-notifications')).toBeVisible();
}
async function openTray(page: Page): Promise<void> {
  await openSidebar(page);
  await page.getByTestId('open-notifications').click();
  await expect(tray(page)).toBeVisible();
}
const waits = (page: Page, n: number) => expect(page.getByTestId('open-notifications')).toHaveAttribute('aria-label', n ? `Notifications, ${n} waiting` : 'Notifications');

test('a project that waits on an answer has a yellow icon and its name alone, and its row goes straight to the question', async ({ page, day, isMobile }) => {
  await openMap(page, day);
  if (isMobile) await expect(opener(page).getByTestId('nav-icon-badge')).toHaveText(String(WAITING));
  await shot(page, 'conversation');
  await openSidebar(page);
  await waits(page, WAITING);
  for (const name of ['Festival programme', 'Receipt scanner']) {
    await expect(icon(page, day, name)).toHaveAttribute('data-kind', 'needs-you');
    await expect(row(page, day, name)).toHaveText(new RegExp(`^${name}\\d+m$`));
  }
  await shot(page, 'sidebar');
  await row(page, day, 'Receipt scanner').click();
  await expect(page).toHaveURL(new RegExp(`/c/${day.ids['Receipt scanner']}`));
  // The chat's own card, not the copies in the panel or the strip.
  const answer = (name: RegExp) => page.locator('main').getByRole('button', { name }).first();
  await expect(answer(/^Keep them out/)).toBeInViewport({ ratio: 1 });
  await shot(page, 'project-question');

  // Further up the chat, the question waits above the message box, one press from its card.
  await openSidebar(page);
  await row(page, day, 'Festival programme').click();
  const strip = page.getByTestId('open-question-jump');
  await expect(page.locator('.lattice-dock[data-question=true]')).toContainText('Can you reconnect the ticket office account?');
  await expect(strip).toBeInViewport({ ratio: 1 });
  await expect(answer(/^Signed in, carry on/)).not.toBeInViewport();
  await shot(page, 'project-question-further-up');
  await strip.click();
  await expect(answer(/^Signed in, carry on/)).toBeInViewport({ ratio: 1 });
});

test('a row with several questions stays yellow until the last is answered', async ({ page, day }) => {
  const name = 'Festival programme';
  await day.lattice.call(`/api/harness/${day.ids[name]}/decisions`, {
    question: 'Should the closing concert move indoors?', title: 'Closing concert', separate: true, requestKind: 'decision', context: ['The forecast has rain from six.'],
    options: [{ label: 'Move it', consequence: 'The hall is booked for the evening' }, { label: 'Keep it outside', consequence: 'The stage stays on the green' }],
  });
  // A question goes up when the turn that asked it ends.
  await day.lattice.call(`/api/test/act/${day.ids[name]}`, { say: 'I’ve put a question to you.', end: true });
  await openMap(page, day);
  await openSidebar(page);
  await waits(page, WAITING + 1);
  const only = new RegExp(`^${name}(\\d+[ms]|now)$`);
  await expect(icon(page, day, name)).toHaveAttribute('data-kind', 'needs-you');
  await expect(row(page, day, name)).toHaveText(only);
  await shot(page, 'row-two-questions');

  let left = WAITING + 1;
  for (const [about, answer] of [['closing concert', /^Move it/], ['ticket office account', /^Signed in, carry on/]] as const) {
    await openTray(page);
    const question = card(page, name).filter({ hasText: about });
    await question.getByRole('button', { name: 'Answer here' }).click();
    await question.getByRole('button', { name: answer }).click();
    await expect(question).toHaveCount(0, { timeout: 20_000 });
    await tray(page).getByRole('button', { name: 'Close', exact: true }).click();
    await openSidebar(page);
    await waits(page, --left);
    if (left === WAITING) await expect(icon(page, day, name)).toHaveAttribute('data-kind', 'needs-you');
    else await expect(icon(page, day, name)).not.toHaveAttribute('data-kind', 'needs-you');
    await expect(row(page, day, name)).toHaveText(only);
  }
  await shot(page, 'row-answered');
});

test('a card in the tray lands on its question, however much was said since', async ({ page, day }) => {
  await openMap(page, day);
  for (const [name, answer] of [['Festival programme', /^Signed in, carry on/], ['Receipt scanner', /^Keep them out/]] as const) {
    await openTray(page);
    await card(page, name).locator('.tray-main').click();
    await expect(tray(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/c/${day.ids[name]}$`));
    await expect(page.locator('main').getByRole('button', { name: answer }).first()).toBeInViewport({ ratio: 1 });
    // It stays there.
    await page.waitForTimeout(1500);
    await expect(page.locator('main').getByRole('button', { name: answer }).first()).toBeInViewport({ ratio: 1 });
    if (name === 'Festival programme') await shot(page, 'tray-landed');
  }
});

test('the tray opens over the work, and one close goes back to it as it was', async ({ page, day, isMobile }) => {
  await openMap(page, day);
  const box = page.locator('[data-composer-box] [contenteditable=true]').first();
  await box.click();
  await page.keyboard.type('Ask the ferry office about Sundays');
  const middle = page.getByText('Sheet 5 is drawn as far as').first();
  await middle.scrollIntoViewIfNeeded();
  const place = () => middle.evaluate((node) => Math.round(node.getBoundingClientRect().top));
  await page.waitForTimeout(300);
  const before = await place();
  const address = page.url();
  for (const how of ['button', 'escape', 'outside'] as const) {
    await openTray(page);
    if (how === 'button') await shot(page, 'tray');
    if (how === 'button') await tray(page).getByRole('button', { name: 'Close', exact: true }).click();
    else if (how === 'escape') await page.keyboard.press('Escape');
    else await page.getByTestId('tray-shade').click({ position: isMobile ? { x: 180, y: 30 } : { x: 1300, y: 850 } });
    await expect(tray(page)).toHaveCount(0);
    if (isMobile) await expect(page.getByTestId('open-notifications')).toHaveCount(0);
    await expect(middle).toBeInViewport();
    expect(Math.abs(await place() - before)).toBeLessThanOrEqual(1);
  }
  await expect(box).toHaveText('Ask the ferry office about Sundays');
  expect(page.url()).toBe(address);
});

test('an answer is taken back with Undo, or goes to the agent and clears everywhere', async ({ page, day, browser, contextOptions }) => {
  const elsewhere = await (await browser.newContext({ ...contextOptions, viewport: { width: 1440, height: 900 }, isMobile: false })).newPage();
  await elsewhere.goto(`${day.lattice.url}/c/${day.ids['Move the map key']}`);
  await waits(elsewhere, WAITING);
  await openMap(page, day);
  await openTray(page);

  const railway = card(page, 'Railway archive');
  const tall = async () => Math.round((await railway.boundingBox())!.height);
  const height = await tall();
  await railway.getByRole('button', { name: 'By date', exact: true }).click();
  await expect(railway.getByRole('status')).toContainText('By date');
  expect(Math.abs(await tall() - height)).toBeLessThanOrEqual(1);
  await shot(page, 'undo');
  await waits(elsewhere, WAITING - 1);
  await railway.getByRole('button', { name: 'Undo' }).click();
  await expect(railway.getByRole('button', { name: 'By date', exact: true })).toBeVisible();
  await waits(elsewhere, WAITING);
  await railway.getByRole('button', { name: 'By station', exact: true }).click();
  // Undo is offered only while the answer has not gone.
  await expect(railway).toHaveCount(0, { timeout: 20_000 });
  await expect(icon(elsewhere, day, 'Railway archive')).not.toHaveAttribute('data-kind', 'needs-you');

  const receipts = card(page, 'Receipt scanner');
  await receipts.getByRole('button', { name: 'Answer here' }).click();
  await expect(receipts).toContainText('The yearly totals are due to the accountant on Friday');
  await expect(receipts).toContainText('Nothing goes to the accountant until the 41 are checked by hand');
  // The question moves up to the heading when it has to, so every answer shows at once.
  const inside = async (part: Locator) => {
    const [box, view] = [(await part.boundingBox())!, (await tray(page).locator('.tray-scroll').boundingBox())!];
    return box.y >= view.y - 1 && box.y + box.height <= view.y + view.height + 1;
  };
  for (const part of [receipts.locator('strong'), receipts.getByRole('button', { name: /^Keep them out/ }), receipts.getByRole('button', { name: /^Hold the totals/ })]) await expect.poll(() => inside(part)).toBe(true);
  await shot(page, 'answer-here');
  await receipts.getByRole('button', { name: /^Keep them out/ }).click();
  await expect(receipts).toHaveCount(0, { timeout: 20_000 });

  // Answered in the project itself, on the other page.
  await row(elsewhere, day, 'Festival programme').click();
  await elsewhere.locator('main').getByRole('button', { name: /Signed in, carry on/ }).first().click();
  await expect(card(page, 'Festival programme')).toHaveCount(0, { timeout: 20_000 });
  await waits(elsewhere, WAITING - 3);

  await card(page, 'Print shop').filter({ hasText: 'heavier paper' }).getByRole('button', { name: 'Print them' }).click();
  // Sent at once, so there is nothing to take back and no Undo.
  await expect(tray(page).getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(tray(page)).not.toContainText('heavier paper');
  await waits(elsewhere, 1);
});

test('what agents deal with stays out, and news is listed without being counted', async ({ page, day }) => {
  await openMap(page, day);
  await openTray(page);
  await expect(card(page, 'Railway archive')).toBeVisible();
  // A project and a worker Lattice stopped retrying, a failed job, and a source still at work.
  for (const quiet of ['Tide almanac', 'Darkroom notes', 'Match the contact sheets', 'Trimming the last order']) await expect(tray(page)).not.toContainText(quiet);
  await expect(card(page, 'Ledger')).toContainText('2 to review');
  await expect(tray(page)).toContainText('north arrow');
  const { items } = await day.lattice.call<{ items: { kind: string; conversationId: string }[] }>('/api/inbox', undefined, 'GET');
  expect(items.filter((item) => item.kind === 'failed-run' || item.conversationId === day.ids['Tide almanac'])).toEqual([]);
  await tray(page).locator('.tray-scroll').evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await shot(page, 'tray-end');
  await tray(page).getByTestId('tray-card').filter({ hasText: 'closed from 29 December' }).getByRole('button', { name: 'Dismiss' }).click();
  await expect(tray(page)).not.toContainText('closed from 29 December');
  await tray(page).getByRole('button', { name: 'Close', exact: true }).click();
  await openSidebar(page);
  await waits(page, WAITING);
  // The failure is there to be found: on the project's row, and in its chat.
  const tides = row(page, day, 'Tide almanac');
  await expect(icon(page, day, 'Tide almanac')).toHaveAttribute('data-kind', 'failed');
  await shot(page, 'sidebar-failed');
  await expect(tides.getByTestId('session-failed-mark')).toBeVisible();
  await tides.click();
  await expect(page.locator('main').getByText('The tide service refused the saved password').last()).toBeInViewport();
  await shot(page, 'project-failed');
});

test('Planner keeps its place at the top of the sidebar', async ({ page, day }) => {
  await openMap(page, day);
  await openSidebar(page);
  await page.locator('nav, aside').getByText('Planner', { exact: true }).first().click();
  await expect(page).toHaveURL(/commitments/);
  await expect(page.getByText('The real Planner opens here')).toBeVisible();
});

test('running jobs open from a project that has none, and a job opens and closes in place', async ({ page, day, isMobile }) => {
  await openMap(page, day);
  if (isMobile) await page.getByRole('button', { name: 'Show panel' }).click();
  await page.locator('[data-testid=panel-all-jobs]:visible').click();
  const jobs = page.getByRole('dialog', { name: 'All jobs' });
  await expect(jobs.getByTestId('tray-job-group')).toHaveCount(4);
  await expect(jobs).toContainText('Triage this week’s corrections');
  await expect(jobs).not.toContainText('Scan the winter negatives');
  await shot(page, 'jobs');
  // The last job scrolls clear of the footer.
  const clear = await jobs.locator('.tray-scroll').evaluate((list) => {
    list.scrollTop = list.scrollHeight;
    return [...list.querySelectorAll('.tray-job')].at(-1)!.getBoundingClientRect().bottom <= list.parentElement!.querySelector('footer')!.getBoundingClientRect().top;
  });
  expect(clear).toBe(true);
  await shot(page, 'jobs-end');
  await jobs.getByText('Match negatives to station names').click();
  const one = page.getByRole('dialog');
  await expect(one.getByTestId('running-detail')).toBeVisible();
  await shot(page, 'job');
  await one.getByRole('button', { name: 'All jobs' }).click();
  await expect(jobs.getByTestId('tray-job-group')).toHaveCount(4);
  await jobs.getByRole('button', { name: 'Close', exact: true }).click();
  if (isMobile) await expect(page.getByRole('button', { name: 'Show panel' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/c/${day.ids['Coast path pocket map']}`));
});

test('the menu holds what is done to this conversation, and the rest is where it is used', async ({ page, day, isMobile }) => {
  await openMap(page, day);
  await page.getByRole('button', { name: 'More', exact: true }).locator('visible=true').last().click();
  const menu = page.locator('[data-radix-popper-content-wrapper]').last();
  await expect(menu.getByRole('button')).toHaveText(['Classic', 'Pixel Art', 'Harbour', 'Moon', 'Board', 'Sleep', 'Archive', ...(isMobile ? ['Annotate the screen'] : []), 'Send feedback']);
  await expect(menu.getByRole('button', { name: 'Archive' })).toBeInViewport({ ratio: 1 });
  await shot(page, 'menu');
  await expect(menu.getByRole('button', { name: 'Archive' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await page.evaluate(() => localStorage.setItem('lattice:pixels', 'off'));
  await page.reload();
  await expect(page.getByText('The last boat back from the island').first()).toBeVisible();
  await shot(page, 'conversation-no-art');
  await openTray(page);
  await expect(card(page, 'Museum catalogue').getByRole('button', { name: 'Compare proofs' })).toBeVisible();
  await card(page, 'Museum catalogue').getByRole('button', { name: 'Compare proofs' }).click();
  await expect(page.getByTestId('decision-detail').getByRole('img').first()).toBeVisible();
});

test('Settings has the switch the menu had', async ({ page }) => {
  // Playwright's WebKit has no push service, and stops for good when Settings asks it whether this browser is subscribed.
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'Notification'); });
  await page.goto('/settings/general');
  await expect(page.getByTestId('settings-scene-talk')).toBeVisible();
});
