/** Rome is chosen like the other worlds and kept, and shows whatever a project is really doing: its work, who comes and goes, its jobs, its questions and what is said. */
import type { Page } from '@playwright/test';
import { expect, goToView, test, type Project } from './lattice';

test.use({ walksAfter: 1500 });

const scene = (page: Page) => page.locator('[data-testid=scene]');
const people = (page: Page) => page.locator('[data-testid=scene][data-world=rome] .scene-spot[data-place]');
const boxes = (page: Page) => page.locator('textarea:visible, [contenteditable=true]:visible');
const doing = (page: Page, task: string) => people(page).and(page.getByRole('button', { name: new RegExp(task) }));

test('is chosen from the menu for one project, and kept there and for its workers', async ({ lattice, page, project }) => {
  const other = await lattice.createProject({ name: 'Harbour guide', workers: 1 });
  await page.goto(`/c/${project.coordinator}`);
  await goToView(page, 'Rome');
  await expect(people(page)).toHaveCount(3);
  await page.reload();
  await expect(people(page)).toHaveCount(3);
  await page.goto(`/c/${project.workers[0]}`);
  await expect(scene(page)).toHaveAttribute('data-world', 'rome');
  await page.goto(`/c/${other.coordinator}`);
  await expect(page.getByTestId('message-list')).toBeVisible();
  await expect(scene(page)).toHaveCount(0);
  await page.goto(`/c/${project.coordinator}`);
  await expect(people(page)).toHaveCount(3);
  await goToView(page, 'Harbour');
  await expect(scene(page)).toHaveAttribute('data-world', 'harbour');
  await goToView(page, 'Rome');
  await expect(people(page)).toHaveCount(3);
});

test('shows a full crew at places of their own, new work and its jobs', async ({ lattice, page, openProject }) => {
  test.setTimeout(120_000);
  const project = await lattice.createProject({ workers: 11 });
  await openProject(project, { world: 'rome' });
  const places = await people(page).evaluateAll((all) => all.map((it) => (it as HTMLElement).dataset.place));
  expect(new Set(places).size).toBe(12);
  const [worker] = project.workers, spot = page.locator('.scene-spot[data-place]').and(page.getByRole('button', { name: /Place names for the map/ })).first(), was = await spot.getAttribute('data-place');
  await project.keepWorking(worker, 'check');
  await expect(spot).toHaveAttribute('data-activity', 'check', { timeout: 30_000 });
  await expect(spot).not.toHaveAttribute('data-place', was!, { timeout: 40_000 });
  await lattice.call(`/api/conv/${worker}/jobs`, { label: 'Fold the maps', total: 20, managed: true });
  await lattice.call(`/api/conv/${worker}/jobs/update`, { label: 'Fold the maps', done: 5 });
  await expect(page.locator('.scene-spot[data-machine]')).toHaveAttribute('data-count', '1');
});

/** Everybody on it who is on their way, over whatever is over the reply box. */
const clear = (page: Page, task: string) => async (): Promise<boolean> => {
  const [them, over] = [await doing(page, task).boundingBox(), await page.locator('.since-open').boundingBox()];
  return them!.y + them!.height * 0.8 <= over!.y;
};
async function arrive(page: Page, project: Project, task: string): Promise<void> {
  // Whoever comes while nothing has been watched for long is simply there.
  await page.waitForTimeout(1500);
  await project.addWorker(task);
  await expect(doing(page, task)).toHaveAttribute('data-walking', 'true', { timeout: 15_000 });
}
for (const moved of [false, true]) test(`on a short phone the view ${moved ? 'stays where it was moved to while a worker comes in' : 'goes down to the boat a worker comes in, and back'}`, async ({ page, openProject, project }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await openProject(project, { world: 'rome' });
  const view = page.locator('.scene-view'), at = () => view.evaluate((it) => it.scrollTop);
  await page.waitForTimeout(500);
  if (moved) await view.evaluate((it) => it.scrollBy(0, -40));
  const before = await at();
  await arrive(page, project, 'Find a printer');
  if (moved) {
    await page.waitForTimeout(2500);
    expect(Math.abs(await at() - before)).toBeLessThan(3);
    return;
  }
  await expect.poll(clear(page, 'Find a printer')).toBe(true);
  expect(await at()).toBeGreaterThan(before + 10);
  await expect.poll(async () => Math.abs(await at() - before), { timeout: 40_000 }).toBeLessThan(3);
  await expect(doing(page, 'Find a printer')).not.toHaveAttribute('data-walking', 'true', { timeout: 40_000 });
});

test('the coordinator is answered in the one reply box, and somebody’s card is about their work', async ({ page, openProject, project }) => {
  await openProject(project, { world: 'rome' });
  await doing(page, 'Draw the walking routes').click();
  const card = page.locator('.scene-card[data-person]');
  await expect(card).toContainText('Draw the walking routes');
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await page.locator('.scene-spot[data-who="0"]').click();
  const letter = page.locator('.talk[data-phase=voice]');
  await expect(letter).toContainText('I’ve split up the work.');
  await expect(boxes(page)).toHaveCount(1);
  await boxes(page).click();
  await page.keyboard.type('Can it fold to pocket size?');
  await page.getByTestId('send-button').click();
  await project.act(project.coordinator, { say: 'It folds to the size of a passport.', end: true });
  await expect(letter).toContainText('It folds to the size of a passport.');
  await page.reload();
  await expect(people(page)).toHaveCount(3);
  await page.getByTestId('transcript-switch').click();
  await expect(page.getByTestId('message-list')).toContainText('Can it fold to pocket size?');
});

test('without its pictures the transcript is shown, and it is there once they are', async ({ page, project }) => {
  await page.route(/\/assets\/back-[^/]*\.png/, (route) => route.abort());
  await page.goto(`/c/${project.coordinator}`);
  await goToView(page, 'Rome');
  await expect(page.getByTestId('message-list')).toBeVisible();
  await expect(people(page)).toHaveCount(0);
  // WebKit reports what is still being fetched as an error when the page goes.
  await page.waitForTimeout(1500);
  await page.unroute(/\/assets\/back-[^/]*\.png/);
  await page.reload();
  await expect(people(page)).toHaveCount(3);
});
