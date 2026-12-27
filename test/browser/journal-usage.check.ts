/** Today's journal spending in the header: the figure, what it opens, how it follows the server, and that it leaves room for a long title. */
import type { Page } from '@playwright/test';
import type { JournalUsage } from '../../src/types/journal';
import { test, expect, worlds, type Lattice } from './lattice';

const NAME = 'Coastal walks atlas, second printing with ferry times';
const midnight = (): number => new Date().setHours(24, 0, 0, 0);
const reading = (more: Partial<JournalUsage> = {}): JournalUsage => ({
  enabled: true, usd: 12.25, limitUsd: 20, estimatedUsd: 0.79, uncountedCalls: 0, resetsAt: midnight(), paused: null, waiting: 412, checkedAt: Date.now(), ...more,
});

/** Opens an archived session with the server's answers to come from `usage`, which a test can change; null fails the request. */
async function open(page: Page, lattice: Lattice, folder: string, usage: { now: JournalUsage | null }): Promise<void> {
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', { archived: true, provider: 'claude', workingDirectory: folder, message: 'Which walks go in?' });
  await lattice.call(`/api/test/describe/${id}`, { name: NAME });
  await lattice.call(`/api/test/act/${id}`, { say: 'All nine.', end: true });
  await page.clock.install();
  await page.route('**/api/journal/usage', (route) => (usage.now ? route.fulfill({ json: usage.now }) : route.fulfill({ status: 503, body: 'down' })));
  await page.goto(`/c/${id}`);
  await expect(page.getByTestId('conversation-title')).toHaveText(NAME);
}
const meter = (page: Page) => page.locator('[data-testid=compact-usage], [data-morph-active] [data-testid=plan-usage-journal]').locator('visible=true');
const panel = (page: Page) => page.getByTestId('journal-usage').locator('visible=true');

test('the figure opens what was measured and reserved, and follows spending up to the pause and past midnight', async ({ page, lattice }, info) => {
  const usage: { now: JournalUsage | null } = { now: reading() }, phone = info.project.name.includes('phone');
  await open(page, lattice, info.project.outputDir, usage);
  await expect(meter(page)).toContainText('$12');
  await (phone ? meter(page).tap() : meter(page).click());
  await expect(panel(page)).toContainText('$12.25');
  await expect(panel(page)).toContainText('Measured$11.46');
  await expect(panel(page)).toContainText("Reserved, cost unknown$0.79");
  if (phone) await expect(page.getByText('Claude plan')).toBeVisible();

  usage.now = reading({ usd: 19.46, paused: { reason: 'limit', since: Date.now() } });
  await page.clock.runFor(31_000);
  await expect(panel(page)).toContainText('Paused until midnight to stay under $20');
  await expect(meter(page)).toHaveAccessibleName(/\$19\.46 of \$20.*Paused until midnight/);

  usage.now = reading({ usd: 0, estimatedUsd: 0 });
  await page.clock.runFor(31_000);
  await expect(meter(page)).toContainText('$0.00');
  await expect(panel(page)).not.toContainText('Paused');

  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

test('a reading that stops coming says so and keeps the last figure, and writing that never ran shows nothing', async ({ page, lattice }, info) => {
  const usage: { now: JournalUsage | null } = { now: reading() };
  await open(page, lattice, info.project.outputDir, usage);
  await expect(meter(page)).toContainText('$12');
  usage.now = null;
  await page.clock.runFor(60_000);
  await expect(meter(page)).toHaveAccessibleName(/\$12\.25 of \$20.*not up to date/);
  usage.now = reading({ enabled: false, usd: 0, estimatedUsd: 0, waiting: null });
  await page.clock.runFor(31_000);
  await expect(meter(page)).toHaveCount(0);
});

for (const world of worlds) test(`${world}: a long title stays whole beside the figure, and every button stays on the screen`, async ({ page, lattice }, info) => {
  const project = await lattice.createProject({ name: NAME, workers: 1, archived: true });
  // Paused is the widest it gets.
  await page.route('**/api/journal/usage', (route) => route.fulfill({ json: reading({ usd: 19.46, paused: { reason: 'limit', since: Date.now() } }) }));
  await page.addInitScript(([id, scene]) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(scene)); }, [project.coordinator, world] as const);
  await page.goto(`/c/${project.coordinator}`);
  await expect(page.locator(`[data-testid=scene][data-world=${world}]`)).toBeVisible();
  for (const width of info.project.name.includes('phone') ? [390, 430] : [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(meter(page)).toBeVisible();
    const title = page.getByTestId('conversation-title');
    await expect(title).toHaveText(NAME);
    expect(await title.evaluate((it) => it.scrollHeight - it.clientHeight), `title cut off at ${width}`).toBeLessThanOrEqual(1);
    const more = await page.getByRole('button', { name: 'More', exact: true }).locator('visible=true').boundingBox();
    expect(more!.x + more!.width, `last button at ${width}`).toBeLessThanOrEqual(width);
  }
});
