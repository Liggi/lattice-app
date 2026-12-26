/**
 * Somebody's camp, the project it becomes, and a project that starts as one.
 * Every session here is archived from the start; only the page is told a worker is about.
 */
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect, type Lattice, worlds } from './lattice';

const KEPT = '[data-testid="scene"][data-keeps="carving"]', HOST = '.scene-spot[data-who="0"]';

async function begin(page: Page, lattice: Lattice, world: string, folder: string, coordinator = false) {
  fs.mkdirSync(folder, { recursive: true });
  const create = async (data: object): Promise<string> => (await lattice.call<{ conversationId: string }>('/api/conv/create', { archived: true, provider: 'claude', workingDirectory: folder, ...data })).conversationId;
  const id = await create({ ...(coordinator && { coordinator }), message: 'Could you draw the lighthouse for the map?' });
  await lattice.call(`/api/test/describe/${id}`, { name: 'Coast path pocket map' });
  // In the page rather than with page.route, which WebKit passes by once the push worker controls the page.
  await page.addInitScript(({ id, world }) => {
    localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(world));
    const fetched = window.fetch.bind(window);
    window.fetch = async (...asked) => {
      const answer = await fetched(...asked), [what] = asked, url = typeof what === 'string' ? what : what instanceof URL ? what.href : what.url;
      if (!answer.ok || !new RegExp(`/api/conv/${id}/workers(\\?|$)`).test(url)) return answer;
      const data = await answer.json() as { workers: object[] };
      for (const worker of data.workers) Object.assign(worker, { archived: false, station: { look: 3, place: 3, doing: null } });
      return new Response(JSON.stringify(data), { status: answer.status, headers: { 'Content-Type': 'application/json' } });
    };
  }, { id, world });
  return {
    id,
    act: (step: object) => lattice.call(`/api/test/act/${id}`, step),
    say: (text: string) => lattice.call(`/api/harness/${id}/send`, { input: text }),
    sendOut: () => create({ pickedUpFrom: id, task: 'Check the coast path', message: 'Check the coast path.' }),
    walked: async (): Promise<boolean> => page.locator(`${HOST}[data-walking]`).waitFor({ timeout: 4000 }).then(() => true, () => false),
  };
}
type Begun = Awaited<ReturnType<typeof begin>>;
/** Something is made, and the user writes back. */
async function earn({ act, say }: Begun): Promise<void> {
  await act({ tool: 'Edit', input: { file_path: '/atlas/lighthouse.svg', old_string: 'a', new_string: 'b' } });
  await act({ say: 'The lighthouse is drawn, with the red stripe.', end: true });
  await say('Lovely, keep that one.');
  await act({ say: 'It is saved.', end: true });
}

for (const world of worlds) {
  test(`${world}: a camp becomes a project with the same person and what they keep`, async ({ page, lattice }, info) => {
    test.setTimeout(90_000);
    const it = await begin(page, lattice, world, info.outputPath('work')), make = page.getByTestId('make-project');
    await page.goto(`/c/${it.id}`);
    await expect(page.locator(HOST)).toBeVisible();
    await expect(page.locator(KEPT)).toHaveCount(0);
    await expect(make).toHaveCount(0);
    await earn(it);
    await expect(page.locator(KEPT)).toBeVisible({ timeout: 15_000 });

    await make.click();
    await expect(page.getByText('A project can’t be turned back into a single session.')).toBeVisible();
    await page.getByTestId('make-project-cancel').click();
    await expect(page.getByTestId('make-project-confirm')).toHaveCount(0);
    expect((await lattice.call<{ character: { role: string } }>(`/api/conv/${it.id}/character`, undefined, 'GET')).character.role).toBe('solo');

    // Who it is with is somebody from the start, and stays them.
    const { name } = Object.values((await lattice.call<{ people: Record<string, { name: string }> }>(`/api/conv/${it.id}/workers`, undefined, 'GET')).people)[0];
    const meet = async (): Promise<void> => {
      await page.locator(HOST).click();
      await page.getByRole('button', { name: `About ${name}` }).click();
      await expect(page.getByTestId('character-sheet').getByRole('heading', { name, level: 2 })).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Put away', exact: true }).click();
    };
    await meet();

    const box = page.locator('.cm-content');
    await box.click();
    await page.keyboard.type('And the ');
    await make.click();
    await page.getByTestId('make-project-confirm').click();
    await expect(make).toHaveCount(0);
    // There is no wait to go on typing, and nothing of the draft is lost.
    await box.click();
    await page.keyboard.press('ControlOrMeta+ArrowRight');
    await page.keyboard.type('ferry times');
    await expect(box).toHaveText('And the ferry times');
    expect(await it.walked()).toBe(true);
    await expect(page.locator(KEPT)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.scene-before')).toHaveCount(0);

    await it.sendOut();
    await expect(page.locator('.scene-spot[data-place]')).toHaveCount(2, { timeout: 15_000 });
    await page.reload();
    await expect(page.locator(KEPT)).toBeVisible();
    expect(await it.walked()).toBe(false);
    await meet();

    // It is only there to look at.
    await expect(page.locator('.scene-spot:not([data-place])')).toHaveCount(0);
  });

  test(`${world}: a project that starts as one is founded once`, async ({ page, lattice }, info) => {
    test.setTimeout(60_000);
    const it = await begin(page, lattice, world, info.outputPath('work'), true);
    await it.act({ say: 'I’ll split up the work.', end: true });
    await page.goto(`/c/${it.id}`);
    expect(await it.walked()).toBe(true);
    await page.reload();
    await expect(page.locator(HOST)).toBeVisible();
    expect(await it.walked()).toBe(false);
    // It earns something to keep in the same way.
    await earn(it);
    await expect(page.locator(KEPT)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('make-project')).toHaveCount(0);
  });

  test(`${world}: a session is made a project from Chat too, and its scene plays that once`, async ({ page, lattice }, info) => {
    test.setTimeout(60_000);
    const it = await begin(page, lattice, 'chat', info.outputPath('work'));
    await it.act({ say: 'I’ll draw it.', end: true });
    await page.goto(`/c/${it.id}`);
    // The reply box takes the focus once the page is ready, which puts an open menu away.
    await expect(page.locator('.cm-content')).toBeFocused();
    await page.getByRole('main', { name: 'Conversation view' }).getByRole('button', { name: /^More/ }).click();
    await page.getByTestId('session-make-project').click();
    await page.getByTestId('make-project-confirm').click();
    await expect(page.getByTestId('make-project-confirm')).toHaveCount(0);
    await page.getByRole('main', { name: 'Conversation view' }).getByRole('button', { name: /^More/ }).click();
    await expect(page.getByTestId('session-make-project')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.addInitScript(({ id, world }) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(world)); }, { id: it.id, world });
    await page.reload();
    expect(await it.walked()).toBe(true);
    await page.reload();
    await expect(page.locator(HOST)).toBeVisible();
    expect(await it.walked()).toBe(false);
  });
}
