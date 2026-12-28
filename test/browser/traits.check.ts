/**
 * What keeps happening in somebody's work, as it is earned, shown on their card
 * and sheet, taken off and put back, and with a server that knows fewer.
 */
import type { Page } from '@playwright/test';
import type { CharacterBook, PersonBrief, Trait, TraitDetail } from '@/types/character';
import { test, expect, worlds } from './lattice';

const sheet = (page: Page) => page.getByTestId('character-sheet');
async function openCard(page: Page, task: string) {
  await page.locator(`.scene-spot[aria-label^="${task}"]`).click();
  const card = page.locator('.scene-card');
  await expect(card).toHaveAttribute('data-pinned');
  return card;
}

/** Shows somebody with these, whatever they have done. `older` is a server from before there were more than seven. */
async function given(page: Page, traits: Trait[], older = false): Promise<void> {
  const details = traits.map((trait): TraitDetail => ({ id: `t:${trait}`, trait, because: 'Seen 5 of the last 12 times they worked, across 3 assignments', since: Date.now(), sources: [] }));
  const brief = <T extends PersonBrief>(person: T): T => ({ ...person, knownFor: older ? undefined : traits, traits: older ? traits : [] });
  await page.route(/\/api\/conv\/[^/]+\/workers/, async (route) => {
    const response = await route.fetch(), body = await response.json() as { people?: Record<string, PersonBrief> };
    await route.fulfill({ response, json: { ...body, people: Object.fromEntries(Object.entries(body.people ?? {}).map(([id, person]) => [id, brief(person)])) } });
  });
  await page.route(/\/api\/characters\/[^/?]+\?/, async (route) => {
    const response = await route.fetch(), body = await response.json() as { book: CharacterBook };
    await route.fulfill({ response, json: { ...body, book: { ...brief(body.book), knownForDetails: older ? undefined : details, traitDetails: older ? details : [] } } });
  });
}

for (const world of worlds) {
  test(`${world}: what a worker did in two assignments is on their card and sheet, says so, and comes off and goes back`, async ({ page, project, openProject }, info) => {
    const [worker] = project.workers;
    const work = async (): Promise<void> => {
      for (const step of [
        { tool: 'Read', input: { file_path: '/atlas/map/names.ts' } },
        { tool: 'Edit', input: { file_path: '/atlas/map/names.ts', old_string: 'a', new_string: 'b' } },
        { tool: 'Edit', input: { file_path: '/atlas/map/names.test.ts', old_string: 'a', new_string: 'b' } },
      ]) await project.act(worker, step);
      await project.act(worker, { say: 'The names no longer touch the coast.', end: true });
    };
    await work();
    await project.send(worker, 'And the inland ones, please.'); await work();
    await project.send(worker, 'The islands next.', { task: 'Place the island names' }); await work();
    await openProject(project, { world });
    const card = await openCard(page, 'Place the island names');
    await expect(card.locator('.person-trait')).toHaveText(/Protective|Concise/);
    await expect(card.locator('.person-trait canvas')).toHaveCount(2);
    await page.screenshot({ path: info.outputPath(`${world}-earned-card.png`) });
    await card.getByRole('button', { name: /^About / }).click();
    const traits = sheet(page).locator('.sheet-traits');
    await expect(traits.getByRole('button')).toHaveText([/Protective|Concise/, /Protective|Concise/]);
    await page.screenshot({ path: info.outputPath(`${world}-earned-sheet.png`) });
    await traits.getByRole('button', { name: 'Protective' }).click();
    await expect(sheet(page)).toContainText('Gives the tests some attention too when changing the code');
    // No memory shows it, so there is none, and how it was earned waits to be asked for.
    await expect(sheet(page).locator('.trait-example')).toHaveCount(0);
    const earned = sheet(page).getByText('Changed a test along with the code, 3 of the last 3 times they worked, across 2 assignments');
    await expect(earned).toBeHidden();
    await page.screenshot({ path: info.outputPath(`${world}-earned-line.png`) });
    await sheet(page).getByText('How they earned this').click();
    await expect(earned).toBeVisible();
    await page.screenshot({ path: info.outputPath(`${world}-earned-why.png`) });
    await sheet(page).getByRole('button', { name: 'Forget' }).click();
    await expect(traits.getByRole('button', { name: 'Protective' })).toHaveCount(0);
    await traits.getByRole('button', { name: 'Undo' }).click();
    await expect(traits.getByRole('button', { name: 'Protective' })).toBeVisible();
  });

  test(`${world}: a trait has a memory of a time it counts, which opens in their journal and at the report it is from`, async ({ page, lattice, project, openProject }, info) => {
    const [worker] = project.workers, SAID = 'the headland label was hidden behind the lighthouse';
    const work = async (say: string): Promise<void> => {
      for (const step of [
        { tool: 'Read', input: { file_path: '/atlas/map/names.ts' } },
        { tool: 'Edit', input: { file_path: '/atlas/map/names.ts', old_string: 'a', new_string: 'b' } },
        { tool: 'Read', input: { file_path: '/atlas/map/printed.png' } },
      ]) await project.act(worker, step);
      await project.act(worker, { say, end: true });
    };
    await work('The coast names are in.');
    await project.send(worker, 'The headlands next.', { task: 'Place the headland names' }); await work(`On the printed sheet ${SAID}. I moved it out over the water, where there is room for all of it.`);
    await expect.poll(() => lattice.call(`/api/test/remember/${worker}`, { title: 'Headland label', line: 'NAME saw a headland label hidden behind the lighthouse, and moved it out over the water.', quote: SAID }).then(() => true, () => false)).toBe(true);
    await project.send(worker, 'The islands now.', { task: 'Place the island names' }); await work('The island names are in.');
    await openProject(project, { world });
    await (await openCard(page, 'Place the island names')).getByRole('button', { name: /^About / }).click();
    const its = sheet(page), example = its.locator('.trait-example');
    await its.locator('.sheet-traits').getByRole('button', { name: 'Observant' }).click();
    await expect(example).toContainText('saw a headland label hidden behind the lighthouse');
    await expect(example).toContainText(SAID);
    await page.screenshot({ path: info.outputPath(`${world}-memory.png`) });
    await its.getByText('How they earned this').click();
    await expect(its.getByText('Looked at a picture of the result, 3 of the last 3 times they worked, across 3 assignments')).toBeVisible();
    await its.locator('.sheet-page').evaluate((it) => { it.scrollTop = it.scrollHeight; });
    await page.screenshot({ path: info.outputPath(`${world}-memory-earned.png`) });
    expect(await its.locator('.sheet-page').evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0);
    // The entry is on the assignment it came of, and closing it comes back here. Forgotten, it is no longer shown for the trait.
    await example.locator('.journal-row').click();
    await expect(its.locator('.journal-reader')).toContainText('Place the headland names');
    await page.keyboard.press('Escape');
    await expect(example.locator('.journal-row')).toBeFocused();
    await example.locator('.journal-row').click();
    await its.getByRole('button', { name: 'Forget' }).click();
    await expect(its.getByText('Takes a look at how it turned out')).toBeVisible();
    await expect(example).toHaveCount(0);
    await page.keyboard.press('Escape');
    await its.getByRole('button', { name: 'Undo' }).click();
    await its.locator('.sheet-traits').getByRole('button', { name: 'Observant' }).click();
    await example.getByText('View source').click();
    await expect(page.getByText(SAID).locator('visible=true').first()).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`${world}-memory-source.png`) });
  });

  test(`${world}: what whoever leads did with the messages they wrote is in their journal, and opens where it happened`, async ({ page, project, openProject, isMobile }, info) => {
    const { coordinator, workers: [first, second] } = project;
    // Each is told of the other, which only somebody who leads is known for.
    for (const [to, other] of [[first, second], [second, first], [first, second]]) await project.send(to, `Your names and the walking routes meet at the pier: see ${other}.`);
    await project.send(coordinator, 'How is it going?');
    await project.act(coordinator, { say: 'The names and the routes now meet at the pier.', end: true });
    await openProject(project, { world });
    const host = page.locator('.scene-spot[data-who="0"]');
    // Their card comes up under the pointer. A tap brings what they said, with their name by it.
    if (isMobile) { await host.click(); await page.getByTestId('talk').getByRole('button', { name: /^About / }).click(); }
    else {
      await host.hover();
      const card = page.locator('.scene-card');
      await expect(card.locator('.person-trait')).toHaveText('Connecting');
      await expect(card.locator('.person-trait [data-trait=connecting]')).toBeVisible();
      await page.screenshot({ path: info.outputPath(`${world}-lead-card.png`) });
      await card.getByRole('button', { name: /^About / }).click();
    }
    await expect(sheet(page)).toBeVisible();
    await sheet(page).evaluate((it) => Promise.all(it.getAnimations().map(({ finished }) => finished)));
    await page.screenshot({ path: info.outputPath(`${world}-lead-sheet.png`) });
    await sheet(page).locator('.sheet-traits').getByRole('button', { name: 'Connecting' }).click();
    await sheet(page).getByText('How they earned this').click();
    await expect(sheet(page)).toContainText('Named another of the workers when writing to one, 3 of the last 3 messages to workers, across 2 pieces of work');
    await page.screenshot({ path: info.outputPath(`${world}-lead-why.png`) });
    await sheet(page).getByText('See where this happened').click();
    await expect(page.getByTestId('worker-answered').filter({ hasText: 'meet at the pier' }).first()).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`${world}-lead-where.png`) });
  });

  const SETS: Trait[][] = [['practical', 'experimental', 'tidy'], ['methodical', 'studious', 'talkative'], ['cautious', 'protective', 'concise'], ['illustrative', 'discerning', 'hands-on'], ['connecting', 'steady', 'inquisitive']];
  for (const set of SETS) test(`${world}: ${set.join(', ')} each have a word and a drawing, and fit`, async ({ page, project, openProject }, info) => {
    await given(page, set);
    await openProject(project, { world });
    const card = await openCard(page, 'Place names');
    await expect(card.locator(`.person-trait [data-trait=${set[0]}]`)).toBeVisible();
    // The first by name and the others as drawings, all three beside Chat on one line.
    await expect(card.locator('.person-trait canvas')).toHaveCount(3);
    await expect(card.locator('.person-trait')).toHaveText(new RegExp(`^${set[0]}$`, 'i'));
    await expect(card.locator('.person-who')).toHaveAccessibleName(new RegExp(`, ${set.join(', ')}$`, 'i'));
    await page.screenshot({ path: info.outputPath(`${world}-${set[0]}-card.png`) });
    const whole = page.viewportSize()!;
    if (whole.width < 600) {
      await page.setViewportSize({ ...whole, width: 320 });
      await expect.poll(() => card.evaluate((it) => it.querySelector('.person-chat')!.getBoundingClientRect().left - it.querySelector('.person-trait')!.lastElementChild!.getBoundingClientRect().right)).toBeGreaterThan(3);
      await page.setViewportSize(whole);
    }
    await card.getByRole('button', { name: /^About / }).click();
    const buttons = sheet(page).locator('.sheet-traits button');
    await expect(buttons).toHaveCount(3);
    for (const trait of set) await expect(sheet(page).locator(`.sheet-traits [data-trait=${trait}]`)).toBeVisible();
    // It comes up into its place.
    await sheet(page).evaluate((it) => Promise.all(it.getAnimations().map(({ finished }) => finished)));
    // Side by side, whole and inside the sheet, on the narrowest phone too.
    for (const width of whole.width < 600 ? [whole.width, 320] : [whole.width]) {
      await page.setViewportSize({ ...whole, width });
      const boxes = await buttons.evaluateAll((all) => all.map((it) => { const { left, right, top } = it.getBoundingClientRect(); const word = document.createRange(); word.selectNode(it.lastChild!); const at = word.getBoundingClientRect(), drawing = it.querySelector('canvas')!.getBoundingClientRect(); return { left, right, top, cut: it.scrollWidth > it.clientWidth + 1, off: (drawing.left + drawing.right - at.left - at.right) / 2 }; }));
      const edge = await sheet(page).evaluate((it) => it.getBoundingClientRect().right);
      expect(boxes.some(({ cut }) => cut)).toBe(false);
      // On a phone each drawing is over the middle of its word, with the same space between them.
      if (width < 600) {
        for (const { off } of boxes) expect(Math.abs(off)).toBeLessThanOrEqual(1);
        expect(Math.abs((boxes[1].left - boxes[0].right) - (boxes[2].left - boxes[1].right))).toBeLessThanOrEqual(1);
      }
      expect(new Set(boxes.map(({ top }) => Math.round(top))).size).toBe(1);
      expect(Math.max(...boxes.map(({ right }) => right))).toBeLessThanOrEqual(edge);
      boxes.slice(1).forEach(({ left }, i) => { expect(left).toBeGreaterThanOrEqual(boxes[i].right - 1); });
    }
    await page.setViewportSize(whole);
    await page.screenshot({ path: info.outputPath(`${world}-${set[0]}-sheet.png`) });
  });

  test(`${world}: a server that knows only seven, or one this page has no word for, still opens`, async ({ page, project, openProject }) => {
    await given(page, ['observant', 'from-later' as Trait], true);
    await openProject(project, { world });
    const card = await openCard(page, 'Place names');
    await expect(card.locator('.person-trait')).toHaveText('Observant');
    await card.getByRole('button', { name: /^About / }).click();
    await expect(sheet(page).locator('.sheet-traits button')).toHaveText(['Observant']);
  });
}
