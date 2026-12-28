/** Somebody in a turn looks busy for all of it, also while nothing says what they are on, and not once it is over. A worker is at the same place, with the same tools, in its own chat as in its project. */
import fs from 'node:fs';
import { test, expect, type Lattice, worlds } from './lattice';

const HOST = '.scene-spot[data-who="0"]';
/** What the scene shows over and in the hands of somebody whose work has no name yet. */
const BUSY = `${HOST}[data-bearing="working"][data-activity="work"]`;

async function begin(lattice: Lattice, folder: string): Promise<{ id: string; act: (step: object) => Promise<unknown> }> {
  fs.mkdirSync(folder, { recursive: true });
  const { conversationId: id } = await lattice.call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: folder, message: 'Could you draw the lighthouse for the map?' });
  return { id, act: (step) => lattice.call(`/api/test/act/${id}`, step) };
}

for (const world of worlds) {
  test(`${world}: a session is at work from the start of its turn to the end`, async ({ page, lattice }, info) => {
    test.setTimeout(60_000);
    const { id, act } = await begin(lattice, info.outputPath('work'));
    await page.addInitScript(([id, world]) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(world)); }, [id, world] as const);
    await page.goto(`/c/${id}`);
    const host = page.locator(HOST);
    // Before it has said or done anything.
    await expect(page.locator(BUSY)).toBeVisible({ timeout: 15_000 });
    // Through a step too few to go by, and a command that could be anything.
    await act({ tool: 'Bash', input: { command: './build-atlas' }, open: true });
    await expect(page.getByTestId('scene')).toBeVisible();
    await expect(page.locator(BUSY)).toBeVisible();
    await act({ back: true, tool: 'Edit', input: { file_path: '/atlas/a.svg', old_string: 'a', new_string: 'b' } });
    await act({ tool: 'Edit', input: { file_path: '/atlas/b.svg', old_string: 'a', new_string: 'b' } });
    await expect(host).toHaveAttribute('data-activity', 'make');

    await act({ say: 'The lighthouse is drawn.', end: true });
    await expect(host).toHaveAttribute('data-bearing', 'resting');
    await expect(host).not.toHaveAttribute('data-activity');

    await lattice.call(`/api/harness/${id}/send`, { input: 'Now the ferry.' });
    await expect(page.locator(BUSY)).toBeVisible();
    await lattice.call(`/api/test/ask/${id}`, { question: 'Red or white?', options: ['Red', 'White'] });
    await expect(host).toHaveAttribute('data-bearing', 'asking');
    await expect(host).not.toHaveAttribute('data-activity');
  });

  test(`${world}: what a session says in the middle of its work is there to open, and it still looks at work`, async ({ page, lattice }, info) => {
    test.setTimeout(90_000);
    const { id, act } = await begin(lattice, info.outputPath('work'));
    await page.addInitScript(([id, world]) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(world)); }, [id, world] as const);
    await page.goto(`/c/${id}`);
    const talk = page.getByTestId('talk'), unread = page.locator(`${BUSY}[data-unread]`);
    await expect(page.locator(BUSY)).toBeVisible({ timeout: 15_000 });
    await act({ say: 'I’ll read the notes first.' });
    // Nothing counts as unread until they have been listened to once.
    await page.locator(HOST).click();
    await expect(talk).toContainText('I’ll read the notes first.');
    await talk.getByRole('button', { name: 'Put away' }).click();
    await expect(talk).toHaveCount(0);
    const alone = (await page.locator(HOST).boundingBox())!;
    await act({ say: 'Now for the drawing.' });
    await expect(unread).toBeVisible({ timeout: 15_000 });
    // The words are on the right of the bubble, past where somebody without any ends.
    const box = (await unread.boundingBox())!, scale = alone.width / 25;
    expect(Math.abs(box.y + box.height - alone.y - alone.height)).toBeLessThan(1);
    await page.mouse.click(alone.x + alone.width / 2 + 16 * scale, alone.y - 1 * scale);
    await expect(talk).toContainText('Now for the drawing.');
    // Heard now, and still at it.
    await talk.getByRole('button', { name: 'Put away' }).click();
    await expect(page.locator(`${BUSY}:not([data-unread])`)).toBeVisible();
  });

  test(`${world}: a worker is at work before its steps say at what`, async ({ project, openProject }) => {
    const page = await openProject(project, { world });
    const spots = page.locator('.scene-spot[data-place]:not([data-who="0"])');
    await expect(spots).toHaveCount(2);
    for (const spot of await spots.all()) await expect(spot).toHaveAttribute('data-activity', 'work');
    await project.act(project.workers[0], { say: 'Done.', end: true });
    await expect(page.locator('.scene-spot[data-bearing="working"]:not([data-who="0"])')).toHaveCount(1);
    await expect(page.locator('.scene-spot[data-activity]:not([data-who="0"])')).toHaveCount(1);
  });
}

test.describe('a worker’s own chat', () => {
  test.use({ walksAfter: 3000 });
  for (const world of worlds) {
    test(`${world}: has the worker at the place it has in the project, also once that changes`, async ({ project, openProject, browser, baseURL, viewport, isMobile, hasTouch }) => {
      test.setTimeout(90_000);
      const [worker] = project.workers, page = await openProject(project, { world });
      const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch }), own = await context.newPage();
      await own.addInitScript(([id, world]) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(world)); }, [worker, world] as const);
      await own.goto(`/c/${worker}`);
      const there = page.locator('.scene-spot[data-who="1"]'), here = own.locator(HOST);
      await expect(there).toHaveAttribute('data-place', '1');
      await expect(here).toHaveAttribute('data-place', '1', { timeout: 30_000 });
      // The ledger is for reading. Whoever makes something goes to the drafting table.
      await project.keepWorking(worker, 'make');
      await expect(there).toHaveAttribute('data-place', '7', { timeout: 40_000 });
      await expect(here).toHaveAttribute('data-place', '7', { timeout: 10_000 });
      await expect(here).toHaveAttribute('data-activity', 'make');
      await context.close();
    });
  }
});
