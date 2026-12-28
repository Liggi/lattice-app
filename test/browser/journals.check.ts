/**
 * The list of everybody with a journal in a project: found from the scene,
 * with people who left it long ago on it, to their sheet and back to the list.
 */
import type { Locator, Page } from '@playwright/test';
import type { CharacterBook, PersonBrief } from '@/types/character';
import type { JournalEntry, JournalOwner } from '@/types/journal';
import { test, expect, worlds, type Lattice, type Project } from './lattice';

const list = (page: Page) => page.getByTestId('journals');
const sheet = (page: Page) => page.getByTestId('character-sheet');
const button = (page: Page) => page.getByRole('button', { name: 'Journals', exact: true });
const NAMES = ['Wren', 'Ada Marsh', 'Tobias Fallowfield', 'Ines', 'Juniper Brook', 'Hal', 'Persephone Bellweather', 'Moss', 'Rio Mead', 'Lior Beck', 'Opal', 'Zaza Mere'];
const DID = [
  'Found why every ferry showed an hour late', 'Kept the blue ink out of the window', 'Traced nine wrong names to the printed chart, not the map that was copied from it',
  'Moved the heading so all three routes fit', 'Said which half of the survey was never done', 'Left the old folds in, as readers had learned them',
];

/**
 * `count` people whose work has been read, over some days. The ones past those
 * in the scene have left it. Their sheets are made of a real one.
 */
async function remember(page: Page, lattice: Lattice, project: Project, count: number): Promise<{ owners: JournalOwner[]; asked: string[]; forgotten: Set<string> }> {
  const { people } = await lattice.call<{ people: Record<string, PersonBrief> }>(`/api/conv/${project.coordinator}/workers`, undefined, 'GET');
  const owners = Array.from({ length: count }, (_, i): JournalOwner => {
    const session = project.workers[i], brief = people[session] as PersonBrief | undefined;
    const name = brief?.name ?? `${NAMES[i % NAMES.length]}${i >= NAMES.length ? ` ${'BCDFGHKLMNPR'[Math.floor(i / NAMES.length) - 1]}.` : ''}`;
    const entry = (n: number) => ({ id: `j:${i}-${n}`, title: ['Late ferries', 'Blue ink', 'Nine names'][(i + n) % 3], short: DID[(i + n) % DID.length] });
    return { who: { characterId: brief?.characterId ?? `char-gone-${i}`, name, look: brief?.look ?? i % 13, figure: brief ? brief.figure : 13 + i, conversationId: session ?? `conv-gone-${i}` }, at: Date.now() - Math.floor(i / 9) * 86_400_000 - i * 1000, entries: [entry(0), entry(1)] };
  });
  const asked: string[] = [], forgotten = new Set<string>(), [real] = project.workers;
  await page.route(/\/api\/journal\/people/, async (route) => {
    const from = new URL(route.request().url()).searchParams.get('from')!;
    asked.push(from);
    await route.fulfill({ json: { people: from === project.coordinator ? owners.filter(({ entries }) => !entries.every(({ id }) => forgotten.has(id))) : [] } });
  });
  await page.route(/\/api\/characters\/[^/?]+(\/items\/[^/?]+)?\?from=/, async (route) => {
    const url = new URL(route.request().url()), [, , , id, , item] = url.pathname.split('/').map(decodeURIComponent), owner = owners.find(({ who }) => who.characterId === id);
    if (!owner) { await route.fulfill({ status: 404, json: { error: 'There is nobody by that id to read about from this conversation.' } }); return; }
    if (item) forgotten.add(item);
    const response = await route.fetch({ url: `${url.origin}/api/characters/${people[real].characterId}${url.search}`, method: 'GET' }), { book } = await response.json() as { book: CharacterBook };
    const { who } = owner, absent = who.conversationId.startsWith('conv-gone');
    const entries = owner.entries.filter((it) => !forgotten.has(it.id)).map(({ id: entry, title, short }, n): JournalEntry => ({
      id: entry, title, short, line: `${short}.`, at: owner.at - n * 60_000, limit: null, quote: { text: short, by: who.name, at: owner.at, source: { conversationId: project.coordinator, seq: 1, messageId: 'h-1', byUser: false } },
      picture: (['screen', 'phone', 'lens'] as const)[n], settled: true, work: { conversationId: who.conversationId, messageId: null, title }, after: [], from: [], notes: [],
    }));
    await route.fulfill({ response, json: { book: { ...book, characterId: id, name: who.name, look: who.look, figure: who.figure, journal: { entries, habits: [] }, knownForDetails: [{ id: 't:tidy', trait: 'tidy', because: 'Cleared up what they had left behind, 4 of the last 9 times they worked, on 2 different days', since: owner.at, sources: [] }], ...(absent && { experience: { total: 0, entries: [], elsewhere: null }, learned: { total: 0, entries: [] } }) } } });
  });
  return { owners, asked, forgotten };
}

for (const world of worlds) test.describe(world, () => {
  test('somebody who left long ago is found, read about and come back from, and the scene is as it was', async ({ page, lattice, openProject }, info) => {
    const project = await lattice.createProject({ workers: 4 }), { owners } = await remember(page, lattice, project, 116), gone = owners[70];
    const sent: string[] = [];
    page.on('request', (request) => { if (!['GET', 'HEAD'].includes(request.method())) sent.push(new URL(request.url()).pathname); });
    await openProject(project, { world });
    const crew = () => page.locator('.scene-spot[data-place]').evaluateAll((all) => all.map((it) => `${it.getAttribute('data-who')} ${it.getAttribute('aria-label')}`)), before = await crew();
    await page.screenshot({ path: info.outputPath(`${world}-button.png`) });
    await button(page).click();
    const rows = list(page).locator('.journals-row');
    await expect(rows).toHaveCount(116);
    await expect(list(page).getByRole('heading', { level: 3 }).first()).toHaveText('Today');
    await expect(list(page)).toHaveCSS('opacity', '1');
    // The search is over none of the list before it is scrolled.
    expect(await list(page).evaluate((it) => it.querySelector('h3')!.getBoundingClientRect().top - it.querySelector('.journals-find')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`${world}-list.png`) });
    expect(await list(page).locator('.sheet-page').evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0);

    const row = rows.filter({ has: page.getByText(gone.who.name, { exact: true }) });
    await row.scrollIntoViewIfNeeded();
    const at = await list(page).locator('.sheet-page').evaluate((it) => it.scrollTop);
    expect(at).toBeGreaterThan(500);
    await row.click();
    await expect(sheet(page).getByRole('heading', { name: gone.who.name, level: 2 })).toBeVisible();
    await expect(sheet(page).locator('.story-page')).toContainText(gone.entries[0].short);
    await expect(list(page)).toBeHidden();
    await expect(sheet(page)).toHaveCSS('opacity', '1');
    await page.screenshot({ path: info.outputPath(`${world}-past.png`) });
    await sheet(page).locator('.sheet-traits').getByRole('button', { name: 'Tidy' }).click();
    await expect(sheet(page)).toContainText('4 of the last 9 times they worked');
    await page.keyboard.press('Escape');
    await sheet(page).locator('.story-page').click();
    await expect(sheet(page).locator('.story-said')).toBeVisible();
    await page.keyboard.press('Escape');
    await sheet(page).getByRole('button', { name: 'Back to Journals' }).click();
    await expect(sheet(page)).toHaveCount(0);
    // It was there all along, so it doesn't arrive again.
    expect(await list(page).evaluate((it) => getComputedStyle(it).opacity)).toBe('1');
    await expect(row).toBeFocused();
    expect(await list(page).locator('.sheet-page').evaluate((it) => it.scrollTop)).toBe(at);

    await list(page).getByRole('searchbox').fill('tobias nine');
    await expect(rows.first()).toContainText('Tobias');
    await expect(list(page)).toHaveCSS('opacity', '1');
    await page.screenshot({ path: info.outputPath(`${world}-found.png`) });
    await list(page).getByRole('button', { name: 'Clear search' }).click();
    await expect(rows).toHaveCount(116);
    await list(page).getByRole('searchbox').fill('no such thing');
    await expect(list(page)).toContainText('Nobody’s journal has that in it');
    await page.keyboard.press('Escape');
    await expect(rows).toHaveCount(116);
    await page.keyboard.press('Escape');
    await expect(list(page)).toHaveCount(0);
    await expect(button(page)).toBeFocused();
    expect(await crew()).toEqual(before);
    expect(sent.filter((path) => /characters|unarchive|resume|messages|\/api\/conv\/[^/]+$/.test(path))).toEqual([]);
  });

  for (const [held, size] of [['on its side', { width: 750, height: 342 }], ['on its side, the smallest', { width: 568, height: 320 }], ['with its keyboard up', { width: 390, height: 340 }]] as const) test(`a phone ${held} has somebody to open in sight, at first and once found`, async ({ page, lattice, openProject }, info) => {
    const project = await lattice.createProject({ workers: 4 }), { owners } = await remember(page, lattice, project, 116), gone = owners[70];
    // A keyboard comes up over a page that was there before it.
    await page.setViewportSize(size.width === 390 ? { width: 390, height: 664 } : size);
    await openProject(project, { world });
    await button(page).click();
    await page.setViewportSize(size);
    const inSight = async (): Promise<void> => {
      const row = list(page).locator('.journals-row').first(), it = await row.boundingBox(), paper = await list(page).locator('.sheet-page').boundingBox();
      expect(it!.y + it!.height).toBeLessThanOrEqual(paper!.y + paper!.height);
      // Nothing is over it.
      expect(await row.evaluate((el) => { const { left, top, width, height } = el.getBoundingClientRect(); return [4, height / 2, height - 4].every((y) => el.contains(document.elementFromPoint(left + width / 2, top + y))); })).toBe(true);
    };
    await expect(list(page)).toHaveCSS('opacity', '1');
    await inSight();
    await page.screenshot({ path: info.outputPath(`${world}-${size.width}-list.png`) });
    const search = list(page).getByRole('searchbox');
    await search.fill(gone.who.name);
    await expect(list(page).locator('.journals-row')).toHaveCount(1);
    await inSight();
    await page.screenshot({ path: info.outputPath(`${world}-${size.width}-found.png`) });
    await search.fill('no such thing');
    const none = await list(page).getByText('Nobody’s journal has that in it').boundingBox(), paper = await list(page).locator('.sheet-page').boundingBox();
    expect(none!.y + none!.height).toBeLessThanOrEqual(paper!.y + paper!.height);
    await page.screenshot({ path: info.outputPath(`${world}-${size.width}-nobody.png`) });
    await search.fill(gone.who.name);
    await search.press('Enter');
    await expect(search).not.toBeFocused();
    await list(page).locator('.journals-row').click();
    await expect(sheet(page)).toHaveCSS('opacity', '1');
    await expect(sheet(page).locator('.story-page')).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`${world}-${size.width}-past.png`) });
    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.lattice-chat-footer')).toHaveCSS('visibility', 'visible');
  });

  test('what was being written is there to go on with after the journals had its room', async ({ page, lattice, openProject }) => {
    const project = await lattice.createProject({ workers: 2 }), { owners } = await remember(page, lattice, project, 116), gone = owners[70], sent: string[] = [];
    page.on('request', (request) => { if (request.method() === 'POST' && /\/(send|messages|create)$/.test(new URL(request.url()).pathname)) sent.push(request.url()); });
    await page.setViewportSize({ width: 750, height: 342 });
    await openProject(project, { world });
    const box = page.locator('.lattice-chat-footer .cm-content'), draft = 'Ask Wren about the ferries,  then the 9:40 – “not yet”';
    await box.fill(draft);
    await button(page).click();
    await expect(page.locator('.lattice-chat-footer')).toHaveCSS('visibility', 'hidden');
    const search = list(page).getByRole('searchbox');
    await search.fill(gone.who.name);
    await search.press('Enter');
    await list(page).locator('.journals-row').click();
    await expect(sheet(page).getByRole('heading', { name: gone.who.name, level: 2 })).toBeVisible();
    // Typed with nowhere to write, it goes nowhere.
    await page.keyboard.type('xyz');
    await sheet(page).getByRole('button', { name: 'Back to Journals' }).click();
    await list(page).getByRole('button', { name: 'Close' }).click();
    await expect(box).toBeVisible();
    expect(await box.innerText()).toBe(draft);
    await box.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' or later');
    expect(await box.innerText()).toBe(`${draft} or later`);
    expect(sent).toEqual([]);
  });

  test('a long name is whole on their page, and leaves the way back and out in reach on a small phone', async ({ page, lattice, openProject, isMobile }, info) => {
    const project = await lattice.createProject({ workers: 2 }), { owners } = await remember(page, lattice, project, 6), long = owners[4].who;
    long.name = 'Bartholomew Winterbourne-Achebe';
    if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
    await openProject(project, { world });
    await button(page).click();
    await list(page).locator('.journals-row').nth(4).click();
    await expect(sheet(page)).toHaveCSS('opacity', '1');
    const within = async (it: Locator): Promise<void> => {
      const paper = await sheet(page).boundingBox(), box = await it.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(paper!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(paper!.x + paper!.width);
    };
    await within(sheet(page).getByRole('heading', { name: long.name, level: 2 }));
    expect(await sheet(page).locator('.sheet-page').evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0);
    await page.screenshot({ path: info.outputPath(`${world}-long-page.png`) });
    await sheet(page).locator('.story-page').click();
    await within(sheet(page).getByRole('button', { name: 'Close' }));
    const back = sheet(page).getByRole('button', { name: long.name, exact: true });
    await within(back);
    expect((await back.locator('b').boundingBox())!.height).toBeLessThan(30);
    await page.screenshot({ path: info.outputPath(`${world}-long-entry.png`) });
    await back.click();
    await expect(sheet(page).getByRole('heading', { name: long.name, level: 2 })).toBeVisible();
  });

  test('somebody still in the scene has the sheet they have there, and closing it closes the list', async ({ page, lattice, openProject }) => {
    const project = await lattice.createProject({ workers: 4 }), { owners } = await remember(page, lattice, project, 2);
    await openProject(project, { world });
    await button(page).click();
    // Few enough to see at once.
    await expect(list(page).getByRole('searchbox')).toHaveCount(0);
    await list(page).getByRole('button', { name: new RegExp(owners[0].who.name) }).click();
    await expect(sheet(page).locator('.journal-now, .journal-here')).toContainText('Place names');
    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(list(page)).toHaveCount(0);
    await expect(button(page)).toBeFocused();
  });

  test('whoever has nothing left after it is forgotten goes from the list', async ({ page, lattice, openProject }) => {
    const project = await lattice.createProject({ workers: 4 }), { owners, forgotten } = await remember(page, lattice, project, 3);
    forgotten.add(owners[1].entries[1].id);
    await openProject(project, { world });
    await button(page).click();
    await list(page).getByRole('button', { name: new RegExp(owners[1].who.name) }).click();
    await sheet(page).locator('.story-page').click();
    await sheet(page).getByRole('button', { name: 'Forget' }).click();
    await expect(sheet(page)).toContainText('Forgotten');
    await sheet(page).getByRole('button', { name: 'Back to Journals' }).click();
    await expect(list(page).locator('.journals-row')).toHaveCount(2);
    await expect(list(page)).not.toContainText(owners[1].who.name);
  });

  test('a page that comes late opens nothing once the list was closed or somebody else chosen', async ({ page, lattice, openProject }) => {
    const project = await lattice.createProject({ workers: 4 }), { owners } = await remember(page, lattice, project, 12), [slow, quick] = [owners[9], owners[10]];
    let arrive = (): void => undefined, answered = 0;
    await page.route((url) => url.pathname === `/api/characters/${slow.who.characterId}`, async (route) => {
      await new Promise<void>((resolve) => { arrive = resolve; });
      await route.fallback();
    });
    page.on('response', (response) => { if (new URL(response.url()).pathname.endsWith(slow.who.characterId)) answered += 1; });
    const choose = async ({ who }: JournalOwner): Promise<void> => { await list(page).locator('.journals-row').filter({ has: page.getByText(who.name, { exact: true }) }).click(); };
    const comes = async (times: number): Promise<void> => {
      arrive();
      await expect.poll(() => answered).toBe(times);
      // Long enough for it to have been drawn, had it been.
      await page.evaluate(() => new Promise((drawn) => { setTimeout(drawn, 300); }));
    };
    await openProject(project, { world });
    await button(page).click();
    await choose(slow);
    await list(page).getByRole('button', { name: 'Close' }).click();
    await comes(1);
    await expect(sheet(page)).toHaveCount(0);

    // Whoever is chosen after coming back to the list stays up.
    const third = owners[11];
    await page.route((url) => url.pathname === `/api/characters/${third.who.characterId}`, async (route) => {
      await new Promise<void>((resolve) => { arrive = resolve; });
      await route.fallback();
    });
    page.on('response', (response) => { if (new URL(response.url()).pathname.endsWith(third.who.characterId)) answered += 1; });
    await button(page).click();
    await choose(third);
    await list(page).getByRole('button', { name: 'Close' }).click();
    await button(page).click();
    await choose(quick);
    await expect(sheet(page).getByRole('heading', { name: quick.who.name, level: 2 })).toBeVisible();
    await comes(2);
    await expect(sheet(page).getByRole('heading', { name: quick.who.name, level: 2 })).toBeVisible();
  });

  test('a project with no journals has no button, and what was open in one is not open in another', async ({ page, lattice, openProject }) => {
    const project = await lattice.createProject({ workers: 2 }), other = await lattice.createProject({ name: 'Harbour guide', workers: 2 }), { asked } = await remember(page, lattice, project, 12);
    await openProject(project, { world });
    await button(page).click();
    await list(page).locator('.journals-row').nth(9).click();
    await expect(sheet(page).getByRole('button', { name: 'Back to Journals' })).toBeVisible();
    await page.evaluate(([id, scene]) => { localStorage.setItem(`lattice.scene.${id}`, JSON.stringify(scene)); history.pushState({}, '', `/c/${id}`); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, [other.coordinator, world] as const);
    await expect.poll(() => asked).toContain(other.coordinator);
    await expect(sheet(page)).toHaveCount(0);
    await expect(list(page)).toHaveCount(0);
    await expect(page.locator('.scene-spot[data-place]')).toHaveCount(3);
    await expect(button(page)).toHaveCount(0);
  });
});
