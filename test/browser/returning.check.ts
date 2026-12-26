/** A project opens on its workers as they were last seen. Then whoever has come or gone since does so. */
import { test, expect, worlds, type Lattice, type Project } from './lattice';
import type { Page } from '@playwright/test';

const go = (page: Page, path: string): Promise<void> => page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')); }, path);
const people = (page: Page) => page.locator('.scene-spot[data-place]');
const named = (page: Page, task: string) => page.getByRole('button', { name: new RegExp(`^${task},`) });

/** Puts the first worker away and sends out another. */
async function change(lattice: Lattice, project: Project): Promise<void> {
  const [first] = project.workers;
  await project.act(first, { say: 'Done.', end: true });
  await lattice.call(`/api/sessions/${first}/history/archive`);
  await project.act(project.coordinator, { say: 'Thanks.', end: true });
  await project.addWorker('Choose the paper');
}

// Coming by boat and going by it take about half a minute.
test.setTimeout(100_000);

for (const world of worlds) test.describe(world, () => {
  test('shows who was there while the server has yet to answer, then they come and go', async ({ lattice, project, openProject }, info) => {
    const page = await openProject(project, { world });
    await go(page, '/');
    await expect(page.getByTestId('scene')).toHaveCount(0);
    await change(lattice, project);
    let answer = (): void => {};
    const held = new Promise<void>((resolve) => { answer = resolve; });
    await page.route(`**/api/conv/${project.coordinator}/workers`, async (route) => { await held; await route.continue(); });

    await go(page, `/c/${project.coordinator}`);
    await expect(people(page)).toHaveCount(3);
    await expect(named(page, 'Place names for the map')).toHaveCount(1);
    await expect(named(page, 'Choose the paper')).toHaveCount(0);
    await page.waitForTimeout(1500);
    await expect(people(page)).toHaveCount(3);
    await page.screenshot({ path: info.outputPath('1-as-it-was.png') });

    answer();
    // Neither is simply there, or simply gone.
    await expect(page.locator('.scene-spot[data-walking]').first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: info.outputPath('2-on-the-way.png') });
    await expect(named(page, 'Choose the paper')).toHaveCount(1, { timeout: 40_000 });
    await expect(named(page, 'Choose the paper')).not.toHaveAttribute('data-walking', /./, { timeout: 40_000 });
    await expect(named(page, 'Place names for the map')).toHaveCount(0, { timeout: 40_000 });
    await expect(people(page)).toHaveCount(3);
    await page.screenshot({ path: info.outputPath('3-as-it-is.png') });
  });

  test('plays out on coming back what changed while the page was hidden', async ({ lattice, project, openProject }) => {
    const page = await openProject(project, { world });
    const look = (state: 'visible' | 'hidden'): Promise<void> => page.evaluate((to) => {
      Object.defineProperty(document, 'visibilityState', { value: to, configurable: true });
      Object.defineProperty(document, 'hidden', { value: to === 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    await look('hidden');
    await change(lattice, project);
    await page.waitForTimeout(2000);
    await look('visible');
    await expect(page.locator('.scene-spot[data-walking]').first()).toBeVisible({ timeout: 20_000 });
    await expect(named(page, 'Choose the paper')).toHaveCount(1, { timeout: 40_000 });
    await expect(named(page, 'Choose the paper')).not.toHaveAttribute('data-walking', /./, { timeout: 40_000 });
    await expect(named(page, 'Place names for the map')).toHaveCount(0, { timeout: 40_000 });
  });
});
