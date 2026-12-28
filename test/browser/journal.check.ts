/**
 * What is worth remembering of somebody's work, on their sheet: a thing they
 * did, who took it further, what they keep choosing to do, and the way back.
 */
import type { Page } from '@playwright/test';
import type { CharacterBook, PersonBrief, Trait, TraitDetail } from '@/types/character';
import type { Journal, JournalEntry, JournalPerson, Quote } from '@/types/journal';
import { test, expect, worlds, type Lattice, type Project } from './lattice';

type People = Record<string, PersonBrief>;
const sheet = (page: Page) => page.getByTestId('character-sheet');
async function openSheet(page: Page, task: string): Promise<void> {
  await page.locator(`.scene-spot[aria-label^="${task}"]`).click();
  await page.locator('.scene-card').getByRole('button', { name: /^About / }).click();
  await expect(sheet(page).getByText(/First met/)).toBeVisible();
}

/** Answers as a server that has read their work, and keeps what is forgotten. `earned` is what each is known for besides. */
async function remember(page: Page, people: People, journals: Record<string, Journal | null>, earned: Record<string, Trait[]>): Promise<void> {
  const gone = new Set<string>(), byId = new Map(Object.entries(journals).map(([session, journal]) => [people[session].characterId, journal]));
  const now = (id: string): Journal | null => {
    const journal = byId.get(id);
    return journal ? { entries: journal.entries.filter((it) => !gone.has(it.id)), habits: journal.habits.filter((it) => !gone.has(it.id)) } : null;
  };
  const known = (id: string): TraitDetail[] => Object.entries(earned).flatMap(([session, traits]) => (people[session].characterId === id ? traits : []).map((trait) => ({
    id: `t:${trait}`, trait, because: 'Seen 5 of the last 12 times they worked, across 3 assignments', since: Date.now(), sources: [{ conversationId: session, seq: 1, messageId: 'h-1', byUser: false }],
  }))).filter(({ id: trait }) => !gone.has(trait));
  await page.route(/\/api\/characters\/[^/?]+(\/items\/[^/?]+(\/restore)?)?\?from=/, async (route) => {
    const url = new URL(route.request().url()), [, , , id, , item, restore] = url.pathname.split('/').map(decodeURIComponent);
    if (item) { if (restore) gone.delete(item); else gone.add(item); }
    const response = await route.fetch(item ? { url: `${url.origin}/api/characters/${id}${url.search}`, method: 'GET' } : {}), body = await response.json() as { book: CharacterBook };
    await route.fulfill({ response, json: { ...body, book: { ...body.book, journal: now(id), knownFor: known(id).map(({ trait }) => trait), knownForDetails: known(id) } } });
  });
  await page.route(/\/api\/conv\/[^/]+\/workers/, async (route) => {
    const response = await route.fetch(), body = await response.json() as { people?: People };
    for (const person of Object.values(body.people ?? {})) {
      person.habits = now(person.characterId)?.habits.map(({ word, mark }) => ({ word, mark }));
      person.knownFor = known(person.characterId).map(({ trait }) => trait);
    }
    await route.fulfill({ response, json: body });
  });
}

const LONG = 'found that the harbour names, the inland names and the island names had each been set from a different list of places';
const SAID = 'The three lists disagree on forty-one names, and nothing in the map says which list a name was taken from, so I compared every one of them with the printed chart before I changed any, and wrote down the nine that the chart itself has wrong';

/** One who noticed something and keeps measuring, one who took it further, one whose work left nothing, and one nobody has read. */
async function cast(lattice: Lattice, project: Project): Promise<{ people: People; journals: Record<string, Journal | null>; earned: Record<string, Trait[]> }> {
  const { people } = await lattice.call<{ people: People }>(`/api/conv/${project.coordinator}/workers`, undefined, 'GET');
  const [noticed, took, nothing, unread] = project.workers, at = Date.now() - 3_600_000;
  const who = (session: string): JournalPerson => { const { characterId, name, look, figure } = people[session]; return { characterId, name, look, figure, conversationId: session }; };
  const quote = (session: string, text: string): Quote => ({ text, by: people[session].name, at, source: { conversationId: session, seq: 1, messageId: 'h-1', byUser: false } });
  const work = (session: string, title: string) => ({ conversationId: session, messageId: null, title });
  const entry = (session: string, id: string, title: string, line: string, more: Partial<JournalEntry> = {}): JournalEntry =>
    ({ id, at, title, line: `${people[session].name} ${line}.`, short: `${title}, in short`, limit: null, quote: quote(session, SAID), picture: 'phone', settled: true, work: work(session, title), after: [], from: [], notes: [], ...more });
  const fix = entry(took, 'j:fix', 'Phone routes', 'moved the heading up', { from: [{ who: who(noticed), entryId: 'j:seen', line: 'The third route was out of sight' }], limit: 'Only tried on one phone' });
  const seen = entry(noticed, 'j:seen', 'Three lists of names', LONG, { after: [{ id: 'a:1', kind: 'carried-on', at, who: who(took), entryId: 'j:fix', line: 'Moved the heading up.', quote: quote(took, 'All three fit'), work: work(took, 'Phone routes') }] });
  // One whose picture and mark this page has never heard of.
  const older = entry(noticed, 'j:old', 'Blue ink', 'found that the blue ink fades', { picture: 'kite' as JournalEntry['picture'] });
  const moment = (did: string) => ({ did, at, quote: quote(noticed, 'Forty folds each way'), work: work(noticed, 'Fold the sheet') });
  const habits: Journal['habits'] = [
    { id: 'h:1', word: 'Empirical', mark: 'calipers', because: 'Measures before changing things', moments: [moment('Timed forty folds.'), moment('Left the ink in a window.')] },
    { id: 'h:2', word: 'Candid', mark: 'kite' as Journal['habits'][number]['mark'], because: 'Says what is unchecked', moments: [moment('Said one phone was tried.'), moment('Said the window faces south.')] },
  ];
  const earned: Record<string, Trait[]> = { [noticed]: ['tidy'], [took]: ['methodical', 'observant', 'cautious'], [nothing]: ['practical'] };
  return { people, earned, journals: { [noticed]: { entries: [seen, older], habits }, [took]: { entries: [fix], habits: [] }, [nothing]: { entries: [], habits: [] }, [unread]: null } };
}

for (const world of worlds) {
  test.describe(world, () => {
    test.beforeEach(async ({ page, lattice, isMobile, openProject }) => {
      if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
      const project = await lattice.createProject({ workers: 4 }), { people, journals, earned } = await cast(lattice, project);
      await remember(page, people, journals, earned);
      await openProject(project, { world });
    });

    test('what somebody noticed opens, leads to who took it further, and back to where it was left', async ({ page }, info) => {
      await openSheet(page, 'Place names');
      const its = sheet(page), name = (await its.getByRole('heading').first().innerText()).trim();
      await expect(its.locator('.story-page')).toContainText(LONG);
      await expect(its).toHaveCSS('opacity', '1');
      await page.screenshot({ path: info.outputPath(`${world}-sheet.png`) });
      expect(await its.evaluate((it) => it.contains(document.activeElement))).toBe(true);
      // It says there is more below for as long as there is.
      const pages = its.locator('.sheet-page');
      await expect(its.locator('.sheet-more')).toBeVisible();
      await pages.evaluate((it) => { it.scrollTop = it.scrollHeight; });
      await expect(its.locator('.sheet-more')).toHaveCount(0);
      await pages.evaluate((it) => { it.scrollTop = 0; });
      await its.locator('.sheet-more').click();
      await expect.poll(() => pages.evaluate((it) => it.scrollTop)).toBeGreaterThan(20);
      await pages.evaluate((it) => { it.scrollTop = 0; });
      await its.locator('.story-page').click();
      await expect(its.locator('.story-said').first()).toContainText(SAID);
      await expect(its.getByRole('button', { name: 'View source' }).or(its.getByRole('link', { name: 'View source' })).first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(its.locator('.story-page')).toBeFocused();

      await its.locator('.story-after button').click();
      await its.locator('.story-visit').click();
      await expect(its).toContainText('Only tried on one phone');
      await page.screenshot({ path: info.outputPath(`${world}-visited.png`) });
      await page.keyboard.press('Escape');
      await its.getByRole('button', { name: `Back to ${name}` }).click();
      await expect(its.locator('.story-visit')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(its.locator('.story-after button')).toBeFocused();
      // Nothing on the sheet is wider than it.
      expect(await its.locator('.sheet-page').evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0);
    });

    test('what they keep doing is the same on the card and the sheet, and is forgotten and put back', async ({ page }) => {
      await page.locator('.scene-spot[aria-label^="Place names"]').click();
      const card = page.locator('.scene-card');
      await expect(card.locator('.person-trait').first()).toContainText('Empirical');
      await card.getByRole('button', { name: /^About / }).click();
      const habits = sheet(page).locator('.story-habits');
      await expect(habits.locator('strong')).toHaveText(['Empirical', 'Candid']);
      await expect(habits.locator('.trait-mark')).toHaveCount(1);
      await expect(sheet(page).locator('.sheet-traits')).toHaveCount(0);
      await habits.getByRole('button', { name: /Empirical/ }).evaluate((it: HTMLElement) => it.click());
      await expect(sheet(page)).toContainText('Left the ink in a window.');
      await sheet(page).getByRole('button', { name: 'Forget' }).click();
      await expect(habits.locator('strong')).toHaveText(['Candid']);
      await sheet(page).getByRole('button', { name: 'Undo' }).click();
      await expect(habits.locator('strong')).toHaveText(['Empirical', 'Candid']);
    });

    // Reading for habits is off unless it is turned on, so most journals have none.
    test('what somebody earned stays on their card and over their journal while no habit has been found, says why, and comes off and goes back', async ({ page }, info) => {
      await page.locator('.scene-spot[aria-label^="Draw the walking routes"]').click();
      const card = page.locator('.scene-card');
      await expect(card.locator('.person-trait')).toHaveText('Methodical');
      await expect(card.locator('.person-trait canvas')).toHaveCount(3);
      await page.screenshot({ path: info.outputPath(`${world}-earned-card.png`) });
      await card.getByRole('button', { name: /^About .*, Methodical, Observant, Cautious$/ }).click();
      const its = sheet(page), traits = its.locator('.sheet-traits');
      await expect(traits.getByRole('button')).toHaveText(['Methodical', 'Observant', 'Cautious']);
      await expect(its.locator('.story-page')).toContainText('moved the heading up');
      await expect(its).toHaveCSS('opacity', '1');
      expect(await its.locator('.sheet-page').evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0);
      await page.screenshot({ path: info.outputPath(`${world}-earned-sheet.png`) });
      await traits.getByRole('button', { name: 'Observant' }).click();
      await its.getByText('How they earned this').click();
      await expect(its).toContainText('Seen 5 of the last 12 times they worked, across 3 assignments');
      await expect(its.getByText('See where this happened')).toBeVisible();
      await its.getByRole('button', { name: 'Forget' }).click();
      await expect(traits.getByRole('button', { name: 'Observant' })).toHaveCount(0);
      await expect(its.locator('.story-page')).toBeVisible();
      await traits.getByRole('button', { name: 'Undo' }).click();
      await expect(traits.getByRole('button')).toHaveText(['Methodical', 'Observant', 'Cautious']);
    });

    test('work that left nothing, or that nobody has read, has the sheet it always had', async ({ page }) => {
      for (const task of ['Find out why the ferry times differ', 'Check the tide tables']) {
        await openSheet(page, task);
        await expect(sheet(page).locator('.journal-now')).toContainText(task);
        await expect(sheet(page).locator('.story-page, .story-habits')).toHaveCount(0);
        await expect(sheet(page).locator('.sheet-traits button')).toHaveText(task.startsWith('Find') ? ['Practical'] : []);
        await expect(sheet(page).locator('.sheet-more')).toHaveCount(0);
        await sheet(page).getByRole('button', { name: 'Close' }).click();
        await expect(sheet(page)).toHaveCount(0);
      }
    });
  });
}
