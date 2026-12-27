/** The coordinator's words are put away by a press on the picture round them, as by their own button, and by nothing that only looks like one. */
import type { Page, TestInfo } from '@playwright/test';
import { test, expect, worlds, type Lattice, type Project } from './lattice';

const LONG = Array.from({ length: 14 }, (_, i) => `Marker ${i + 1} is checked, and the path there is dry at every tide of the day.`).join('\n\n');
const talk = (page: Page) => page.getByTestId('talk');
const composer = (page: Page) => page.getByRole('textbox').last();
const answer = (page: Page) => page.getByRole('button', { name: /Answer$/ }).filter({ hasText: 'Answer' }).first();

interface Point { x: number; y: number }
/** Once it has unfolded and the picture has made room for it. */
async function settled(page: Page): Promise<void> {
  let last = '';
  await expect.poll(async () => { const was = last; last = JSON.stringify([await talk(page).evaluateAll((all) => all.map((it) => it.getBoundingClientRect())), await page.locator('.scene-view').evaluate((it) => it.scrollTop)]); return last === was; }, { intervals: [150] }).toBe(true);
}
/** Somewhere on the picture with nobody and nothing there, for 30 pixels round. `over` is the sky above a picture that was brought down. */
async function bare(page: Page, over = false): Promise<Point> {
  await settled(page);
  const at = await page.evaluate((over) => {
    const scene = document.querySelector('.scene')!.getBoundingClientRect(), letter = document.querySelector('.talk')?.getBoundingClientRect();
    const ground = document.querySelector('.scene-ground')!;
    const free = (x: number, y: number): boolean => {
      const it = document.elementFromPoint(x, y);
      return !!it?.closest('.scene-view') && !it.closest('button, .scene-card') && ground.contains(it) !== over;
    };
    for (let y = scene.top + 12; y < scene.bottom - 12; y += 8) for (let x = scene.left + 12; x < scene.right - 12; x += 8) {
      if (letter && x > letter.left - 12 && x < letter.right + 12 && y > letter.top - 56 && y < letter.bottom + 56) continue;
      if ([[0, 0], [-10, 0], [10, 0], [0, -10], [0, 10]].every(([dx, dy]) => free(x + dx, y + dy))) return { x, y };
    }
    // On a phone the letter takes the whole width, and what is free is round whoever is speaking.
    for (let y = scene.bottom - 6; y > scene.top + 3; y -= 4) for (let x = scene.left + 6; x < scene.right - 6; x += 6) if ([[0, 0], [-4, 0], [4, 0], [0, -4], [0, 4]].every(([dx, dy]) => free(x + dx, y + dy))) return { x, y };
    return null;
  }, over);
  expect(at, 'somewhere bare to press').not.toBeNull();
  return at!;
}

test.setTimeout(60_000);

for (const world of worlds) test.describe(world, () => {
  let press: (page: Page, at: Point) => Promise<void>, shoot: (page: Page, name: string) => Promise<void>;
  test.beforeEach(({ isMobile }, info: TestInfo) => {
    press = (page, { x, y }) => (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    shoot = async (page, name) => { await page.screenshot({ path: info.outputPath(`${name}.png`) }); };
  });
  const show = async (page: Page): Promise<void> => {
    // Put away, they walk back to what they were at, which takes longer than a check usually waits.
    await expect(page.locator('.scene-spot[data-who="0"][data-walking]')).toHaveCount(0, { timeout: 20_000 });
    if (!await talk(page).isVisible()) await page.locator('.scene-spot[data-who="0"][data-place]').click();
    await expect(talk(page)).toBeVisible();
    await settled(page);
  };
  const reply = async (lattice: Lattice, open: (project: Project, options: { world: string }) => Promise<Page>, workers = 0): Promise<void> => {
    const project = await lattice.createProject({ workers, archived: true });
    // Nobody who is put away is in the picture.
    for (const worker of project.workers) await lattice.call(`/api/conv/${worker}/update`, { archived: false }, 'PUT');
    await project.act(project.coordinator, { say: LONG, end: true });
    const page = await open(project, { world });
    await show(page);
  };

  test('a reply goes with a press on the picture, keeps its place and the draft, and moving the picture leaves it', async ({ lattice, page, openProject, isMobile, browserName }) => {
    await reply(lattice, openProject);
    await composer(page).fill('Could we start at nine?');
    const list = page.locator('.talk-list');
    await list.evaluate((it) => { it.dispatchEvent(new Event('touchmove', { bubbles: true })); it.scrollTop = 120; });
    await settled(page);
    const words = (await list.boundingBox())!, place = await list.evaluate((it) => it.scrollTop);
    // In the letter, and in the reply box.
    await press(page, { x: words.x + 6, y: words.y + words.height / 2 });
    await composer(page).click();
    await expect(talk(page)).toBeVisible();
    const at = await bare(page);
    if (!isMobile) {
      await page.mouse.move(at.x, at.y);
      await page.mouse.wheel(0, 30);
      await page.mouse.down();
      await page.mouse.move(at.x + 9, at.y, { steps: 3 });
      await page.mouse.up();
      // Begun in the letter, as in choosing words, and let go of outside it.
      await page.mouse.move(words.x + 6, words.y + words.height / 2);
      await page.mouse.down();
      await page.mouse.move(at.x, at.y, { steps: 5 });
      await page.mouse.up();
    } else if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.synthesizeScrollGesture', { x: at.x, y: at.y, yDistance: -40, gestureSourceType: 'touch' });
    }
    await page.waitForTimeout(250);
    await expect(talk(page)).toBeVisible();
    await page.evaluate(() => getSelection()?.removeAllRanges());
    await shoot(page, 'open');
    await press(page, await bare(page));
    await expect(talk(page)).toHaveCount(0);
    await shoot(page, 'closed');
    await expect(composer(page)).toHaveText('Could we start at nine?');
    // A second press on the picture is nothing.
    await press(page, await bare(page));
    await page.waitForTimeout(250);
    await expect(talk(page)).toHaveCount(0);
    await show(page);
    expect(Math.abs(await list.evaluate((it) => it.scrollTop) - place)).toBeLessThanOrEqual(2);
  });

  test('a card, a menu and chosen words go first', async ({ lattice, page, openProject, isMobile }) => {
    await reply(lattice, openProject, 1);
    const spot = page.locator('.scene-spot[data-who]:not([data-who="0"])').first(), card = page.locator('.scene-card[data-pinned]');
    await spot.evaluate((it) => (it as HTMLElement).click());
    await expect(card).toHaveCount(1);
    await expect(talk(page)).toBeVisible();
    await press(page, await bare(page));
    await expect(card).toHaveCount(0);
    await expect(talk(page)).toBeVisible();
    const menu = page.getByRole('button', { name: 'More', exact: true });
    await (isMobile ? menu.tap() : menu.click());
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    // Under a menu that covers part of the picture there is still some to press.
    await press(page, await bare(page));
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(talk(page)).toBeVisible();
    await page.locator('.talk-line p').first().evaluate((it) => { getSelection()!.selectAllChildren(it); });
    await press(page, await bare(page));
    await expect(talk(page)).toBeVisible();
    await page.evaluate(() => getSelection()?.removeAllRanges());
    await page.waitForTimeout(300);
    await press(page, await bare(page));
    await expect(talk(page)).toHaveCount(0);
  });

  test('a question goes with a press on the picture or the sky over it, and waits with what was written', async ({ lattice, page, openProject, isMobile }) => {
    const project = await lattice.createProject({ workers: 0, archived: true });
    await project.act(project.coordinator, { say: 'I tried both scenes on a phone.', end: true });
    const options = ['Open when I return', 'Wait for a tap', 'Open straight away'].map((label) => ({ label, consequence: 'You’ll see the question when you come back.' }));
    await lattice.call(`/api/harness/${project.coordinator}/decisions`, { question: 'Should questions open automatically?', requestKind: 'decision', context: ['An open question covers much of the scene on a phone.'], options });
    await project.act(project.coordinator, { end: true });
    const sent: string[] = [];
    page.on('request', (request) => { if (/\/(answer|dismiss|later)$/.test(request.url())) sent.push(request.url()); });
    await openProject(project, { world });
    const paper = page.locator('[data-ask] .paper');
    await answer(page).click();
    await expect(paper).toBeVisible();
    const outside = await bare(page), choice = (await paper.locator('.ask-choice').first().boundingBox())!;
    if (!isMobile) {
      // Pressed on an answer and let go of over the picture.
      await page.mouse.move(choice.x + 40, choice.y + 15);
      await page.mouse.down();
      await page.mouse.move(outside.x, outside.y, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(250);
      await expect(paper).toBeVisible();
    }
    await shoot(page, 'question');
    await press(page, outside);
    await expect(talk(page)).toHaveCount(0);
    await shoot(page, 'question-closed');
    await answer(page).click();
    await expect(paper).toBeVisible();
    await settled(page);
    if (await page.locator('.scene-view[data-sky]').count()) {
      const strip = await page.evaluate(() => { const view = document.querySelector('.scene-view')!.getBoundingClientRect(), ground = document.querySelector('.scene-ground')!.getBoundingClientRect(); return { x: view.left + 6, y: (view.top + ground.top) / 2 }; });
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, strip)).toBe('scene-view');
      test.info().annotations.push({ type: 'sky', description: JSON.stringify(strip) });
      await press(page, strip);
      await expect(talk(page)).toHaveCount(0);
      await answer(page).click();
    }
    await paper.getByRole('button', { name: 'Write an answer' }).click();
    await paper.getByRole('textbox').fill('Only on the Moon');
    await press(page, await bare(page));
    await expect(talk(page)).toHaveCount(0);
    await answer(page).click();
    await expect(paper.getByRole('textbox')).toHaveValue('Only on the Moon');
    expect(sent).toEqual([]);
  });
});
