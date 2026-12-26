/** Switching between conversations from the corner of the reply box on a phone. */
import { mkdirSync } from 'node:fs';
import { test, expect, worlds, type Lattice } from './lattice';
import type { Page } from '@playwright/test';

const DRAFT = 'Can we label the last boat too?';
const button = (page: Page) => page.getByRole('button', { name: 'Switch sessions', exact: true });
const picker = (page: Page) => page.getByRole('dialog', { name: 'Switch sessions' });
const row = (page: Page, id: string) => picker(page).locator(`[data-conversation="${id}"]`);
/** As the app's own links do. */
const go = (page: Page, id: string) => page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')); }, `/c/${id}`);
const editor = (page: Page) => page.locator('[data-composer-box] [contenteditable=true]');

async function session(lattice: Lattice, name: string, folder: string, more: object = {}): Promise<string> {
  mkdirSync(folder, { recursive: true });
  const { conversationId } = await lattice.call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: folder, message: `${name}, please.`, ...more });
  await lattice.call(`/api/test/describe/${conversationId}`, { name });
  return conversationId;
}

for (const view of [...worlds, null]) test.describe(view ?? 'chat', () => {
  test('goes away and back with the draft and its file, and opens nothing by a second tap', async ({ lattice, page }, info) => {
    const phone = page.viewportSize()!.width < 640;
    const coast = await session(lattice, 'Coast path pocket map', info.outputDir, { coordinator: true });
    await lattice.call(`/api/test/act/${coast}`, { say: 'The fork is clear of the fold now.', end: true });
    const trains = await session(lattice, 'Night trains', info.outputDir, { coordinator: true });
    await page.addInitScript(([ids, world]) => { for (const id of ids) localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(world)); }, [[coast, trains], view] as const);
    const closed = async (): Promise<void> => {
      await expect(page.locator('.since-open')).toHaveCount(view ? 1 : 0);
      await expect(page.locator('.since-start')).toHaveCount(0);
    };
    await page.goto(`/c/${trains}`);
    await expect(editor(page)).toBeVisible();
    await go(page, coast);
    await expect(page.getByText('Coast path pocket map').first()).toBeVisible();
    await closed();
    if (!phone) {
      await expect(page.getByTestId('swap')).toBeVisible();
      await expect(button(page)).toHaveCount(0);
      return;
    }
    await editor(page).fill(DRAFT);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Add attachment' }).tap();
    await (await chooser).setFiles({ name: 'Winter sailings.csv', mimeType: 'text/csv', buffer: Buffer.from('Sunday,18:40') });
    const file = page.getByRole('button', { name: 'Remove Winter sailings.csv' });
    await expect(file).toBeVisible();

    // The second tap of each pair would land on the search field, and then on the page behind.
    const corner = (await button(page).boundingBox())!;
    expect([corner.width, corner.height]).toEqual([44, 44]);
    const twice = async ({ x, y, width, height }: { x: number; y: number; width: number; height: number }): Promise<void> => {
      // Both sent at once: they have to come within half a second to be a double tap, on a busy computer too.
      await Promise.all([0, 1].map(() => page.touchscreen.tap(x + width / 2, y + height / 2)));
    };
    await twice(corner);
    await expect(picker(page)).toBeVisible();
    await expect(picker(page).getByRole('searchbox')).not.toBeFocused();
    await expect(row(page, trains)).toHaveAttribute('data-previous', 'true');
    await expect(row(page, coast)).toHaveCount(0);
    await twice((await row(page, trains).boundingBox())!);
    await expect(page).toHaveURL(new RegExp(`${trains}$`));
    await expect(picker(page)).toHaveCount(0);
    await expect(editor(page)).not.toContainText(DRAFT);
    await expect(file).toHaveCount(0);
    // Its agent is still at work: Stop is beside Send, and neither was pressed.
    await expect(page.getByTestId('stop-button')).toBeVisible();
    await closed();

    await button(page).tap();
    await expect(row(page, coast)).toContainText('Draft');
    await row(page, coast).tap();
    await expect(page).toHaveURL(new RegExp(`${coast}$`));
    await expect(editor(page)).toHaveText(DRAFT);
    await expect(file).toBeVisible();
    await closed();
  });
});

test('lists the last one opened nearest the thumb, and finds the rest by name', async ({ lattice, page }, info) => {
  test.skip(page.viewportSize()!.width >= 640, 'phones only');
  const tag = `${info.project.name} ${info.workerIndex} ${Date.now()}`;
  const [first, second, here, unopened, archived] = await Promise.all(['Ferry colours', 'Kitchen lighting plan', 'Night trains', 'Boat museum labels', 'Gull or tern in photo 14'].map((name) => session(lattice, `${name} ${tag}`, info.outputDir)));
  await lattice.call(`/api/sessions/${archived}/history/archive`);
  await page.goto(`/c/${first}`);
  for (const id of [second, here]) { await expect(editor(page)).toBeVisible(); await go(page, id); }
  await button(page).tap();
  const listed = picker(page).locator('.phone-row');
  await expect(row(page, unopened)).toHaveCount(1);
  expect(await listed.evaluateAll((rows) => rows.slice(0, 2).map((it) => (it as HTMLElement).dataset.conversation))).toEqual([second, first]);
  await expect(row(page, archived)).toHaveCount(0);
  const [near, far] = [(await row(page, second).boundingBox())!, (await row(page, first).boundingBox())!];
  expect(near.y).toBeGreaterThan(far.y);

  const search = picker(page).getByRole('searchbox');
  await search.tap();
  await search.fill(`gull ${tag}`);
  await expect(listed).toHaveCount(1);
  await expect(row(page, archived)).toContainText('Archived');
  await search.fill('no such place');
  await expect(picker(page)).toContainText('No matching projects or sessions');
  await search.fill(`museum ${tag}`);
  await search.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${unopened}$`));

  await button(page).tap();
  await expect(row(page, here)).toHaveAttribute('data-previous', 'true');
  await picker(page).getByRole('button', { name: 'Close switcher' }).tap();
  await expect(picker(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${unopened}$`));
});

test('leaves every control whole beside it while Claude works', async ({ lattice, page }, info) => {
  test.skip(page.viewportSize()!.width >= 640, 'phones only');
  const id = await session(lattice, 'Night trains', info.outputDir);
  await lattice.call(`/api/test/act/${id}`, { say: 'The sleeper leaves at 21:15.', end: true });
  await page.goto(`/c/${id}`);
  await expect(page.getByTestId('token-usage')).toBeVisible();
  await lattice.call(`/api/harness/${id}/send`, { input: 'And the one back?' });
  await expect(page.getByTestId('stop-button')).toBeVisible();
  for (const width of [320, 360, 375, 390, 402, 430]) {
    await page.setViewportSize({ width, height: 700 });
    await expect.poll(() => page.getByTestId('composer-status-badges').evaluate((row) => {
      const name = row.querySelector('.truncate')!, edge = row.getBoundingClientRect().right;
      return { name: name.scrollWidth - name.clientWidth, gauge: Math.max(0, Math.round(row.querySelector('[data-testid=token-usage]')!.getBoundingClientRect().right - edge)) };
    }), `${width}px wide`).toEqual({ name: 0, gauge: 0 });
  }
});
